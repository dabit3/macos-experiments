from concurrent.futures import ThreadPoolExecutor
import argparse
import base64
import json

from PIL import Image, ImageColor

from chunk_stitcher import CELL, CUT, OVERLAP, SIZE, align_streets, author, chunk
from fal_client import ROOT, generate, image_ref, paint
from pose_guides import poses
from postprocess import snap, transparent_frames
from spectrogram_to_audio import synthesize

RAW = ROOT / "assets/raw"
STYLE = ROOT / "assets/style/style_key.png"
BUILD = ROOT / "game/assets"
CARS = {
    "Outrider": "coral-orange 1980s wedge sports coupe with creamy roof stripe",
    "Interceptor": "purple compact tuner sedan with violet roof lights",
    "Bruiser": "charcoal black armored truck with hot pink grille",
    "Enforcer": "ocean blue exotic patrol muscle car with cyan lightbar",
}
EFFECTS = {
    "drift": ("warm amber tire smoke and sparks spiraling outward", "wide grain from 400 to 4200 Hz tapering down with staggered streaks"),
    "boost": ("cyan and jade nitrous comet expanding then vanishing", "ribbon sweeps up from 250 to 2300 Hz then a faint treble tail"),
    "ram": ("coral white impact star with jagged debris", "bright broadband vertical strike at 6%, fading with trails at 120 and 440 Hz"),
    "pulse": ("violet electromagnetic circular shockwave with electric arcs", "four downward bending harmonics from 1300 to 240 Hz, fade by 80%"),
}
KEY = "Solid perfectly flat #FF00FF background without any cast shadow, vignette, typography, frames or margins."


def style():
    paint(STYLE, "Single master key art: SUNSET OUTLAWS, no text. Wide cinematic overhead 3/4 pixel-art driving game screenshot of a fictional Southern California beach city at golden hour; orthographic with north up, clean square streets, palms cast long diagonal shadows. Peach and coral stucco shops, turquoise Pacific, pink sunset reflection. A coral red 1980s sports coupe drifts on dark plum asphalt along beach boardwalk. Crisp fine 32-bit pixel art, precise squares, restrained limited 64-color retro palette, warm peach light, dark ink-plum occlusion, rich oil-teal water. Camera at about 55 degrees down; no sky, no typography, no interface.", ratio="16:9")
    snap(Image.open(STYLE), (640, 360)).save(BUILD / "cover.png")


def normals(source):
    original = Image.open(source).convert("RGB")
    # Dense perception only accepts one image; append the style swatch outside the target area.
    W, H = original.size
    ref_h = H // 8
    composite = Image.new("RGB", (W, H+ref_h), "#20202a")
    composite.paste(original, (0, 0))
    composite.paste(Image.open(STYLE).convert("RGB").resize((ref_h*2, ref_h)), (0, H))
    guide = RAW / (source.stem + "_normal_input.png")
    composite.save(guide)
    normal = generate("normals", RAW / (source.stem + "_normal.png"),
                      {"image_url": image_ref(guide), "task": "surface_normals",
                       "prompt": "Output aligned RGB normals. The small bottom strip is only material and style context. Keep the positions of all top image forms and the original camera.",
                       "resolution": "2K"}, "image")
    im = Image.open(normal).convert("RGB")
    return im.crop((0, 0, im.width, round(im.height*H/(H+ref_h))))


def world():
    legend = author()
    with Image.open(ROOT / "assets/plan/map_plan.png") as source:
        plan = source.convert("RGB").resize(SIZE, Image.Resampling.NEAREST)
    names = {ImageColor.getrgb(value["rgb"]): key for key, value in legend.items()}
    surfaces = [[names[plan.getpixel((x, y))] for x in range(plan.width)] for y in range(plan.height)]
    (BUILD / "map.js").write_text("globalThis.MAP = " + json.dumps(
        {"cell": CELL, "surfaces": surfaces, "legend": {k: value["drive"] for k, value in legend.items()}},
        separators=(",", ":")) + ";\n")
    sources = []
    for i in range(2):
        guide = RAW / f"block_{i}_guide.png"
        w, h = chunk(i, guide, sources[0][1] if i else None)
        src = paint(RAW / f"block_{i}.png", "Paint over the SECOND image's exact semantic grid, edge to edge. First image is style only. "
                    "Perfect direct overhead orthographic north-up map texture, no tilted or vanishing streets, no empty borders, no cars, no letters. "
                    "Dark gray plus bright single squares are continuous dark charcoal asphalt streets; put ivory dashed paint in their center. "
                    "Terracotta rectangles are filled with detailed 3/4 stucco and pastel mediterranean rooftop storefronts with short wall facades, within their rectangles. "
                    "Sage green = palm garden; light taupe = paved lots; brown = wood boardwalk with posts and lights; pale yellow = clean beach sand; blue = teal ocean bottom. "
                    "Warm long diagonal palm shadows, golden hour, pinks and yellows, realistic detailed pixel art. "
                    + ("Keep the already painted left strip continuous and unchanged." if i else ""), STYLE, guide)
        painted = snap(Image.open(src), (w,h))
        resized = RAW / f"block_{i}_snapped.png"
        painted.save(resized)
        sources.append((src, resized, (w,h)))

    with ThreadPoolExecutor(max_workers=2) as pool:
        nms = list(pool.map(normals, (v[0] for v in sources)))
    for is_normal in (False, True):
        together = Image.new("RGB", (plan.width*CELL, plan.height*CELL))
        for i, (_, resized, size) in enumerate(sources):
            im = snap(nms[i], size, normals=True) if is_normal else Image.open(resized)
            if i:
                im = im.crop((OVERLAP, 0, im.width, im.height))
            else:
                im = im.crop((0, 0, CUT, im.height))
            together.paste(im, (i*CUT, 0))
        aligned = align_streets(together, surfaces, is_normal)
        snap(aligned, aligned.size, normals=is_normal).save(
            BUILD / ("district_normal.png" if is_normal else "district.png"))


