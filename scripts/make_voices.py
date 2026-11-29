"""Records what Fetchy says in the app (web/guide.js) into web/voice/*.mp3 and
writes web/voice/voices.json, which maps each exact line to its file.
Fetchy is en-US-AndrewNeural; Fetchinho is pt-BR-AntonioNeural (the same
voices as the demo video). Lines already recorded are kept.

    node scripts/list_guide.mjs > web/voice/lines.json
    python scripts/make_voices.py
"""
import asyncio
import hashlib
import json
from pathlib import Path

import edge_tts

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "web" / "voice"
VOICE = {"en": ("en-US-AndrewNeural", "+6%", "+8Hz"), "pt": ("pt-BR-AntonioNeural", "+10%", "+8Hz")}


async def main():
    lines = json.loads((OUT / "lines.json").read_text(encoding="utf-8"))
    table, made = {}, 0
    keep = set()
    for lang, items in lines.items():
        voice, rate, pitch = VOICE[lang]
        for key, text in items.items():
            vid = hashlib.sha1(f"{lang}|{text}".encode()).hexdigest()[:10]
            p = OUT / f"{vid}.mp3"
            keep.add(p.name)
            if not p.exists():
                for i in range(5):
                    try:
                        await edge_tts.Communicate(text, voice, rate=rate, pitch=pitch).save(str(p))
                        made += 1
                        break
                    except Exception:  # noqa: BLE001
                        if i == 4:
                            raise
                        await asyncio.sleep(3 * (i + 1))
            table[" ".join(text.split())] = vid
    for old in OUT.glob("*.mp3"):
        if old.name not in keep:
            old.unlink()
    (OUT / "voices.json").write_text(json.dumps(table, ensure_ascii=False, indent=0), encoding="utf-8")
    print("lines", len(table), "new", made)


asyncio.run(main())
