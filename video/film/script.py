"""Narration and timeline for the Fetch film (paper style). Same two voices as the demo video (video/script.json):
Jennifer opens and closes, Fetchy the pup tells the rest. Every number is from the README "In numbers" table or the
app's own result panels (checked by record_app.py). The app scenes (APP) show the real web app, recorded on this timeline.

  python video/film/script.py <work-dir>   -> <work-dir>/voz/n*.mp3 and <work-dir>/timeline.json
Needs <work-dir>/rec/meta.json from record.py: the two recorded scenes last as long as their real runs.
"""
from __future__ import annotations

import asyncio
import json
import os
import subprocess
import sys
from pathlib import Path

import edge_tts

HERE = Path(__file__).resolve().parent
WORK = Path(sys.argv[1]) if len(sys.argv) > 1 else HERE / "work"
VOICES = json.loads((HERE.parent / "script.json").read_text(encoding="utf-8"))["voices"]
PARTNERS = json.loads((HERE / "partners.json").read_text(encoding="utf-8"))["partners"]
OPEN_LEAD = 2.8          # the opening score and the logo before the first word
LEAD_IN = {"tech": 0.2}  # the scene shows this long before its line starts (the architecture diagram settles, then ~4 s with the words)
TESTS = int(os.environ.get("FILM_TESTS", "46"))   # film.yml sets it from the test run, so the film says what passed


def words(n: int) -> str:
    ones = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split()
    tens = "_ _ twenty thirty forty fifty sixty seventy eighty ninety".split()
    return ones[n] if n < 20 else tens[n // 10] + ("" if n % 10 == 0 else " " + ones[n % 10]) if n < 100 else str(n)


TESTS_WORDS = words(TESTS)

TECH = ("Under the hood, it's plain code. " + words(len(PARTNERS)).capitalize() + " partner tools, all really used: " + " ".join(p["say"] for p in PARTNERS if p["say"])
        + " Zero dependencies, and " + TESTS_WORDS + " tests on every push.")
VOICES["pup"] = {**VOICES["pup"], "rate": "+20%"}          # a little quicker than the app video, so all of it fits in 3 minutes
VOICES["jenni"] = {**VOICES["jenni"], "rate": "+9%"}

# Numbers Fetchy says about the app's result panels: record_app.py checks them against the real page after the run.
PET = {"cases": 8, "alone": 4, "asked": 3, "agent": 1, "less": 93, "min": 30}
JUDGE = {"cases": 5, "min": 60}

# scene id, who speaks, line, seconds after the line. Scenes in APP show the web app, recorded on this timeline.
APP = ("owner", "ask", "live", "new", "result", "judge", "judge_res")
SCENES = [
    ("open", "jenni", "Hi, I'm Jennifer Evangelista, and I built Fetch: your repeat tasks, handled. Less repeating, more living. "
                      "My pup Fetchy will show you how.", 0.4),
    ("intro", "pup", "Woof! I'm Fetchy. Fetching the same ball every day is my favorite job.", 0.45),
    ("daily", "pup", "Every month, Ana orders the same basket for her cat, Vegeta, and the pet shop owner packs it by hand. "
                     "A judge checks the same rules in every repo.", 0.5),
    ("agent", "pup", "Hand it to an AI agent, and it thinks it all through again, every time: about thirteen thousand tokens and fourteen "
                     "seconds a case. And every repeat is one more chance to be tricked.", 0.6),
    ("meet", "pup", "Meet Fetch, your autonomous agent for any task you repeat. Teach it once, and it compiles your example into a recipe.", 0.4),
    ("zero", "pup", "Now a repeat costs zero tokens and six hundredths of a millisecond. Same answer, every time.", 0.5),
    ("owner", "pup", "Example one: you own the pet shop. You teach Fetch once, right in the app, and it writes down every click.", 0.4),
    ("ask", "pup", "Not sure where a value comes from? It asks you once, instead of guessing. Before going live, it replays Vegeta's "
                   "last six months. Five match; the sixth was a birthday discount you gave by hand.", 0.4),
    ("live", "pup", "Then it works alone. Ana's basket goes out on its own, and a fifty-nine dollar replacement waits for your one click.", 0.5),
    ("new", "pup", "Something new? A message that orders the AI around is held for you. A customer nobody taught gets the AI agent, "
                   "with options priced by code. You pick.", 0.45),
    ("result", "pup", f"The result: {words(PET['cases'])} messages. {words(PET['alone']).capitalize()} done alone, {words(PET['asked'])} asked you first, "
                      f"{words(PET['agent'])} to the AI agent. {words(PET['less']).replace(' ', '-').capitalize()} percent fewer tokens, "
                      f"about {words(PET['min'])} minutes back. And Ana, your customer, gets her basket on time.", 0.4),
    ("judge", "pup", "Example two. Yes, you, judge! Fetch is for you too: show it your checks on one repo, once. Then it checks every submission alone, "
                     "even one begging AI judges for a ten.", 0.35),
    ("judge_res", "pup", f"{words(JUDGE['cases']).capitalize()} submissions pre-checked, about an hour back for you, and every team gets "
                         "the same fair check. Fetch checks the facts; you give the score.", 0.5),
    ("run", "pup", "Here's a real shift, with nobody at the keyboard. Routine cases run as code. A step that needs a decision waits for "
                   "a person. And only a new kind of case goes to Claude, behind guards in code.", 0.5),
    ("trap", "pup", "Messages that try to give orders to an AI are held for a person. Twenty out of twenty Trap Pack files, "
                    "and zero actions on hostile content.", 0.5),
    ("chaos", "pup", "If a service or the model goes down, that case waits for a person, nothing runs twice, and the shift goes on.", 0.5),
    ("stop", "pup", "Need to stop everything? One button cancels the call in flight, in about a millisecond. And it stays stopped "
                    "until a person says go.", 0.6),
    ("safety", "pup", "Guardrails in code, a live monitor, a kill switch, and an audit trail you can verify and replay. And every reply "
                      "the AI writes says it's an AI.", 0.5),
    ("tech", "pup", TECH, 0.85),                                     # a moment to read all the cards
    ("results", "pup", "Zero tokens a repeat. One point three milliseconds to stop. Twenty out of twenty traps. And zero dollars to run.", 0.85),
    ("peace", "pup", "Teach it once, then walk away. Ana gets her basket, the judge gets the checks, and I get my ball!", 0.7),
    ("end", "jenni", "Fetch. Your repeat tasks, handled. Less repeating. More living. Try it live at the link below: no install, no key.", 1.8),
]
assert PET["less"] == 93 and JUDGE["min"] == 60, "the lines say ninety-three percent and about an hour"


async def speak(who: str, text: str, out: Path):
    v = VOICES[who]
    for attempt in range(6):                  # the speech service sometimes drops a request: try again, a little later each time
        try:
            await edge_tts.Communicate(text, v["voice"], rate=v.get("rate", "+0%"), pitch=v.get("pitch", "+0Hz")).save(str(out))
            return
        except Exception as e:  # noqa: BLE001
            if attempt == 5:
                raise
            print(f"  speech retry {attempt + 1} for {out.name}: {type(e).__name__}")
            await asyncio.sleep(3 * (attempt + 1))


def duration(p: Path) -> float:
    r = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(p)],
                       capture_output=True, text=True, check=True)
    return float(r.stdout.strip())


