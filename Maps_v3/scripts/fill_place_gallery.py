#!/usr/bin/env python3
"""Fill missing Google gallery photos in the MEDIA R2 bucket.

The script reads enabled places from production D1, lists
``place-gallery/{placeId}/`` objects, and downloads only enough new Google
photos to reach the target. A photo is skipped when its SHA-256 matches an
image already stored for that place. Interrupted runs resume from
``%TEMP%/manarah-gallery-fill-state.json``.

Requires Python 3.9+. Reads ``MAPS_API_KEY`` and ``CLOUDFLARE_API_TOKEN`` from
the environment or ``Maps_v3/.dev.vars``. Never prints either secret.

Examples:
  python Maps_v3/scripts/fill_place_gallery.py --dry-run
  python Maps_v3/scripts/fill_place_gallery.py --target 3 --photo-budget 60
  python Maps_v3/scripts/fill_place_gallery.py --target 8 --photo-budget 900
"""

from __future__ import annotations

import argparse
import hashlib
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
SLOT_RE = re.compile(r"^([1-8])\.(?:jpe?g|png|webp)$", re.IGNORECASE)
MAX_BYTES = 2 * 1024 * 1024
MAX_SLOTS = 8
STATE_PATH = Path(tempfile.gettempdir()) / "manarah-gallery-fill-state.json"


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


def request_json(url: str, headers: dict | None = None, timeout: int = 30) -> dict:
    """Fetch JSON and raise a readable error without echoing credentials."""
    request = urllib.request.Request(url, headers=headers or {})
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as error:
        raise RuntimeError(f"HTTP {error.code} for {urllib.parse.urlparse(url).path}") from error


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


def list_gallery(token: str) -> dict[str, list[str]]:
    """List stored gallery objects grouped by place ID."""
    grouped: dict[str, list[str]] = {}
    cursor = ""
    while True:
        query = urllib.parse.urlencode({"prefix": "place-gallery/", "per_page": "1000", **({"cursor": cursor} if cursor else {})})
        body = request_json(
            f"https://api.cloudflare.com/client/v4/accounts/{ACCOUNT_ID}/r2/buckets/{BUCKET}/objects?{query}",
            {"Authorization": f"Bearer {token}"},
        )
        if body.get("success") is False:
            raise RuntimeError("Could not list the gallery bucket.")
        for item in body.get("result") or []:
            parts = str(item.get("key") or "").split("/")
            if len(parts) != 3 or not PLACE_ID_RE.match(parts[1]) or not SLOT_RE.match(parts[2]):
                continue
            grouped.setdefault(parts[1], []).append(parts[2])
        info = body.get("result_info") or {}
        cursor = info.get("cursor") or ""
        if not info.get("is_truncated") and len(body.get("result") or []) < 1000:
            break
    return grouped


def object_bytes(token: str, key: str) -> bytes | None:
    """Download one private R2 object."""
    encoded = "/".join(urllib.parse.quote(part) for part in key.split("/"))
    request = urllib.request.Request(
        f"https://api.cloudflare.com/client/v4/accounts/{ACCOUNT_ID}/r2/buckets/{BUCKET}/objects/{encoded}",
        headers={"Authorization": f"Bearer {token}"},
    )
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            return response.read()
    except urllib.error.HTTPError:
        return None


def put_object(token: str, key: str, payload: bytes, content_type: str) -> None:
    """Upload one gallery image to the private bucket."""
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


def image_type(payload: bytes) -> str:
    """Return a supported image type after checking the file signature."""
    if payload.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if payload.startswith(b"\x89PNG"):
        return "image/png"
    if len(payload) >= 12 and payload[:4] == b"RIFF" and payload[8:12] == b"WEBP":
        return "image/webp"
    return ""


def extension_for(content_type: str) -> str:
    """Return the stored extension used by the gallery endpoint."""
    return {"image/png": "png", "image/webp": "webp"}.get(content_type, "jpg")


