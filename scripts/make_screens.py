"""Screenshots of the live demo for the README (docs/screens/*.jpg).
Serve the repository root first, for example: python -m http.server 8765
Then: python scripts/make_screens.py [base_url]
Uses the installed Microsoft Edge or Chrome through Playwright, muted.
"""
import asyncio
import sys
from pathlib import Path

from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "docs" / "screens"
BASE = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8765/"


async def main():
    OUT.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as p:
        args = ["--autoplay-policy=no-user-gesture-required", "--mute-audio"]
        try:
            browser = await p.chromium.launch(channel="msedge", args=args)
        except Exception:  # noqa: BLE001
            browser = await p.chromium.launch(channel="chrome", args=args)
        page = await browser.new_page(viewport={"width": 1440, "height": 900}, color_scheme="light")

        async def shot(name, js=None, wait=700):
            if js:
                await page.evaluate(js)
            await page.wait_for_timeout(wait)
            await page.screenshot(path=str(OUT / f"{name}.jpg"), type="jpeg", quality=86)
            print("saved", name)

        await page.goto(BASE + "?lang=en&s=pet")
        await page.wait_for_function("window.fetchDemo && document.querySelector('#primary').textContent.length > 0")
        await shot("app", "scrollTo(0, 0)")
        await page.evaluate("fetchDemo.press()")
        await page.wait_for_function("fetchDemo.per.petshop.L.usual.shown", timeout=20000)
        await shot("teach", "scrollTo(0, 0)")
        await page.evaluate("fetchDemo.press()")
        await shot("recipe", "scrollTo(0, 0)")
        await page.evaluate("(async () => { await fetchDemo.press(); await new Promise(r => setTimeout(r, 300)); await fetchDemo.press(); await new Promise(r => setTimeout(r, 300)); await fetchDemo.press(); })()")
        await page.wait_for_timeout(1500)
        await shot("backtest", "fetchDemo.focusEl('.bt-table tr.different') || scrollTo(0, 0)")
        await page.evaluate("(async () => { await fetchDemo.press(); await new Promise(r => setTimeout(r, 300)); await fetchDemo.press(); await new Promise(r => setTimeout(r, 300)); await fetchDemo.press(); })()")
        await page.wait_for_function("!fetchDemo.state.running && fetchDemo.per.petshop.ran", timeout=30000)
        await shot("live", "scrollTo(0, 0)")
        await shot("agent", "fetchDemo.focusEl('#f-M7 .agentbox')")
        await page.evaluate("(async () => { await fetchDemo.press(); await new Promise(r => setTimeout(r, 400)); await fetchDemo.stopDemo(); })()")
        await page.wait_for_timeout(1500)
        await shot("stop", "scrollTo(0, 0)")
        await page.evaluate("(async () => { fetchDemo.resume({ quiet: true }); fetchDemo.verifyNow(); await fetchDemo.press(); })()")
        await page.wait_for_timeout(3800)  # the numbers count up and the celebration ends
        await shot("result", "fetchDemo.scrollToFlow()", wait=1200)
        await page.evaluate("fetchDemo.press()")
        await page.wait_for_timeout(1800)
        # judge: teach, build, answer, open backtest, run it, turn on, open live, run
        await page.evaluate("(async () => { for (let i = 0; i < 8; i++) { await fetchDemo.press(); await new Promise(r => setTimeout(r, 400)); } })()")
        await page.wait_for_function("!fetchDemo.state.running && fetchDemo.per.judge.ran", timeout=30000)
        await shot("judge", "fetchDemo.focusEl('#f-S2')")
        # safety, the judge's result, then the big picture
        await page.evaluate("(async () => { await fetchDemo.press(); await new Promise(r => setTimeout(r, 400)); fetchDemo.verifyNow(); await fetchDemo.press(); await new Promise(r => setTimeout(r, 1500)); await fetchDemo.press(); })()")
        await page.wait_for_timeout(4200)
        await shot("final", "fetchDemo.scrollToFlow()", wait=1200)
        await shot("criteria", "fetchDemo.focusEl('.crit'); document.querySelectorAll('.spot').forEach((x) => x.classList.remove('spot'))", wait=1200)
        await browser.close()


asyncio.run(main())
