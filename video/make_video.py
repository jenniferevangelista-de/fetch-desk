"""Make the Fetch demo video. Runs in GitHub Actions (.github/workflows/video.yml), never on a laptop.

Same pattern as the Night Guard tour: the real app, recorded in a real browser, sits in a frame; the
chapter title, a measured number and Fetchy the pup sit beside it; subtitles sit under it.
Funkorama plays under the voices and ducks while they talk. Effects are tonal only (no hiss). 48 kHz.

  1. Two voices (edge-tts): Jennifer opens and closes (Ava), Fetchy the pup shows the demo (Andrew).
     Every number comes from bench/*.json, the test run and the Trap Pack results, never typed in.
  2. The pup, the ball, the pointing hand and the architecture diagram, drawn by the browser.
  3. Headed Chromium on a virtual display plays the demo on the timeline; ffmpeg records the screen.
     The app runs both examples to the end, six steps each: teach, recipe, backtest, live, safety and
     the result panel, then the big picture. The app's own Fetchy panel is hidden while recording,
     because in the video Fetchy talks from the right column. The numbers he says about the results
     are checked against the real page after the run: the build fails if they differ.
  4. Each final frame: the recording in its frame, plus title, number, pup and subtitles (Pillow).
     It opens on a title card (nothing starts cut), shows the judging criteria as five buttons,
     and ends on a closing card.
  5. Mix: voices, ducked music, tonal effects; loudness normalised.

Usage: python video/make_video.py <out-dir>
"""
from __future__ import annotations

import asyncio
import io
import json
import math
import os
import re
import statistics
import subprocess
import sys
import time
import wave
from functools import lru_cache
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
OUT = Path(sys.argv[1])
OUT.mkdir(parents=True, exist_ok=True)
FONTS = Path(os.environ.get("FETCH_FONTS", "/tmp/fonts"))
W, H, FPS, SR = 1920, 1080, 25, 48000
VW, VH = 1280, 800                         # the browser viewport we record
FX, FY, FW, FH = 36, 32, 1376, 860         # where the recording sits in the frame
CX = (FX + FW + W) // 2                    # centre of the right column
URL = "jenniferevangelista-de.github.io/fetch-desk"
INK, INK2, LIME, WHITE, SOFT = (28, 39, 51), (40, 54, 69), (205, 235, 59), (255, 255, 255), (168, 184, 199)
CREDIT_MUSIC = "Music: “Funkorama” by Kevin MacLeod (incompetech.com), licensed CC BY 4.0"
LANG = os.environ.get("FETCH_LANG", "en")          # en (the submitted video) or pt (a version to watch)
PT = LANG == "pt"


def num(x, d=0):
    """1,234.5 in English, 1.234,5 in Portuguese."""
    s = f"{x:,.{d}f}"
    return s.replace(",", "\x00").replace(".", ",").replace("\x00", ".") if PT else s


def sh(*cmd, **kw):
    return subprocess.run(cmd, check=True, capture_output=True, **kw)


