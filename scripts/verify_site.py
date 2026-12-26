#!/usr/bin/env python3
"""Pre-merge verification for the Inevitabul GitHub Pages directory.

Scan every HTML page, then serve the site locally and smoke-check key URLs.
The same command is the local gate and the GitHub Actions gate.

Examples:
  python3 scripts/verify_site.py
  python3 scripts/verify_site.py --live-url https://inevitabul.github.io/
  python3 scripts/verify_site.py --require-browser
"""

from __future__ import annotations

import argparse
import functools
import html
import os
import posixpath
import re
import sys
import threading
import urllib.error
import urllib.request
from html.parser import HTMLParser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Iterable
from urllib.parse import parse_qs, unquote, urljoin, urlparse


AMAZON_TAG = "golfpickle-20"
REQUIRED_DISCLOSURE = "As an Amazon Associate I earn from qualifying purchases."
REQUIRED_GLOBALGOLF_DISCLOSURE = (
    "Golf pages may also include GlobalGolf affiliate links via Impact.com, "
    "which earn a commission at no extra cost to you."
)
REQUIRED_MOVESMETHOD_DISCLOSURE = (
    "The home page also includes Inevitabull's MovesMethod affiliate link."
)
GLOBALGOLF_TRACKING_PREFIX = "https://globalgolf.pxf.io/c/8497153/1242437/15291?u="
GLOBALGOLF_SEARCH_PREFIX = "https://www.globalgolf.com/search/?term="
REQUIRED_GLOBALGOLF_REL = "nofollow sponsored noopener"
REQUIRED_GLOBALGOLF_TARGET = "_blank"
REQUIRED_MOVESMETHOD_URL = (
    "https://movesmethod.com/toolkit-ca?a=shanda1&utm_source=growi"
    "&utm_medium=affiliate&utm_campaign=the-movers&utm_term=shanda1"
)
REQUIRED_AMAZON_REL = "nofollow sponsored noopener"
REQUIRED_AMAZON_TARGET = "_blank"
REMOVED_AMAZON_QUERIES = (
    "PaddleTek PT25-2/V-1.0 16mm",
    "Ping PLD DS 72 Prototype",
    "Facolos EliteX",
    "Facolos EliteX Extreme Edition ELG",
    "Friday Fever 102E",
    "LUZZ Pro4 Inferno",
    "McLaren Golf CB Prototype",
    "McLaren Golf MB Prototype",
    "Odyssey Prototype",
    "Warping Point Phoenix Series",
    "Franklin WHIP",
    "Luzz PRO BLADE 2",
    "Bridgestone Tour B 220 MB",
    "Titleist 631.CY Prototype",
    "Ping Glide 2.0",
    "Titleist TS3",
    "Titleist TSi3",
)
KEPT_AMAZON_QUERIES = (
    "Callaway Apex TCB Raw",
    "Callaway Apex UW Prototype",
    "Callaway Chrome Tour Dot",
    "Callaway Forged Prototype",
    "Callaway Paradym Ai Smoke Triple Diamond Max",
    "Callaway Prototype",
    "Franklin C45 Parris Todd Signature",
    "JOOLA Kosmos Pro V 16mm",
    "Luzz Inferno2 M1",
    "Odyssey Jailbird 380",
    "PIKKL Hurricane Pro X",
    "Scotty Cameron 3 Xperimental Prototype",
    "Scotty Cameron Phantom 10.5 Xperimental Prototype",
    "Scotty Cameron Phantom 5 Tour Prototype",
    "Scotty Cameron Phantom 9.5R Tour Prototype",
    "Scotty Cameron Phantom X5 Tour Prototype",
    "Scotty Cameron TourType GSS Prototype",
    "Srixon ZU85",
    "TaylorMade SIM Tour",
    "Titleist Pro V1x Double Dot",
    "Titleist Vokey SM8",
)
VIDEO_PATH = "assets/media/scottie-putter-switch-minidoc.mp4"
ANALYTICS_PATH = "assets/js/analytics.js"
GEAR_BAG_PATH = "assets/js/gear-bag.js"
SUPABASE_URL = "https://klduvvoelzaswqknbtww.supabase.co"
AB_EVENT_NAMES = (
    "ab_exposure",
    "amazon_click",
    "internal_nav",
    "gear_bag_add",
    "gear_bag_remove",
    "gear_bag_share",
)
SITE_HOSTS = {"inevitabul.github.io", "www.inevitabul.github.io"}

KEY_PAGES = (
    "index.html",
    "golf/clubs/putter-taylormade-spider-tour-x.html",
    "golf/clubs/index.html",
    "pickleball/index.html",
    "pickleball/paddles/index.html",
    "pickleball/paddles/engage-x2.html",
    "pickleball/players/ben-johns.html",
)

VIDEO_PAGES = (
    "index.html",
    "golf/clubs/putter-taylormade-spider-tour-x.html",
    "golf/clubs/index.html",
)

SKIP_DIR_NAMES = {".git", ".github", "scripts", "__pycache__", "node_modules"}
EXTERNAL_SCHEMES = {"http", "https", "mailto", "tel", "javascript", "data"}
ASIN_PATH_RE = re.compile(r"/(?:dp|gp/product|gp/aw/d)(?:/|$)", re.I)
VIEWPORT_RE = re.compile(
    r"<meta\b[^>]*\bname\s*=\s*['\"]viewport['\"][^>]*>",
    re.I,
)
VIEWPORT_RE_REV = re.compile(
    r"<meta\b[^>]*\bcontent\s*=\s*['\"][^'\"]+['\"][^>]*\bname\s*=\s*['\"]viewport['\"][^>]*>",
    re.I,
)


