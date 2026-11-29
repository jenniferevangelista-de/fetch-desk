"""Hand-drawn paper style for the Fetch film: the same primitives and palette as the Night Guard film.

Ink lines are re-jittered on twos (12 drawings a second), so the drawing "boils" like ink on paper.
Fonts: Anton (condensed titles and numbers) and Kalam Bold (handwriting), both SIL OFL, from FILM_FONTS.
"""
from __future__ import annotations

import math
import os
import random
from functools import lru_cache
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

W, H, FPS = 1920, 1080, 24
INK = (34, 30, 38); RED = (214, 52, 52); PAPER = (247, 242, 230)
NIGHT = (38, 50, 108); MOON = (255, 211, 110); GREEN = (52, 160, 100); WHITE = (255, 255, 255)
SOFT = (120, 112, 125); CREAM = (255, 252, 242); LIME = (205, 235, 59); PURPLE = (120, 70, 160)

FONT_DIR = Path(os.environ.get("FILM_FONTS", "/tmp/filmfonts"))
# role -> (file, size factor). "impact" = condensed titles and numbers, "hand" = handwriting, "sym" = symbols, "mono" = terminal
FONTS = {"impact": [("Anton-Regular.ttf", 1.0)], "hand": [("Kalam-Bold.ttf", 1.06)],
         "sym": [("DejaVuSans.ttf", 1.0), ("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 1.0), ("C:/Windows/Fonts/seguisym.ttf", 1.0)],
         "mono": [("DejaVuSansMono-Bold.ttf", 1.0), ("/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf", 1.0), ("C:/Windows/Fonts/consolab.ttf", 1.0)]}


@lru_cache(maxsize=64)
def font(role: str, size: int):
    for name, k in FONTS[role]:
        p = Path(name) if os.path.isabs(name) else FONT_DIR / name
        if p.exists():
            return ImageFont.truetype(str(p), max(1, round(size * k)))
    raise FileNotFoundError(f"no font for {role} in {FONT_DIR}")


def clamp(v, a=0.0, b=1.0): return max(a, min(b, v))
def seg(t, a, b): return clamp((t - a) / (b - a)) if b > a else float(t >= a)
def eout(k): k = clamp(k); return 1 - (1 - k) ** 3
def eio(k): k = clamp(k); return k * k * (3 - 2 * k)
def dr(t): return int(t * 12)  # drawing index (on twos)


# ------------------------------------------------------------------ hand-drawn primitives
def jit(p, t, seed, a=1.6):
    r = random.Random(hash((dr(t), seed, round(p[0]), round(p[1]))) & 0xFFFFFFFF)
    return (p[0] + r.uniform(-a, a), p[1] + r.uniform(-a, a))


def wline(d, pts, t, seed=0, w=7, col=INK, a=1.6):
    """Wobbly ink line through pts, re-jittered every drawing."""
    out = []
    for i in range(len(pts) - 1):
        (x0, y0), (x1, y1) = pts[i], pts[i + 1]; n = max(2, int(math.hypot(x1 - x0, y1 - y0) / 28))
        for j in range(n):
            k = j / n; out.append(jit((x0 + (x1 - x0) * k, y0 + (y1 - y0) * k), t, seed + i * 31 + j, a))
    out.append(jit(pts[-1], t, seed + 999, a))
    d.line(out, fill=col, width=w, joint="curve")
    for p in (out[0], out[-1]): d.ellipse((p[0] - w / 2, p[1] - w / 2, p[0] + w / 2, p[1] + w / 2), fill=col)


def wrect(d, x0, y0, x1, y1, t, seed, w=6, col=INK, fill=None):
    if fill: d.rectangle((x0, y0, x1, y1), fill=fill)
    wline(d, [(x0, y0), (x1, y0), (x1, y1), (x0, y1), (x0, y0)], t, seed, w, col)


def wcircle(d, cx, cy, r, t, seed, w=7, col=INK, fill=None):
    pts = [(cx + r * math.cos(a), cy + r * math.sin(a)) for a in np.linspace(0, 2 * math.pi, 26)]
    pts = [jit(p, t, seed + i, 1.4) for i, p in enumerate(pts)]
    if fill: d.polygon(pts, fill=fill)
    d.line(pts + [pts[0]], fill=col, width=w, joint="curve")


@lru_cache(maxsize=1)
def paper():
    rng = np.random.default_rng(3)
    a = np.ones((H, W, 3), np.float32) * np.array(PAPER, np.float32)
    lo = rng.normal(0, 1, (H // 40, W // 40)).astype(np.float32)
    lo = np.array(Image.fromarray(((lo + 3) * 40).clip(0, 255).astype(np.uint8)).resize((W, H), Image.BICUBIC), np.float32) / 40 - 3
    a += (lo * 3 + rng.normal(0, 1, (H, W)) * 2.5)[..., None]
    y, x = np.ogrid[:H, :W]; v = np.sqrt(((x - W / 2) / (W / 2)) ** 2 + ((y - H / 2) / (H / 2)) ** 2)
    a *= (1 - 0.18 * np.clip(v - 0.6, 0, 1))[..., None]
    return Image.fromarray(a.clip(0, 255).astype(np.uint8))


def text(d, s, x, y, size, col=INK, anchor="mm", role="hand"):
    d.text((x, y), s, font=font(role, size), fill=col, anchor=anchor)


def poof(d, t, cx, cy, k):
    if k <= 0 or k >= 1: return
    r = random.Random(7)
    for i in range(10):
        a = i / 10 * 2 * math.pi; rr = 40 + 160 * eout(k); s = (60 - 40 * k) * r.uniform(0.7, 1.2)
        x, y = cx + rr * math.cos(a), cy + rr * math.sin(a) * 0.7
        wcircle(d, x, y, s, t, 300 + i, 5, fill=WHITE)


# ------------------------------------------------------------------ stick figures (same rig as Night Guard)
def stick(d, t, hip, s=1.0, lean=0.0, armL=(200, 250), armR=(-20, 70), legL=(100, 90), legR=(80, 90),
          m=0.0, mood="normal", look=0.0, seed=1):
    """Angles in degrees (0 = right, 90 = down). arm=(upper, fore), leg=(thigh, shin). Returns (hand_L, hand_R, head, r)."""
    hx, hy = hip; L = 95 * s
    def p(o, ang, ln): a = math.radians(ang); return (o[0] + ln * math.cos(a), o[1] + ln * math.sin(a))
    neck = p((hx, hy), -90 + lean, 1.25 * L)
    head = p(neck, -90 + lean, 0.55 * L); hr = 0.5 * L
    lw = max(4, int(8 * s))
    wline(d, [(hx, hy), neck], t, seed, lw)
    hands = []
    for i, (a1, a2) in enumerate((armL, armR)):
        e = p(neck, a1, 0.62 * L); h = p(e, a2, 0.6 * L); wline(d, [neck, e, h], t, seed + 10 + i, lw); hands.append(h)
    for i, (a1, a2) in enumerate((legL, legR)):
        k = p((hx, hy), a1, 0.75 * L); f = p(k, a2, 0.75 * L); wline(d, [(hx, hy), k, f], t, seed + 20 + i, lw)
    wcircle(d, head[0], head[1], hr, t, seed + 30, lw, fill=PAPER)
    ex = head[0] + look * hr * 0.35; ey = head[1] - hr * 0.12
    for sx in (-0.32, 0.32):
        cx = ex + sx * hr
        if mood == "sad": wline(d, [(cx - 10 * s, ey - 2), (cx + 10 * s, ey + 4)], t, seed + 40, max(3, int(6 * s)))
        elif mood == "happy": d.arc((cx - 12 * s, ey - 8 * s, cx + 12 * s, ey + 10 * s), 200, 340, fill=INK, width=max(3, int(6 * s)))
        else: d.ellipse((cx - 7 * s, ey - 7 * s, cx + 7 * s, ey + 7 * s), fill=INK)
    my = head[1] + hr * 0.38
    if m > 0.05:
        d.ellipse((ex - (16 + 6 * m) * s, my - (6 + 12 * m) * s, ex + (16 + 6 * m) * s, my + (8 + 16 * m) * s), fill=INK)
    elif mood == "sad": d.arc((ex - 20 * s, my, ex + 20 * s, my + 22 * s), 200, 340, fill=INK, width=max(3, int(6 * s)))
    else: d.arc((ex - 22 * s, my - 16 * s, ex + 22 * s, my + 14 * s), 20, 160, fill=INK, width=max(3, int(6 * s)))
    return hands[0], hands[1], head, hr


def desk_set(d, t, glow=1.0, x=0):
    wline(d, [(560 + x, 760), (1240 + x, 760)], t, 101, 9)
    wline(d, [(600 + x, 760), (600 + x, 960)], t, 102, 8); wline(d, [(1200 + x, 760), (1200 + x, 960)], t, 103, 8)
    wline(d, [(80, 960), (1840, 960)], t, 104, 6)
    wrect(d, 790 + x, 738, 960 + x, 758, t, 105, 5, fill=(225, 225, 225))
    wline(d, [(640 + x, 812), (790 + x, 812)], t, 106, 8)
    wline(d, [(650 + x, 812), (650 + x, 960)], t, 107, 7); wline(d, [(780 + x, 812), (780 + x, 960)], t, 108, 7)
    wline(d, [(650 + x, 812), (640 + x, 660)], t, 109, 7)
    fill = tuple(int(a * (1 - glow) + b * glow) for a, b in zip((230, 236, 245), (150, 210, 255)))
    wrect(d, 860 + x, 470, 1180 + x, 690, t, 110, 8, fill=fill)
    wline(d, [(1020 + x, 690), (1020 + x, 760)], t, 111, 8); wline(d, [(960 + x, 760), (1080 + x, 760)], t, 112, 8)


def bubble(d, t, x, y, s, seed, k=1.0, who="", col=WHITE, size=40, tcol=INK):
    if k <= 0: return
    f = font("hand", size); w = d.textlength(s, font=f) + 60; h = size + 50
    sc = eout(k); w2, h2 = w * sc, h * sc
    wrect(d, x, y, x + w2, y + h2, t, seed, 5, fill=col)
    wline(d, [(x + 30 * sc, y + h2), (x + 18 * sc, y + h2 + 26 * sc), (x + 56 * sc, y + h2)], t, seed + 7, 5)
    if k >= 0.6:
        if who: text(d, who, x + 14, y - 22, 26, SOFT, "lm")
        text(d, s, x + 30, y + h / 2, size, tcol, "lm")


def check(d, t, x, y, k, label, seed, size=38, col=INK):
    wrect(d, x, y - 22, x + 44, y + 22, t, seed, 5, fill=WHITE)
    if k > 0:
        wline(d, [(x + 8, y), (x + 20, y + 14), (x + 20 + 30 * eout(k), y + 14 - 40 * eout(k))], t, seed + 3, 7, GREEN)
    text(d, label, x + 70, y, size, col, "lm")


def stamp(img, s, cx, cy, ang, col=RED, size=80):
    f = font("impact", size); w = int(ImageDraw.Draw(img).textlength(s, font=f)) + 70
    im = Image.new("RGBA", (w, size + 50), (0, 0, 0, 0))
    dd = ImageDraw.Draw(im); dd.rectangle((6, 6, im.width - 6, im.height - 6), outline=col + (255,), width=8)
    dd.text((im.width / 2, im.height / 2), s, font=f, fill=col + (255,), anchor="mm")
    im = im.rotate(ang, expand=True, resample=Image.BICUBIC); img.paste(im, (int(cx - im.width / 2), int(cy - im.height / 2)), im)


def card(d, t, x, y, k, title, l1, l2, col, seed, w0=560, h0=330, tsize=66):
    """Partner / feature card: cream paper, coloured bar on top, title in its colour (Night Guard tech cards)."""
    if k <= 0: return
    s = eout(k); w, h = w0 * s, h0 * s; cx, cy = x + w0 / 2, y + h0 / 2
    wrect(d, cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2, t, seed, 7, fill=CREAM)
    if k > 0.7:
        d.rectangle((cx - w / 2 + 8, cy - h / 2 + 8, cx + w / 2 - 8, cy - h / 2 + 22), fill=col)
        def fit(s, size, role="hand"):                     # shrink a line until it fits inside the card
            while size > 14 and d.textlength(s, font=font(role, size)) > w0 - 44: size -= 1
            return size
        text(d, title, cx, cy - h0 * 0.21, fit(title, tsize, "impact"), col, "mm", "impact")
        text(d, l1, cx, cy + h0 * 0.07, fit(l1, int(tsize * 0.55)), INK); text(d, l2, cx, cy + h0 * 0.25, fit(l2, int(tsize * 0.5)), SOFT)


def ball(d, t, cx, cy, r, seed=50, lw=6):
    """Fetch's tennis ball: lime with two white seams, inked outline."""
    wcircle(d, cx, cy, r, t, seed, lw, fill=LIME)
    for sgn in (-1, 1):
        pts = [(cx + r * 0.85 * math.cos(a), cy + sgn * (r * 0.55 - r * 0.25 * math.sin(a) ** 2)) for a in np.linspace(math.pi * 0.85, math.pi * 0.15, 9)]
        d.line([jit(p, t, seed + 40 + i + (20 if sgn > 0 else 0), 1.0) for i, p in enumerate(pts)], fill=WHITE, width=max(3, int(r / 9)), joint="curve")


def taped(img, t, frame, cx, cy, width, rot=-1.5, k=1.0):
    """A real screenshot or recording frame, taped onto the paper (Night Guard style)."""
    if k <= 0 or frame is None: return
    sh = frame.resize((width, int(frame.height * width / frame.width)), Image.BILINEAR)
    cardim = Image.new("RGBA", (sh.width + 28, sh.height + 28), (255, 255, 255, 255))
    cardim.paste(sh, (14, 14))
    ang = rot + (1 - eout(k)) * 8
    cardim = cardim.rotate(ang, expand=True, resample=Image.BICUBIC)
    shadow = Image.new("RGBA", cardim.size, (0, 0, 0, 0)); shadow.putalpha(cardim.split()[3].point(lambda v: v * 0.25))
    y = cy - cardim.height / 2 + (1 - eout(k)) * 120
    img.paste(Image.new("RGB", cardim.size, (90, 80, 70)), (int(cx - cardim.width / 2 + 12), int(y + 14)), shadow)
    img.paste(cardim, (int(cx - cardim.width / 2), int(y)), cardim)
    a = random.Random(9)
    for dx, tr in ((-0.46, -22), (0.45, 18)):
        tape = Image.new("RGBA", (170, 50), (255, 236, 150, 170)).rotate(tr + a.uniform(-3, 3), expand=True)
        img.paste(tape, (int(cx + dx * cardim.width - tape.width / 2), int(y - 4 - tape.height / 2)), tape)


# ------------------------------------------------------------------ Fetchy the pup, hand-drawn
FUR = (233, 196, 143); EAR = (168, 110, 59); MUZ = (247, 230, 200); LINE = (52, 36, 30)
NOSE = (43, 33, 24); MOUTH = (122, 59, 46); TONGUE = (233, 133, 133); BLUSH = (245, 150, 160, 120); COLLAR = RED


def _rot_ellipse(cx, cy, rx, ry, ang, n=36):
    c, s_ = math.cos(ang), math.sin(ang)
    return [(cx + rx * math.cos(2 * math.pi * k / n) * c - ry * math.sin(2 * math.pi * k / n) * s_,
             cy + rx * math.cos(2 * math.pi * k / n) * s_ + ry * math.sin(2 * math.pi * k / n) * c) for k in range(n)]


@lru_cache(maxsize=256)
def _pup(h: int, mq: int, mood: str, blink: bool, wag: int, wave_q: int, with_ball: bool):
    """Fetchy, drawn at 2x and scaled down. Calm eyes: two equal dark ovals looking the same way."""
    SS = 2; k = SS * h / 420.0; m = mq / 10; wave = wave_q / 10
    W_, H_ = int(440 * k), int(440 * k)
    lay = Image.new("RGBA", (W_, H_), (0, 0, 0, 0)); d = ImageDraw.Draw(lay)
    P = lambda x, y: (x * k, y * k)
    B = lambda x0, y0, x1, y1: (x0 * k, y0 * k, x1 * k, y1 * k)
    lw = max(2, int(7 * k))
    d.ellipse(B(100, 410, 330, 432), fill=(0, 0, 0, 40))                                   # soft shadow
    tail = math.radians(-60 + 25 * math.sin(wag / 12 * 2 * math.pi * 2.2))                 # wagging tail
    tx, ty = 300, 350
    d.line([P(tx, ty), P(tx + 70 * math.cos(tail), ty + 70 * math.sin(tail))], fill=LINE, width=int(lw * 3.2))
    d.line([P(tx, ty), P(tx + 66 * math.cos(tail), ty + 66 * math.sin(tail))], fill=EAR, width=int(lw * 2))
    d.ellipse(B(110, 250, 320, 420), fill=FUR, outline=LINE, width=lw)                     # sitting body
    d.ellipse(B(160, 300, 270, 405), fill=MUZ)                                             # chest
    for x0 in (138, 232):                                                                  # front paws
        d.ellipse(B(x0, 388, x0 + 62, 424), fill=FUR, outline=LINE, width=lw)
    if wave > 0:                                                                           # right paw waving hello, raised by the head
        a = math.radians(-20 - 30 * wave + 14 * wave * math.sin(wag / 12 * 2 * math.pi * 3))
        d.polygon([P(*p) for p in _rot_ellipse(306 + 20 * wave, 300 - 95 * wave, 24, 46, a)], fill=FUR, outline=LINE, width=lw)
    for sx in (-1, 1):                                                                     # floppy ears, behind the head
        ex = 215 + sx * 100
        d.polygon([P(*p) for p in _rot_ellipse(ex, 150, 34, 70, math.radians(sx * 18))], fill=EAR, outline=LINE, width=lw)
    d.ellipse(B(110, 40, 320, 250), fill=FUR, outline=LINE, width=lw)                      # head
    d.ellipse(B(160, 150, 270, 236), fill=MUZ)                                             # muzzle
    for ex in (175, 255):                                                                  # calm eyes
        ey = 132
        if blink or mood == "sleep":
            d.arc(B(ex - 16, ey - 6, ex + 16, ey + 14), 20, 160, fill=LINE, width=lw)
        else:
            d.ellipse(B(ex - 10, ey - 13, ex + 10, ey + 13), fill=NOSE)
            d.ellipse(B(ex - 5, ey - 9, ex + 1, ey - 3), fill=WHITE)
    for x0 in (128, 270):
        d.ellipse(B(x0, 168, x0 + 32, 184), fill=BLUSH)
    d.ellipse(B(200, 160, 232, 182), fill=NOSE)                                            # nose
    my = 196
    if m > 0.06:
        o = 0.35 + 0.65 * min(1.0, m)
        d.chord(B(194, my - 6, 238, my + 30 * o), 0, 180, fill=MOUTH)
        d.chord(B(204, my + 4 * o, 228, my + 28 * o), 0, 180, fill=TONGUE)
    else:
        d.arc(B(196, my - 14, 216, my + 6), 20, 160, fill=LINE, width=lw)
        d.arc(B(216, my - 14, 236, my + 6), 20, 160, fill=LINE, width=lw)
    d.rounded_rectangle(B(140, 236, 290, 262), radius=int(12 * k), fill=COLLAR, outline=LINE, width=lw)   # red collar
    d.ellipse(B(200, 252, 230, 282), fill=MOON, outline=LINE, width=max(2, lw // 2))       # yellow tag
    if with_ball:
        bx, by_, r = 362, 386, 34
        bl = Image.new("RGBA", (int(2 * r * k) + 2, int(2 * r * k) + 2), (0, 0, 0, 0)); bd = ImageDraw.Draw(bl)
        bd.ellipse((0, 0, bl.width - 1, bl.height - 1), fill=LIME)
        R = r * k
        bd.arc((-R * 0.6, -R * 1.45, 2 * R + R * 0.6, R * 0.75), 30, 150, fill=WHITE, width=lw)        # seams stay inside
        bd.arc((-R * 0.6, R * 1.25, 2 * R + R * 0.6, 2 * R + R * 1.45), 210, 330, fill=WHITE, width=lw)
        mask = Image.new("L", bl.size, 0); ImageDraw.Draw(mask).ellipse((0, 0, bl.width - 1, bl.height - 1), fill=255)
        lay.paste(bl, (int((bx - r) * k), int((by_ - r) * k)), mask)
        d.ellipse(B(bx - r, by_ - r, bx + r, by_ + r), outline=LINE, width=lw)
    if mood == "sleep":
        for i in range(3):
            d.text(P(330 + i * 26, 70 - i * 30), "z", fill=NIGHT, font=font("impact", int((26 + 10 * i) * k)), anchor="mm")
    return lay.resize((int(W_ / SS), int(H_ / SS)), Image.LANCZOS)


def pup(img, t, cx, by, h=420, m=0.0, mood="talk", wave=0.0, with_ball=True):
    """Fetchy with his feet at (cx, by). m: mouth 0..1 from the narration loudness (closed in pauses)."""
    blink = (t % 4.1) < 0.14 and mood != "sleep"
    lay = _pup(int(h), int(round(min(1.0, m) * 10)), mood, blink, dr(t) % 24, int(round(wave * 10)), with_ball)
    bob = math.sin(dr(t) / 12 * 2.2) * 3 * h / 420
    img.paste(lay, (int(cx - lay.width / 2), int(by - lay.height * 432 / 440 + bob)), lay)
