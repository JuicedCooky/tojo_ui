"""Refresh data/units.js and img/ from the published Google Sheet.

Usage:  python scripts/update_data.py
Needs:  Pillow  (pip install pillow)

The sheet's embedded images are served from short-lived signed URLs, so this
script fetches the sheet HTML and downloads the portraits in one go.
"""
import concurrent.futures as cf
import datetime as dt
import hashlib
import html as H
import io
import json
import os
import re
import urllib.request

from PIL import Image

SHEET = "https://docs.google.com/spreadsheets/d/e/2PACX-1vRE8-R_xoNaUGGUMa_tHbq4NgUVcO9DzPQ5g9jhPBdOTdTjxsdW5yT3JteKfoS2xxzoyqItREEXSycW"
GID = "1940349316"  # "Tier List EN(Up to March2026/JP)"
JP_GID = "588413591"  # "Tier List (JP)": source of portraits missing from the EN tab
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# Background colors used in the sheet's "Color Legend" (and the slightly different
# shades actually used on unit cells).
ELEMENTS = {
    "#ea9999": "Fire",
    "#ffe599": "Thunder", "#ffd966": "Thunder",
    "#a4c2f4": "Ice", "#9fc5e8": "Ice",
    "#ffffff": "Light",
    "#8e7cc3": "Dark",
    "#b7b7b7": "Null",
    "#b6d7a8": "Multi",  # not in the legend; used for multi-element styles (e.g. Megumi SS6 Thunder+Ice)
}
LEFT_BOARD_END = 64  # sheet columns < 64 belong to the left (LB1) board
SKIP_COLS = {0, 64, 65, 66}  # tier labels and the decorative letter column


def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.read()


def parse_grid(page):
    css = re.search(r"<style[^>]*>(.*?)</style>", page, re.S).group(1)
    classes = {
        k: dict(x.split(":", 1) for x in v.split(";") if ":" in x)
        for k, v in re.findall(r"\.ritz \.waffle \.(s\d+)\{([^}]*)\}", css)
    }
    body = re.search(r"<tbody>(.*?)</tbody>", page, re.S).group(1)
    grid, taken = {}, set()
    for r, row in enumerate(re.findall(r"<tr[^>]*>(.*?)</tr>", body, re.S)):
        c = 0
        for tag, attrs, inner in re.findall(r"<(td|th)([^>]*)>(.*?)</\1>", row, re.S):
            if tag == "th":
                continue
            while (r, c) in taken:
                c += 1
            cs = int((re.search(r'colspan="(\d+)"', attrs) or [0, 1])[1])
            rs = int((re.search(r'rowspan="(\d+)"', attrs) or [0, 1])[1])
            cls = (re.search(r'class="(s\d+)"', attrs) or [0, None])[1]
            text = H.unescape(re.sub(r"<[^>]+>", "", re.sub(r"<br\s*/?>", "\n", inner))).strip()
            grid[(r, c)] = {
                "t": text,
                "bg": classes.get(cls, {}).get("background-color"),
                "cs": cs,
                "rs": rs,
                "img": [H.unescape(x) for x in re.findall(r'<img[^>]*src="([^"]*)"', inner)],
            }
            for i in range(rs):
                for j in range(cs):
                    taken.add((r + i, c + j))
            c += cs
    return grid


def header_at(grid, row, col):
    for (r, c), v in grid.items():
        if r == row and c <= col < c + v["cs"] and v["t"]:
            return v["t"], v["rs"]
    return None, 1


