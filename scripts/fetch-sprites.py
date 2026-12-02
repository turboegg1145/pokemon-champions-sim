#!/usr/bin/env python3
"""
Download & compress Pokémon Champions sprites into Animated WebP (capped frames)
or crisp static WebP fallback, staying well within Bilibili Toy's 50MB package limit.
"""
import concurrent.futures
import io
import json
import os
import sys
import urllib.request
from pathlib import Path
from PIL import Image

MANIFEST = Path("src/data/champions-sprites.json")
OUT_DIR = Path("public/sprites")
OUT_DIR.mkdir(parents=True, exist_ok=True)

HEADERS = {"User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36"}

# Showdown sprite filename quirks
SPRITE_OVERRIDES = {
    "nidoranf": "nidoranf",
    "nidoranm": "nidoranm",
    "mrmime": "mrmime",
    "mrmime-galar": "mrmime-galar",
    "hooh": "hooh",
    "porygonz": "porygonz",
    "kommoo": "kommoo",
    "jangmoo": "jangmoo",
    "hakamoo": "hakamoo",
    "type-null": "typenull",
    "tapukoko": "tapukoko",
    "tapulele": "tapulele",
    "tapubulu": "tapubulu",
    "tapufini": "tapufini",
    "mimejr": "mimejr",
    "farfetchd": "farfetchd",
    "farfetchd-galar": "farfetchd-galar",
    "sirfetchd": "sirfetchd",
    "florges-blue": "florges",
    "florges-orange": "florges",
    "florges-white": "florges",
    "florges-yellow": "florges",
    "meowstic-f": "meowstic-f",
    "indeedee-f": "indeedee-f",
    "basculegion-f": "basculegion-f",
    "oinkologne-f": "oinkologne-f",
    "tatsugiri-droopy": "tatsugiri-droopy",
    "tatsugiri-stretchy": "tatsugiri-stretchy",
    "maushold-four": "maushold-four",
    "dudunsparce-three-segment": "dudunsparce-threesegment",
    "palafin-hero": "palafin-hero",
    "aegislash-blade": "aegislash-blade",
    "mimikyu-busted": "mimikyu-busted",
    "eiscue-noice": "eiscue-noice",
    "morpeko-hangry": "morpeko-hangry",
    "gimmighoul-roaming": "gimmighoul-roaming",
    "ursaluna-bloodmoon": "ursaluna-bloodmoon",
    "squawkabilly-blue": "squawkabilly-blue",
    "squawkabilly-yellow": "squawkabilly-yellow",
    "squawkabilly-white": "squawkabilly-white",
    "rotom-wash": "rotom-wash",
    "rotom-heat": "rotom-heat",
    "rotom-mow": "rotom-mow",
    "rotom-frost": "rotom-frost",
    "rotom-fan": "rotom-fan",
    "lycanroc-midnight": "lycanroc-midnight",
    "lycanroc-dusk": "lycanroc-dusk",
    "toxtricity-low-key": "toxtricity-lowkey",
    "toxtricity-lowkey": "toxtricity-lowkey",
    "urshifu-rapid-strike": "urshifu-rapidstrike",
    "urshifu-rapidstrike": "urshifu-rapidstrike",
    "sinistcha-masterpiece": "sinistcha",
    "polteageist-antique": "polteageist",
    "vivillon-fancy": "vivillon-fancy",
    "vivillon-pokeball": "vivillon-pokeball",
    "tauros-paldeacombat": "tauros-paldeacombat",
    "tauros-paldeablaze": "tauros-paldeablaze",
    "tauros-paldeaaqua": "tauros-paldeaaqua",
}


def fetch_url(url: str) -> bytes | None:
    try:
        req = urllib.request.Request(url, headers=HEADERS)
        with urllib.request.urlopen(req, timeout=12) as resp:
            if resp.status == 200:
                return resp.read()
    except Exception:
        return None
    return None


MIN_SPRITE_DIM = 64