def grid_rects(im, cols, rows, top=1.0):
    return [(round(x*im.width/cols), round(y*im.height*top/rows),
             round((x+1)*im.width/cols), round((y+1)*im.height*top/rows))
            for y in range(rows) for x in range(cols)]


def vehicle(item):
    name, description = item
    key = name.lower()
    identity = paint(RAW / f"{key}_design.png",
                     f"Pixel art vehicle design sheet for {name}: {description}. Show front, back, side, and elevated three-quarter views, same car, no labels. {KEY}", STYLE)
    snap(Image.open(identity), (320, 320), keyed=True).save(BUILD / f"{key}_design.png")
    guide = RAW / f"{key}_poses.png"
    poses(guide, name)
    src = paint(RAW / f"{key}_directions.png",
                f"Create an 8 pose sprite sheet of this exact {description}. Ref 1 is style, ref 2 is vehicle identity, ref 3 is layout and exact poses. "
                "Exactly four columns, two rows, perfectly centered in each cell. Camera above, slight 3/4 to show bumper and sides. "
                "Nose pointing right, down-right, down, down-left across row 1; nose left, up-left, up, up-right across row 2. "
                "Follow the pose guide silhouette and scale; leave generous spacing. " + KEY, STYLE, identity, guide)
    atlas(src, key, cols=4, rows=2, size=(64,64))


def atlas(src, key, cols, rows, size, top=1):
    im = Image.open(src).convert("RGB")
    frames = transparent_frames(im, None, grid_rects(im, cols, rows, top), size)
    frames.save(BUILD / f"{key}.png")
    normal = normals(src)
    transparent_frames(normal, frames, grid_rects(normal, cols, rows, top), size, normal=True).save(
        BUILD / f"{key}_normal.png")
    return im


def effect(item):
    name, (description, sound) = item
    still = paint(RAW / f"{name}_still.png", f"Single in-game pixel art VFX at climax: {description}. Centered. {KEY}", STYLE)
    base = snap(Image.open(still), (128,128))
    guide = Image.new("RGB", (768,432), "#000000")
    tiles = Image.open(still).convert("RGB").resize((256, 162))
    for i in range(6):
        guide.paste(tiles, (i%3*256, i//3*162))
    base.save(RAW / f"{name}_still_snapped.png")
    template = RAW / f"{name}_frame_guide.png"
    guide.save(template)
    src = paint(RAW / f"{name}_frames.png",
                f"Paint the six existing tile positions following this exact image layout: 3 columns, 2 rows in top 75% on pure magenta. {description}. "
                "1: Tiny ignition. 2: Expands strongly. 3: Full bright shape. 4: Wide spread and dimmer. 5: Breaking into fragments. 6: A few final specks. "
                f"Frame centers remain fixed. {KEY} Bottom 25% ONLY: a pure black rectangular unlabelled SFX spectrogram over full width. "
                f"Time 0 to 0.65s left to right, frequency log 80 Hz bottom to 10 kHz top; draw a {sound}. Colored luminous intensity on pure black, no gradients outside the sound.",
                STYLE, template, ratio="16:9")
    im = atlas(src, name, 3, 2, (72,48), .75)
    spectrogram = im.crop((0, round(im.height*.75), im.width, im.height))
    spectrogram.resize((384,96)).save(BUILD / f"{name}_spectrogram.png")
    synthesize(spectrogram, BUILD / f"{name}.wav", .65)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("phase", choices=("style", "world", "vehicles", "effects"))
    args = parser.parse_args()
    RAW.mkdir(parents=True, exist_ok=True)
    BUILD.mkdir(parents=True, exist_ok=True)
    if args.phase == "style":
        style()
    elif args.phase == "world":
        world()
    else:
        with ThreadPoolExecutor(max_workers=4) as pool:
            list(pool.map(vehicle if args.phase == "vehicles" else effect,
                          (CARS if args.phase == "vehicles" else EFFECTS).items()))
        if args.phase == "effects":
            samples = {name: base64.b64encode((BUILD / f"{name}.wav").read_bytes()).decode() for name in EFFECTS}
            (BUILD / "audio.js").write_text("globalThis.SUNSET_AUDIO = " + json.dumps(samples) + ";\n")


if __name__ == "__main__":
    main()