class Report:
    def __init__(self) -> None:
        self.errors: list[str] = []
        self.notes: list[str] = []

    def error(self, check: str, location: str, problem: str, fix: str) -> None:
        self.errors.append(
            f"ERROR [{check}] {location}: {problem}\n  Fix: {fix}"
        )

    def note(self, message: str) -> None:
        self.notes.append(message)
        print(message)

    def ok(self, message: str) -> None:
        print(f"OK  {message}")


class PageParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.links: list[dict[str, str]] = []
        self.amazon_attrs: list[str] = []
        self.media: list[tuple[str, str, str]] = []
        self.viewport_tags: list[dict[str, str]] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        attr_map = {key.lower(): (value or "") for key, value in attrs}
        if tag == "a" and "href" in attr_map:
            self.links.append(attr_map)
        amazon_attr = attr_map.get("data-amazon", "")
        if amazon_attr:
            self.amazon_attrs.append(amazon_attr)
        if tag in {"img", "video", "source"} and attr_map.get("src"):
            self.media.append((tag, "src", attr_map["src"]))
        elif tag == "meta" and attr_map.get("name", "").lower() == "viewport":
            self.viewport_tags.append(attr_map)

    def handle_startendtag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        self.handle_starttag(tag, attrs)


class RangeRequestHandler(SimpleHTTPRequestHandler):
    """Static file handler with byte-range support for HTML5 video metadata."""

    protocol_version = "HTTP/1.1"

    def log_message(self, format: str, *args: object) -> None:  # noqa: A003
        return

    def end_headers(self) -> None:
        self.send_header("Accept-Ranges", "bytes")
        super().end_headers()

    def send_head(self):  # type: ignore[override]
        path = self.translate_path(self.path)
        if os.path.isdir(path):
            return super().send_head()
        if not os.path.isfile(path):
            self.send_error(404, "File not found")
            return None

        range_header = self.headers.get("Range")
        if not range_header:
            return super().send_head()

        try:
            file_size = os.path.getsize(path)
            start, end = parse_byte_range(range_header, file_size)
        except ValueError:
            self.send_error(416, "Requested Range Not Satisfiable")
            return None

        content_type = self.guess_type(path)
        handle = open(path, "rb")
        handle.seek(start)
        self.send_response(206)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Range", f"bytes {start}-{end}/{file_size}")
        self.send_header("Content-Length", str(end - start + 1))
        self.send_header("Last-Modified", self.date_time_string(os.path.getmtime(path)))
        self.end_headers()
        self._range_remaining = end - start + 1  # type: ignore[attr-defined]
        return handle

    def copyfile(self, source, outputfile) -> None:  # type: ignore[override]
        remaining = getattr(self, "_range_remaining", None)
        if remaining is None:
            super().copyfile(source, outputfile)
            return
        try:
            while remaining > 0:
                chunk = source.read(min(64 * 1024, remaining))
                if not chunk:
                    break
                outputfile.write(chunk)
                remaining -= len(chunk)
        except (ConnectionResetError, BrokenPipeError, ConnectionAbortedError):
            return


def parse_byte_range(header: str, file_size: int) -> tuple[int, int]:
    if not header.startswith("bytes=") or file_size <= 0:
        raise ValueError("invalid range")
    spec = header.split("=", 1)[1].split(",")[0].strip()
    start_text, _, end_text = spec.partition("-")
    if start_text == "":
        suffix = int(end_text)
        if suffix <= 0:
            raise ValueError("invalid suffix")
        start = max(file_size - suffix, 0)
        end = file_size - 1
    else:
        start = int(start_text)
        end = int(end_text) if end_text else file_size - 1
    if start < 0 or end < start or start >= file_size:
        raise ValueError("unsatisfiable")
    return start, min(end, file_size - 1)


def repo_root_from_script() -> Path:
    return Path(__file__).resolve().parent.parent


def iter_html_files(site_root: Path) -> list[Path]:
    files: list[Path] = []
    for path in sorted(site_root.rglob("*.html")):
        if any(part in SKIP_DIR_NAMES for part in path.relative_to(site_root).parts):
            continue
        files.append(path)
    return files


def rel_posix(path: Path, site_root: Path) -> str:
    return path.resolve().relative_to(site_root.resolve()).as_posix()


def normalize_rel(value: str) -> str:
    return " ".join(value.split())


def is_amazon_url(url: str) -> bool:
    host = urlparse(url).netloc.lower()
    return host == "amazon.com" or host.endswith(".amazon.com")


def is_globalgolf_tracking_url(url: str) -> bool:
    parsed = urlparse(html.unescape(url))
    host = parsed.netloc.lower()
    return host == "globalgolf.pxf.io" or host.endswith(".globalgolf.pxf.io")


def globalgolf_destination(url: str) -> str | None:
    parsed = urlparse(html.unescape(url))
    values = parse_qs(parsed.query).get("u") or []
    return values[0] if values else None