def pad_min_dim(img: Image.Image) -> Image.Image:
    rgba = img.convert("RGBA")
    w, h = rgba.size
    if w >= MIN_SPRITE_DIM and h >= MIN_SPRITE_DIM:
        return rgba
    nw, nh = max(w, MIN_SPRITE_DIM), max(h, MIN_SPRITE_DIM)
    canvas = Image.new("RGBA", (nw, nh), (0, 0, 0, 0))
    canvas.paste(rgba, ((nw - w) // 2, (nh - h) // 2))
    return canvas


def convert_to_webp(raw: bytes, is_gif: bool) -> bytes:
    im = Image.open(io.BytesIO(raw))
    out = io.BytesIO()
    if is_gif:
        frames, durations = [], []
        try:
            while True:
                frames.append(pad_min_dim(im))
                durations.append(im.info.get("duration", 50) or 50)
                im.seek(im.tell() + 1)
        except EOFError:
            pass
        if len(frames) > 1:
            # Cap at ~14 frames so every animated sprite stays ~25-45KB
            step = max(1, len(frames) // 14)
            f2 = frames[::step]
            d2 = [min(240, durations[i] * step) for i in range(0, len(frames), step)]
            f2[0].save(
                out,
                format="WEBP",
                save_all=True,
                append_images=f2[1:],
                duration=d2,
                loop=0,
                quality=62,
                method=4,
                minimize_size=True,
            )
            data = out.getvalue()
            # If still > 65KB, downsample to 10 frames at quality 55
            if len(data) > 65_000 and len(f2) > 10:
                out = io.BytesIO()
                step2 = max(1, len(frames) // 10)
                f3 = frames[::step2]
                d3 = [min(260, durations[i] * step2) for i in range(0, len(frames), step2)]
                f3[0].save(
                    out,
                    format="WEBP",
                    save_all=True,
                    append_images=f3[1:],
                    duration=d3,
                    loop=0,
                    quality=55,
                    method=4,
                    minimize_size=True,
                )
                return out.getvalue()
            return data
        else:
            frames[0].save(out, format="WEBP", quality=82, method=6)
            return out.getvalue()
    else:
        pad_min_dim(im).save(out, format="WEBP", quality=82, method=6)
        return out.getvalue()


def process_one(item):
    ps_id, info = item
    out_file = OUT_DIR / f"{ps_id}.webp"
    if out_file.exists() and out_file.stat().st_size > 200:
        return (ps_id, "cached", out_file.stat().st_size)

    sprite_id = SPRITE_OVERRIDES.get(info["spriteId"], info["spriteId"])
    candidates = [
        (f"https://play.pokemonshowdown.com/sprites/ani/{sprite_id}.gif", True),
        (f"https://play.pokemonshowdown.com/sprites/ani/{ps_id}.gif", True),
        (f"https://play.pokemonshowdown.com/sprites/dex/{sprite_id}.png", False),
        (f"https://play.pokemonshowdown.com/sprites/gen5/{sprite_id}.png", False),
        (f"https://play.pokemonshowdown.com/sprites/dex/{ps_id}.png", False),
        (f"https://play.pokemonshowdown.com/sprites/gen5/{ps_id}.png", False),
    ]
    # Try stripping second hyphen if present (e.g. charizard-mega-y -> charizard-megay)
    if sprite_id.count("-") >= 2:
        parts = sprite_id.split("-")
        alt = parts[0] + "-" + "".join(parts[1:])
        candidates.insert(1, (f"https://play.pokemonshowdown.com/sprites/ani/{alt}.gif", True))
        candidates.insert(3, (f"https://play.pokemonshowdown.com/sprites/dex/{alt}.png", False))

    for url, is_gif in candidates:
        raw = fetch_url(url)
        if raw and len(raw) > 100:
            try:
                webp = convert_to_webp(raw, is_gif)
                out_file.write_bytes(webp)
                return (ps_id, "ani" if is_gif else "static", len(webp))
            except Exception:
                continue
    return (ps_id, "MISSING", 0)


def main():
    manifest = json.loads(MANIFEST.read_text("utf-8"))
    items = list(manifest.items())
    results = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=16) as pool:
        for res in pool.map(process_one, items):
            results.append(res)

    total_bytes = sum(r[2] for r in results)
    ani_cnt = sum(1 for r in results if r[1] == "ani")
    static_cnt = sum(1 for r in results if r[1] == "static")
    cached_cnt = sum(1 for r in results if r[1] == "cached")
    missing = [r[0] for r in results if r[1] == "MISSING"]

    print(
        f"Sprites done: {len(results)} total | ani={ani_cnt} static={static_cnt} cached={cached_cnt} missing={len(missing)} | total={total_bytes/1024/1024:.2f} MB"
    )
    if missing:
        print("Missing sprites:", missing[:30])


if __name__ == "__main__":
    main()
