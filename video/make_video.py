"""Record the Fetch demo video: the real app in a real browser, narrated.

Runs in GitHub Actions (.github/workflows/video.yml), never on a laptop:
  1. Ava narration per scene (edge-tts), placed on a fixed timeline, 48 kHz.
     Numbers in the script come from bench/*.json (measured, not typed in).
  2. Headed Chromium on a virtual display opens the live demo and clicks
     through it on the timeline; ffmpeg captures the screen in real time.
  3. ffmpeg muxes picture and narration. Narration only: no music, no effects.

Usage: python video/make_video.py <out-dir>
"""
from __future__ import annotations

import asyncio
import json
import os
import re
import struct
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = Path(sys.argv[1])
OUT.mkdir(parents=True, exist_ok=True)
W, H, FPS = 1280, 720, 25
MASCOT_FROM = 10.5  # the real app alone for the first 10 seconds
URL = "jenniferevangelista-de.github.io/fetch-desk"


def sh(*cmd, **kw):
    return subprocess.run(cmd, check=True, capture_output=True, text=True, **kw)


def duration(path: Path) -> float:
    return float(sh("ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)).stdout)


# ---------------------------------------------------------------- 0. measured numbers into the script
rec = json.loads((ROOT / "bench" / "recipe_results.json").read_text(encoding="utf-8"))
agent = json.loads((ROOT / "bench" / "agent_results.json").read_text(encoding="utf-8"))
killr = json.loads((ROOT / "bench" / "kill_results.json").read_text(encoding="utf-8"))
cases = sorted(c["median_ms"] for c in rec["recipe_cases"] if c.get("recipe"))
recipe_ms = cases[len(cases) // 2]
kill_ms = killr["median_ms"]
agent_s = agent["median_ms"] / 1000
agent_tok = int(agent["median_tokens"])
FILL = {
    "recipe_big": f"{recipe_ms:.2f} ms",
    "recipe_words": f"{recipe_ms:.2f} milliseconds",
    "agent_tok_big": f"{agent_tok:,}",
    "agent_big": f"{agent_s:.1f} s",
    "agent_words": f"{agent_tok:,} tokens and {agent_s:.1f} seconds",
    "agent_model": agent["model"],
    "kill_big": f"{kill_ms:.1f} ms",
    "kill_words": f"{kill_ms:.1f} milliseconds",
}
raw_script = (ROOT / "video" / "script.json").read_text(encoding="utf-8")
for k, v in FILL.items():
    raw_script = raw_script.replace("{" + k + "}", v)
SCRIPT = json.loads(raw_script)
(OUT / "script.filled.json").write_text(json.dumps(SCRIPT, indent=1), encoding="utf-8")


# ---------------------------------------------------------------- 1. narration and timeline
async def tts():
    import edge_tts
    for i, sc in enumerate(SCRIPT["scenes"]):
        await edge_tts.Communicate(sc["text"], SCRIPT["voice"], rate=SCRIPT["rate"]).save(str(OUT / f"seg{i}.mp3"))


asyncio.run(tts())
timeline, t = [], 0.0
for i, sc in enumerate(SCRIPT["scenes"]):
    d = duration(OUT / f"seg{i}.mp3")
    length = max(sc["min"], d + 0.9)
    timeline.append({"id": sc["id"], "start": t, "end": t + length, "narr": d, "text": sc["text"], "file": OUT / f"seg{i}.mp3"})
    t += length
TOTAL = t
print(f"timeline {TOTAL:.1f}s", [(s["id"], round(s["start"], 1)) for s in timeline])
assert 120 <= TOTAL <= 178, f"video length out of range (Agentware max 3:00): {TOTAL:.1f}s"

inputs, filters = [], []
for i, s in enumerate(timeline):
    inputs += ["-i", str(s["file"])]
    filters.append(f"[{i}:a]aresample=48000,aformat=channel_layouts=mono,adelay={int((s['start'] + 0.3) * 1000)}[a{i}]")
filters.append("".join(f"[a{i}]" for i in range(len(timeline))) + f"amix=inputs={len(timeline)}:normalize=0,apad,atrim=0:{TOTAL:.2f}[out]")
sh("ffmpeg", "-y", *inputs, "-filter_complex", ";".join(filters), "-map", "[out]", "-ar", "48000", "-ac", "1", str(OUT / "narration.wav"))

# mouth envelope (RMS per video frame) for the mascot
raw = subprocess.run(["ffmpeg", "-v", "error", "-i", str(OUT / "narration.wav"), "-f", "s16le", "-ac", "1", "-ar", "8000", "-"],
                     check=True, capture_output=True).stdout
n = len(raw) // 2
samples = struct.unpack(f"<{n}h", raw[: n * 2])
step = 8000 // FPS
env = [(sum(x * x for x in samples[k:k + step]) / max(1, len(samples[k:k + step]))) ** 0.5 for k in range(0, n, step)]
peak = max(env) or 1
env = [round(min(1.0, e / (peak * 0.6)), 2) for e in env]

caps, sent_at = [], {}
for s in timeline:
    parts = [p.strip() for p in re.split(r"(?<=[.:?!])\s+", s["text"]) if p.strip()]
    total_chars = sum(len(p) for p in parts)
    c = s["start"] + 0.3
    for k, p in enumerate(parts):
        d = s["narr"] * len(p) / total_chars
        caps.append([round(c, 2), round(c + d, 2), p])
        sent_at[(s["id"], k)] = (round(c, 2), round(c + d, 2))
        c += d

cards = []
for sc, s in zip(SCRIPT["scenes"], timeline):
    if sc.get("banner"):
        cards.append({"s": s["start"] + 0.2, "e": s["start"] + 8, "kind": "banner", "text": sc["banner"]})
    for c in sc.get("cards", []):
        a, _ = sent_at[(sc["id"], c["sent"])]
        nxt = sent_at.get((sc["id"], c["sent"] + 1))
        cards.append({"s": a - 0.1, "e": (nxt[0] - 0.1) if nxt else s["end"] - 0.2, "kind": "big", **{k: c[k] for k in ("big", "label", "src")}})
    if sc.get("vs"):
        cards.append({"s": s["start"] + 0.2, "e": s["end"] - 0.2, "kind": "vs", **sc["vs"]})
    for tg in sc.get("tags", []):
        cards.append({"s": s["start"] + tg["at"], "e": s["start"] + tg["at"] + tg.get("dur", 4), "kind": "tag", "text": tg["text"], "n": tg.get("n")})
    if sc.get("cta"):
        cards.append({"s": s["start"] + 2.2, "e": TOTAL + 5, "kind": "cta", "url": URL})

# ---------------------------------------------------------------- 2. the app, served as Pages serves it
procs = [subprocess.Popen([sys.executable, "-m", "http.server", "8811", "--bind", "127.0.0.1", "--directory", str(ROOT)],
                          stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)]
time.sleep(1.0)

OVERLAY = (ROOT / "video" / "overlay.js").read_text(encoding="utf-8")

from playwright.sync_api import sync_playwright  # noqa: E402

with sync_playwright() as pw:
    browser = pw.chromium.launch(headless=False, ignore_default_args=["--enable-automation"],
                                 args=["--window-position=0,0", f"--window-size={W},{H + 200}", "--no-first-run",
                                       "--disable-infobars", "--hide-scrollbars"])
    ctx = browser.new_context(no_viewport=True, color_scheme="light")
    page = ctx.new_page()
    page.goto("about:blank")
    ui = page.evaluate("window.outerHeight - window.innerHeight")
    cdp = ctx.new_cdp_session(page)
    wid = cdp.send("Browser.getWindowForTarget")["windowId"]
    cdp.send("Browser.setWindowBounds", {"windowId": wid, "bounds": {"left": 0, "top": 0, "width": W, "height": H + ui}})
    time.sleep(0.5)
    # the app is laid out for this window: load it before the clock starts
    page.goto("http://127.0.0.1:8811/")
    page.wait_for_selector("#do-teach")
    grab = subprocess.Popen(["ffmpeg", "-y", "-loglevel", "error", "-f", "x11grab", "-draw_mouse", "0", "-framerate", str(FPS),
                             "-video_size", f"{W}x{H}", "-i", os.environ.get("DISPLAY", ":99") + f"+0,{ui}",
                             "-c:v", "libx264", "-preset", "ultrafast", "-crf", "16", str(OUT / "raw.mkv")], stdin=subprocess.PIPE)
    GRAB0 = time.time()
    time.sleep(1.0)
    T0 = time.time()
    page.evaluate(OVERLAY.replace("__CONFIG__", json.dumps({"t0": T0 * 1000, "env": env, "caps": caps, "from": MASCOT_FROM, "fps": FPS, "cards": cards})))
    S = {s["id"]: s for s in timeline}

    def at(sec):
        d = T0 + sec - time.time()
        if d > 0:
            time.sleep(d)

    def click(sel):
        page.click(sel)

    def show(sel, block="start", dy=-140):
        page.evaluate(f"(() => {{ const e = document.querySelector({json.dumps(sel)}); if (e) {{ e.scrollIntoView({{block: '{block}'}}); window.scrollBy(0, {dy}); }} }})()")

    def js(code):
        page.evaluate(f"(async () => {{ {code} }})()")

    def focus(sel, dy=-170):
        page.evaluate(f"(() => {{ const e = document.querySelector({json.dumps(sel)}); if (e) scrollTo({{ top: e.getBoundingClientRect().top + scrollY + {dy} }}); }})()")

    F = "window.fetchDemo"
    # open: Batatinha's usual handled live, above the fold
    at(0.3)
    click("#again")
    # problem: the hero stays, the banner says the problem
    at(S["teach"]["start"])
    js(f"{F}.per.petshop.lesson = 0; {F}.go('teach', {{ scroll: true }});")
    at(S["teach"]["start"] + 1.2)
    click("#do-teach")
    at(S["compile"]["start"])
    click("#do-compile")
    focus("#stage", -130)
    at(S["compile"]["start"] + 6.5)
    page.evaluate("(document.querySelector('#answer-all') || document.querySelector('[data-answer]'))?.click()")
    at(S["backtest"]["start"])
    js(f"{F}.go('backtest', {{ scroll: true }});")
    at(S["backtest"]["start"] + 1.0)
    click("#do-bt")
    focus("#stage", -130)
    at(S["live"]["start"])
    click("#turn-on")
    focus("#stage", -130)
    at(S["live"]["start"] + 0.6)
    js(f"{F}.runQueue();")
    at(S["live"]["start"] + 3.2)
    focus("#f-M1", -330)
    at(S["live"]["start"] + 7.5)
    focus("[data-card]", -260)
    at(S["live"]["start"] + 10.5)
    page.click('[data-act="approve"]')
    at(S["held"]["start"])
    focus("#f-M8", -160)
    at(S["agent"]["start"])
    focus("#f-M7", -160)
    at(S["agent"]["start"] + 4.5)
    focus("#f-M7 .agentbox", -150)
    at(S["agent"]["start"] + 8.5)
    focus("#f-M7 .options", -190)
    at(S["agent"]["start"] + 11)
    page.click('[data-choose="M7:A"]')
    focus("#f-M7 .okmsg", -190)
    # judge: same app, other tab
    at(S["judge"]["start"] + 0.5)
    js(f"await {F}.setScen('judge'); {F}.go('live'); scrollTo({{ top: 0 }});")
    at(S["judge"]["start"] + 4.5)
    js(f"{F}.runQueue();")
    focus("#stage", -130)
    at(S["judge"]["start"] + 9)
    focus("#f-S2", -160)
    at(S["judge"]["start"] + 14)
    focus(".judgefoot", -420)
    # stop: slow tools, stop mid-call
    at(S["stop"]["start"])
    js(f"await {F}.setScen('petshop'); {F}.go('live'); {F}.state.slow = true; scrollTo({{ top: 0 }});")
    at(S["stop"]["start"] + 0.8)
    js(f"{F}.runQueue();")
    at(S["stop"]["start"] + 3.2)
    click("#stop")
    at(S["stop"]["start"] + 3.8)
    focus("#feed", -330)
    # audit
    at(S["audit"]["start"])
    click("#resume")
    js(f"{F}.state.slow = false; {F}.go('safety', {{ scroll: true }});")
    at(S["audit"]["start"] + 1.0)
    click("#do-verify")
    at(S["audit"]["start"] + 3.6)
    click("#do-tamper")
    # numbers: cards over the hero; close: Batatinha's usual again, then the closing card
    at(S["numbers"]["start"])
    page.evaluate("scrollTo({ top: 0 })")
    at(S["close"]["start"])
    click("#again")
    at(TOTAL + 0.6)
    grab.communicate(b"q", timeout=30)
    ctx.close()
    browser.close()

for p in procs:
    p.terminate()
lead = T0 - GRAB0

# ---------------------------------------------------------------- 3. mux
final = OUT / "fetch-demo.mp4"
sh("ffmpeg", "-y", "-ss", f"{lead:.3f}", "-i", str(OUT / "raw.mkv"), "-i", str(OUT / "narration.wav"),
   "-map", "0:v", "-map", "1:a", "-t", f"{TOTAL:.2f}", "-r", str(FPS), "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "20",
   "-preset", "medium", "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-movflags", "+faststart", str(final))
marks = [1, 5, 9, 12] + [round(s["start"] + 4, 1) for s in timeline] + [round(c["s"] + 1.2, 1) for c in cards if c["kind"] == "big"]
for sec in sorted(set(marks)):
    if sec < TOTAL:
        sh("ffmpeg", "-y", "-ss", str(sec), "-i", str(final), "-frames:v", "1", str(OUT / f"frame_{sec:05.1f}.png"))
(OUT / "timeline.json").write_text(json.dumps({"total": TOTAL, "scenes": [{k: v for k, v in s.items() if k != "file"} for s in timeline],
                                               "captions": caps}, indent=1, default=str), encoding="utf-8")
print("video:", final, f"{duration(final):.1f}s")