def globalgolf_search_term(destination: str) -> str | None:
    parsed = urlparse(destination)
    if parsed.scheme != "https" or parsed.netloc.lower() != "www.globalgolf.com":
        return None
    if parsed.path.rstrip("/") != "/search":
        return None
    values = parse_qs(parsed.query).get("term") or []
    return values[0] if values else None


def amazon_query_tag(url: str) -> str | None:
    parsed = urlparse(html.unescape(url))
    values = parse_qs(parsed.query).get("tag") or []
    return values[0] if values else None


def amazon_query_name(url: str) -> str | None:
    parsed = urlparse(html.unescape(url))
    values = parse_qs(parsed.query).get("k") or []
    return values[0] if values else None


def is_unverified_asin_url(url: str) -> bool:
    parsed = urlparse(html.unescape(url))
    return bool(ASIN_PATH_RE.search(parsed.path))


def is_external_url(url: str) -> bool:
    parsed = urlparse(url)
    if parsed.scheme in EXTERNAL_SCHEMES:
        if parsed.scheme in {"http", "https"} and parsed.netloc.lower() in SITE_HOSTS:
            return False
        return True
    if url.startswith("//"):
        host = urlparse("https:" + url).netloc.lower()
        return host not in SITE_HOSTS
    return False


def resolve_internal_path(site_root: Path, page_path: Path, raw_url: str) -> Path | None:
    """Return the filesystem path an internal URL should resolve to, or None to skip."""
    url = html.unescape(raw_url).strip()
    if not url or url.startswith("#"):
        return None
    if is_external_url(url):
        return None

    parsed = urlparse(url)
    path = unquote(parsed.path)
    if parsed.scheme in {"http", "https"} or url.startswith("//"):
        path = unquote(urlparse(url if "://" in url else "https:" + url).path)

    if not path:
        return None

    if path.startswith("/"):
        candidate = (site_root / path.lstrip("/")).resolve()
    else:
        candidate = (page_path.parent / path).resolve()

    try:
        candidate.relative_to(site_root.resolve())
    except ValueError:
        return candidate

    if candidate.is_dir() or path.endswith("/"):
        index_candidate = candidate / "index.html"
        if index_candidate.exists():
            return index_candidate
    return candidate


def check_html_pages(site_root: Path, report: Report) -> None:
    html_files = iter_html_files(site_root)
    if not html_files:
        report.error(
            "html",
            str(site_root),
            "no .html files found in the site root",
            "Publish the static site HTML files at the repository root.",
        )
        return

    amazon_links = 0
    internal_refs = 0
    amazon_queries: dict[str, list[str]] = {}

    for page in html_files:
        location = rel_posix(page, site_root)
        text = page.read_text(encoding="utf-8")
        parser = PageParser()
        try:
            parser.feed(text)
            parser.close()
        except Exception as exc:  # pragma: no cover - defensive parse guard
            report.error(
                "html",
                location,
                f"HTML could not be parsed ({exc})",
                "Fix the markup so the page is valid HTML.",
            )
            continue

        if REQUIRED_DISCLOSURE not in text:
            report.error(
                "disclosure",
                location,
                f'missing the required disclosure "{REQUIRED_DISCLOSURE}"',
                "Add that exact sentence to the page banner, disclosure box, or footer.",
            )
        needs_globalgolf_disclosure = location.startswith("golf/") or location == "disclosure.html"
        if needs_globalgolf_disclosure and REQUIRED_GLOBALGOLF_DISCLOSURE not in text:
            report.error(
                "disclosure",
                location,
                f'missing the GlobalGolf disclosure "{REQUIRED_GLOBALGOLF_DISCLOSURE}"',
                "Add that exact GlobalGolf affiliate sentence to golf pages and the shared disclosure page.",
            )
        if location != "preview-layouts.html" and REQUIRED_MOVESMETHOD_DISCLOSURE not in text:
            report.error(
                "disclosure",
                location,
                f'missing the MovesMethod disclosure "{REQUIRED_MOVESMETHOD_DISCLOSURE}"',
                "Keep the existing MovesMethod disclosure sentence on every directory page.",
            )

        has_viewport = bool(parser.viewport_tags) or bool(
            VIEWPORT_RE.search(text) or VIEWPORT_RE_REV.search(text)
        )
        if not has_viewport:
            report.error(
                "viewport",
                location,
                'missing a responsive <meta name="viewport"> tag',
                'Add <meta name="viewport" content="width=device-width, initial-scale=1"> in <head>.',
            )
        else:
            viewport_content = ""
            if parser.viewport_tags:
                viewport_content = parser.viewport_tags[0].get("content", "")
            if viewport_content and "width=device-width" not in viewport_content.replace(" ", ""):
                report.error(
                    "viewport",
                    location,
                    f'viewport tag is not responsive (content="{viewport_content}")',
                    'Use content="width=device-width, initial-scale=1".',
                )

        for attrs in parser.links:
            href = attrs.get("href", "")
            if is_amazon_url(href):
                amazon_links += 1
                check_amazon_link(location, href, attrs, report)
                query_name = amazon_query_name(href)
                if query_name:
                    amazon_queries.setdefault(query_name, []).append(location)
            if is_globalgolf_tracking_url(href) or "globalgolf." in html.unescape(href).lower():
                check_globalgolf_link(location, href, attrs, report)
            check_internal_ref(site_root, page, location, "a", "href", href, report)
            if not is_external_url(href) and href and not href.startswith("#"):
                internal_refs += 1

        for amazon_attr in parser.amazon_attrs:
            if is_amazon_url(amazon_attr):
                query_name = amazon_query_name(amazon_attr)
                if query_name:
                    amazon_queries.setdefault(query_name, []).append(
                        f"{location} [data-amazon]"
                    )
                tag = amazon_query_tag(amazon_attr)
                if tag != AMAZON_TAG:
                    report.error(
                        "amazon-tag",
                        location,
                        f'data-amazon URL is missing tag={AMAZON_TAG} (found tag={tag!r}): {html.unescape(amazon_attr)}',
                        f"Keep tag={AMAZON_TAG} on every stored Amazon search URL.",
                    )

        for tag, attr, src in parser.media:
            check_internal_ref(site_root, page, location, tag, attr, src, report)
            if not is_external_url(src):
                internal_refs += 1

    check_amazon_query_policy(amazon_queries, report)
    check_globalgolf_pages(site_root, html_files, report)
    check_movesmethod_links(site_root, report)
    check_analytics(site_root, html_files, report)

    report.ok(
        f"scanned {len(html_files)} HTML files, {amazon_links} Amazon links, "
        f"{internal_refs} internal asset/link references"
    )


