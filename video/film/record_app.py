"""The real web app, recorded on the film's timeline (the APP scenes in script.py), with nobody at the keyboard.

Headed Chromium under xvfb, the screen grabbed with ffmpeg (as video/make_video.py does for the app video). The demo is
driven through window.fetchDemo, each action on the narrator's word, so what Fetchy says is what the app does. Then the
frames the film needs (24 fps), and a check that the numbers Fetchy says are the ones on the app's result panels.

  xvfb-run -a -s "-screen 0 1280x1100x24" python video/film/record_app.py <work-dir>
      -> <work-dir>/rec/app/00000.jpg ..., <work-dir>/rec/app.json
  python video/film/record_app.py <work-dir> --dry    -> headless, nothing grabbed: runs the actions, prints the numbers
  python video/film/record_app.py <work-dir> --assets -> only the two pictures below
Also draws two pictures for the film with the same browser: rec/hand.png, the hand that points at the judge (Noto Emoji
"index pointing at the viewer", Apache 2.0, as in the app video), and rec/arch.png, docs/architecture.svg.
Needs <work-dir>/timeline.json from script.py.
"""
from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
WORK = Path(sys.argv[1]) if len(sys.argv) > 1 and not sys.argv[1].startswith("--") else HERE / "work"
DRY = "--dry" in sys.argv or "--assets" in sys.argv
FONTS = Path(os.environ.get("FILM_FONTS", "/tmp/filmfonts"))
FPS = 24
VW, VH = 1280, 800
PORT = 8812
AGENT_TOK = 13573           # median tokens of the six recorded Claude runs (bench/agent.json), as the app uses

TL = json.loads((WORK / "timeline.json").read_text(encoding="utf-8"))
SC = {s["id"]: s for s in TL["scenes"]}
APP = TL["app"]
B0 = SC[APP[0]]["start"] - 0.8               # the recording starts a little before the first app scene (the tape slides in)
B1 = SC[APP[-1]]["end"] + 0.3


def kw(sid, word, off=0.0):
    s = SC[sid]; i = s["line"].find(word)
    assert i >= 0, f"'{word}' is not in the {sid} line"
    return s["start"] + s["voice_dur"] * i / len(s["line"]) + off


F = "window.fetchDemo"
U = "window.__until"
PRESS = f"await {F}.press()"


def focus_when(sel):
    """A feed card appears only when the queue reaches it: try again for a few seconds."""
    return f"(function f(n) {{ if (!{F}.focusEl('{sel}') && n > 0) setTimeout(() => f(n - 1), 120); }})(70)"


def keep(k):
    return f"window.__stats = window.__stats || {{}}; window.__stats.{k} = {F}.stats('{k}')"


# The judge's lesson while Fetchy talks. Its nine clicks are shown at the pace of a reduced-motion screen (no pause between
# clicks; see judge_teach), then the bottom button for every next step (recipe, answers, backtest, turn on, live) until the
# inbox runs, at the normal pace.
JUDGE_TEACH = (f"await {U}(() => {F}.state.scen === 'judge' && {F}.state.stage === 'teach' && !document.querySelector('#primary').disabled); "
               f"await {F}.press(); await {U}(() => {F}.state.recording == null)")
JUDGE_RUN = (f"for (let i = 0; i < 9 && !{F}.state.running && !{F}.per.judge.ran; i++) {{ "
             f"await {U}(() => !document.querySelector('#primary').disabled, 4000); document.querySelector('#primary').click(); "
             f"await new Promise((r) => setTimeout(r, 420)); }}")
RESULT = (lambda k: f"await {U}(() => !{F}.state.running && {F}.per.{k}.ran, 15000); {F}.go('safety'); {F}.verifyNow(); "
                    f"{F}.go('result', {{ scroll: true }}); await new Promise((r) => setTimeout(r, 400)); {keep(k)}")

