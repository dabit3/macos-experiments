import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed

from PIL import Image, ImageOps

from build_world import image_uri, open_rgb
from fal_client import ASSETS, FalClient
from postprocess import chroma_key


LETTERING = {
    "title_logo": (1024, "21:9",
                   'Letter the exact title "SANDS OF ARRAKIS" in one bold, wide line of '
                   'custom-carved weathered-gold capitals. Center the exact, smaller subtitle '
                   '"SPICE SIEGE" beneath it in an engraved obsidian-basalt crest. '
                   "Crisp silhouettes, dramatic bevels, restrained gold spice rim glow, "
                   "with subtle chisel marks. Make every letter unmistakable at small size."),
    "victory_banner": (768, "21:9",
                       'Letter the exact word "VICTORY" in big clean golden-brass capitals. '
                       "Build an ornate sculpted dark-stone banner with flared, chiseled brass "
                       "ends, a symmetrical silhouette, and a restrained, warm spice glow."),
    "defeat_banner": (768, "21:9",
                      'Letter the exact word "DEFEAT" in big worn, ember-lit capitals. '
                      "Build a weathered obsidian banner with fractured ends, iron bevels and "
                      "small crimson-ember seams. Dark and solemn, with high-contrast lettering."),
}

MENU = {"btn_play": "PLAY", "btn_play_again": "PLAY AGAIN"}

SQUARES = {
    "hero_portrait": "Tight three-quarter head-and-shoulders portrait of a Fremen desert warrior "
                     "in a dark stillsuit hood and weathered ochre cloth. Unmistakable glowing "
                     "blue-within-blue eyes under the hood, warm golden desert rim light, "
                     "dark basalt-brown background; focused, resolute expression.",
    "icon_slow_blade": "A single large curved ivory crysknife thrusts diagonally through a "
                       "crimson-and-cobalt energy barrier. Paint a distinct sharp blade edge, "
                       "a fractured luminous membrane and a dark wine-colored backdrop.",
    "icon_shield_bash": "A bright convex electric-blue Holtzman shield dome throws back a "
                        "burst of flying cyan sparks. Show one bold arc and a concentrated "
                        "white-blue impact at its rim against deep indigo.",
    "icon_thumper": "One brutalist brass-and-iron desert thumper, its ribbed piston hitting "
                    "ochre sand, with two bold concentric golden mechanical shockwaves. "
                    "Make the shape of the tripod and the heavy piston readable in miniature.",
    "icon_sand_step": "A cloaked desert warrior streaks diagonally forward in a low dash; "
                      "a sweeping golden sand vortex curls behind the dark, readable silhouette. "
                      "One clear gesture, with the haze and grit secondary.",
}


def finish(image, width, transparent):
    if not transparent:
        return ImageOps.fit(image.convert("RGB"), (width, width), Image.Resampling.LANCZOS)
    cutout = chroma_key(image)
    alpha = cutout.getchannel("A")
    bbox = alpha.point(lambda value: 255 if value >= 24 else 0).getbbox()
    if not bbox or alpha.getextrema()[0] != 0:
        raise ValueError("Expected visible artwork on an isolated magenta background")
    cutout = cutout.crop(bbox)
    margin = round(width * .015)
    trimmed_width = width - 2 * margin
    height = max(1, round(cutout.height * trimmed_width / cutout.width))
    image = Image.new("RGBA", (width, height + 2 * margin))
    image.paste(cutout.resize((trimmed_width, height), Image.Resampling.LANCZOS), (margin, margin))
    return image


def build_one(client, name, style_ref, output):
    transparent = name in LETTERING or name in MENU
    if name in MENU:
        width, ratio = 640, "4:1"
        subject = (
            f'Replace the title with a single menu plaque reading exactly "{MENU[name]}". '
            "Match the reference lettering: warm chiseled serif capitals in worn gold relief. "
            "Lettering large and centered, crisp at small scale. Straight-edged rectangular "
            "basalt slab, dark nearly black face with restrained layered stone bevels and a "
            "narrow burnished iron lip. Four small dark forged iron rivets at the corners. "
            "Wide, flat backplate, roughly four times wider than tall. Full straight horizontal "
            "and vertical sides, square corners, no flares, points, polygon, extension, or glow."
        )
    elif transparent:
        width, ratio, subject = LETTERING[name]
    if transparent:
        layout = ("Individual sculpted commercial game title art, front-on orthographic, "
                  "horizontal centered silhouette fully inside frame. Outside the exact outline "
                  "use perfectly flat solid #FF00FF RGB magenta, including gaps between letters; "
                  "no shadow, glow or particles outside the silhouette. No extra lettering, "
                  "background texture, scene, border around the canvas or interface mockup.")
    else:
        width, ratio, subject = 256, "1:1", SQUARES[name]
        layout = ("Full-bleed square hand-painted in-game artwork. One clear central focal point "
                  "with crisp value separation at 48 pixels. No text, numerals, border, "
                  "frame, UI chrome, watermark or composite sheet.")
    reference = ("Use the reference for the material and letterforms, not its outline or words. "
                 if name in MENU else
                 "Use the reference for the Arrakis material and lighting palette only; do not reproduce its scene. ")
    prompt = (reference + "Painterly high-end dark-fantasy game art, sharp shape design, "
              "hand-worked surfaces, confident lighting and detail concentrated at the focal "
              f"point. {subject} {layout}")
    key = f"ui-{name}"
    raw = client.raw_dir / f"{key}.png"
    if not raw.is_file():
        raw = client.edit(key, prompt, [style_ref], aspect_ratio=ratio,
                          resolution="1K", background="opaque")[0]
    with Image.open(raw) as source:
        image = finish(source, width, transparent)
    image.save(output / f"{name}.png", optimize=True)
    return image.size


def build_batch(pool, client, names, reference, output):
    jobs = {pool.submit(build_one, client, name, reference, output): name for name in names}
    failures = []
    for job in as_completed(jobs):
        name = jobs[job]
        try:
            width, height = job.result()
        except Exception as exc:
            failures.append(name)
            print(f"{name}: FAILED: {exc}", flush=True)
        else:
            print(f"{name}: {width}x{height}", flush=True)
    return failures


def build_ui(client, names):
    output = ASSETS / "ui"
    output.mkdir(exist_ok=True)
    artwork = [name for name in names if name not in MENU]
    menu = [name for name in names if name in MENU]
    failures = []
    with ThreadPoolExecutor(max_workers=4) as pool:
        if artwork:
            style = open_rgb(ASSETS / "style" / "style_key.png")
            style.thumbnail((1280, 1280), Image.Resampling.LANCZOS)
            failures.extend(build_batch(pool, client, artwork, image_uri(style, "JPEG", quality=89), output))
        if menu:
            title_path = output / "title_logo.png"
            if "title_logo" in failures or not title_path.is_file():
                raise SystemExit("Menu plaques require title_logo.png; build title_logo first.")
            with Image.open(title_path) as title:
                reference = image_uri(title)
            failures.extend(build_batch(pool, client, menu, reference, output))
    if failures:
        raise SystemExit(f"{len(failures)} UI jobs failed: {', '.join(failures)}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Paint title, results banners, and HUD art with fal")
    options = tuple((*LETTERING, *SQUARES, *MENU))
    parser.add_argument("--only", nargs="+", choices=options, default=options)
    args = parser.parse_args()
    build_ui(FalClient(), dict.fromkeys(args.only))