def check_amazon_query_policy(amazon_queries: dict[str, list[str]], report: Report) -> None:
    for name in REMOVED_AMAZON_QUERIES:
        locations = amazon_queries.get(name) or []
        if locations:
            report.error(
                "amazon-removed",
                ", ".join(locations),
                f'removed item "{name}" still has an Amazon search link',
                "Remove every Amazon search link and data-amazon URL for this item.",
            )
        else:
            report.ok(f'removed Amazon query "{name}" is absent')

    for name in KEPT_AMAZON_QUERIES:
        locations = amazon_queries.get(name) or []
        if not locations:
            report.error(
                "amazon-kept",
                name,
                f'kept item "{name}" no longer has an Amazon search link',
                "Restore the original tagged Amazon search link for this related-model item.",
            )
        else:
            report.ok(
                f'kept Amazon query "{name}" still present ({len(locations)} instance(s))'
            )


def analytics_script_src(page: Path, site_root: Path) -> str:
    depth = len(page.resolve().relative_to(site_root.resolve()).parts) - 1
    return ("../" * depth) + ANALYTICS_PATH


def check_analytics(site_root: Path, html_files: list[Path], report: Report) -> None:
    analytics_file = site_root / ANALYTICS_PATH
    gear_bag_file = site_root / GEAR_BAG_PATH
    if not analytics_file.is_file():
        report.error(
            "analytics",
            ANALYTICS_PATH,
            "analytics script is missing",
            f"Keep {ANALYTICS_PATH} in the published site.",
        )
        return

    analytics_text = analytics_file.read_text(encoding="utf-8")
    if SUPABASE_URL not in analytics_text:
        report.error(
            "analytics",
            ANALYTICS_PATH,
            f"missing Supabase URL {SUPABASE_URL}",
            "Keep the shared events project URL in assets/js/analytics.js.",
        )
    else:
        report.ok(f"{ANALYTICS_PATH} includes the Supabase URL")

    if "/rest/v1/ab_events" not in analytics_text:
        report.error(
            "analytics",
            ANALYTICS_PATH,
            "missing POST path /rest/v1/ab_events",
            "Send split-test events to the existing ab_events table.",
        )
    else:
        report.ok(f"{ANALYTICS_PATH} posts to /rest/v1/ab_events")

    missing_analytics_events = [
        name for name in ("ab_exposure", "amazon_click", "internal_nav") if f'"{name}"' not in analytics_text
    ]
    if missing_analytics_events:
        report.error(
            "analytics",
            ANALYTICS_PATH,
            "missing emitted event names: " + ", ".join(missing_analytics_events),
            "Keep ab_exposure, amazon_click, and internal_nav in assets/js/analytics.js.",
        )
    else:
        report.ok(f"{ANALYTICS_PATH} still emits homepage click and exposure events")

    if not gear_bag_file.is_file():
        report.error(
            "analytics",
            GEAR_BAG_PATH,
            "Saved Gear Bag script is missing",
            f"Keep {GEAR_BAG_PATH} so bag events can still be recorded.",
        )
    else:
        gear_bag_text = gear_bag_file.read_text(encoding="utf-8")
        missing_bag_events = [
            name
            for name in ("gear_bag_add", "gear_bag_remove", "gear_bag_share")
            if f'"{name}"' not in gear_bag_text
        ]
        if missing_bag_events:
            report.error(
                "analytics",
                GEAR_BAG_PATH,
                "missing emitted event names: " + ", ".join(missing_bag_events),
                "Keep gear_bag_add, gear_bag_remove, and gear_bag_share in assets/js/gear-bag.js.",
            )
        else:
            report.ok(f"{GEAR_BAG_PATH} still emits Saved Gear Bag events")

    missing_counter_events = [name for name in AB_EVENT_NAMES if f'"{name}"' not in analytics_text]
    if missing_counter_events:
        report.error(
            "analytics",
            ANALYTICS_PATH,
            "local counters no longer mention: " + ", ".join(missing_counter_events),
            "Keep the six split-test event names in the local ?ab-stats=1 counters.",
        )

    loaded = 0
    for page in html_files:
        location = rel_posix(page, site_root)
        if location == "preview-layouts.html":
            continue
        text = page.read_text(encoding="utf-8")
        expected = analytics_script_src(page, site_root)
        if f'src="{expected}"' not in text and f"src='{expected}'" not in text:
            report.error(
                "analytics",
                location,
                f"page does not load {ANALYTICS_PATH}",
                f'Add <script src="{expected}"></script> before </body>.',
            )
        else:
            loaded += 1
    report.ok(f"analytics script is referenced by {loaded} HTML pages")


