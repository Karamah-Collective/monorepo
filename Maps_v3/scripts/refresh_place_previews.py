#!/usr/bin/env python3
"""Refresh every Google link-preview image in the MEDIA R2 bucket.

Run this on a normal home or office connection. GitHub-hosted runners are
rate-limited by Google when they request Maps link previews. The script does
not call the Places Photo API, so it does not spend the monthly photo cap.

It reads enabled places, fetches each Maps page from this machine, downloads
the preview image, and replaces ``place-previews/{placeId}``. A place with no
Maps link is skipped. A rate limit stops the run; rerun the same command to
continue from the local progress file.

Requires Python 3.9+. Reads ``CLOUDFLARE_API_TOKEN`` from the environment or
``Maps_v3/.dev.vars``. Never prints the token.

Examples:
  python Maps_v3/scripts/refresh_place_previews.py --dry-run
  python Maps_v3/scripts/refresh_place_previews.py
  python Maps_v3/scripts/refresh_place_previews.py --limit 20
"""

from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
MAPS_DIR = REPO_ROOT / "Maps_v3"
WRANGLER = REPO_ROOT / "node_modules" / "wrangler" / "bin" / "wrangler.js"
ACCOUNT_ID = "4679b2bc7d254ccaf8243a3c727148f9"
DATABASE = "halal-finder-db"
BUCKET = "manarah-media"
PLACE_ID_RE = re.compile(r"^[a-z0-9]{6}$")
IMAGE_HOSTS = {"dimg-pa.googleapis.com", "lh3.googleusercontent.com"}
MAX_BYTES = 2 * 1024 * 1024
PROGRESS_PATH = Path(tempfile.gettempdir()) / "manarah-preview-refresh-progress.txt"
SOCIAL_AGENT = "facebookexternalhit/1.1"
BROWSER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"


def read_var(name: str) -> str:
    """Read one secret from the environment or the gitignored vars file."""
    value = os.environ.get(name, "").strip().strip("\"'")
    if value:
        return value
    vars_file = MAPS_DIR / ".dev.vars"
    if not vars_file.exists():
        return ""
    pattern = re.compile(rf"^\s*{re.escape(name)}\s*=\s*(.*?)\s*$")
    for line in vars_file.read_text(encoding="utf-8").splitlines():
        match = pattern.match(line)
        if match:
            return match.group(1).strip().strip("\"'")
    return ""


def wrangler(args: list[str], token: str) -> str:
    """Run one wrangler command with the Cloudflare token kept out of argv."""
    node = shutil.which("node")
    if not node:
        raise RuntimeError("Node.js is not installed.")
    if not WRANGLER.exists():
        raise RuntimeError("Wrangler is not installed. Run npm install from the repo root.")
    result = subprocess.run(
        [node, str(WRANGLER), *args],
        cwd=MAPS_DIR,
        text=True,
        capture_output=True,
        check=False,
        env={**os.environ, "CLOUDFLARE_API_TOKEN": token, "CLOUDFLARE_ACCOUNT_ID": ACCOUNT_ID, "WRANGLER_SEND_METRICS": "false"},
    )
    if result.returncode:
        message = (result.stderr or result.stdout).strip().splitlines()
        raise RuntimeError(message[-1] if message else "Wrangler failed.")
    return result.stdout


def d1_rows(token: str, sql: str) -> list[dict]:
    """Run one remote D1 query and return its result rows."""
    raw = wrangler(["d1", "execute", DATABASE, "--remote", "--json", "--yes", "--command", sql], token)
    parsed = json.loads(raw)
    if isinstance(parsed, list):
        for item in parsed:
            if isinstance(item, dict) and isinstance(item.get("results"), list):
                return item["results"]
    if isinstance(parsed, dict) and isinstance(parsed.get("results"), list):
        return parsed["results"]
    raise RuntimeError("D1 did not return rows.")


def is_google_maps_link(value: str) -> bool:
    """Accept only a Google Maps page or short link."""
    try:
        url = urllib.parse.urlparse(value)
    except ValueError:
        return False
    host = (url.hostname or "").lower()
    if host in {"maps.app.goo.gl", "maps.google.com"}:
        return True
    return host in {"google.com", "www.google.com", "goo.gl", "g.co"} and url.path.startswith("/maps")


