#!/usr/bin/env python3
"""Record the GIFs of the 2.9.0 release notes against an empty instance.

Needs Playwright for Python and ffmpeg. Use a throwaway instance with the same
environment as run.sh, and a fresh DATA_DIR: the script creates its own tasks.

Usage:
    release_gifs.py --base http://127.0.0.1:3998 --out docs/releases/2.9.0
"""

import argparse
import datetime as dt
import subprocess
import tempfile
from pathlib import Path

from playwright.sync_api import sync_playwright

SIZE = {"width": 960, "height": 640}
CURSOR = """() => {
  if (document.getElementById('gif-cursor')) return;
  const c = document.createElement('div'); c.id = 'gif-cursor';
  c.style.cssText = 'position:fixed;left:0;top:0;z-index:99999;pointer-events:none';
  c.innerHTML = '<svg width="24" height="24" viewBox="0 0 24 24"><path d="M4 2l15 11-7 1-3 7z" fill="#111" stroke="#fff" stroke-width="1.5"/></svg>';
  document.body.appendChild(c);
}"""


def day(offset):
    return (dt.date.today() + dt.timedelta(offset)).isoformat()


class Recorder:
    def __init__(self, page):
        self.page, self.frames, self.pos = page, [], (480, 560)
        self.dir = Path(tempfile.mkdtemp())

    def hold(self, seconds):
        self.page.evaluate(CURSOR)
        self.page.evaluate(
            "([x,y]) => { document.getElementById('gif-cursor').style.transform = `translate(${x}px,${y}px)` }",
            list(self.pos),
        )
        f = self.dir / f"{len(self.frames):04}.png"
        self.page.screenshot(path=str(f))
        self.frames.append((f, seconds))

    def click(self, locator, after=1.2):
        box = locator.bounding_box()
        end = (box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
        start = self.pos
        for i in range(1, 9):
            k = i / 8
            k = k * k * (3 - 2 * k)
            self.pos = tuple(a + (b - a) * k for a, b in zip(start, end))
            self.page.mouse.move(*self.pos)
            self.hold(0.06)
        self.hold(0.35)
        self.page.mouse.click(*self.pos)
        self.page.wait_for_timeout(700)
        self.hold(after)

    def save(self, path):
        listing = self.dir / "list.txt"
        rows = [f"file '{f}'\nduration {s}" for f, s in self.frames]
        listing.write_text("\n".join(rows + [f"file '{self.frames[-1][0]}'"]))
        subprocess.run(
            ["ffmpeg", "-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", str(listing),
             "-vf", "split[a][b];[a]palettegen=stats_mode=full[p];[b][p]paletteuse=dither=none:diff_mode=rectangle",
             "-fps_mode", "vfr", str(path)],
            check=True,
        )
        print(path, f"{path.stat().st_size // 1024} KB")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://127.0.0.1:3998")
    ap.add_argument("--out", default="docs/releases/2.9.0")
    args = ap.parse_args()
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)

    with sync_playwright() as p:
        browser = p.chromium.launch()
        ctx = browser.new_context(viewport=SIZE, locale="en-US", color_scheme="light", reduced_motion="reduce")
        ctx.grant_permissions(["clipboard-read", "clipboard-write"])
        req = ctx.request
        login = req.post(args.base + "/api/auth/login", data={"username": "admin", "password": "screenshots-pass"})
        headers = {"x-csrf-token": login.json()["csrfToken"]}
        req.put(args.base + "/api/auth/profile", data={"language": "en"}, headers=headers)
        home = req.post(args.base + "/api/projects", data={"name": "Home"}, headers=headers).json()["project"]["id"]
        for task in (
            {"title": "Plan the trip to Lisbon", "due_date": day(-4), "priority": "alta", "column": "encurso",
             "subtasks": ["Find the passports", "Book the hotel", "Buy the train tickets"]},
            {"title": "Call the dentist", "due_date": day(-3)},
            {"title": "Return the parcel", "due_date": day(-2)},
            {"title": "Water the plants", "due_date": day(0)},
        ):
            r = req.post(args.base + "/api/tasks", data={"project_id": home, **task}, headers=headers)
            assert r.status == 201, r.text()

        page = ctx.new_page()

        def today():
            page.goto(args.base + "/today")
            page.wait_for_timeout(1500)
            return Recorder(page)

        button = lambda name, **k: page.get_by_role("button", name=name, **k)

        rec = today()
        rec.hold(1.5)
        rec.click(page.get_by_role("checkbox", name="Find the passports"), 1.6)
        rec.click(button("Close: Just one thing"), 1.6)
        rec.click(button("Just one thing", exact=True), 1.8)
        rec.save(out / "just-one-thing.gif")

        rec = today()
        rec.hold(1.5)
        rec.click(button("Move all"), 1.4)
        rec.click(page.get_by_role("menuitem", name="Tomorrow"), 2.2)
        rec.click(button("Undo"), 1.8)
        rec.save(out / "move-all.gif")

        rec = today()
        rec.hold(1)
        page.keyboard.press("q")
        page.wait_for_timeout(400)
        rec.hold(1.2)
        page.evaluate("t => navigator.clipboard.writeText(t)", "- Milk\n- Bread\n- [ ] Eggs\n- Coffee")
        page.keyboard.press("Control+v")
        page.wait_for_timeout(400)
        rec.hold(1.8)
        rec.click(button("Create 4 tasks"), 2.4)
        rec.save(out / "paste-a-list.gif")
        browser.close()


if __name__ == "__main__":
    main()