def check_movesmethod_links(site_root: Path, report: Report) -> None:
    required_pages = ("index.html", "disclosure.html")
    for rel in required_pages:
        path = site_root / rel
        if not path.is_file():
            report.error(
                "movesmethod",
                rel,
                "required disclosure page is missing",
                f"Keep {rel} in the published site.",
            )
            continue
        text = path.read_text(encoding="utf-8")
        if REQUIRED_MOVESMETHOD_URL not in html.unescape(text):
            report.error(
                "movesmethod",
                rel,
                "MovesMethod affiliate URL is missing or changed",
                "Leave the existing MovesMethod affiliate URL unchanged.",
            )
        else:
            report.ok(f"{rel} still includes the MovesMethod affiliate URL")


def check_globalgolf_link(
    location: str, href: str, attrs: dict[str, str], report: Report
) -> None:
    display = html.unescape(href)
    if location.startswith("pickleball/"):
        report.error(
            "globalgolf-pickleball",
            location,
            f"pickleball page includes a GlobalGolf link: {display}",
            "Keep GlobalGolf affiliate links on golf product pages only.",
        )
        return
    if not location.startswith("golf/clubs/") or location == "golf/clubs/index.html":
        report.error(
            "globalgolf-scope",
            location,
            f"GlobalGolf link is outside a golf product page: {display}",
            "Add GlobalGolf check-price links only on golf club and ball product pages.",
        )
    if not display.startswith(GLOBALGOLF_TRACKING_PREFIX):
        report.error(
            "globalgolf-format",
            location,
            f"GlobalGolf link is not the approved Impact.com deep-link format: {display}",
            f"Use {GLOBALGOLF_TRACKING_PREFIX}<URL-encoded GlobalGolf search URL>.",
        )
        return
    destination = globalgolf_destination(href)
    term = globalgolf_search_term(destination or "")
    if not destination or not destination.startswith(GLOBALGOLF_SEARCH_PREFIX) or not term:
        report.error(
            "globalgolf-destination",
            location,
            f"GlobalGolf deep link does not decode to a GlobalGolf search URL: {display}",
            "Point the u= parameter at https://www.globalgolf.com/search/?term=<product>.",
        )
    rel = normalize_rel(attrs.get("rel", ""))
    if rel != REQUIRED_GLOBALGOLF_REL:
        report.error(
            "globalgolf-rel",
            location,
            f'GlobalGolf link is missing rel="{REQUIRED_GLOBALGOLF_REL}" (found rel={attrs.get("rel")!r}): {display}',
            f'Set rel="{REQUIRED_GLOBALGOLF_REL}" on the GlobalGolf anchor.',
        )
    target = attrs.get("target", "")
    if target != REQUIRED_GLOBALGOLF_TARGET:
        report.error(
            "globalgolf-target",
            location,
            f'GlobalGolf link is missing target="{REQUIRED_GLOBALGOLF_TARGET}" (found target={target!r}): {display}',
            f'Set target="{REQUIRED_GLOBALGOLF_TARGET}" on the GlobalGolf anchor.',
        )


def check_globalgolf_pages(site_root: Path, html_files: list[Path], report: Report) -> None:
    product_pages_with_links = 0
    for page in html_files:
        location = rel_posix(page, site_root)
        if not location.startswith("golf/clubs/") or location == "golf/clubs/index.html":
            continue
        text = page.read_text(encoding="utf-8")
        parser = PageParser()
        parser.feed(text)
        parser.close()
        amazon_terms = []
        globalgolf_terms = []
        for attrs in parser.links:
            href = attrs.get("href", "")
            if is_amazon_url(href):
                query_name = amazon_query_name(href)
                if query_name:
                    amazon_terms.append(query_name)
            if is_globalgolf_tracking_url(href):
                destination = globalgolf_destination(href) or ""
                term = globalgolf_search_term(destination)
                if term:
                    globalgolf_terms.append(term)
        if amazon_terms:
            if not globalgolf_terms:
                report.error(
                    "globalgolf-missing",
                    location,
                    "golf product page has an Amazon retail link but no GlobalGolf companion link",
                    "Add a Check price on GlobalGolf Impact.com deep link for the same model.",
                )
            elif set(amazon_terms) != set(globalgolf_terms):
                report.error(
                    "globalgolf-query",
                    location,
                    "GlobalGolf search term does not match the Amazon search term "
                    f"(Amazon={sorted(set(amazon_terms))!r}, GlobalGolf={sorted(set(globalgolf_terms))!r})",
                    "Use the same product name in the GlobalGolf search as the Amazon search.",
                )
            else:
                product_pages_with_links += 1
        elif globalgolf_terms or "globalgolf.pxf.io" in text:
            report.error(
                "globalgolf-unlinked",
                location,
                "golf product page has a GlobalGolf link without an Amazon retail link",
                "Leave prototype and tour-only pages without buy links unchanged.",
            )
    report.ok(
        f"{product_pages_with_links} golf product pages include matching Amazon and GlobalGolf search links"
    )