def maps_link_for(place: dict, submitted: dict[str, str]) -> str:
    """Return the stored Maps URL for one place."""
    raw = ""
    try:
        info = json.loads(place.get("google_info") or "{}")
        if isinstance(info, dict):
            raw = str(info.get("previewMapsUrl") or info.get("mapsUrl") or "")
    except (TypeError, json.JSONDecodeError):
        raw = ""
    link = raw if is_google_maps_link(raw) else submitted.get(str(place.get("id") or "").lower(), "")
    return link if is_google_maps_link(link) else ""


def fetch_text(url: str, user_agent: str) -> tuple[int, str, str]:
    """Fetch one HTML page and return status, final URL, and body."""
    request = urllib.request.Request(url, headers={
        "User-Agent": user_agent,
        "Accept": "text/html,application/xhtml+xml",
        "Accept-Language": "fi-FI,fi;q=0.9,en;q=0.8",
    })
    try:
        with urllib.request.urlopen(request, timeout=20) as response:
            body = response.read(1_500_000).decode("utf-8", "replace")
            return response.status, response.geturl(), body
    except urllib.error.HTTPError as error:
        return error.code, url, ""


def preview_url_from_html(html: str, page_url: str) -> str:
    """Read an accepted Google image URL from a Maps page."""
    if "google." not in urllib.parse.urlparse(page_url).hostname and "maps.app.goo.gl" not in page_url:
        return ""
    patterns = [
        r'<meta[^>]+property=["\']og:image["\'][^>]+content=["\']([^"\']+)',
        r'<meta[^>]+content=["\']([^"\']+)["\'][^>]+property=["\']og:image["\']',
    ]
    for pattern in patterns:
        match = re.search(pattern, html, re.IGNORECASE)
        if not match:
            continue
        candidate = urllib.parse.unquote(match.group(1).replace("&amp;", "&"))
        try:
            parsed = urllib.parse.urlparse(candidate)
        except ValueError:
            continue
        if parsed.scheme == "https" and (parsed.hostname or "").lower() in IMAGE_HOSTS:
            return candidate
    return ""


def fetch_preview_url(maps_url: str) -> tuple[str, int]:
    """Resolve one Maps link to its current preview image URL."""
    status, final_url, html = fetch_text(maps_url, SOCIAL_AGENT)
    if status == 429:
        return "", 429
    image = preview_url_from_html(html, final_url)
    if image:
        return image, status
    status, final_url, html = fetch_text(maps_url, BROWSER_AGENT)
    if status == 429:
        return "", 429
    return preview_url_from_html(html, final_url), status


def image_type(payload: bytes) -> str:
    """Return a supported image type after checking the file signature."""
    if payload.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if payload.startswith(b"\x89PNG"):
        return "image/png"
    if len(payload) >= 12 and payload[:4] == b"RIFF" and payload[8:12] == b"WEBP":
        return "image/webp"
    return ""


def download_image(url: str) -> tuple[bytes, str] | None:
    """Download one accepted preview and reject HTML or oversized bodies."""
    parsed = urllib.parse.urlparse(url)
    if parsed.scheme != "https" or (parsed.hostname or "").lower() not in IMAGE_HOSTS:
        return None
    request = urllib.request.Request(url, headers={"Accept": "image/jpeg,image/png,image/webp,image/*"})
    try:
        with urllib.request.urlopen(request, timeout=20) as response:
            if response.status >= 300:
                return None
            payload = response.read(MAX_BYTES + 1)
    except urllib.error.HTTPError as error:
        if error.code == 429:
            raise RuntimeError("Google rate limit reached. Stop and rerun later.") from error
        return None
    content_type = image_type(payload)
    if not content_type or len(payload) > MAX_BYTES:
        return None
    return payload, content_type


def put_object(token: str, key: str, payload: bytes, content_type: str) -> None:
    """Replace one private preview object."""
    encoded = "/".join(urllib.parse.quote(part) for part in key.split("/"))
    request = urllib.request.Request(
        f"https://api.cloudflare.com/client/v4/accounts/{ACCOUNT_ID}/r2/buckets/{BUCKET}/objects/{encoded}",
        data=payload,
        method="PUT",
        headers={"Authorization": f"Bearer {token}", "Content-Type": content_type},
    )
    with urllib.request.urlopen(request, timeout=60) as response:
        if response.status >= 300:
            raise RuntimeError(f"Could not store {key}.")


