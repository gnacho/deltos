#!/usr/bin/env python3
"""Record the GIFs of the 2.10.0 release notes against an empty instance.

Needs Playwright for Python and ffmpeg. Use a throwaway instance with the same
environment as run.sh, and a fresh DATA_DIR: the script creates its own tasks and
backdates some of them straight in its database.

Usage:
    release_gifs.py --base http://127.0.0.1:3998 --db DATA_DIR/app.db --out docs/releases/2.10.0
"""

import argparse
import datetime as dt
import sqlite3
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
    ap.add_argument("--db", required=True, help="app.db of the throwaway instance")
    ap.add_argument("--out", default="docs/releases/2.10.0")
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

        def add(**task):
            r = req.post(args.base + "/api/tasks", data={"project_id": home, **task}, headers=headers)
            assert r.status == 201, r.text()
            return r.json()["task"]["id"]

        def done(task_id):
            r = req.post(f"{args.base}/api/tasks/{task_id}/move", data={"column": "hecho", "position": 0}, headers=headers)
            assert r.ok, r.text()

        # Weekly tasks, last done some days ago.
        past = {}
        for title, ago in (("Clean the bathroom", 7), ("Water the plants", 5), ("Take out the recycling", 3), ("Change the sheets", 1)):
            weekly = {"freq": "weekly", "interval": 1, "weekdays": None, "mode": "due"}
            past[add(title=title, due_date=day(-ago), recurrence=weekly)] = ago
        for task_id in past:
            done(task_id)
        with sqlite3.connect(args.db, timeout=10) as db:
            for task_id, ago in past.items():
                db.execute("UPDATE tasks SET done_at = done_at - ? WHERE id = ?", (ago * 86400000, task_id))
            # Completing late skips today, so the one that is due is set by hand.
            db.execute("UPDATE tasks SET due_date = ? WHERE title = 'Clean the bathroom' AND done_at IS NULL", (day(0),))
        db.close()

        page = ctx.new_page()

        def today():
            page.goto(args.base + "/today")
            page.wait_for_timeout(1500)
            return Recorder(page)

        button = lambda name, **k: page.get_by_role("button", name=name, **k)

        page.goto(args.base + "/routines")
        page.wait_for_timeout(1500)
        rec = Recorder(page)
        rec.hold(2)
        rec.click(button("Complete task Clean the bathroom"), 2.6)
        rec.save(out / "routines.gif")

        add(title="Plan the trip to Lisbon", due_date=day(0), priority="alta", size="l")
        add(title="Call the dentist", due_date=day(0), size="s")
        rec = today()
        rec.hold(1.5)
        rec.click(button("Another one"), 1.8)
        rec.click(page.get_by_role("menuitem", name="A smaller one"), 2.4)
        rec.save(out / "another-one.gif")

        for task in req.get(args.base + "/api/bootstrap").json()["tasks"]:
            if task["title"] == "Plan the trip to Lisbon":
                done(task["id"])
        rec = today()
        rec.hold(1.5)
        rec.click(button("Done", exact=True), 2.6)
        rec.click(button("Undo"), 2)
        rec.save(out / "undo.gif")
        browser.close()


if __name__ == "__main__":
    main()
