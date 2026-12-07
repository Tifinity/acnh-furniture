"""Fetch public ACNH source tabs and keep the raw exports in the ignored cache."""
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from urllib.parse import urlencode
import csv
import io
import json
import re
import subprocess

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / ".cache"
SHEETS = {
    "main": "13d_LAJPlxMa_DubPTuirkIV4DERBMXbrWQsmSh8ReK4",
    "locale": "1MMbsvDfu59OY9YBEAfHhFJ6O8vRTllNFgMrX7RBZuyI",
}
MAIN_TABS = (
    "Housewares", "Miscellaneous", "Wall-mounted", "Ceiling Decor", "Artwork", "Recipes",
    "Wallpaper", "Floors", "Rugs", "Tops", "Bottoms", "Dress-Up", "Headwear", "Accessories",
    "Socks", "Shoes", "Bags", "Umbrellas", "Fish", "Insects", "Sea Creatures", "Plants",
    "Clothing Other", "Seasons and Events", "Fossils",
)
FOSSIL_LOCALE_TABS = ("Fossils", "Fossil Groups")
LOCALE_TABS = (
    "Furniture", "Art", "Bug Models", "Fish Models", "Door Deco", "Event Items", "Etc",
    "Gyroids", "Dishes", "Wallpaper", "Floors", "Rugs", "Tops", "Bottoms", "Dress-Up",
    "Caps", "Helmets", "Accessories", "Socks", "Shoes", "Wetsuits", "Bags", "Handbags",
    "Umbrellas", "Fish", "Bugs", "Sea Creatures", "Plants", "Crafting Items", "Shells",
    "HHA Themes", "HHA Situations", "Item Variant Names", "Item Pattern Names", "Event Names",
) + FOSSIL_LOCALE_TABS


def download(suffix):
    options = [
        ("https://docs.google.com", []),
        ("https://www.google.com", ["-H", "Host: docs.google.com"]),
    ]
    errors = []
    for host, headers in options * 2:
        result = subprocess.run(
            ["curl", "-fsSL", "--connect-timeout", "7", "--max-time", "32", *headers, host + suffix],
            capture_output=True,
        )
        if not result.returncode:
            return result.stdout.decode("utf-8-sig")
        errors.append(result.stderr.decode().strip())
    raise RuntimeError(f"{suffix}: {'; '.join(dict.fromkeys(errors))}")


def fetch_image_index(refresh=False):
    target = CACHE / "catalogue-images-source.json"
    if target.exists() and not refresh:
        return
    result = subprocess.run(
        ["curl", "--compressed", "-fsSL", "--retry", "2", "--connect-timeout", "8",
         "--max-time", "55", "https://catalogue.ac/data/data.json"],
        check=True, capture_output=True,
    )
    parsed = json.loads(result.stdout)
    if not parsed.get("data", {}).get("housewares"):
        raise ValueError("Unexpected image index format")
    target.write_bytes(result.stdout)


def read_rows(text):
    return list(csv.DictReader(io.StringIO(text)))


def cache_path(kind, tab):
    return CACHE / f"{kind}-{tab}.csv"


def fetch_tab(kind, tab, refresh=False):
    path = cache_path(kind, tab)
    if path.exists() and not refresh:
        return len(read_rows(path.read_text()))
    query = urlencode({"tqx": "out:csv", "sheet": tab})
    text = download(f"/spreadsheets/d/{SHEETS[kind]}/gviz/tq?{query}")
    rows = read_rows(text)
    expected = "Id" if kind == "locale" else "Name"
    if not rows or expected not in rows[0]:
        raise ValueError(f"{kind}/{tab}: unexpected headers {list(rows[0]) if rows else []}")
    path.write_text(text)
    return len(rows)


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser()
    parser.add_argument("--refresh", action="store_true")
    parser.add_argument("--list-tabs", action="store_true")
    args = parser.parse_args()
    CACHE.mkdir(exist_ok=True)
    failed = []
    with ThreadPoolExecutor(max_workers=9) as executor:
        if args.list_tabs:
            jobs = {executor.submit(download, f"/spreadsheets/d/{sheet_id}/htmlview"): kind
                    for kind, sheet_id in SHEETS.items()}
            for job in as_completed(jobs):
                print(jobs[job], re.findall(r'items\.push\(\{name: "(.*?)", pageUrl:.*?gid: "(\d+)"', job.result()))
        else:
            jobs = {
                executor.submit(fetch_tab, kind, tab, args.refresh): (kind, tab)
                for kind, tabs in (("main", MAIN_TABS), ("locale", LOCALE_TABS))
                for tab in tabs
            }
            asset_job = executor.submit(fetch_image_index, args.refresh)
            for job in as_completed(jobs):
                kind, tab = jobs[job]
                try:
                    print(f"{kind}/{tab}: {job.result():,}")
                except (RuntimeError, ValueError) as error:
                    failed.append(str(error))
                    print(error)
            asset_job.result()
    if failed:
        raise SystemExit(f"{len(failed)} tabs could not be fetched")