def main():
    page = get(f"{SHEET}/pubhtml/sheet?headers=false&gid={GID}").decode("utf8")
    grid = parse_grid(page)
    cell = lambda r, c: grid.get((r, c), {})

    weapons_cfg = json.load(open(os.path.join(ROOT, "scripts", "weapons.json"), encoding="utf8"))
    aliases = weapons_cfg.get("aliases", {})
    weapon_of = {n: w for w in ("Slash", "Pierce", "Strike") for n in weapons_cfg[w]}

    # Tier bands: labels in column 0, each spanning a block of rows.
    tiers = []
    for (r, c), v in grid.items():
        m = re.match(r"(\d+)\s*(.*)", v["t"], re.S) if c == 0 and r >= 3 else None
        if m:
            tiers.append((r, int(m.group(1)), " ".join(m.group(2).strip("()").split())))
    tiers.sort()

    def tier_for(row):
        return [t for t in tiers if t[0] <= row][-1][1]

    # Notes, criteria and board titles.
    boards = {
        "lb1": cell(0, 2).get("t", "Baseline: Limit Break 1 + SS1 Generalized"),
        "lb3": cell(0, 67).get("t", "Baseline: Limit Break 3+ and have All Styles"),
    }
    notes, criteria = [], []
    for (r, c), v in sorted(grid.items()):
        t = v["t"]
        if t.startswith("**"):
            notes.append(t.strip("* "))
        if c == 11 and t and cell(r, 10).get("t", "").isdigit():
            criteria.append(t)

    # Units: a 3-row portrait cell (bg = element), then name, then style.
    found = []
    for (r, c), v in grid.items():
        if not v["t"] or c in SKIP_COLS or not 3 <= r < 126:
            continue
        top = cell(r - 3, c)
        if top.get("rs") != 3:
            continue
        found.append((r, c, v["t"], cell(r + 1, c).get("t", ""), top))

    # A few EN cells have no portrait (e.g. Byakko SS3). Borrow it from the JP tier list tab,
    # which uses the same layout, matching on character + base style ("SS3 (debuff)" -> "SS3").
    style_id = lambda s: (re.match(r"S+\d*", s) or [s])[0]
    char_of = lambda n: aliases.get(n, n)
    missing = {(char_of(name), style_id(style)) for _, _, name, style, top in found if not top.get("img")}
    if missing:
        jp = parse_grid(get(f"{SHEET}/pubhtml/sheet?headers=false&gid={JP_GID}").decode("utf8"))
        fallback = {}
        for (r, c), v in jp.items():
            top = jp.get((r - 3, c), {})
            if v["t"] and top.get("rs") == 3 and top.get("img"):
                k = (char_of(v["t"]), style_id(jp.get((r + 1, c), {}).get("t", "")))
                fallback.setdefault(k, top["img"][0])
        for i, (r, c, name, style, top) in enumerate(found):
            k = (char_of(name), style_id(style))
            if not top.get("img") and k in fallback:
                found[i] = (r, c, name, style, {**top, "img": [fallback[k]]})
                print(f"Portrait for {name} {style} taken from the JP tab")

    # Download portraits concurrently (signed URLs expire within minutes).
    os.makedirs(os.path.join(ROOT, "img"), exist_ok=True)
    urls = sorted({top["img"][0] for *_, top in found if top.get("img")})
    with cf.ThreadPoolExecutor(8) as pool:
        raw = dict(zip(urls, pool.map(get, urls)))

    saved, units = {}, []
    for r, c, name, style, top in sorted(found):
        img = None
        if top.get("img"):
            im = Image.open(io.BytesIO(raw[top["img"][0]])).convert("RGBA")
            key = hashlib.md5(im.resize((16, 16)).tobytes()).hexdigest()[:10]
            if key not in saved:
                im.thumbnail((128, 128))
                saved[key] = f"img/{key}.webp"
                im.save(os.path.join(ROOT, saved[key]), "WEBP", quality=85)
            img = saved[key]
        role, role_rows = header_at(grid, 1, c)
        units.append({
            "name": name,
            "style": style,
            "element": ELEMENTS.get(top["bg"], "Null"),
            "weapon": weapon_of.get(aliases.get(name, name), "Unlisted"),
            "board": "lb1" if c < LEFT_BOARD_END else "lb3",
            "tier": tier_for(r),
            "role": role,
            "sub": header_at(grid, 2, c)[0] if role_rows == 1 else None,
            "img": img,
            "order": [r, c],
        })

    # Remove portraits that are no longer referenced.
    for f in os.listdir(os.path.join(ROOT, "img")):
        if f"img/{f}" not in saved.values():
            os.remove(os.path.join(ROOT, "img", f))

    out = {
        "meta": {
            "source": f"{SHEET}/pubhtml#gid={GID}",
            "updated": dt.date.today().isoformat(),
            "boards": boards,
            "tiers": [{"tier": n, "desc": d} for _, n, d in sorted(tiers, key=lambda t: -t[1])],
            "notes": notes,
            "criteria": criteria,
            "aliases": aliases,
        },
        "units": units,
    }
    os.makedirs(os.path.join(ROOT, "data"), exist_ok=True)
    # Written as a script (not JSON) so index.html also works when opened from disk.
    with open(os.path.join(ROOT, "data", "units.js"), "w", encoding="utf8") as f:
        f.write("// Generated by scripts/update_data.py. Do not edit by hand.\nwindow.TIER_DATA = ")
        json.dump(out, f, ensure_ascii=False, indent=1)
        f.write(";\n")
    unlisted = sorted({u["name"] for u in units if u["weapon"] == "Unlisted"})
    print(f"{len(units)} units, {len(saved)} portraits. No attack type for: {', '.join(unlisted) or 'none'}")


if __name__ == "__main__":
    main()