def meters(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    """Return the distance between two coordinates in meters."""
    from math import asin, cos, radians, sin, sqrt
    lat_delta = radians(lat2 - lat1)
    lng_delta = radians(lng2 - lng1)
    value = sin(lat_delta / 2) ** 2 + cos(radians(lat1)) * cos(radians(lat2)) * sin(lng_delta / 2) ** 2
    return 2 * 6_371_000 * asin(sqrt(value))


def google_json(url: str) -> dict:
    """Call one Places endpoint and stop the run on quota exhaustion."""
    body = request_json(url, timeout=20)
    if body.get("status") == "OVER_QUERY_LIMIT":
        raise RuntimeError("Google quota reached. Stop and rerun next month.")
    return body


def find_photos(api_key: str, place: dict, known_place_id: str) -> tuple[list[dict], str]:
    """Resolve one listing and return its photo references without downloading them."""
    lat = float(place.get("lat") or "nan")
    lng = float(place.get("lng") or "nan")
    bias = f"&locationbias=circle:250@{lat},{lng}" if lat == lat and lng == lng else ""
    if known_place_id.startswith("ChIJ"):
        details = google_json(
            "https://maps.googleapis.com/maps/api/place/details/json?"
            + urllib.parse.urlencode({"place_id": known_place_id, "fields": "photos,geometry", "key": api_key})
        )
        location = ((details.get("result") or {}).get("geometry") or {}).get("location") or {}
        if location and lat == lat and meters(lat, lng, location.get("lat", lat), location.get("lng", lng)) > 500:
            return [], "TOO_FAR"
        return (details.get("result") or {}).get("photos") or [], details.get("status") or "NO_PHOTOS"
    query = f"{place.get('name', '')}, {place.get('address', '')}"[:240]
    found = google_json(
        "https://maps.googleapis.com/maps/api/place/findplacefromtext/json?"
        + urllib.parse.urlencode({"input": query, "inputtype": "textquery", "fields": "place_id,geometry,photos", "key": api_key})
        + bias
    )
    candidates = found.get("candidates") or []
    if found.get("status") != "OK" or not candidates:
        return [], found.get("status") or "ZERO_RESULTS"
    candidate = candidates[0]
    location = (candidate.get("geometry") or {}).get("location") or {}
    if location and lat == lat and meters(lat, lng, location.get("lat", lat), location.get("lng", lng)) > 500:
        return [], "TOO_FAR"
    photos = candidate.get("photos") or []
    if len(photos) >= 10 or not candidate.get("place_id"):
        return photos, "OK"
    details = google_json(
        "https://maps.googleapis.com/maps/api/place/details/json?"
        + urllib.parse.urlencode({"place_id": candidate["place_id"], "fields": "photos,geometry", "key": api_key})
    )
    return (details.get("result") or {}).get("photos") or photos, details.get("status") or "OK"


def download_photo(api_key: str, reference: str) -> tuple[bytes, str] | None:
    """Download one Places photo and reject anything that is not a real image."""
    url = "https://maps.googleapis.com/maps/api/place/photo?" + urllib.parse.urlencode(
        {"maxwidth": "1200", "photo_reference": reference, "key": api_key}
    )
    request = urllib.request.Request(url)
    try:
        with urllib.request.urlopen(request, timeout=25) as response:
            if response.status >= 300:
                return None
            payload = response.read(MAX_BYTES + 1)
    except urllib.error.HTTPError as error:
        if error.code in {403, 429}:
            raise RuntimeError("Google photo quota reached. Stop and rerun next month.") from error
        return None
    content_type = image_type(payload)
    if not content_type or len(payload) < 1000 or len(payload) > MAX_BYTES:
        return None
    return payload, content_type


def load_state() -> dict:
    """Load the local resume file."""
    try:
        return json.loads(STATE_PATH.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return {}


def save_state(state: dict) -> None:
    """Save progress so a rerun skips completed places."""
    STATE_PATH.write_text(json.dumps(state), encoding="utf-8")


def next_slot(used: set[int]) -> int | None:
    """Return the lowest unused gallery slot from 1 through 8."""
    for number in range(1, MAX_SLOTS + 1):
        if number not in used:
            return number
    return None


def parse_args() -> argparse.Namespace:
    """Parse the command-line options."""
    parser = argparse.ArgumentParser(description="Fill missing Google gallery photos without storing duplicates.")
    parser.add_argument("--target", type=int, default=3, help="Photos to keep for each place, from 1 to 8.")
    parser.add_argument("--photo-budget", type=int, default=60, help="Maximum Place Photo downloads for this run.")
    parser.add_argument("--place", action="append", default=[], help="Limit the run to one six-character place ID. Repeatable.")
    parser.add_argument("--skip", action="append", default=["cpzakb"], help="Place ID to leave unchanged. Repeatable.")
    parser.add_argument("--dry-run", action="store_true", help="List short places without calling Google or writing R2.")
    parser.add_argument("--reset-state", action="store_true", help="Ignore the local resume file.")
    args = parser.parse_args()
    if not 1 <= args.target <= MAX_SLOTS:
        parser.error("--target must be from 1 to 8.")
    if args.photo_budget < 0:
        parser.error("--photo-budget must be 0 or greater.")
    return args


def main() -> int:
    """Find short galleries and fill only their missing unique photos."""
    args = parse_args()
    token = read_var("CLOUDFLARE_API_TOKEN") or read_var("CLOUDFLARE_DB_BACKUP_API_TOKEN")
    api_key = read_var("MAPS_API_KEY")
    if not token or (not api_key and not args.dry_run):
        print("Missing CLOUDFLARE_API_TOKEN or MAPS_API_KEY in Maps_v3/.dev.vars.", file=sys.stderr)
        return 1
    places = d1_rows(token, "SELECT id, name, address, lat, lng FROM places WHERE disabled = 0")
    known = d1_rows(token, "SELECT place_id, google_place_id FROM place_google_ids")
    submissions = d1_rows(token, "SELECT app_place_id, place_id FROM new_places WHERE place_id LIKE 'ChIJ%'")
    known_by_id = {}
    for row in submissions:
        if str(row.get("place_id") or "").startswith("ChIJ"):
            known_by_id[str(row.get("app_place_id") or "").lower()] = row["place_id"]
    for row in known:
        if str(row.get("google_place_id") or "").startswith("ChIJ"):
            known_by_id[str(row.get("place_id") or "").lower()] = row["google_place_id"]
    gallery = list_gallery(token)
    selected = {item.lower() for item in args.place}
    skipped = {item.lower() for item in args.skip}
    short = []
    for place in places:
        place_id = str(place.get("id") or "").lower()
        if not PLACE_ID_RE.match(place_id) or place_id in skipped:
            continue
        if selected and place_id not in selected:
            continue
        names = gallery.get(place_id, [])
        if len(names) < args.target:
            short.append({**place, "id": place_id, "stored": len(names)})
    print(f"[gallery] {len(short)} places are below {args.target} photos.")
    if args.dry_run:
        for place in short:
            print(f"[gallery] {place['id']} {place.get('name', '')} {place['stored']}/{args.target}")
        return 0
    state = {} if args.reset_state else load_state()
    photo_calls = 0
    for place in short:
        place_id = place["id"]
        if state.get(place_id, {}).get("status") == "done" and state[place_id].get("target") == args.target:
            continue
        if photo_calls >= args.photo_budget:
            print(f"[gallery] stopped at the {args.photo_budget} photo-download budget.")
            break
        names = gallery.get(place_id, [])
        hashes = set()
        for name in names:
            payload = object_bytes(token, f"place-gallery/{place_id}/{name}")
            if payload:
                hashes.add(hashlib.sha256(payload).hexdigest())
        used = {int(SLOT_RE.match(name).group(1)) for name in names if SLOT_RE.match(name)}
        photos, status = find_photos(api_key, place, known_by_id.get(place_id, ""))
        added = 0
        seen_refs = set()
        for photo in photos:
            if len(names) + added >= args.target or photo_calls >= args.photo_budget:
                break
            reference = photo.get("photo_reference") or ""
            if not reference or reference in seen_refs:
                continue
            seen_refs.add(reference)
            photo_calls += 1
            downloaded = download_photo(api_key, reference)
            if not downloaded:
                continue
            payload, content_type = downloaded
            digest = hashlib.sha256(payload).hexdigest()
            if digest in hashes:
                continue
            slot = next_slot(used)
            if slot is None:
                break
            filename = f"{slot}.{extension_for(content_type)}"
            put_object(token, f"place-gallery/{place_id}/{filename}", payload, content_type)
            used.add(slot)
            hashes.add(digest)
            added += 1
        total = len(names) + added
        state[place_id] = {"status": "done", "target": args.target, "stored": total, "found": status}
        save_state(state)
        print(f"[gallery] {place_id} {place.get('name', '')} {total}/{args.target} (+{added}, {status})")
        time.sleep(0.08)
    print(f"[gallery] used {photo_calls} photo downloads.")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except RuntimeError as error:
        print(f"[gallery] {error}", file=sys.stderr)
        raise SystemExit(1)
    except KeyboardInterrupt:
        print("[gallery] stopped. Rerun the same command to resume.", file=sys.stderr)
        raise SystemExit(130)