def load_done() -> set[str]:
    """Load place IDs already refreshed by this local run."""
    try:
        return {line.strip().lower() for line in PROGRESS_PATH.read_text(encoding="utf-8").splitlines() if PLACE_ID_RE.match(line.strip())}
    except OSError:
        return set()


def mark_done(place_id: str) -> None:
    """Remember one refreshed place so a rerun can continue."""
    with PROGRESS_PATH.open("a", encoding="utf-8") as handle:
        handle.write(f"{place_id}\n")


def parse_args() -> argparse.Namespace:
    """Parse the command-line options."""
    parser = argparse.ArgumentParser(description="Refresh all Google link-preview images from this machine.")
    parser.add_argument("--limit", type=int, default=0, help="Maximum places to refresh. 0 means all.")
    parser.add_argument("--delay", type=float, default=2.5, help="Seconds to wait between Google requests.")
    parser.add_argument("--dry-run", action="store_true", help="List places with a Maps link without fetching or writing.")
    parser.add_argument("--reset-progress", action="store_true", help="Ignore the local progress file and refresh every place.")
    args = parser.parse_args()
    if args.limit < 0:
        parser.error("--limit must be 0 or greater.")
    if args.delay < 0:
        parser.error("--delay must be 0 or greater.")
    return args


def main() -> int:
    """Refresh every stored link preview from the machine running this script."""
    args = parse_args()
    token = read_var("CLOUDFLARE_API_TOKEN") or read_var("CLOUDFLARE_DB_BACKUP_API_TOKEN")
    if not token:
        print("Missing CLOUDFLARE_API_TOKEN in Maps_v3/.dev.vars.", file=sys.stderr)
        return 1
    places = d1_rows(token, "SELECT id, name, google_info FROM places WHERE disabled = 0")
    submissions = d1_rows(token, "SELECT app_place_id, maps_link FROM new_places WHERE app_place_id != '' AND maps_link != '' ORDER BY id")
    submitted = {}
    for row in submissions:
        link = str(row.get("maps_link") or "")
        if is_google_maps_link(link):
            submitted[str(row.get("app_place_id") or "").lower()] = link
    done = set() if args.reset_progress else load_done()
    candidates = []
    for place in places:
        place_id = str(place.get("id") or "").lower()
        link = maps_link_for(place, submitted)
        if not PLACE_ID_RE.match(place_id) or not link or place_id in done:
            continue
        candidates.append({**place, "id": place_id, "maps_link": link})
    candidates.sort(key=lambda item: item["id"])
    if args.limit:
        candidates = candidates[:args.limit]
    print(f"[preview] {len(candidates)} places have a Maps link to refresh.")
    if args.dry_run:
        for place in candidates[:40]:
            print(f"[preview] {place['id']} {place.get('name', '')}")
        return 0

    stored = 0
    failed = 0
    for index, place in enumerate(candidates):
        image_url, status = fetch_preview_url(place["maps_link"])
        if status == 429:
            print("[preview] Google rate limit reached. Rerun the same command later.", file=sys.stderr)
            return 1
        downloaded = download_image(image_url) if image_url else None
        if not downloaded:
            failed += 1
            print(f"[preview] {place['id']} {place.get('name', '')} no image ({status})")
        else:
            payload, content_type = downloaded
            put_object(token, f"place-previews/{place['id']}", payload, content_type)
            mark_done(place["id"])
            stored += 1
            print(f"[preview] {place['id']} {place.get('name', '')} stored {len(payload)} bytes")
        if index < len(candidates) - 1 and args.delay:
            time.sleep(args.delay)
    print(f"[preview] stored {stored}, missed {failed}.")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except RuntimeError as error:
        print(f"[preview] {error}", file=sys.stderr)
        raise SystemExit(1)
    except KeyboardInterrupt:
        print("[preview] stopped. Rerun the same command to resume.", file=sys.stderr)
        raise SystemExit(130)