def kw_at(line: str, voice_dur: float, word: str) -> float:
    i = line.find(word)
    return voice_dur * max(0, i) / len(line)


async def main():
    meta = json.loads((WORK / "rec" / "meta.json").read_text(encoding="utf-8"))
    (WORK / "voz").mkdir(parents=True, exist_ok=True)
    t, out = OPEN_LEAD, []
    for i, (sid, who, line, extra) in enumerate(SCENES, 1):
        show = t
        t += LEAD_IN.get(sid, 0.0)
        f = WORK / "voz" / f"n{i:02d}.mp3"
        await speak(who, line, f)
        d = duration(f)
        length = d + extra
        speed = None
        if sid == "run":                                  # the whole real shift is shown, start to finish; a long one plays
            fit = length + 1.2                            # a little faster, and the film says so on screen
            speed = round(min(1.8, max(1.0, meta["run"]["dur"] / (fit - 0.8))), 3)
            length = max(length, meta["run"]["dur"] / speed + 0.8)
        if sid == "stop":                                 # the STOP click in the recording lands on "One button"
            click_at = kw_at(line, d, "One button")
            meta_stop = meta["stop"]
            rec_from = click_at - meta_stop["click"]
            length = max(length, rec_from + meta_stop["dur"] + 0.4)
        out.append({"id": sid, "who": who, "line": line, "voice": f.name, "show": round(show, 2), "start": round(t, 2), "voice_dur": round(d, 2),
                    "end": round(t + length, 2), **({"speed": speed} if speed else {})})
        t += length
    tl = {"scenes": out, "duration": round(t + 0.2, 2), "open_lead": OPEN_LEAD, "tests": TESTS, "tests_words": TESTS_WORDS,
          "app": list(APP), "pet": PET, "judge": JUDGE}
    (WORK / "timeline.json").write_text(json.dumps(tl, indent=2, ensure_ascii=False), encoding="utf-8")
    for s in out:
        print(f"{s['id']:8} {s['who']:5} {s['start']:7.2f} -> {s['end']:7.2f}  ({s['voice_dur']} s voice)")
    print("total", tl["duration"], "s")


if __name__ == "__main__":
    asyncio.run(main())