def check_amazon_link(location: str, href: str, attrs: dict[str, str], report: Report) -> None:
    display = html.unescape(href)
    tag = amazon_query_tag(href)
    if tag != AMAZON_TAG:
        report.error(
            "amazon-tag",
            location,
            f'Amazon link is missing tag={AMAZON_TAG} (found tag={tag!r}): {display}',
            f"Append tag={AMAZON_TAG} to every amazon.com URL.",
        )
    if is_unverified_asin_url(href):
        report.error(
            "amazon-asin",
            location,
            f"Amazon link uses an unverified /dp/ ASIN URL: {display}",
            "Use a tagged Amazon search URL such as "
            f"https://www.amazon.com/s?k=<product>&tag={AMAZON_TAG}. Do not invent ASINs.",
        )
    rel = normalize_rel(attrs.get("rel", ""))
    if rel != REQUIRED_AMAZON_REL:
        report.error(
            "amazon-rel",
            location,
            f'Amazon link is missing rel="{REQUIRED_AMAZON_REL}" (found rel={attrs.get("rel")!r}): {display}',
            f'Set rel="{REQUIRED_AMAZON_REL}" on the Amazon anchor.',
        )
    target = attrs.get("target", "")
    if target != REQUIRED_AMAZON_TARGET:
        report.error(
            "amazon-target",
            location,
            f'Amazon link is missing target="{REQUIRED_AMAZON_TARGET}" (found target={target!r}): {display}',
            f'Set target="{REQUIRED_AMAZON_TARGET}" on the Amazon anchor.',
        )


def check_internal_ref(
    site_root: Path,
    page: Path,
    location: str,
    tag: str,
    attr: str,
    raw_url: str,
    report: Report,
) -> None:
    resolved = resolve_internal_path(site_root, page, raw_url)
    if resolved is None:
        return
    try:
        resolved.relative_to(site_root.resolve())
        inside_root = True
    except ValueError:
        inside_root = False
    if not inside_root:
        report.error(
            "internal-path",
            location,
            f"<{tag} {attr}=\"{raw_url}\"> resolves outside the site root ({resolved})",
            "Keep internal links and media paths inside the published repository.",
        )
        return
    if not resolved.is_file():
        expected = resolved.relative_to(site_root.resolve()).as_posix()
        report.error(
            "internal-path",
            location,
            f"<{tag} {attr}=\"{raw_url}\"> does not resolve to an existing file "
            f"(looked for {expected})",
            "Fix the relative path or add the missing file to the repository.",
        )


class QuietThreadingHTTPServer(ThreadingHTTPServer):
    def handle_error(self, request, client_address) -> None:  # type: ignore[override]
        exc = sys.exc_info()[1]
        if isinstance(exc, (ConnectionResetError, BrokenPipeError, ConnectionAbortedError)):
            return
        super().handle_error(request, client_address)