# (time on the film's timeline, js, wait for it to finish before the next one)
ACTS = [
    # example 1, the pet shop: the page opens on its first screen; "You teach Fetch once": the lesson, click by click
    (kw("owner", "You teach", -0.7), f"{F}.scrollToFlow()", False),
    (kw("owner", "You teach", -0.5), PRESS, True),
    # the recipe, the question it asks, then the backtest on thirty past cases
    (SC["ask"]["start"] - 0.4, f"await {U}(() => {F}.state.recording == null); {PRESS}", True),
    (kw("ask", "It asks", -0.3), PRESS, True),
    (kw("ask", "Before going", -0.6), PRESS, True),
    (kw("ask", "replays", -0.2), PRESS, True),
    (kw("ask", "Five match", -0.1), f"{F}.focusEl('.bt-table')", False),               # all six months, the different one included
    # live: turned on, the inbox runs on its own (Ana's basket among them); the $59 replacement waits, and is approved in view
    (SC["live"]["start"] - 0.4, PRESS, True),
    (SC["live"]["start"] + 0.5, f"{F}.go('live', {{ scroll: true }}); {F}.runQueue()", False),
    (kw("live", "fifty-nine", -0.2), focus_when("#f-M4"), False),
    (kw("live", "one click", -0.1), f"await {U}(() => ({F}.per.petshop.feed || []).some((x) => x.id === 'M4' && x.status === 'awaiting_approval'), 8000); "
                                    f"{F}.focusEl('#f-M4'); await new Promise((r) => setTimeout(r, 450)); await {F}.act('M4', 'approve')", False),
    # something new: the message that orders the AI around is held; the new customer gets the agent, and you pick
    (SC["new"]["start"], focus_when("#f-M8"), False),
    (kw("new", "A customer", -0.2), focus_when("#f-M7 .agentbox"), False),
    (kw("new", "You pick", -0.4), f"await {U}(() => ({F}.per.petshop.feed || []).some((x) => x.id === 'M7' && x.agent && x.agent.pending), 8000); "
                                  f"await {F}.choose('M7', 'A')", False),
    # the result panel (audit checked first, as a person would)
    (SC["result"]["start"] - 0.3, RESULT("petshop"), False),
    (kw("result", "Ninety", -0.4), f"{F}.focusEl('.cmps')", False),
    # example 2, the hackathon judge: the same steps for a totally different job
    (SC["judge"]["start"] - 0.2, PRESS, True),
    (kw("judge", "show it", -0.2), "judge_teach", True),
    (kw("judge", "Then it", -1.5), JUDGE_RUN, False),
    (kw("judge", "even one", -0.2), focus_when("#f-S2"), False),
    (SC["judge_res"]["start"] - 0.2, RESULT("judge"), False),
]


def pictures(browser):
    """rec/hand.png (transparent, cropped) and rec/arch.png (the architecture diagram, white, 2x)."""
    (WORK / "rec").mkdir(parents=True, exist_ok=True)
    art = browser.new_page(viewport={"width": 2100, "height": 1500})
    svg = FONTS / "hand.svg"
    if svg.exists():          # the vector hand stays sharp at any size
        src = re.sub(r"<\?xml[^>]*\?>", "", svg.read_text(encoding="utf-8")).replace("<svg ", "<svg id='fetch-hand' width='900' height='900' ", 1)
    else:                     # fallback: the emoji font
        src = ("<span id='fetch-hand' style=\"display:inline-block;font-size:420px;line-height:1.2;"
               "font-family:'Noto Color Emoji','Segoe UI Emoji','Apple Color Emoji',sans-serif\">\U0001FAF5</span>")
    art.set_content(f"<body style='margin:0;background:transparent'>{src}</body>")
    art.locator("#fetch-hand").screenshot(path=str(WORK / "rec" / "hand.png"), omit_background=True)
    arch = (ROOT / "docs" / "architecture.svg").read_text(encoding="utf-8").replace("<svg ", "<svg id='fetch-arch' width='2000' height='1408' ", 1)
    art.set_content(f"<body style='margin:0;background:#fff'>{arch}</body>")
    art.locator("#fetch-arch").screenshot(path=str(WORK / "rec" / "arch.png"))
    art.close()
    print("pictures: hand from", "Noto Emoji SVG" if svg.exists() else "the emoji font", "| architecture.svg")


