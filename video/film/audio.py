"""Mix for the Fetch film, the Night Guard way: a short original opening score, a soft original minor bed under the
problem, then "Funkorama" (Kevin MacLeod, CC BY 4.0) from the moment Fetch appears to the end, ducked under the voices.
Every effect is a pure tone (pop, toc, chime, sine sweep, sine thud): no noise, no hiss, no static. 48 kHz.

  FILM_WORK=<work-dir> python video/film/audio.py   -> <work-dir>/mix.wav, <work-dir>/noise_check.json
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

import numpy as np
import soundfile as sf

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from film import CALLOUTS, DUR, MUSIC_SWITCH, PARTNERS, S, WORK, app_meta, hand_at, kw, rec_meta, timeline  # noqa: E402

SR = 48000; N = int(SR * DUR)
FUNK = HERE.parent / "music" / "Funkorama.mp3"


def T(s): return int(s * SR)
def tt(d): return np.arange(int(d * SR)) / SR
def hz(m): return 440.0 * 2 ** ((m - 69) / 12)
def lpf(x, k):
    k = max(1, int(k)); c = np.cumsum(np.concatenate([np.zeros(k), x])); return (c[k:] - c[:-k]) / k


def load(p):
    tmp = WORK / "_tmp_mix.wav"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(p), "-ac", "1", "-ar", str(SR), str(tmp)], check=True)
    a, _ = sf.read(tmp, dtype="float64"); tmp.unlink(); return a


def add(buf, t0, s, g=1.0):
    i = T(t0)
    if i >= len(buf) or i + len(s) <= 0: return
    if i < 0: s = s[-i:]; i = 0
    j = min(len(buf), i + len(s)); buf[i:j] += s[: j - i] * g


# ---- tonal effects (pure tones only)
def pop(): t = tt(0.18); return np.sin(2 * np.pi * (700 + 900 * t) * t) * np.exp(-t * 28) * 0.5
def thud(): t = tt(0.35); return np.sin(2 * np.pi * (90 + 120 * np.exp(-t * 25)) * t) * np.exp(-t * 12)
def bloop(): t = tt(0.4); return np.sin(2 * np.pi * (260 * t + 743 * t * t)) * np.minimum(1, t / 0.01) * np.exp(-t * 8) * 0.6
def chime(f0=1320): t = tt(0.6); return sum(np.sin(2 * np.pi * f0 * m * t) / m for m in (1, 2, 3)) * np.exp(-t * 5) * 0.25
def swish(): t = tt(0.25); return np.sin(2 * np.pi * (500 * t + 2000 * t * t)) * np.sin(np.pi * t / 0.25) ** 2 * 0.3
def tick(f=2400): t = tt(0.05); return np.sin(2 * np.pi * f * t) * np.exp(-t * 120) * 0.4
def toc(): t = tt(0.12); return np.sin(2 * np.pi * 520 * t) * np.exp(-t * 45) * 0.5
def uhoh():
    a = tt(0.22); b = tt(0.34)
    n1 = np.sin(2 * np.pi * 523 * a) * np.exp(-a * 6); n2 = np.sin(2 * np.pi * 392 * b) * np.exp(-b * 5)
    return np.concatenate([n1, n2]) * 0.35


def piano(m, d=1.2, g=0.08):
    t = tt(d); return sum(np.sin(2 * np.pi * hz(m) * h * t) / h ** 1.5 for h in (1, 2, 3)) * np.exp(-t * 2.6) * g


# ---- original opening score: a bright C major jingle (piano arpeggio, bell, soft pad)
def opening(dur):
    out = np.zeros(T(dur))
    for i, m in enumerate([60, 64, 67, 72, 76]):
        add(out, 0.15 + i * 0.22, piano(m, 1.6, 0.11))
    add(out, 1.5, chime(1047), 0.9); add(out, 1.62, chime(1568), 0.7)
    prog = [[60, 64, 67], [65, 69, 72], [67, 71, 74], [60, 64, 67]]
    for k, ch in enumerate(prog):
        t0 = 2.0 + k * 2.0
        t = tt(2.3); env = np.minimum(1, t / 0.4) * np.clip((2.3 - t) / 0.6, 0, 1)
        add(out, t0, sum(np.sin(2 * np.pi * hz(x) * t) + 0.3 * np.sin(4 * np.pi * hz(x) * t) for x in ch) * env * 0.035)
        add(out, t0, np.sin(2 * np.pi * hz(ch[0] - 24) * t) * env * 0.1)
        for b, x in enumerate([ch[0] + 12, ch[2] + 12, ch[1] + 12, ch[2] + 12]):
            add(out, t0 + b * 0.5, piano(x, 0.9, 0.05))
    return out


# ---- original minor bed for the problem act (Am - F - Dm - E, strings + slow piano + a soft clock)
def drama(dur):
    out = np.zeros(T(dur))
    prog = [(57, [57, 60, 64]), (53, [53, 57, 60]), (50, [50, 53, 57]), (52, [52, 56, 59])]
    for k in range(int(dur / 4.0) + 1):
        root, ch = prog[k % 4]; t0 = k * 4.0; t = tt(4.6)
        env = np.minimum(1, t / 1.2) * np.clip((4.6 - t) / 0.8, 0, 1)
        add(out, t0, sum(np.sin(2 * np.pi * hz(x) * (1 + dt) * t) + 0.35 * np.sin(4 * np.pi * hz(x) * (1 + dt) * t)
                         for x in ch for dt in (-0.003, 0.003)) * env * 0.05)
        add(out, t0, np.sin(2 * np.pi * hz(root - 24) * t) * env * 0.12)
        for b, x in enumerate([ch[0] + 12, ch[2] + 12, ch[1] + 12, ch[2] + 12]):
            add(out, t0 + b * 1.0, piano(x, 1.6, 0.07))
    for i in range(int(dur / 0.5)):                       # the clock of the same task, every day
        add(out, i * 0.5, tick(1800 if i % 2 else 1500), 0.25)
    return out


def main():
    voice = np.zeros(N); sfx = np.zeros(N)
    for s in timeline()[0].values():
        v = load(WORK / "voz" / s["voice"]); add(voice, s["start"], v / (np.abs(v).max() + 1e-9) * 0.9)

    # effects, scene by scene
    add(sfx, 1.5, bloop(), 0.8); add(sfx, 1.62, pop(), 0.6)
    a = S("intro")["start"]; add(sfx, a + 0.2, chime(1320), 0.8); add(sfx, kw("intro", "every day"), thud(), 0.7)
    for i in range(12):
        ti = a + 1.0 + (i + 1) * np.pi / 4.2
        if ti < S("intro")["end"]: add(sfx, ti, toc(), 0.35)
    for key, off in (("Ana", 0), ("Ana", 1.2), ("A judge", 0), ("every repo", 0)):
        add(sfx, kw("daily", key, off), pop(), 0.7)
    a = S("agent")["start"]; add(sfx, kw("agent", "thirteen", 1.6), thud()); add(sfx, kw("agent", "fourteen", -0.3), thud(), 0.7)
    add(sfx, kw("agent", "tricked", -0.6), pop()); add(sfx, kw("agent", "tricked"), uhoh())
    a = S("meet")["start"]; add(sfx, a + 0.85, bloop()); add(sfx, a + 0.95, chime(880)); add(sfx, a + 1.1, chime(1320))
    t1 = kw("meet", "Teach it once")
    for i in range(3): add(sfx, t1 + 0.6 + i * 0.6, toc(), 0.8)
    add(sfx, kw("meet", "recipe", -0.8), swish()); add(sfx, kw("meet", "recipe", 0.7), thud(), 0.8)
    add(sfx, S("zero")["start"] + 0.4, swish(), 0.7); add(sfx, kw("zero", "zero tokens", -0.2), thud()); add(sfx, kw("zero", "six"), chime(1568), 0.8)
    for i in range(3): add(sfx, kw("zero", "Same answer") + 0.3 + i * 0.25, pop(), 0.6)
    # the app scenes: the tape, each press of the app's button (a soft toc), and what appears beside the app
    add(sfx, timeline()[1]["app"] and S(timeline()[1]["app"][0])["start"] - 0.5, swish(), 0.7)
    for c in app_meta().get("clicks", []): add(sfx, c, toc(), 0.5)
    for sc, word, kind, big, _ in CALLOUTS:
        t0 = kw(sc, word, -0.15)
        if kind == "stamp": add(sfx, t0, thud(), 0.75)
        elif kind == "check": add(sfx, t0, pop(), 0.6)
        else: add(sfx, t0, chime(1319), 0.8)
    add(sfx, S("judge")["start"], swish(), 0.7)
    h0 = hand_at(0)[0]; add(sfx, h0, pop(), 0.9); add(sfx, h0 + 0.05, chime(1760), 0.8)          # the hand pops out at the judge
    a = S("run")["start"]; add(sfx, a, swish(), 0.8); add(sfx, a + 1.0, thud(), 0.7)
    end_rec = a + 0.5 + rec_meta().get("run", {}).get("dur", 18) / S("run").get("speed", 1.0) - 0.6
    add(sfx, end_rec, chime(1568), 0.8); add(sfx, end_rec + 0.12, chime(2093), 0.6)
    a = S("trap")["start"]
    for i in range(4): add(sfx, a + 0.3 + i * 0.8, pop(), 0.6); add(sfx, a + 0.8 + i * 0.8, thud(), 0.6)
    add(sfx, kw("trap", "Twenty"), chime(1320))
    a = S("chaos")["start"]; add(sfx, a + 0.3, thud(), 0.7); add(sfx, kw("chaos", "model"), thud(), 0.7)
    add(sfx, kw("chaos", "waits for a person", -0.4), pop()); add(sfx, kw("chaos", "nothing runs twice"), pop(), 0.7)
    add(sfx, kw("chaos", "shift goes on"), chime(1568))
    add(sfx, S("stop")["start"], swish(), 0.7); add(sfx, kw("stop", "One button"), thud()); add(sfx, kw("stop", "One button", 0.3), chime(1760), 0.9)
    for key in ("Guardrails", "live monitor", "kill switch", "audit trail"): add(sfx, kw("safety", key, -0.2), swish())
    add(sfx, kw("safety", "says it's", 0.2), thud(), 0.8)
    s = S("tech")
    add(sfx, s.get("show", s["start"]), swish(), 0.8)                                            # the architecture diagram
    for i, p in enumerate(PARTNERS):
        add(sfx, kw("tech", p["name"], -0.15) if p["name"] in s["line"] else s["start"] + 0.5 + i * 1.2, swish())
    add(sfx, kw("tech", "Zero dependencies"), chime(1175), 0.7); add(sfx, kw("tech", timeline()[1].get("tests_words", "forty six")), chime(1397), 0.7)
    add(sfx, s["start"] + s["voice_dur"] - 0.4, thud(), 0.8)
    for i, key in enumerate(("Zero tokens", "One point three", "Twenty out", "zero dollars")):
        add(sfx, kw("results", key, -0.2), chime(1047 + 130 * i), 0.7)
    for i in range(5): add(sfx, S("results")["start"] + 0.9 + i * 0.75, pop(), 0.5)          # the five judging criteria
    add(sfx, S("peace")["start"] + 0.2, chime(1568), 0.7)
    a = S("end")["start"]; add(sfx, a, chime(880), 1.0); add(sfx, a + 0.15, chime(1320), 1.0)

    # music: opening score, then a light Funkorama under Fetchy's hello, the minor bed for the problem, Funkorama from "Meet Fetch"
    fk = load(FUNK)
    while len(fk) < N: fk = np.concatenate([fk, fk])
    fk = fk[:N] / (np.abs(fk).max() + 1e-9)
    op = np.zeros(N); o = opening(S("intro")["start"] + 1.5)[:N]; op[:len(o)] = o; op /= (np.abs(op).max() + 1e-9)
    ds = T(max(0.0, S("daily")["start"] - 0.6)); dr = np.zeros(N); dd = drama(MUSIC_SWITCH - S("daily")["start"] + 3.5)[: N - ds]
    dr[ds:ds + len(dd)] = dd; dr /= (np.abs(dr).max() + 1e-9)
    tsec = np.arange(N) / SR
    x_op = np.clip((tsec - S("intro")["start"]) / 1.5, 0, 1)                 # opening -> light funk
    x_dr = np.clip((tsec - (S("daily")["start"] - 0.6)) / 1.2, 0, 1)          # light funk -> minor bed
    x_fk = np.clip((tsec - MUSIC_SWITCH) / 2.0, 0, 1)                         # minor bed -> Funkorama
    music = op * (1 - x_op) * 0.22 + fk * x_op * (1 - x_dr) * 0.13 + dr * x_dr * (1 - x_fk) * 0.5 + fk * x_fk * 0.30
    duck = lpf((np.abs(voice) > 0.02).astype(float), SR // 4); duck = 1 - 0.55 * np.clip(duck * 3, 0, 1)
    fade = np.ones(N); fade[T(DUR - 2.5):] = np.linspace(1, 0, N - T(DUR - 2.5))
    mix = voice + sfx * 0.7 + music * duck * fade
    mix = np.tanh(mix * 0.9) / np.tanh(0.9); mix = mix / np.abs(mix).max() * 0.95
    sf.write(WORK / "mix.wav", np.stack([mix, mix], 1), SR)
    sf.write(WORK / "sfx.wav", sfx / (np.abs(sfx).max() + 1e-9) * 0.9, SR)

    # noise check on the effects: a pure tone has a spiky spectrum (low flatness); hiss or static is flat (near 1)
    win = 2048; worst = 0.0; loud = 0
    for i in range(0, N - win, win):
        seg_ = sfx[i:i + win]
        if np.sqrt(np.mean(seg_ ** 2)) < 0.01: continue
        loud += 1
        p = np.abs(np.fft.rfft(seg_ * np.hanning(win))) ** 2 + 1e-12
        flat = float(np.exp(np.mean(np.log(p))) / np.mean(p)); worst = max(worst, flat)
    rep = {"effect_windows": loud, "max_spectral_flatness": round(worst, 4), "limit": 0.2, "sample_rate": SR, "duration_s": DUR}
    (WORK / "noise_check.json").write_text(json.dumps(rep, indent=1), encoding="utf-8")
    print("mix ok", DUR, "s |", rep)
    assert worst < 0.2, f"an effect sounds like noise (flatness {worst:.3f})"


if __name__ == "__main__":
    main()