def start_local_server(site_root: Path) -> tuple[ThreadingHTTPServer, str]:
    handler = functools.partial(RangeRequestHandler, directory=str(site_root))
    server = QuietThreadingHTTPServer(("127.0.0.1", 0), handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    host, port = server.server_address[:2]
    return server, f"http://{host}:{port}/"


def fetch(url: str, method: str = "GET") -> tuple[int, dict[str, str], bytes]:
    request = urllib.request.Request(url, method=method)
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            headers = {key.lower(): value for key, value in response.headers.items()}
            body = response.read() if method != "HEAD" else b""
            return response.status, headers, body
    except urllib.error.HTTPError as exc:
        headers = {key.lower(): value for key, value in exc.headers.items()} if exc.headers else {}
        body = exc.read() if method != "HEAD" else b""
        return exc.code, headers, body


def join_url(base: str, path: str) -> str:
    return urljoin(base if base.endswith("/") else base + "/", path)


def check_http_origin(base_url: str, label: str, report: Report) -> None:
    for page in KEY_PAGES:
        url = join_url(base_url, page)
        try:
            status, headers, body = fetch(url)
        except Exception as exc:
            report.error(
                "http",
                url,
                f"{label} request failed ({exc})",
                "Confirm the page exists and the server is reachable.",
            )
            continue
        if status != 200:
            report.error(
                "http",
                url,
                f"{label} returned HTTP {status}, expected 200",
                "Fix the missing or unpublished page so it is served at this path.",
            )
            continue
        if not body:
            report.error(
                "http",
                url,
                f"{label} returned HTTP 200 with an empty body",
                "Publish the full HTML file for this page.",
            )
            continue
        report.ok(f"{label} {page} -> HTTP {status} ({len(body)} bytes)")

    analytics_url = join_url(base_url, ANALYTICS_PATH)
    try:
        status, headers, body = fetch(analytics_url)
    except Exception as exc:
        report.error(
            "analytics",
            analytics_url,
            f"{label} analytics request failed ({exc})",
            f"Publish {ANALYTICS_PATH} so pages can load the split-test script.",
        )
    else:
        if status != 200 or not body:
            report.error(
                "analytics",
                analytics_url,
                f"{label} analytics returned HTTP {status} with {len(body)} bytes",
                f"Serve {ANALYTICS_PATH} as JavaScript from the site root.",
            )
        elif SUPABASE_URL.encode("utf-8") not in body:
            report.error(
                "analytics",
                analytics_url,
                f"{label} analytics.js is missing the Supabase URL",
                "Keep the shared events project URL in the published analytics script.",
            )
        else:
            report.ok(f"{label} {ANALYTICS_PATH} -> HTTP {status} ({len(body)} bytes)")

    video_url = join_url(base_url, VIDEO_PATH)
    try:
        status, headers, body = fetch(video_url)
    except Exception as exc:
        report.error(
            "video",
            video_url,
            f"{label} video request failed ({exc})",
            f"Publish {VIDEO_PATH} and serve it as video/mp4.",
        )
        return

    content_type = headers.get("content-type", "").split(";")[0].strip().lower()
    size = len(body)
    content_length = headers.get("content-length")
    if content_length and content_length.isdigit():
        size = max(size, int(content_length))

    if status != 200:
        report.error(
            "video",
            video_url,
            f"{label} video returned HTTP {status}, expected 200",
            f"Publish {VIDEO_PATH} at the site root.",
        )
    if content_type != "video/mp4":
        report.error(
            "video",
            video_url,
            f"{label} video Content-Type is {content_type!r}, expected video/mp4",
            "Serve the mini-doc with Content-Type: video/mp4.",
        )
    if size <= 0:
        report.error(
            "video",
            video_url,
            f"{label} video size is {size} bytes, expected a non-zero file",
            f"Replace {VIDEO_PATH} with the real MP4 file.",
        )
    if status == 200 and content_type == "video/mp4" and size > 0:
        report.ok(f"{label} {VIDEO_PATH} -> HTTP {status}, {content_type}, {size} bytes")


def playwright_available() -> bool:
    try:
        import playwright.sync_api  # noqa: F401
    except ImportError:
        return False
    return True


def check_browser(base_url: str, report: Report, require_browser: bool) -> None:
    if not playwright_available():
        message = (
            "Playwright is not installed; skipped headless browser smoke checks. "
            "Install with: python3 -m pip install playwright && python3 -m playwright install chromium"
        )
        if require_browser:
            report.error(
                "browser",
                "playwright",
                "Playwright is required but not installed",
                message,
            )
        else:
            report.note(f"SKIP {message}")
        return

    from playwright.sync_api import sync_playwright

    viewports = (
        ("desktop", {"width": 1280, "height": 800}),
        ("mobile", {"width": 390, "height": 844}),
    )
    origin = urlparse(base_url)

    with sync_playwright() as playwright:
        try:
            browser = playwright.chromium.launch(headless=True)
        except Exception as exc:
            message = f"Chromium could not be launched ({exc})"
            if require_browser:
                report.error(
                    "browser",
                    "chromium",
                    message,
                    "Install Playwright Chromium with: python3 -m playwright install --with-deps chromium",
                )
            else:
                report.note(f"SKIP {message}")
            return

        try:
            for viewport_name, viewport in viewports:
                context = browser.new_context(viewport=viewport)

                def stub_ab_events(route) -> None:  # type: ignore[no-untyped-def]
                    # Keep verification from inserting rows into the live ab_events table.
                    route.fulfill(status=201, body="")

                context.route("**/rest/v1/ab_events", stub_ab_events)
                for path in KEY_PAGES:
                    page = context.new_page()
                    console_errors: list[str] = []
                    page_errors: list[str] = []
                    failed_requests: list[str] = []

                    def on_console(msg, _console_errors=console_errors) -> None:  # type: ignore[no-untyped-def]
                        if msg.type != "error":
                            return
                        # Chrome reports aborted media range requests as console errors.
                        if "ERR_ABORTED" in msg.text:
                            return
                        _console_errors.append(msg.text)

                    def on_page_error(exc, _page_errors=page_errors) -> None:  # type: ignore[no-untyped-def]
                        _page_errors.append(str(exc))

                    def on_response(response, _failed_requests=failed_requests) -> None:  # type: ignore[no-untyped-def]
                        parsed = urlparse(response.url)
                        if parsed.netloc and parsed.netloc != origin.netloc:
                            return
                        if parsed.path.endswith("/favicon.ico"):
                            return
                        if response.status >= 400:
                            _failed_requests.append(f"{response.status} {response.url}")

                    def on_request_failed(request, _failed_requests=failed_requests) -> None:  # type: ignore[no-untyped-def]
                        parsed = urlparse(request.url)
                        if parsed.netloc and parsed.netloc != origin.netloc:
                            return
                        if parsed.path.endswith("/favicon.ico"):
                            return
                        failure = str(request.failure or "")
                        # Browsers cancel unused video byte-range requests after metadata loads.
                        if "ERR_ABORTED" in failure:
                            return
                        _failed_requests.append(f"failed {request.url} ({failure})")

                    page.on("console", on_console)
                    page.on("pageerror", on_page_error)
                    page.on("response", on_response)
                    page.on("requestfailed", on_request_failed)

                    url = join_url(base_url, path)
                    try:
                        response = page.goto(url, wait_until="load", timeout=30000)
                    except Exception as exc:
                        report.error(
                            "browser",
                            f"{viewport_name} {path}",
                            f"page failed to load ({exc})",
                            "Open the page locally and fix the runtime or network error.",
                        )
                        page.close()
                        continue
                    if response is None or response.status != 200:
                        status = None if response is None else response.status
                        report.error(
                            "browser",
                            f"{viewport_name} {path}",
                            f"navigation returned HTTP {status}, expected 200",
                            "Fix the page so the browser can load it.",
                        )
                        page.close()
                        continue

                    if path in VIDEO_PAGES:
                        check_video_metadata(page, viewport_name, path, report)

                    if console_errors:
                        report.error(
                            "browser",
                            f"{viewport_name} {path}",
                            "console errors: " + " | ".join(console_errors),
                            "Fix the JavaScript or resource error shown in the browser console.",
                        )
                    if page_errors:
                        report.error(
                            "browser",
                            f"{viewport_name} {path}",
                            "page errors: " + " | ".join(page_errors),
                            "Fix the uncaught page exception.",
                        )
                    if failed_requests:
                        report.error(
                            "browser",
                            f"{viewport_name} {path}",
                            "same-origin request failures: " + " | ".join(failed_requests),
                            "Fix missing local assets so the page has no 404s.",
                        )
                    if not console_errors and not page_errors and not failed_requests:
                        report.ok(f"browser {viewport_name} {path} loaded with no console/404 errors")
                    page.close()

                context.close()
        finally:
            browser.close()


def check_video_metadata(page, viewport_name: str, path: str, report: Report) -> None:  # type: ignore[no-untyped-def]
    try:
        page.wait_for_selector("video", timeout=10000)
        metadata = page.evaluate(
            """async () => {
                const video = document.querySelector('video');
                if (!video) return { ok: false, reason: 'no <video> element' };
                if (video.readyState < 1) {
                    await new Promise((resolve, reject) => {
                        const timer = setTimeout(() => reject(new Error('timed out waiting for loadedmetadata')), 10000);
                        video.addEventListener('loadedmetadata', () => { clearTimeout(timer); resolve(); }, { once: true });
                        video.addEventListener('error', () => { clearTimeout(timer); reject(new Error('video error event')); }, { once: true });
                        video.load();
                    });
                }
                return {
                    ok: video.readyState >= 1 && !video.error,
                    readyState: video.readyState,
                    duration: video.duration,
                    videoWidth: video.videoWidth,
                    videoHeight: video.videoHeight,
                    currentSrc: video.currentSrc,
                    error: video.error ? video.error.code : null,
                };
            }"""
        )
    except Exception as exc:
        report.error(
            "browser-video",
            f"{viewport_name} {path}",
            f"<video> metadata did not load ({exc})",
            f"Confirm {VIDEO_PATH} is reachable and playable from this page.",
        )
        return

    if not metadata.get("ok"):
        report.error(
            "browser-video",
            f"{viewport_name} {path}",
            f"<video> metadata failed: {metadata}",
            f"Confirm {VIDEO_PATH} is served as video/mp4 and the <source> path is correct.",
        )
        return
    duration = metadata.get("duration") or 0
    if duration <= 0:
        report.error(
            "browser-video",
            f"{viewport_name} {path}",
            f"<video> metadata loaded but duration is {duration}",
            "Replace the mini-doc with a valid MP4 that reports a duration.",
        )
        return
    report.ok(
        f"browser {viewport_name} {path} video metadata "
        f"{metadata.get('videoWidth')}x{metadata.get('videoHeight')} "
        f"duration={duration:.2f}s"
    )


def parse_args(argv: Iterable[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Verify the GitHub Pages directory before merge."
    )
    parser.add_argument(
        "--site-root",
        default=str(repo_root_from_script()),
        help="Path to the built site (default: repository root).",
    )
    parser.add_argument(
        "--live-url",
        help="Optional published origin to HTTP-check, e.g. https://inevitabul.github.io/",
    )
    parser.add_argument(
        "--skip-http",
        action="store_true",
        help="Skip the local HTTP server checks.",
    )
    parser.add_argument(
        "--skip-browser",
        action="store_true",
        help="Skip Playwright smoke checks.",
    )
    parser.add_argument(
        "--require-browser",
        action="store_true",
        help="Fail if Playwright/Chromium is unavailable.",
    )
    return parser.parse_args(list(argv) if argv is not None else None)


def main(argv: Iterable[str] | None = None) -> int:
    args = parse_args(argv)
    site_root = Path(args.site_root).resolve()
    report = Report()

    print(f"Verifying site at {site_root}")
    check_html_pages(site_root, report)

    local_server = None
    local_base = None
    if not args.skip_http or not args.skip_browser:
        local_server, local_base = start_local_server(site_root)
        report.ok(f"started local HTTP server at {local_base}")

    try:
        if not args.skip_http and local_base:
            check_http_origin(local_base, "local", report)
        if args.live_url:
            check_http_origin(args.live_url, "live", report)
        if not args.skip_browser and local_base:
            check_browser(local_base, report, args.require_browser)
        if args.live_url and not args.skip_browser:
            check_browser(args.live_url, report, require_browser=False)
    finally:
        if local_server is not None:
            local_server.shutdown()
            local_server.server_close()

    print()
    if report.errors:
        print(f"FAIL: {len(report.errors)} error(s)")
        for item in report.errors:
            print(item)
        return 1

    print("PASS: 0 errors")
    return 0


if __name__ == "__main__":
    sys.exit(main())