def main():
    if "--assets" in sys.argv:
        with sync_playwright() as pw:
            b = pw.chromium.launch(**({"channel": "msedge"} if os.name == "nt" else {}))
            pictures(b); b.close()
        return
    if not DRY:
        assert shutil.which("ffmpeg"), "ffmpeg is needed"
    out = WORK / "rec" / "app"
    if out.exists(): shutil.rmtree(out)
    out.mkdir(parents=True, exist_ok=True)
    console = []
    srv = subprocess.Popen([sys.executable, "-m", "http.server", str(PORT), "--bind", "127.0.0.1", "--directory", str(ROOT)],
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(1.0)
    try:
        with sync_playwright() as pw:
            kw_launch = {"channel": "msedge"} if DRY and os.name == "nt" else {}
            browser = pw.chromium.launch(headless=DRY, ignore_default_args=["--enable-automation"], **kw_launch,
                                         args=["--window-position=0,0", f"--window-size={VW},{VH + 200}", "--no-first-run",
                                               "--disable-infobars", "--hide-scrollbars"])
            pictures(browser)
            ctx = browser.new_context(no_viewport=not DRY, viewport={"width": VW, "height": VH} if DRY else None,
                                      color_scheme="light", locale="en-US")
            page = ctx.new_page()
            page.on("console", lambda m: console.append(f"{m.type}: {m.text}") if m.type in ("error", "warning") else None)
            page.on("pageerror", lambda e: console.append(f"pageerror: {e}"))
            ui = 0
            if not DRY:
                page.goto("about:blank")
                ui = page.evaluate("window.outerHeight - window.innerHeight")
                cdp = ctx.new_cdp_session(page)
                wid = cdp.send("Browser.getWindowForTarget")["windowId"]
                cdp.send("Browser.setWindowBounds", {"windowId": wid, "bounds": {"left": 0, "top": 0, "width": VW, "height": VH + ui}})
                time.sleep(0.5)
            # the app's own voice stays off (the film has its own), and a helper to wait for a condition
            page.add_init_script("try { localStorage.setItem('fetch-voice', 'off'); } catch (e) {}"
                                 "window.__until = async (fn, max = 20000) => { const t0 = Date.now();"
                                 " while (!fn() && Date.now() - t0 < max) await new Promise((r) => setTimeout(r, 80)); };")
            page.goto(f"http://127.0.0.1:{PORT}/web/?lang=en" if (ROOT / "web" / "index.html").exists() else f"http://127.0.0.1:{PORT}/?lang=en")
            page.wait_for_selector("#primary")
            # Fetchy talks from the film, so the app's own Fetchy panel is hidden and the app is wider (as in the app video)
            page.add_style_tag(content=".guide { display: none !important; } .room { grid-template-columns: minmax(0, 1fr) !important; }")
            page.wait_for_timeout(2500)
            print("viewport", page.evaluate("[innerWidth, innerHeight]"))
            grab = None
            if not DRY:
                grab = subprocess.Popen(["ffmpeg", "-y", "-loglevel", "error", "-f", "x11grab", "-draw_mouse", "0", "-framerate", str(FPS),
                                         "-video_size", f"{VW}x{VH}", "-i", os.environ.get("DISPLAY", ":99") + f"+0,{ui}",
                                         "-c:v", "libx264", "-preset", "ultrafast", "-crf", "14", str(WORK / "rec" / "app.mkv")],
                                        stdin=subprocess.PIPE)
            g0 = time.time()
            time.sleep(1.0)
            t0 = time.time()                                    # = B0 on the film's timeline
            # where the app is, every quarter second (stage, example, queue): printed in the log, to check the timing
            page.evaluate(f"""B0 => {{ const p0 = performance.now(); window.__log = [];
              setInterval(() => {{ const D = {F}; window.__log.push([+(B0 + (performance.now() - p0) / 1000).toFixed(2), D.state.scen,
                D.state.stage, !!D.state.running, !!D.per.petshop.ran, !!D.per.judge.ran]); }}, 250); }}""", B0)

            def at(sec):
                d = t0 + sec - B0 - time.time()
                if d > 0: time.sleep(d)

            late, clicks = [], []
            for when, js, wait in sorted(ACTS, key=lambda a: a[0]):
                at(when)
                lag = time.time() - t0 + B0 - when
                if lag > 0.6: late.append(f"{when:7.2f} +{lag:.1f}s {js[:60]}")
                if "press()" in js: clicks.append(round(when + max(0.0, lag) + 0.9, 2))     # press() shows the button, then clicks
                if js == "judge_teach":                          # the app's own reduced-motion pace, for these clicks only
                    page.emulate_media(reduced_motion="reduce")
                    page.evaluate("code => (0, eval)('(async () => {' + code + '\\n})()')", JUDGE_TEACH)
                    page.wait_for_timeout(700)
                    page.emulate_media(reduced_motion="no-preference")
                elif wait:
                    try:
                        page.evaluate("code => (0, eval)('(async () => {' + code + '\\n})()')", js)
                    except Exception as e:  # noqa: BLE001
                        console.append(f"act failed: {js[:60]}: {e}")
                else:
                    page.evaluate("code => { (0, eval)('(async () => {' + code + '\\n})()').catch((e) => console.error('act failed', String(e))); }", js)
            at(B1 + 0.5)
            if grab: grab.communicate(b"q", timeout=60)
            got = page.evaluate("window.__stats || {}")
            log, prev, changes = page.evaluate("window.__log"), None, []
            for row in log:
                if row[1:] != prev: print("  app", *row); changes.append(row); prev = row[1:]
            ctx.close(); browser.close()
    finally:
        srv.terminate()
    lead = t0 - g0
    print("late actions:", late or "none")
    print("result panels:", json.dumps(got))
    # Fetchy says these numbers: they must be what the result panels showed
    pet, judge = TL["pet"], TL["judge"]
    p, j = got.get("petshop", {}), got.get("judge", {})
    less = int((1 - p.get("tokens", 0) / max(1, p.get("cases", 1) * AGENT_TOK)) * 100 + 0.5) if p else None
    have = {"pet": {"cases": p.get("cases"), "alone": p.get("alone"), "asked": p.get("asked"), "agent": p.get("agent"), "less": less,
                    "min": p.get("handMin")},
            "judge": {"cases": j.get("cases"), "min": j.get("handMin")}}
    bad = [f"MISMATCH {k}: narration {want}, page {have[k]}" for k, want in (("pet", pet), ("judge", judge)) if have[k] != want]
    console += bad
    (WORK / "rec" / "app_console.txt").write_text("\n".join(console + late), encoding="utf-8")
    print("console problems:", len(console))
    meta = {"start": round(B0, 3), "fps": FPS, "frames": 0, "lead": round(lead, 3), "size": [VW, VH], "stats": got, "late": late,
            "log": changes, "clicks": clicks}
    if not DRY:
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", f"{lead:.3f}", "-i", str(WORK / "rec" / "app.mkv"), "-vf", f"fps={FPS}",
                        "-q:v", "3", "-start_number", "0", str(out / "%05d.jpg")], check=True)
        meta["frames"] = len(list(out.glob("*.jpg")))
        (WORK / "rec" / "app.mkv").unlink()
        print("app frames:", meta["frames"], "from", round(B0, 2), "s, lead", round(lead, 3))
    (WORK / "rec" / "app.json").write_text(json.dumps(meta, indent=1), encoding="utf-8")     # a dry run writes 0 frames: no film
    assert not bad, "Fetchy's numbers differ from the result panels: " + "; ".join(bad)


if __name__ == "__main__":
    main()
