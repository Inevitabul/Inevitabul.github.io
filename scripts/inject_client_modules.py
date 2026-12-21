#!/usr/bin/env python3
"""Inject shared analytics and Saved Gear Bag assets into static HTML pages."""

from __future__ import annotations

from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SKIP = {"preview-layouts.html"}


def rel_prefix(page: Path) -> str:
    depth = len(page.relative_to(ROOT).parts) - 1
    return "../" * depth


def is_gear_page(page: Path) -> bool:
    rel = page.relative_to(ROOT).as_posix()
    if rel == "index.html":
        return True
    return rel.startswith("golf/clubs/") or rel.startswith("pickleball/paddles/")


def inject(page: Path) -> bool:
    text = page.read_text(encoding="utf-8")
    original = text
    prefix = rel_prefix(page)
    analytics_tag = f'<script src="{prefix}assets/js/analytics.js"></script>'
    bag_css = f'<link rel="stylesheet" href="{prefix}assets/css/gear-bag.css">'
    bag_js = f'<script src="{prefix}assets/js/gear-bag.js"></script>'

    if is_gear_page(page) and bag_css not in text:
        text = text.replace("</head>", f"  {bag_css}\n</head>", 1)

    snippets = []
    if analytics_tag not in text:
        snippets.append(f"  {analytics_tag}")
    if is_gear_page(page) and bag_js not in text:
        snippets.append(f"  {bag_js}")
    if snippets:
        text = text.replace("</body>", "\n".join(snippets) + "\n</body>", 1)

    if text != original:
        page.write_text(text, encoding="utf-8")
        return True
    return False


def main() -> None:
    changed = 0
    for page in sorted(ROOT.rglob("*.html")):
        if page.name in SKIP:
            continue
        if any(part in {".git", ".github"} for part in page.relative_to(ROOT).parts):
            continue
        if inject(page):
            changed += 1
            print(f"updated {page.relative_to(ROOT).as_posix()}")
    print(f"updated {changed} HTML files")


if __name__ == "__main__":
    main()