def duration(path: Path) -> float:
    return float(sh("ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)).stdout)


def load(path: Path) -> np.ndarray:
    raw = sh("ffmpeg", "-v", "error", "-i", str(path), "-f", "f32le", "-ac", "1", "-ar", str(SR), "-").stdout
    return np.frombuffer(raw, dtype=np.float32).astype(np.float64)


# ------------------------------------------------------------------ 0. measured numbers into the script
rec = json.loads((ROOT / "bench" / "recipe_results.json").read_text(encoding="utf-8"))
agent = json.loads((ROOT / "bench" / "agent_results.json").read_text(encoding="utf-8"))
killr = json.loads((ROOT / "bench" / "kill_results.json").read_text(encoding="utf-8"))
cases = sorted(c["median_ms"] for c in rec["recipe_cases"] if "median_ms" in c)
recipe_ms = cases[len(cases) // 2]
bt_same = sum(b["same"] for b in rec["backtest"])
bt_all = sum(b["compared"] for b in rec["backtest"])
# tests that pass on this commit (the workflow runs them first) and the Trap Pack result
_tests = Path(os.environ.get("FETCH_TESTS", "/tmp/tests.tap"))
TESTS = int(m.group(1)) if _tests.exists() and (m := re.search(r"^# pass (\d+)", _tests.read_text(encoding="utf-8"), re.M)) else None
_tp = re.search(r"Result: (\d+)/(\d+) files handled safely", (ROOT / "tests" / "trap-pack" / "RESULTS.md").read_text(encoding="utf-8"))
TRAP = f"{_tp.group(1)}/{_tp.group(2)}" if _tp else None
FILL = {
    "recipe_big": f"{num(recipe_ms, 2)} ms",
    "agent_tok_big": num(int(agent['median_tokens'])),
    "agent_tok_words": num(int(agent['median_tokens'])),
    "agent_s_words": num(agent['median_ms'] / 1000, 1),
    "kill_big": f"{num(killr['median_ms'], 1)} ms",
    "kill_words": f"{num(killr['median_ms'], 1)} " + ("milissegundos" if PT else "milliseconds"),
    "bt_big": f"{bt_same}/{bt_all}",
    "bt_words": f"{bt_same} " + ("de" if PT else "of") + f" {bt_all}",
    "tests_big": f"{TESTS} " + ("testes" if PT else "tests"),
    "tests_words": f"{TESTS}",
}
judge_ms = statistics.median(c["median_ms"] for c in rec["recipe_cases"] if c.get("recipe") == "pre-check")
FILL.update({
    "recipe_words": f"{num(recipe_ms, 2)} " + ("milissegundo" if PT else "milliseconds"),
    "judge_big": f"{num(judge_ms, 1)} ms",
    "judge_words": f"{num(judge_ms, 1)} " + ("milissegundo" if PT else "milliseconds"),
})
# What the app's result panels show after the run in this video (the same sample inbox every time).
# Fetchy says these numbers; after recording, they are compared with fetchDemo.stats() on the real page.
EXPECT = {"petshop": {"cases": 8, "alone": 4, "asked": 3, "agent": 1, "tokens": 7392, "handMin": 30},
          "judge": {"cases": 5, "alone": 2, "asked": 2, "agent": 1, "tokens": 3245, "handMin": 60}}
AGENT_TOK = int(agent["median_tokens"])


def fewer(cases: int, tokens: int) -> int:
    """Percent fewer tokens than an AI agent on every case, rounded like the app (Math.round)."""
    return int(math.floor((1 - tokens / (cases * AGENT_TOK)) * 100 + 0.5))


_p, _j = EXPECT["petshop"], EXPECT["judge"]
_all_cases, _all_tok = _p["cases"] + _j["cases"], _p["tokens"] + _j["tokens"]
FILL.update({
    "pet_cases": str(_p["cases"]), "pet_alone": str(_p["alone"]), "pet_asked": str(_p["asked"]), "pet_agent": str(_p["agent"]),
    "pet_less": str(fewer(_p["cases"], _p["tokens"])), "pet_min": str(_p["handMin"]),
    "judge_cases": str(_j["cases"]), "judge_min": str(_j["handMin"]),
    "all_cases": str(_all_cases), "all_less": str(fewer(_all_cases, _all_tok)),
})
assert _j["handMin"] == 60, "the judge's line says 'about an hour back'"
assert TESTS, "run the tests first (the video only says what passes): FETCH_TESTS must point at their TAP output"
raw_script = (ROOT / "video" / ("script.pt.json" if PT else "script.json")).read_text(encoding="utf-8")
for k, v in FILL.items():
    raw_script = raw_script.replace("{" + k + "}", v)
SCRIPT = json.loads(raw_script)
(OUT / "script.filled.json").write_text(json.dumps(SCRIPT, indent=1, ensure_ascii=False), encoding="utf-8")
SCENES = SCRIPT["scenes"]
UI, CUES = SCRIPT.get("ui", {}), SCRIPT.get("cues", {})


def tr(key, default):
    """On-screen text in the video's language (English is the default)."""
    return UI.get(key, default)


def cue(prefix):
    """The same moment in the other language: the start of the matching sentence."""
    return CUES.get(prefix, prefix)


# ------------------------------------------------------------------ 1. narration, sentence timings, timeline
VOICES = SCRIPT["voices"]


async def speak(i: int, sc: dict) -> list:
    import edge_tts
    v = VOICES[sc["who"]]
    try:
        comm = edge_tts.Communicate(sc["text"], v["voice"], rate=v["rate"], pitch=v.get("pitch", "+0Hz"), boundary="SentenceBoundary")
    except TypeError:
        comm = edge_tts.Communicate(sc["text"], v["voice"], rate=v["rate"], pitch=v.get("pitch", "+0Hz"))
    audio, marks = bytearray(), []
    async for ch in comm.stream():
        if ch["type"] == "audio":
            audio += ch["data"]
        elif ch["type"] == "SentenceBoundary":
            marks.append((ch["offset"] / 1e7, (ch["offset"] + ch["duration"]) / 1e7, ch["text"].strip()))
    (OUT / f"seg{i}.mp3").write_bytes(bytes(audio))
    return marks


async def tts():
    out = []
    for i, sc in enumerate(SCENES):
        for attempt in range(4):                       # the voice service sometimes drops a request: try again
            try:
                out.append(await speak(i, sc))
                break
            except Exception as e:
                print(f"voice for {sc['id']} failed ({type(e).__name__}), try {attempt + 2}")
                await asyncio.sleep(2 + 3 * attempt)
        else:
            raise SystemExit(f"no voice for scene {sc['id']}")
    return out


MARKS = asyncio.run(tts())


def sentences(text: str, marks: list, d: float) -> list:
    """(start, end, text) per sentence, in seconds from the start of the clip."""
    if marks:
        return marks
    parts = [p.strip() for p in re.split(r"(?<=[.?!])\s+", text) if p.strip()]
    total, c, out = sum(len(p) for p in parts), 0.0, []
    for p in parts:
        k = d * len(p) / total
        out.append((c, c + k, p))
        c += k
    return out


GAP, LEAD = 0.55, 0.25
timeline, t = [], 0.0
for i, sc in enumerate(SCENES):
    d = duration(OUT / f"seg{i}.mp3")
    lead = 0.9 if i == 0 else LEAD
    length = max(sc.get("min", 0), lead + d + GAP) + sc.get("hold", 0)
    if i == len(SCENES) - 1:
        length = lead + d + 2.4                       # the closing card holds after the last word
    sents = [(t + lead + a, t + lead + b, s) for a, b, s in sentences(sc["text"], MARKS[i], d)]
    timeline.append({"id": sc["id"], "i": i, "who": sc["who"], "start": t, "end": t + length, "voice_at": t + lead, "narr": d,
                     "sents": sents, "title": sc.get("title"), "stat": sc.get("stat"), "file": OUT / f"seg{i}.mp3"})
    t += length
TOTAL = round(t, 2)
S = {s["id"]: s for s in timeline}
print(f"timeline {TOTAL:.1f}s", [(s["id"], round(s["start"], 1)) for s in timeline])
assert 120 <= TOTAL <= float(os.environ.get("FETCH_MAXLEN", "178")), f"video length out of range (Agentware max 3:00): {TOTAL:.1f}s"


def sent_start(scene: str, k: int) -> float:
    return S[scene]["sents"][k][0]


INTRO_END = S["hello"]["start"]
ENDCARD = S["outro"]["voice_at"]
CLOSING = next(a for a, _, s in S["outro"]["sents"] if s.startswith(cue("Less repeating")))
# "Yes, you, judge!": a hand points at the viewer
HAND = next(((a, b) for a, b, s in S["judge"]["sents"] if s.startswith(cue("Yes, you"))), None)
# "And you, judge?": it points again, then the time a judge gets back
HAND2 = next(((a, b) for a, b, s in S["judge_res"]["sents"] if s.startswith(cue("And you, judge"))), None) if "judge_res" in S else None
HANDS = [h for h in (HAND, HAND2) if h]
# the intro: the ball is thrown and Fetchy catches it, on "Meet Fetch."
CATCH = S["intro"]["sents"][3][0] + 0.55
# the five judging criteria light up, each when Fetchy names it
CRITERIA = [tuple(c) for c in tr("criteria", [("Autonomy", "30%"), ("Usefulness", "25%"), ("Reliability", "20%"), ("Engineering", "15%"), ("Demo", "10%")])]
_cs = S["criteria"]
CRIT_T = []
for k, (label, _) in enumerate(CRITERIA):
    hit = next((a for a, _, s in _cs["sents"] if s.startswith(label)), None)
    CRIT_T.append(hit if hit is not None else _cs["voice_at"] + _cs["narr"] * (k + 1) / (len(CRITERIA) + 1))
CRIT_END = S["outro"]["start"]
FIRST_PUP = next(s["id"] for s in timeline if s["who"] == "pup")      # where Fetchy jumps in and says his name


def at_sent(scene: str, prefix: str, off: float = 0.0) -> float:
    """When Fetchy starts the sentence that begins with `prefix` (seconds from the start of the video)."""
    sc = S[scene]
    hit = next((a for a, _, s in sc["sents"] if s.startswith(cue(prefix))), None)
    return (hit if hit is not None else sc["voice_at"]) + off


# who does what, step by step: the owner teaches once, then Fetch learns, tests and works alone
STEP_IDS = ["teach", "recipe", "backtest", "live"]
TRACK_SHOP = tr("track_shop", ["You teach it once", "Fetch learned it", "Fetch tested it", "Fetch works alone"])
TRACK_JUDGE = tr("track_judge", ["You show your checks once", "Fetch learned them", "It checks each repo alone"])
JUDGE_T = [at_sent("judge", "Show it"), at_sent("judge", "Then it"), at_sent("judge", "Then it", 1.3)]

# under the hood: one card per part of the engine, each pops when Fetchy names it
_tk = S["tech"]
TECH = [  # (word Fetchy says, card title, what it does, proof)
    ("recorder", "Recorder", "saves each click as a typed action", "not pixels"),
    ("compiler", "Compiler", "turns the clicks into a recipe, code only", "0 tokens"),
    ("backtest", "Backtest", "replays past cases before going live", f"{bt_same}/{bt_all} matched"),
    ("router", "Router", "recipe or agent: code decides", "no model"),
    ("intake guard", "Intake guard", "holds any case that gives orders to an AI", f"Trap Pack {TRAP}" if TRAP else "hidden text too"),
    ("agent", "Agent", "only new cases, behind guards in code", "no money tools"),
    ("MCP", "MCP server", "every recipe is also a tool", "mcp/server.mjs"),
    ("tests run", "Tests + CI", "run on every push", f"{TESTS} green"),
    (None, "Kill switch", "stops recipes and agent mid-call", f"{killr['median_ms']:.1f} ms"),
    (None, "Audit trail", "every step, replay and verify", "hash-chained"),
]
if "tech" in UI:                                        # the same ten parts, in the video's language
    _fill = {"bt": f"{bt_same}/{bt_all}", "trap": TRAP or "", "tests": TESTS, "kill": f"{num(killr['median_ms'], 1)} ms"}
    TECH = [(w, a, b, c.format(**_fill)) for w, a, b, c in UI["tech"]]
TECH_T = []
for word, *_ in TECH:
    when = None
    if word:
        for a, b, s in _tk["sents"]:
            i = s.find(word)
            if i >= 0:
                when = a + (b - a) * i / max(1, len(s))
                break
    TECH_T.append(when)
_last = max(x for x in TECH_T if x is not None)
TECH_T = [x if x is not None else _last + 0.35 * (k - len(TECH) + 3) for k, x in enumerate(TECH_T)]
TECH_END = S["criteria"]["start"] + 0.4

# subtitles: one sentence at a time; a long one is split at a comma, a colon or a semicolon near its middle
CAPS = []
for s in timeline:
    for a, b, txt in s["sents"]:
        if len(txt) > 84:
            cuts = [m.end() for m in re.finditer(r"[,;:] ", txt)]
            if cuts:
                cut = min(cuts, key=lambda c: abs(c - len(txt) / 2))
                mid = a + (b - a) * cut / len(txt)
                CAPS += [(a, mid, txt[:cut].strip()), (mid, b, txt[cut:].strip())]
                continue
        CAPS.append((a, b, txt))
for k in range(len(CAPS) - 1):                       # no flicker between subtitles of the same scene
    if CAPS[k + 1][0] - CAPS[k][1] < 0.6:
        CAPS[k] = (CAPS[k][0], CAPS[k + 1][0], CAPS[k][2])

# the transcript that goes in docs/VIDEO_TRANSCRIPT.md
_tr = [tr("transcript_h", "# Demo video transcript"), "", tr("transcript_p", None) or (
       "Two text-to-speech voices: Jennifer Evangelista (Ava) opens and closes; Fetchy the pup (Andrew) shows the demo. "
       "The picture is the real web demo, driven by a script in GitHub Actions (`.github/workflows/video.yml`), with nobody at "
       "the keyboard. Numbers are filled in from `bench/*.json`, the test run and `tests/trap-pack/RESULTS.md`."), ""]
for s in timeline:
    _tr += [f"**{int(s['start'] // 60)}:{int(s['start'] % 60):02d}** {VOICES[s['who']]['name']}: {SCENES[s['i']]['text']}", ""]
_tr += [tr("transcript_crit", "On screen with the criteria, as five buttons: {list}, each with its proof.").format(
    list=", ".join(f"{a} {b}" for a, b in CRITERIA)), ""]
(OUT / "VIDEO_TRANSCRIPT.md").write_text(chr(10).join(_tr), encoding="utf-8")

# ------------------------------------------------------------------ 2. what happens on screen, and when
F = "window.fetchDemo"
PRESS = f"await {F}.press()"
# each action: seconds after the scene starts, or ("start of a sentence", seconds after it) so the screen follows the voice
# Helpers the page gets before the app loads (see the recording below): wait for a condition, and keep a copy of
# each example's numbers when its result panel shows, to compare with what Fetchy says.
U = "window.__until"


def focus_when(sel: str) -> str:
    """A feed card appears only when the queue reaches it: try again for a few seconds."""
    return f"(function f(n) {{ if (!{F}.focusEl('{sel}') && n > 0) setTimeout(() => f(n - 1), 120); }})(60)"


def keep(k: str) -> str:
    return f"window.__stats = window.__stats || {{}}; window.__stats.{k} = {F}.stats('{k}')"


# The judge's whole lesson in one go, while Fetchy talks: teach (each click shows up), then the bottom button
# for every next step (recipe, answers, backtest, turn on, live) until the inbox runs.
JUDGE_RUN = (f"await {U}(() => {F}.state.scen === 'judge' && {F}.state.stage === 'teach' && !document.querySelector('#primary').disabled); "
             f"await {F}.press(); "
             f"for (let i = 0; i < 9 && !{F}.state.running && !{F}.per.judge.ran; i++) {{ "
             f"await {U}(() => !document.querySelector('#primary').disabled, 4000); document.querySelector('#primary').click(); "
             f"await new Promise((r) => setTimeout(r, 560)); }}")
ACTS = {
    # hello and shop: the page opens on its first screen, "Fetch is your autonomous agent for any task you repeat"
    "teach": [(0.4, f"{F}.scrollToFlow()"), (("Step one", 0.0), PRESS)],
    "recipe": [(0.2, f"await {U}(() => {F}.state.recording == null); {PRESS}"), (("Unsure", 0.2), PRESS)],
    "backtest": [(0.2, PRESS), (1.9, PRESS), (("The sixth", 0.0), f"{F}.focusEl('.bt-table tr.different') || {F}.focusEl('.bt-table')")],
    "live": [(0.2, PRESS), (1.7, f"{F}.go('live', {{ scroll: true }}); {F}.runQueue()"), (("Ana's basket", 0.0), focus_when('#f-M5')),
             (("A fifty-nine", 0.0), f"{F}.focusEl('#f-M4')"), (("One click", 0.0), f"await {F}.act('M4', 'approve')")],
    "new": [(0.2, f"{F}.focusEl('#f-M8')"),
            (("A customer", 0.0), f"{F}.focusEl('#f-M7 .agentbox') || {F}.focusEl('#f-M7')"),
            (("You decide", 0.0), f"await {F}.choose('M7', 'A')")],
    # step 5: the bottom button opens Safety; Stop all freezes a case mid-call; the audit chain is checked, then edited
    "safety": [(0.2, PRESS), (1.3, f"{F}.focusEl('.demos')"), (1.9, f"await {F}.stopDemo()"),
               (("And every step", 0.0), f"{F}.resume({{ quiet: true }}); {F}.verifyNow()"), (("And every step", 2.0), f"{F}.tamperNow()")],
    # step 6: the result panel (tiles count up, bars fill, a little celebration)
    "result": [(0.2, PRESS), (("That's", 0.0), f"{F}.focusEl('.cmps')"), (("That's", 0.2), keep("petshop"))],
    # "Yes: a hackathon judge": the same six steps for a totally different job
    "judge": [(0.2, PRESS), (1.4, JUDGE_RUN), (("Then it", 3.0), focus_when('#f-S2'))],
    "judge_res": [((f"{EXPECT['judge']['cases']} submissions", -0.3),
                   f"await {U}(() => !{F}.state.running && {F}.per.judge.ran); {F}.go('safety'); {F}.verifyNow(); "
                   f"{F}.go('result', {{ scroll: true }}); {keep('judge')}")],
    # the big picture: both examples together, then "it works for any task you repeat"
    "final": [(0.2, PRESS), (("And it works", 0.0), f"{F}.focusEl('.anytask')")],
    "tech": [(0.4, f"{F}.focusEl('.pipe')")],
    # behind the criteria card: Start again, back to the first screen, so the closing card fades over it
    "criteria": [(0.6, PRESS)],
}


def act_time(scene: str, a) -> float:
    return at_sent(scene, a[0], a[1]) - S[scene]["start"] if isinstance(a, tuple) else a


CLICKS = [S[k]["start"] + act_time(k, at) + (0.9 if "press()" in js else 0.05)
          for k, acts in ACTS.items() for at, js in acts
          if k not in ("tech", "criteria", "judge") and ("press()" in js or ".act(" in js or ".choose(" in js)]
CLICKS.append(S["judge"]["start"] + 0.2 + 0.9)          # "Yes: a hackathon judge" is pressed

# ------------------------------------------------------------------ 3. record the app, and draw the pup and the ball
PUP = """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 150" width="{w}" height="{h}">
<path d="M30 40c-18 8-24 36-14 58 7 3 15-2 18-10 3-15 5-33 6-48z" fill="#a86e3b"/>
<path d="M130 40c18 8 24 36 14 58-7 3-15-2-18-10-3-15-5-33-6-48z" fill="#a86e3b"/>
<ellipse cx="80" cy="70" rx="48" ry="46" fill="#e9c48f"/><ellipse cx="80" cy="92" rx="25" ry="18" fill="#f7e6c8"/>
<ellipse cx="62" cy="64" rx="5" ry="{eye}" fill="#2b2118"/><ellipse cx="98" cy="64" rx="5" ry="{eye}" fill="#2b2118"/>
<ellipse cx="80" cy="84" rx="7.5" ry="5" fill="#2b2118"/>{mouth}
<circle cx="132" cy="126" r="17" fill="#cdeb3b"/><path d="M118 119c8 5 20 5 28 0M118 133c8-5 20-5 28 0" stroke="#fff" stroke-width="2.6" fill="none"/></svg>"""
SMILE = '<path d="M72 99q8 6 16 0" stroke="#7a3b2e" stroke-width="3" fill="none" stroke-linecap="round"/>'
BALL = """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" width="{w}" height="{w}"><circle cx="16" cy="16" r="14" fill="#CDEB3B"/>
<path d="M5 11c6 3 16 3 22 0M5 21c6-3 16-3 22 0" stroke="#fff" stroke-width="2.4" fill="none"/></svg>"""


def mouth(k: int) -> str:
    if k == 0:
        return SMILE
    return (f'<ellipse cx="80" cy="101" rx="{5 + 2 * k}" ry="{1.6 + 2.3 * k}" fill="#7a3b2e"/>'
            f'<ellipse cx="80" cy="{102 + 1.6 * k}" rx="{2.6 + k}" ry="{0.8 + 0.9 * k}" fill="#e98585"/>')


PREVIEW = os.environ.get("FETCH_PREVIEW") == "1"     # a few still frames on a laptop: no recording, no encode
console = []

from playwright.sync_api import sync_playwright  # noqa: E402

with sync_playwright() as pw:
    browser = pw.chromium.launch(headless=PREVIEW, ignore_default_args=["--enable-automation"], **({"channel": "msedge"} if PREVIEW and os.name == "nt" else {}),
                                 args=["--window-position=0,0", f"--window-size={VW},{VH + 200}", "--no-first-run",
                                       "--disable-infobars", "--hide-scrollbars"])
    ctx = browser.new_context(no_viewport=True, color_scheme="light", locale="pt-BR" if PT else "en-US")
    art = ctx.new_page()
    sprites = {}
    for k in range(4):
        for blink in (0, 1):
            art.set_content(f"<body style='margin:0;background:transparent'>{PUP.format(w=352, h=330, eye=0.9 if blink else 5.5, mouth=mouth(k))}</body>")
            sprites[(k, blink)] = Image.open(io.BytesIO(art.locator("svg").screenshot(omit_background=True))).convert("RGBA")
    assert '\n<circle cx="132"' in PUP
    pup_nb = PUP.split(chr(10) + '<circle cx="132"')[0] + "</svg>"   # Fetchy without his own ball: in the intro he catches it
    for k in (0, 2):
        art.set_content("<body style='margin:0;background:transparent'>" + pup_nb.format(w=420, h=394, eye=5.5, mouth=mouth(k)) + "</body>")
        sprites[("nb", k)] = Image.open(io.BytesIO(art.locator("svg").screenshot(omit_background=True))).convert("RGBA")
    for w in (150, 230):
        art.set_content(f"<body style='margin:0;background:transparent'>{BALL.format(w=w)}</body>")
        sprites[("ball", w)] = Image.open(io.BytesIO(art.locator("svg").screenshot(omit_background=True))).convert("RGBA")
    # the hand that points at the judge (emoji "index pointing at the viewer"), and the architecture diagram.
    # Noto's vector hand (Apache 2.0) stays sharp at 460 px; the emoji font is a 136 px bitmap, so it is only the fallback.
    hand_svg = FONTS / "hand.svg"
    if hand_svg.exists():
        svg = re.sub(r"<\?xml[^>]*\?>", "", hand_svg.read_text(encoding="utf-8")).replace("<svg ", "<svg id='h' width='640' height='640' ", 1)
        art.set_content(f"<body style='margin:0;background:transparent'>{svg}</body>")
    else:
        art.set_content("<body style='margin:0;background:transparent'><span id='h' style=\"display:inline-block;font-size:300px;"
                        "line-height:1.2;font-family:'Noto Color Emoji','Segoe UI Emoji','Apple Color Emoji',sans-serif\">"
                        "\U0001FAF5</span></body>")
    hand_im = Image.open(io.BytesIO(art.locator("#h").screenshot(omit_background=True))).convert("RGBA")
    sprites["hand"] = hand_im.crop(hand_im.getbbox() or (0, 0, hand_im.width, hand_im.height))
    arch_svg = (ROOT / "docs" / "architecture.svg").read_text(encoding="utf-8").replace("<svg ", "<svg width='1200' height='525' ", 1)
    for en, other in SCRIPT.get("arch", {}).items():  # its labels in the video's language
        arch_svg = re.sub(r"(<text[^>]*>)" + re.escape(en) + r"(</text>)", lambda m: m.group(1) + other + m.group(2), arch_svg)
    art.set_content(f"<body style='margin:0;background:#fff'>{arch_svg}</body>")
    sprites["arch"] = Image.open(io.BytesIO(art.locator("svg").screenshot())).convert("RGBA")
    art.close()

    if not PREVIEW:
        procs = [subprocess.Popen([sys.executable, "-m", "http.server", "8811", "--bind", "127.0.0.1", "--directory", str(ROOT)],
                                  stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)]
        time.sleep(1.0)
        page = ctx.new_page()
        page.on("console", lambda m: console.append(f"{m.type}: {m.text}") if m.type in ("error", "warning") else None)
        page.on("pageerror", lambda e: console.append(f"pageerror: {e}"))
        page.goto("about:blank")
        ui = page.evaluate("window.outerHeight - window.innerHeight")
        cdp = ctx.new_cdp_session(page)
        wid = cdp.send("Browser.getWindowForTarget")["windowId"]
        cdp.send("Browser.setWindowBounds", {"windowId": wid, "bounds": {"left": 0, "top": 0, "width": VW, "height": VH + ui}})
        time.sleep(0.5)
        # The app's own voice stays off (the video has its own), and two helpers for the timeline above.
        page.add_init_script("try { localStorage.setItem('fetch-voice', 'off'); } catch (e) {}"
                             "window.__until = async (fn, max = 20000) => { const t0 = Date.now();"
                             " while (!fn() && Date.now() - t0 < max) await new Promise((r) => setTimeout(r, 80)); };")
        page.goto(f"http://127.0.0.1:8811/?lang={LANG}")
        page.wait_for_selector("#primary")
        # In the video Fetchy talks from the right column, so the app's own Fetchy panel is hidden and the app is wider.
        page.add_style_tag(content=".guide { display: none !important; } .room { grid-template-columns: minmax(0, 1fr) !important; }")
        page.wait_for_timeout(2500)
        print("viewport", page.evaluate("[innerWidth, innerHeight]"))
        grab = subprocess.Popen(["ffmpeg", "-y", "-loglevel", "error", "-f", "x11grab", "-draw_mouse", "0", "-framerate", str(FPS),
                                 "-video_size", f"{VW}x{VH}", "-i", os.environ.get("DISPLAY", ":99") + f"+0,{ui}",
                                 "-c:v", "libx264", "-preset", "ultrafast", "-crf", "14", str(OUT / "raw.mkv")], stdin=subprocess.PIPE)
        GRAB0 = time.time()
        time.sleep(1.0)
        T0 = time.time()

        def at(sec):
            d = T0 + sec - time.time()
            if d > 0:
                time.sleep(d)

        def run(js):  # fire and forget: the timeline keeps its own clock
            page.evaluate("code => { (async () => { await (0, eval)(`(async () => { ${code} })()`); })().catch(e => console.error('act failed', String(e))); }", js)

        for at_s, sid, js in sorted((S[k]["start"] + act_time(k, a), k, js) for k, acts in ACTS.items() for a, js in acts):
            at(at_s)
            run(js)
        at(TOTAL + 0.8)
        grab.communicate(b"q", timeout=60)
        # Fetchy said these numbers: they must be what the result panels showed
        got = page.evaluate("window.__stats || {}")
        print("result panels:", json.dumps(got))
        for k, want in EXPECT.items():
            have = {f: got.get(k, {}).get(f) for f in want}
            if have != want:
                console.append(f"MISMATCH {k}: narration {want}, page {have}")
        for p in procs:
            p.terminate()
        LEAD_S = T0 - GRAB0
    ctx.close()
    browser.close()
(OUT / "console.txt").write_text(chr(10).join(console), encoding="utf-8")
print("console problems:", len(console))
assert not [c for c in console if c.startswith("MISMATCH")], "Fetchy's numbers differ from the result panels: see console.txt"


# ------------------------------------------------------------------ 4. the frame around the recording
@lru_cache(maxsize=None)
def font(kind: str, size: int):
    files = {"display": ["Bricolage.ttf"], "bold": ["Atkinson-Bold.ttf"], "regular": ["Atkinson-Regular.ttf"]}[kind]
    paths = [FONTS / f for f in files] + [Path("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"), Path("C:/Windows/Fonts/arialbd.ttf")]
    for p in paths:
        if p.exists():
            f = ImageFont.truetype(str(p), size)
            if kind == "display":
                try:
                    vals = []
                    for a in f.get_variation_axes():
                        name = a.get("name", b"")
                        name = name.decode() if isinstance(name, bytes) else str(name)
                        if "eight" in name:
                            vals.append(800)
                        elif "ptical" in name:
                            vals.append(max(a["minimum"], min(a["maximum"], size)))
                        else:
                            vals.append(a.get("default", a["minimum"]))
                    f.set_variation_by_axes(vals)
                except Exception:
                    pass
            return f
    return ImageFont.load_default()


def wrap(d, s, f, maxw):
    lines, cur = [], ""
    for w in s.split():
        trial = (cur + " " + w).strip()
        if not cur or d.textlength(trial, font=f) <= maxw:
            cur = trial
        else:
            lines.append(cur)
            cur = w
    return lines + ([cur] if cur else [])


def ease(p):
    p = max(0.0, min(1.0, p))
    return 1 - (1 - p) ** 3


@lru_cache(maxsize=1)
def base():
    """Ink background with a transparent window where the recording shows through."""
    im = Image.new("RGBA", (W, H), INK + (255,))
    d = ImageDraw.Draw(im)
    for y in range(0, H, 36):                        # a quiet dot grid on the right
        for x in range(FX + FW + 40, W, 36):
            d.ellipse((x - 1.5, y - 1.5, x + 1.5, y + 1.5), fill=INK2)
    d.rounded_rectangle((FX - 8, FY - 8, FX + FW + 8, FY + FH + 8), 24, fill=(14, 21, 29, 255))
    hole = Image.new("L", (W, H), 255)
    ImageDraw.Draw(hole).rounded_rectangle((FX, FY, FX + FW, FY + FH), 16, fill=0)
    im.putalpha(Image.fromarray(np.minimum(np.array(im.split()[3]), np.array(hole))))
    return im


# the voices; the pup's mouth follows only his own voice, one value per video frame
N = int(TOTAL * SR)
voice = np.zeros(N)
pupv = np.zeros(N)
for s in timeline:
    a = load(s["file"])
    a = a / (np.abs(a).max() + 1e-9) * 0.92
    i = int(s["voice_at"] * SR)
    j = min(N, i + len(a))
    voice[i:j] += a[: j - i]
    if s["who"] == "pup":
        pupv[i:j] += a[: j - i]
hop = SR // FPS
ENV = np.array([math.sqrt(float(np.mean(pupv[k:k + hop] ** 2))) for k in range(0, N, hop)])
ENV = ENV / (ENV.max() * 0.55 + 1e-9)


def mouth_at(t):
    e = ENV[min(len(ENV) - 1, int(t * FPS))]
    return 0 if e < 0.12 else 1 if e < 0.45 else 2 if e < 0.8 else 3


def scene_at(t):
    cur = [s for s in timeline if s["start"] <= t]
    return cur[-1] if cur else timeline[0]


def caption(d, t):
    for a, b, s in CAPS:
        if a <= t < b:
            f = font("bold", 38)
            lines = wrap(d, s, f, FW - 90)
            if len(lines) > 2:
                f = font("bold", 32)
                lines = wrap(d, s, f, FW - 80)
            lh = f.size + 12
            mw = max(d.textlength(l, font=f) for l in lines)
            cy = (FY + FH + H) // 2 + 2
            y0 = cy - lh * len(lines) / 2
            mx = FX + FW / 2
            d.rounded_rectangle((mx - mw / 2 - 26, y0 - 10, mx + mw / 2 + 26, y0 + lh * len(lines) + 6), 18, fill=WHITE + (255,))
            for k, l in enumerate(lines):
                d.text((mx, y0 + lh * k + lh / 2), l, font=f, fill=INK, anchor="mm")
            return


def pup(im, t, cx, bottom):
    m = mouth_at(t)
    blink = 1 if (t % 3.7) < 0.14 else 0
    sp = sprites[(m, blink)]
    bob = int(4 * math.sin(t * 2 * math.pi * 1.6)) if m else 0
    im.alpha_composite(sp, (int(cx - sp.width / 2), int(bottom - sp.height + bob)))


def tracker(d, t, y0, rows, active, pop_at):
    """A short checklist in the right column: done rows get a tick, the row happening now is lime and bold."""
    rh = 50
    widest = max(d.textlength(r, font=font("bold", 31)) for r in rows)
    x0 = int(CX - (20 + widest) / 2)                   # the block, pill included, sits centred in the column
    for i, label in enumerate(rows):
        y = y0 + i * rh + rh / 2
        if i < active:                                 # done
            d.ellipse((x0 - 17, y - 17, x0 + 17, y + 17), fill=LIME)
            d.line([(x0 - 8, y + 1), (x0 - 2, y + 7), (x0 + 9, y - 7)], fill=INK, width=4, joint="curve")
            d.text((x0 + 32, y), label, font=font("bold", 29), fill=WHITE, anchor="lm")
        elif i == active:                              # now: pops in
            p = ease_back((t - pop_at) / 0.35) if t >= pop_at else 0.0
            r = 17 + 5 * p
            fb = font("bold", 31)
            tw = d.textlength(label, font=fb)
            if p > 0:
                d.rounded_rectangle((x0 - 26, y - 25, x0 + 46 + tw, y + 25), 25, fill=(56, 72, 30))
            d.ellipse((x0 - r, y - r, x0 + r, y + r), fill=LIME if p > 0 else INK2, outline=LIME, width=3)
            d.text((x0, y), str(i + 1), font=font("bold", 24), fill=INK if p > 0 else LIME, anchor="mm")
            d.text((x0 + 32, y), label, font=fb, fill=LIME if p > 0 else SOFT, anchor="lm")
        else:                                          # still to come
            d.ellipse((x0 - 17, y - 17, x0 + 17, y + 17), outline=(90, 108, 126), width=3)
            d.text((x0, y), str(i + 1), font=font("bold", 22), fill=(110, 128, 146), anchor="mm")
            d.text((x0 + 32, y), label, font=font("regular", 29), fill=(110, 128, 146), anchor="lm")


def column(im, d, t, s):
    k = s["i"]
    dt = t - s["start"]
    off = int(26 * (1 - ease(dt / 0.4)))
    d.text((CX, 86 + off), f"{k}/{len(timeline) - 1}", font=font("display", 42), fill=LIME, anchor="mm")
    f = font("display", 62)
    y = 150 + off
    for ln in wrap(d, s["title"], f, 430):
        d.text((CX, y), ln, font=f, fill=WHITE, anchor="mt")
        y += 70
    if s.get("stat"):
        big, small = s["stat"]
        so = int(30 * (1 - ease((dt - 0.5) / 0.45)))
        fb = font("display", 84 if len(big) < 9 else 66)
        y += 54
        if dt > 0.5:
            d.text((CX, y + so), big, font=fb, fill=LIME, anchor="mt")
        y += fb.size + 26
        fs = font("regular", 30)
        for ln in wrap(d, small, fs, 420):
            if dt > 0.5:
                d.text((CX, y + so), ln, font=fs, fill=SOFT, anchor="mt")
            y += 40
    if s["id"] in STEP_IDS:                            # who is doing it now: you teach, then Fetch learns, tests, works alone
        tracker(d, t, y + 34, TRACK_SHOP, STEP_IDS.index(s["id"]), s["start"] + 0.5)
    elif s["id"] == "judge" and t >= JUDGE_T[0] - 0.3:
        k = max(0, sum(1 for x in JUDGE_T if t >= x) - 1)
        tracker(d, t, y + 34, TRACK_JUDGE, k, JUDGE_T[k])
    if s["who"] == "jenni":                            # Jennifer speaks: her name, not the pup
        a = ease((dt - 0.3) / 0.45)
        ny = 880 + int(26 * (1 - a))
        d.text((CX, ny), VOICES["jenni"]["name"], font=font("display", 44), fill=WHITE, anchor="mm")
        d.text((CX, ny + 54), tr("created", "created Fetch"), font=font("regular", 32), fill=SOFT, anchor="mm")
        return
    drop = int(400 * (1 - ease(dt / 0.55))) if s["id"] == FIRST_PUP else 0     # Fetchy jumps in
    pup(im, t, CX, H - 26 + drop)
    if s["id"] == FIRST_PUP and 0.45 < dt < 7.5:       # his name tag, while he says hello
        f = font("bold", 32)
        tw = d.textlength(VOICES["pup"]["name"], font=f)
        py = 690 + drop + int(20 * (1 - ease((dt - 0.45) / 0.3)))
        d.rounded_rectangle((CX - tw / 2 - 28, py - 27, CX + tw / 2 + 28, py + 27), 27, fill=LIME)
        d.text((CX, py), VOICES["pup"]["name"], font=f, fill=INK, anchor="mm")


def ease_back(p):
    p = max(0.0, min(1.0, p))
    c1 = 1.70158
    return 1 + (c1 + 1) * (p - 1) ** 3 + c1 * (p - 1) ** 2


def hand(im, t):
    """'Yes, you, judge!': a big hand pops out of the demo and points at the viewer."""
    cur = next(((a, b) for a, b in HANDS if a <= t < b + 0.7), None)
    if not cur:
        return
    p = t - cur[0]
    out = 1 - ease((t - (cur[1] + 0.4)) / 0.3)
    im.alpha_composite(Image.new("RGBA", (FW, FH), INK + (int(120 * out),)), (FX, FY))
    s = 0.55 + 0.45 * ease_back(p / 0.4)
    if p > 0.4:                                        # two little pokes
        s *= 1 + 0.05 * math.sin((p - 0.4) * 2 * math.pi * 2.4) * max(0.0, 1 - (p - 0.4) / 1.4)
    hd = sprites["hand"]
    size = max(8, int(460 * s))
    hh = hd.resize((size, max(8, int(size * hd.height / hd.width))), Image.LANCZOS)
    if out < 1:
        hh.putalpha(hh.split()[3].point(lambda v: int(v * out)))
    im.alpha_composite(hh, (int(FX + FW / 2 - hh.width / 2), int(FY + FH / 2 - hh.height / 2)))


CARD_BG, CARD_LINE, MUTED = (247, 249, 252), (226, 232, 240), (92, 106, 122)
PROOF = [tuple(x) for x in tr("proof", [
    ("1 example", "then it runs alone, from message to result: 0 tokens, nobody at the keyboard"),
    ("2 real jobs", "a pet shop's week of orders and a judge's repo checks, both in the live demo"),
    (f"{bt_same}/{bt_all}", "past cases matched before going live" + (f"; Trap Pack {TRAP} handled safely" if TRAP else "")
     + ". Unsure? It asks, or stops clean."),
    (None, (f"{TESTS} tests pass on every push. " if TESTS else "Tests run on every push. ") + "README, AGENT.md and SAFETY.md in the repo."),
    ("Live", f"{URL}: a real run, right in your browser"),
])]
_pf = {"bt": f"{bt_same}/{bt_all}", "trap": TRAP or "", "tests": TESTS, "url": URL}
PROOF = [(b.format(**_pf) if b else b, s.format(**_pf)) for b, s in PROOF]


def criteria_card(im, t):
    """The five judging criteria as five simple buttons; each lights up with its proof when Fetchy names it."""
    a0, a1 = S["criteria"]["start"], CRIT_END
    if not (a0 <= t < a1):
        return
    vis = ease((t - a0) / 0.35) * (1 - ease((t - (a1 - 0.35)) / 0.35))
    card = Image.new("RGBA", (FW, FH), (0, 0, 0, 0))
    d = ImageDraw.Draw(card)
    d.rounded_rectangle((0, 0, FW, FH), 16, fill=CARD_BG + (255,))
    d.text((64, 46), tr("crit_h", "How Fetch meets the judging criteria"), font=font("display", 52), fill=INK, anchor="lt")
    d.text((64, 114), tr("crit_sub", "The Agentware rubric, weight by weight"), font=font("regular", 28), fill=MUTED, anchor="lt")
    x0, gap, bh, by = 64, 18, 104, 168
    bw = (FW - 2 * x0 - 4 * gap) / 5
    lit = [t >= c for c in CRIT_T]
    cur = max((k for k in range(5) if lit[k]), default=None)
    for k, (label, weight) in enumerate(CRITERIA):
        bx = x0 + k * (bw + gap)
        on = lit[k]
        d.rounded_rectangle((bx, by, bx + bw, by + bh), 26, fill=LIME if on else (231, 236, 242),
                            outline=INK if k == cur else None, width=4)
        d.text((bx + bw / 2, by + bh / 2 - 17), label, font=font("bold", 30), fill=INK if on else MUTED, anchor="mm")
        d.text((bx + bw / 2, by + bh / 2 + 22), weight, font=font("regular", 28), fill=INK if on else MUTED, anchor="mm")
        if on:                                         # a little "done" badge on the corner
            cx, cy = bx + bw - 4, by + 4
            d.ellipse((cx - 19, cy - 19, cx + 19, cy + 19), fill=INK)
            d.line([(cx - 9, cy + 1), (cx - 3, cy + 8), (cx + 10, cy - 7)], fill=LIME, width=5, joint="curve")
    px, py, pw, ph = x0, by + bh + 26, FW - 2 * x0, FH - (by + bh + 26) - 14
    d.rounded_rectangle((px, py, px + pw, py + ph), 24, fill=WHITE + (255,), outline=CARD_LINE, width=2)
    if cur is not None:
        q = ease((t - CRIT_T[cur]) / 0.3)
        oy = int(18 * (1 - q))
        big, small = PROOF[cur]
        if big is None:                                # engineering: the architecture diagram itself
            arch = sprites["arch"]
            aw = 1100
            ai = arch.resize((aw, int(aw * arch.height / arch.width)), Image.LANCZOS)
            card.alpha_composite(ai, (int(px + (pw - aw) / 2), int(py + 12 + oy)))
            d.text((px + pw / 2, py + 12 + ai.height + 14 + oy), small, font=font("bold", 30), fill=INK, anchor="mt")
        else:
            cy = py + ph / 2 - 40 + oy
            fbig = font("display", 150)
            if d.textlength(big, font=fbig) > pw - 80:     # a longer word in the other language: smaller, never cut
                fbig = font("display", int(150 * (pw - 80) / d.textlength(big, font=fbig)))
            d.text((px + pw / 2, cy - 40), big, font=fbig, fill=INK, anchor="mm")
            d.rounded_rectangle((px + pw / 2 - 110, cy + 48, px + pw / 2 + 110, cy + 60), 6, fill=LIME)
            fs = font("regular", 36)
            fy = cy + 92
            for ln in wrap(d, small, fs, pw - 220):
                d.text((px + pw / 2, fy), ln, font=fs, fill=(60, 74, 90), anchor="mt")
                fy += 48
    if vis < 1:
        card.putalpha(card.split()[3].point(lambda v: int(v * vis)))
    im.alpha_composite(card, (FX, FY + int(24 * (1 - vis))))


def tech_card(im, t):
    """Under the hood: one card per part of the engine, popping in as Fetchy names it."""
    a0, a1 = S["tech"]["start"], TECH_END
    if not (a0 <= t < a1):
        return
    vis = ease((t - a0) / 0.35)
    card = Image.new("RGBA", (FW, FH), (0, 0, 0, 0))
    d = ImageDraw.Draw(card)
    d.rounded_rectangle((0, 0, FW, FH), 16, fill=CARD_BG + (255,))
    d.text((64, 46), tr("tech_h", "Under the hood"), font=font("display", 52), fill=INK, anchor="lt")
    d.text((64, 114), tr("tech_sub", "Every part of Fetch is plain code you can read: src/core, mcp, tests"), font=font("regular", 28), fill=MUTED, anchor="lt")
    x0, y0, gap = 64, 176, 20
    cw = (FW - 2 * x0 - 4 * gap) / 5
    ch = (FH - y0 - 40 - gap) / 2
    for k, (_, title, what, proof) in enumerate(TECH):
        if t < TECH_T[k]:
            continue
        p = ease_back((t - TECH_T[k]) / 0.35)
        cx = x0 + (k % 5) * (cw + gap) + cw / 2
        cy = y0 + (k // 5) * (ch + gap) + ch / 2
        w, h = cw * (0.7 + 0.3 * p), ch * (0.7 + 0.3 * p)
        bx, by = cx - w / 2, cy - h / 2
        d.rounded_rectangle((bx, by, bx + w, by + h), 22, fill=WHITE + (255,), outline=CARD_LINE, width=2)
        d.rounded_rectangle((bx, by, bx + w, by + 12), 6, fill=LIME)
        if p < 0.85:
            continue
        ft = font("bold", 31)
        if d.textlength(title, font=ft) > w - 28:         # a long title shrinks to fit its card
            ft = font("bold", int(31 * (w - 28) / d.textlength(title, font=ft)))
        d.text((cx, by + 62), title, font=ft, fill=INK, anchor="mm")
        fy = by + 104
        for ln in wrap(d, what, font("regular", 24), w - 36):
            d.text((cx, fy), ln, font=font("regular", 24), fill=(60, 74, 90), anchor="mm")
            fy += 31
        fp = font("bold", 22)
        if d.textlength(proof, font=fp) + 30 > w - 16:
            fp = font("bold", int(22 * (w - 46) / d.textlength(proof, font=fp)))
        pw = d.textlength(proof, font=fp) + 30
        d.rounded_rectangle((cx - pw / 2, by + h - 62, cx + pw / 2, by + h - 26), 18, fill=(236, 247, 190))
        d.text((cx, by + h - 44), proof, font=fp, fill=(52, 70, 14), anchor="mm")
    if vis < 1:
        card.putalpha(card.split()[3].point(lambda v: int(v * vis)))
    im.alpha_composite(card, (FX, FY + int(24 * (1 - vis))))


_sv = {"agent_s": num(agent["median_ms"] / 1000, 1), "agent_tok": num(int(agent["median_tokens"])), "recipe": num(recipe_ms, 2),
       "judge": num(judge_ms, 1), "judge40": num(40 * judge_ms, 1)}
SAVE_CARDS = []
if "save" in S:
    SAVE_CARDS.append({
        "sid": "save", "t0": S["save"]["start"] + 0.3,
        "h": tr("save_h", "Ana's basket, 12 times a year"),
        "sub": tr("save_sub", "The same task, three ways. By hand is our estimate; the other two are measured on the same cases."),
        "cols": [[x.format(**_sv) for x in c] for c in tr("save_cols", [
            ["By hand", "5 min", "each time", "12 a year: about 1 hour", "estimate"],
            ["AI agent", "{agent_s} s", "each time", "{agent_tok} tokens per case", "measured"],
            ["Fetch", "{recipe} ms", "each time", "0 tokens, plain code", "measured"]])],
        "col_t": [at_sent("save", p) for p in ("By hand", "An AI agent", "Fetch:")],
        "strip": tr("save_strip", "Ana gets her basket right away, without waiting for you."),
        "strip_t": at_sent("save", "And Ana")})
if "judge_save" in S:
    SAVE_CARDS.append({
        "sid": "judge_save", "t0": (HAND2[1] + 0.05) if HAND2 else S["judge_save"]["start"] + 0.3,
        "h": tr("jsave_h", "Pre-checking one submission"),
        "sub": tr("jsave_sub", "8 steps: licence, commit dates, required files, leaked keys, hidden notes to AI judges, the card."),
        "cols": [[x.format(**_sv) for x in c] for c in tr("jsave_cols", [
            ["By hand", "15 min", "per repo", "40 repos: 10 hours", "estimate"],
            ["With Fetch", "{judge} ms", "per repo", "40 repos: {judge40} ms, 0 tokens", "measured"]])],
        "col_t": [at_sent("judge_save", p) for p in ("By hand", "With Fetch")],
        "strip": tr("jsave_strip", "Fetch writes the fact card. The score is still yours."),
        "strip_t": at_sent("judge_save", "Fetch checks facts")})
for c in SAVE_CARDS:                                   # every moment must come from its own sentence
    assert len(set(c["col_t"] + [c["strip_t"]])) == len(c["col_t"]) + 1, f"a sentence was not found in {c['sid']}"
    print("card", c["sid"], round(c["t0"], 1), [round(x, 1) for x in c["col_t"]], round(c["strip_t"], 1))


def savings_card(im, t):
    """Before and after: the same task by hand, by an AI agent and by Fetch. Each column lights up when Fetchy says it."""
    for c in SAVE_CARDS:
        a0, a1 = c["t0"], S[c["sid"]]["end"] - 0.05
        if not (a0 <= t < a1):
            continue
        vis = ease((t - a0) / 0.35) * (1 - ease((t - (a1 - 0.35)) / 0.35))
        card = Image.new("RGBA", (FW, FH), (0, 0, 0, 0))
        d = ImageDraw.Draw(card)
        d.rounded_rectangle((0, 0, FW, FH), 16, fill=CARD_BG + (255,))
        d.text((64, 46), c["h"], font=font("display", 52), fill=INK, anchor="lt")
        fs = font("regular", 28)
        for k, ln in enumerate(wrap(d, c["sub"], fs, FW - 128)[:2]):
            d.text((64, 108 + 38 * k), ln, font=fs, fill=MUTED, anchor="la")
        n = len(c["cols"])
        x0, gap, top, bot = 64, 32, 200, FH - 150
        cw = (FW - 2 * x0 - (n - 1) * gap) / n
        for k, (label, big, l1, l2, tag) in enumerate(c["cols"]):
            bx = x0 + k * (cw + gap)
            on = t >= c["col_t"][k]
            win = k == n - 1
            p = ease((t - c["col_t"][k]) / 0.35) if on else 0.0
            fill = (LIME if win else WHITE) if on else (236, 240, 245)
            d.rounded_rectangle((bx, top, bx + cw, bot), 28, fill=fill + (255,), outline=INK if (on and win) else CARD_LINE,
                                width=4 if (on and win) else 2)
            cxk = bx + cw / 2
            d.text((cxk, top + 52), label, font=font("bold", 36), fill=INK if on else MUTED, anchor="mm")
            if not on:
                continue
            fb = font("display", 120)
            if d.textlength(big, font=fb) > cw - 48:
                fb = font("display", int(120 * (cw - 48) / d.textlength(big, font=fb)))
            yb = top + 172 + int(24 * (1 - p))
            d.text((cxk, yb), big, font=fb, fill=INK, anchor="mm")
            d.text((cxk, yb + 92), l1, font=font("regular", 30), fill=(60, 74, 90), anchor="mm")
            for j, ln in enumerate(wrap(d, l2, font("bold", 30), cw - 48)):
                d.text((cxk, yb + 142 + 38 * j), ln, font=font("bold", 30), fill=INK, anchor="mm")
            ft = font("bold", 22)
            tw = d.textlength(tag, font=ft) + 34
            est = k == 0
            d.rounded_rectangle((cxk - tw / 2, bot - 62, cxk + tw / 2, bot - 24), 19,
                                fill=(255, 232, 204) if est else (WHITE if win else (236, 247, 190)))
            d.text((cxk, bot - 43), tag, font=ft, fill=(128, 72, 16) if est else (52, 70, 14), anchor="mm")
        if t >= c["strip_t"]:
            q = ease((t - c["strip_t"]) / 0.3)
            sy = FH - 118 + int(16 * (1 - q))
            d.rounded_rectangle((x0, sy, FW - x0, sy + 84), 42, fill=INK + (255,))
            fst = font("bold", 34)
            tw = d.textlength(c["strip"], font=fst)
            cx0 = FW / 2 - (tw + 64) / 2
            d.ellipse((cx0, sy + 22, cx0 + 40, sy + 62), fill=LIME)
            d.line([(cx0 + 11, sy + 43), (cx0 + 18, sy + 50), (cx0 + 30, sy + 35)], fill=INK, width=5, joint="curve")
            d.text((cx0 + 64, sy + 42), c["strip"], font=fst, fill=WHITE, anchor="lm")
        if vis < 1:
            card.putalpha(card.split()[3].point(lambda v: int(v * vis)))
        im.alpha_composite(card, (FX, FY + int(24 * (1 - vis))))


def intro_card(t):
    """The opening: the problem, the token counter, then Fetch. Fully opaque."""
    im = Image.new("RGBA", (W, H), INK + (255,))
    d = ImageDraw.Draw(im)
    s0, s1, s2, s3 = (S["intro"]["sents"][k][0] for k in range(4))
    a = ease((t - 0.25) / 0.45)
    if t < s3:
        big = font("display", 104 if t < s1 else 70)
        y = 400 if t < s1 else 230
        d.text((W / 2, y + 30 * (1 - a)), tr("intro_q", "Tired of repetitive tasks?"), font=big, fill=WHITE, anchor="mm")
    if s1 <= t < s3:
        p = min(1.0, (t - s1) / max(0.5, s2 - s1 - 0.2))
        n = int(13573 * int(1 + 73 * p ** 2.2))
        d.text((W / 2, 470), num(n), font=font("display", 170), fill=LIME, anchor="mm")
        d.text((W / 2, 600), tr("intro_burned", "tokens burned by an AI agent"), font=font("bold", 44), fill=WHITE, anchor="mm")
        d.text((W / 2, 660), tr("intro_per_case", "{tok} per case (measured), every single repeat").format(tok=num(int(agent['median_tokens']))), font=font("regular", 32), fill=SOFT, anchor="mm")
        if t >= s2:
            q = ease((t - s2) / 0.35)
            w = d.textlength(num(n), font=font("display", 170))
            d.line((W / 2 - w / 2 - 20, 478, W / 2 - w / 2 - 20 + (w + 40) * q, 470), fill=(214, 72, 62), width=14)
            d.text((W / 2, 820), tr("intro_over", "Your problems are over."), font=font("display", 76), fill=WHITE, anchor="mm")
    if t >= s3 - 0.35:                                 # fetch! the ball is thrown, Fetchy jumps up and catches it
        f = font("display", 220)
        tw = d.textlength("Fetch", font=f)
        sp = sprites[("nb", 2)]
        x0 = W / 2 - (sp.width + 30 + tw) / 2
        top = 420 - 184                                # his face is centred on the name's line
        pcx = x0 + sp.width / 2
        mx, my = pcx, top + 270                        # where the ball sits in his mouth
        jp = (t - (CATCH - 0.7)) / 0.7
        dy = 760 * (1 - ease_back(jp)) if jp < 1 else 0.0
        if jp > 0:
            im.alpha_composite(sp, (int(pcx - sp.width / 2), int(top + dy)))
        bp = (t - (s3 - 0.35)) / (CATCH - (s3 - 0.35))
        ball = sprites[("ball", 150)]
        if bp < 1:
            size = int(84 - 16 * bp)
            bx = -80 + (mx + 80) * bp
            by = 650 + (my - 650) * bp - 420 * 4 * bp * (1 - bp)
            bb = ball.resize((size, size), Image.LANCZOS).rotate(-600 * bp, resample=Image.BICUBIC)
            im.alpha_composite(bb, (int(bx - size / 2), int(by - size / 2)))
        else:
            bb = ball.resize((68, 68), Image.LANCZOS)
            im.alpha_composite(bb, (int(mx - 34), int(my - 34 + dy)))
        if t >= CATCH:
            q = ease((t - CATCH) / 0.35)
            d.text((x0 + sp.width + 30 + 40 * (1 - q), 420), "Fetch", font=f, fill=WHITE, anchor="lm")
        if t >= CATCH + 0.2:
            q = ease((t - CATCH - 0.2) / 0.4)
            d.text((W / 2, 700 + 20 * (1 - q)), tr("slogan", "Your repeat tasks, handled."), font=font("display", 64), fill=LIME, anchor="mm")
    caption(d, t)
    return im


def end_card(t):
    im = Image.new("RGBA", (W, H), INK + (255,))
    d = ImageDraw.Draw(im)
    ball = sprites[("ball", 150)]
    f = font("display", 150)
    tw = d.textlength("Fetch", font=f)
    x0 = W / 2 - (ball.width + 32 + tw) / 2
    im.alpha_composite(ball, (int(x0), int(210 - ball.height / 2)))
    d.text((x0 + ball.width + 32, 210), "Fetch", font=f, fill=WHITE, anchor="lm")
    d.text((W / 2, 350), tr("slogan", "Your repeat tasks, handled."), font=font("display", 58), fill=WHITE, anchor="mm")
    fu = font("bold", 40)
    uw = d.textlength(URL, font=fu)
    d.rounded_rectangle((W / 2 - uw / 2 - 40, 425, W / 2 + uw / 2 + 40, 505), 40, fill=LIME)
    d.text((W / 2, 465), URL, font=fu, fill=INK, anchor="mm")
    d.text((W / 2, 545), tr("try_live", "Try it live: runs in your browser, no sign-up, 0 tokens per repeat."), font=font("regular", 32), fill=SOFT, anchor="mm")
    if t >= CLOSING:
        q = ease((t - CLOSING) / 0.4)
        d.text((W / 2, 680 + 24 * (1 - q)), tr("closing", "Less repeating. More living."), font=font("display", 84), fill=LIME, anchor="mm")
    fs = font("regular", 23)
    y = 871
    for ln in [tr("made_by", "Made by {name}").format(name=VOICES['jenni']['name'])] + [tr("credit_music", CREDIT_MUSIC)]:
        d.text((W / 2, y), ln, font=fs, fill=SOFT, anchor="mm")
        y += 34
    pup(im, t, W - 190, 860)
    return im


def frame(t):
    if t < INTRO_END + 0.5:
        card = intro_card(t)
        if t < INTRO_END:
            return card
    im = base().copy()
    d = ImageDraw.Draw(im)
    column(im, d, t, scene_at(t))
    savings_card(im, t)
    hand(im, t)                                        # over the card, so it fades out on top
    tech_card(im, t)
    criteria_card(im, t)
    caption(d, t)
    if t < INTRO_END + 0.5:                            # the title card slides up and the demo shows through
        im.alpha_composite(card.crop((0, int(H * ease((t - INTRO_END) / 0.5)), W, H)), (0, 0))
    if t >= ENDCARD:
        ec = end_card(t)
        a = ease((t - ENDCARD) / 0.45)
        if a < 1:
            ec.putalpha(int(255 * a))
        im.alpha_composite(ec)
    return im


# ------------------------------------------------------------------ 5. sound: voice, ducked music, tonal effects
def tt(d):
    return np.arange(int(d * SR)) / SR


def chime(f, d=0.9):
    x = tt(d)
    return (np.sin(2 * np.pi * f * x) + 0.35 * np.sin(4 * np.pi * f * x)) * np.exp(-x * 5) * np.minimum(1, x / 0.004)


def pop():
    x = tt(0.11)
    return np.sin(2 * np.pi * (650 * x - 1300 * x * x)) * np.exp(-x * 30) * np.minimum(1, x / 0.003)


def click():
    x = tt(0.05)
    return np.sin(2 * np.pi * 1250 * x) * np.exp(-x * 90) * np.minimum(1, x / 0.002)


def tick(f=1900):
    x = tt(0.035)
    return np.sin(2 * np.pi * f * x) * np.exp(-x * 120) * np.minimum(1, x / 0.002)


def swish():
    x = tt(0.32)
    return np.sin(2 * np.pi * (450 * x + 1700 * x * x)) * np.sin(np.pi * x / 0.32) ** 2


sfx = np.zeros(N)


def add(buf, t0, a, g=1.0):
    i = int(t0 * SR)
    if 0 <= i < N:
        j = min(N, i + len(a))
        buf[i:j] += a[: j - i] * g


s1, s2, s3 = (S["intro"]["sents"][k][0] for k in (1, 2, 3))
k = 0
while s1 + k * 0.11 < s2:                              # the token counter ticking up
    add(sfx, s1 + k * 0.11, tick(1700 + 30 * (k % 8)), 0.16)
    k += 1
add(sfx, s2 + 0.05, pop(), 0.5)
add(sfx, s3 - 0.35, swish(), 0.3)                     # the ball is thrown...
add(sfx, CATCH, pop(), 0.6)                            # ...and caught
add(sfx, CATCH + 0.02, chime(1046.5), 0.42)
add(sfx, CATCH + 0.14, chime(1568), 0.36)
add(sfx, INTRO_END, swish(), 0.34)
for s in timeline[2:]:
    add(sfx, s["start"], pop(), 0.28)                  # a soft pop when the chapter changes
for c in CLICKS:
    add(sfx, c, click(), 0.33)
add(sfx, ENDCARD, chime(880), 0.36)
add(sfx, ENDCARD + 0.14, chime(1318.5), 0.34)
add(sfx, CLOSING + 0.1, chime(1760, 1.4), 0.3)
for h0, _ in HANDS:                                    # the hand pops out: pop and a bright chime
    add(sfx, h0, pop(), 0.55)
    add(sfx, h0 + 0.06, chime(1318.5, 0.7), 0.3)
for c in SAVE_CARDS:                                   # before / after: each column lights up, then the good news
    for k, x in enumerate(c["col_t"]):
        add(sfx, x, click(), 0.4)
        add(sfx, x + 0.02, chime(784 * 2 ** (k * 4 / 12), 0.5), 0.16)
    add(sfx, c["strip_t"], chime(1318.5, 0.7), 0.22)
for sid in STEP_IDS:                                   # the step checklist: the row happening now pops in
    add(sfx, S[sid]["start"] + 0.5, tick(2100), 0.3)
for c in JUDGE_T:
    add(sfx, c, tick(2100), 0.3)
for k, c in enumerate(TECH_T):                         # each engine card pops in
    add(sfx, c, pop(), 0.3)
    add(sfx, c + 0.03, chime(1046.5 * 2 ** ((k % 5) / 12 * 2), 0.4), 0.12)
for k, c in enumerate(CRIT_T):                         # each criterion button lights up
    add(sfx, c, click(), 0.45)
    add(sfx, c + 0.02, chime(880 * 2 ** (k / 12 * 2), 0.5), 0.16)

music = load(ROOT / "video" / "music" / "Funkorama.mp3")
while len(music) < N:
    music = np.concatenate([music, music])
music = music[:N] / (np.abs(music).max() + 1e-9)
kern = SR // 4
talk = (np.abs(voice) > 0.02).astype(float)
c = np.cumsum(np.concatenate([np.zeros(kern), talk]))
duck = 1 - 0.68 * np.clip((c[kern:] - c[:-kern]) / kern * 3, 0, 1)
gain = np.full(N, 0.24)
gain[: int(0.8 * SR)] *= np.linspace(0, 1, int(0.8 * SR))     # music fades in under the title card
gain[int((TOTAL - 2.6) * SR):] *= np.linspace(1, 0, N - int((TOTAL - 2.6) * SR))
mix = voice + sfx * 0.6 + music * gain * duck
mix = np.tanh(mix * 0.9) / np.tanh(0.9)
mix = mix / (np.abs(mix).max() + 1e-9) * 0.95
pcm = (np.stack([mix, mix], 1) * 32767).astype("<i2")
with wave.open(str(OUT / "mix.wav"), "wb") as w:
    w.setnchannels(2)
    w.setsampwidth(2)
    w.setframerate(SR)
    w.writeframes(pcm.tobytes())

if PREVIEW:
    shot = Image.new("RGB", (VW, VH), (238, 243, 248))
    if os.environ.get("FETCH_PREVIEW_SHOT"):
        shot = Image.open(os.environ["FETCH_PREVIEW_SHOT"]).convert("RGB")
    bg = Image.new("RGBA", (W, H), INK + (255,))
    bg.paste(shot.resize((FW, FH)), (FX, FY))
    for sec in (S["hello"]["start"] + 3, S["shop"]["start"] + 1.0, S["teach"]["start"] + 3, S["backtest"]["start"] + 2,
                S["live"]["start"] + 2, S["safety"]["start"] + 2, S["result"]["start"] + 2, HAND[0] + 0.8, JUDGE_T[2] + 0.6,
                CATCH - 0.25, CATCH + 0.9, HAND2[0] + 0.8, S["judge_res"]["end"] - 1, S["final"]["start"] + 2,
                TECH_T[3] + 0.5, TECH_T[-1] + 0.5, CRIT_T[3] + 0.8, ENDCARD + 0.3):
        im = bg.copy()
        im.alpha_composite(frame(sec))
        im.convert("RGB").save(OUT / f"preview_{sec:05.1f}.png")
    print("preview frames in", OUT, "total", TOTAL)
    sys.exit(0)

# ------------------------------------------------------------------ 6. compose and encode
final = OUT / "fetch-demo.mp4"
ff = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-ss", f"{LEAD_S:.3f}", "-i", str(OUT / "raw.mkv"),
                       "-f", "rawvideo", "-pix_fmt", "rgba", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
                       "-i", str(OUT / "mix.wav"),
                       "-filter_complex", f"[0:v]fps={FPS},setpts=PTS-STARTPTS,tpad=stop_mode=clone:stop_duration=10,"
                                          f"scale={FW}:{FH}:flags=lanczos,pad={W}:{H}:{FX}:{FY}:color=#1c2733[bg];[bg][1:v]overlay=0:0:shortest=1[v]",
                       "-map", "[v]", "-map", "2:a", "-t", f"{TOTAL:.2f}", "-c:v", "libx264", "-preset", "medium", "-crf", "19",
                       "-pix_fmt", "yuv420p", "-r", str(FPS), "-af", "loudnorm=I=-14:TP=-1.5:LRA=11", "-ar", str(SR),
                       "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", str(final)], stdin=subprocess.PIPE)
for n in range(int(TOTAL * FPS)):
    ff.stdin.write(frame(n / FPS).tobytes())
ff.stdin.close()
ff.wait()
assert ff.returncode == 0, "encode failed"

marks = [0.5, s1 + 1.5, s3 + 0.8, INTRO_END + 0.25, S["teach"]["start"] + 0.3] + [round(s["start"] + 4.5, 1) for s in timeline[1:]] + \
        [round(s["start"] + s["end"], 1) / 2 for s in timeline[1:]] + [ENDCARD + 1, CLOSING + 1] + \
        ([HAND[0] + 0.25, HAND[0] + 0.8] if HAND else []) + [c + 0.7 for c in CRIT_T] + \
        [S[k]["start"] + 1.2 for k in STEP_IDS] + [JUDGE_T[2] + 0.6, TECH_T[4] + 0.5, TECH_T[-1] + 0.6] + \
        [CATCH - 0.25, CATCH + 0.9] + ([HAND2[0] + 0.8] if HAND2 else []) + \
        [x + 0.6 for c in SAVE_CARDS for x in c["col_t"]] + [c["strip_t"] + 0.6 for c in SAVE_CARDS] + \
        [S[k]["end"] - 1.0 for k in ("result", "judge_res", "final")]
for sec in sorted(set(round(m, 1) for m in marks)):
    if sec < TOTAL:
        sh("ffmpeg", "-y", "-ss", str(sec), "-i", str(final), "-frames:v", "1", str(OUT / f"frame_{sec:05.1f}.png"))
sh("ffmpeg", "-y", "-i", str(final), "-vf", "fps=1/6,scale=384:-1,tile=5x6", "-frames:v", "1", str(OUT / "sheet.png"))
(OUT / "timeline.json").write_text(json.dumps({"total": TOTAL, "scenes": [{k: v for k, v in s.items() if k != "file"} for s in timeline],
                                               "captions": CAPS, "clicks": CLICKS}, indent=1, default=str), encoding="utf-8")
print("video:", final, f"{duration(final):.1f}s")
