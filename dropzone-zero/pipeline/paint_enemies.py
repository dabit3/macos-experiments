"""Build reference-conditioned character sheets, billboard frames, and normals."""

import argparse
import json

import numpy as np
from PIL import Image

from fal_client import ROOT, FalClient, save_images
from pose_guides import ENEMY_FRAMES, pose_strip
from postprocess import chroma_key, despill_magenta, slice_sheet

ASSETS = ROOT / "assets"
STYLE = ASSETS / "style/style_key.png"
PROCESSED = ASSETS / "processed"
RAW = ASSETS / "raw"
PLAN = ASSETS / "plan"
NORMALS = ASSETS / "normals"
FRAME_SIZE = 512
FRAME_COUNT = len(ENEMY_FRAMES)
CHROMA_KEY = "#FF00FF"
ARCHETYPES = {
    "trooper": (
        "Tactical Rifleman, athletic and balanced midrange unit. Slate-blue segmented armor "
        "on a graphite bodysuit, compact helmet with a broad glowing cyan visor, "
        "cyan shoulder emblems, carrying a compact sci-fi assault rifle."
    ),
    "breacher": (
        "Heavy Shotgunner, broad bulky silhouette with steel-gray power armor, vivid amber-orange "
        "oversized shoulder plates, orange helmet optics, and a heavy sci-fi shotgun."
    ),
    "sniper": (
        "Recon Marksman, slim hooded silhouette in layered graphite and gray-violet light armor, "
        "black hood and mask, luminous violet goggles with small pale magenta optics, "
        "holding a long slender sci-fi rail-sniper with a violet accent."
    ),
}
DESIGN_PROMPT = (
    "Create a clean 2-by-2 character turnaround design sheet for a stylized science-fiction "
    "video-game enemy. Use the referenced arena only for bold painterly brushwork and material "
    "palette; do not render any arena elements. Show exactly four consistent full-body views "
    "of the same single character: front at top left, front three-quarter at top right, "
    "side profile at bottom left, rear at bottom right. Each view completely visible, clearly "
    "separated in its equal square quadrant, head and boots comfortably inside the cell. "
    "Readably graphic game art. Flat solid pure #FF00FF magenta background across the entire image, "
    "no gradient, no horizon line, no ground shadow, no outlines around frames, no titles, "
    "no legends, no text, no inset views. Character design: "
)
ANIMATION_PROMPT = (
    "Create a video-game billboard sprite sheet: exactly four full-body frames across one "
    "single horizontal strip, aspect ratio 4:1, exactly four equal-width SQUARE cells. "
    "Image 1 supplies the painterly game art style, Image 2 supplies the same character design "
    "to faithfully repeat in all four cells, and Image 3 is the exact positional pose guide. "
    "Paint over the gray pose guide with the designed full-body character. Left to right: "
    "1 idle, 2 forward stride, 3 weapon aimed to fire, 4 staggering backward after a hit. "
    "Match the guide pose silhouettes and their relative positions, same fixed camera height "
    "and same scale in all four cells, three-quarter front facing slightly to screen right. "
    "Leave generous margins; show the head, boots, and held equipment within each cell with no "
    "overlap across cells. Keep armor and weapon identical to the design reference. "
    "Uniform solid pure #FF00FF magenta background on all four cells; no gradient, scenery, "
    "shadow, ground line, borders, lettering, muzzle flash, particles, or extra frames. Unit: "
)


def paint_design(archetype):
    images = FalClient().edit(DESIGN_PROMPT + ARCHETYPES[archetype], [str(STYLE)], "1:1")
    save_images(images, RAW / f"design_{archetype}.png")
    prepare_design(archetype)


def prepare_design(archetype):
    with Image.open(RAW / f"design_{archetype}.png") as image:
        figure = chroma_key(image, tolerance=40, softness=64)
    figure = figure.resize((2048, 2048), Image.Resampling.LANCZOS)
    base = Image.new("RGBA", figure.size, CHROMA_KEY)
    Image.alpha_composite(base, figure).convert("RGB").save(PROCESSED / f"design_{archetype}.png")


def resize_frames(strip):
    width, height = strip.size
    if width != height * FRAME_COUNT:
        raise ValueError(f"Expected a 4:1 strip, got {width}x{height}")
    output = Image.new(strip.mode, (FRAME_SIZE * FRAME_COUNT, FRAME_SIZE))
    for index, frame in enumerate(slice_sheet(strip, FRAME_COUNT, 1)):
        frame = frame.resize((FRAME_SIZE, FRAME_SIZE), Image.Resampling.LANCZOS)
        output.paste(frame, (index * FRAME_SIZE, 0))
    return output


def paint_sprite(archetype):
    design = PROCESSED / f"design_{archetype}.png"
    guide = PLAN / f"pose_{archetype}.png"
    pose_strip(FRAME_SIZE, archetype).save(guide)
    raw = RAW / f"enemy_{archetype}_paint.png"
    images = FalClient().edit(
        ANIMATION_PROMPT + ARCHETYPES[archetype], [str(STYLE), str(design), str(guide)], "4:1"
    )
    save_images(images, raw)
    prepare_sprite(archetype)


def prepare_sprite(archetype):
    raw = RAW / f"enemy_{archetype}_paint.png"
    with Image.open(raw) as paint:
        sheet = resize_frames(chroma_key(paint, tolerance=40, softness=64))
    despill_magenta(sheet).save(PROCESSED / f"enemy_{archetype}_sheet.png")


def paint_normal(archetype):
    painted = RAW / f"enemy_{archetype}_paint.png"
    raw = RAW / f"enemy_{archetype}_normal_paint.png"
    save_images(FalClient().dense(str(painted)), raw)
    with Image.open(raw) as normal, Image.open(PROCESSED / f"enemy_{archetype}_sheet.png") as albedo:
        normals = np.array(resize_frames(normal.convert("RGB")), dtype=np.float32)
        alpha = np.asarray(albedo.getchannel("A"))
        vectors = normals / 127.5 - 1
        length = np.linalg.norm(vectors, axis=2, keepdims=True)
        vectors = vectors / np.maximum(length, 1e-6)
        vectors[alpha == 0] = (0, 0, 1)
        normals = np.uint8(((vectors + 1) * 127.5).round().clip(0, 255))
        sheet = Image.fromarray(normals)
        sheet.putalpha(albedo.getchannel("A"))
    sheet.save(NORMALS / f"enemy_{archetype}_sheet_normal.png")


def write_metadata():
    metadata = {
        "frameSize": FRAME_SIZE,
        "columns": FRAME_COUNT,
        "rows": 1,
        "frames": {name: index for index, name in enumerate(ENEMY_FRAMES)},
        "archetypes": {
            name: {
                "albedo": f"processed/enemy_{name}_sheet.png",
                "normal": f"normals/enemy_{name}_sheet_normal.png",
            }
            for name in ARCHETYPES
        },
    }
    (PROCESSED / "enemy_sprites.json").write_text(json.dumps(metadata, indent=2) + "\n")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="stage", required=True)
    stages = {
        "design": paint_design, "prepare-design": prepare_design,
        "sprite": paint_sprite, "prepare-sprite": prepare_sprite,
        "normal": paint_normal,
    }
    for stage in stages:
        commands.add_parser(stage).add_argument("archetype", choices=ARCHETYPES)
    commands.add_parser("metadata")
    args = parser.parse_args()
    if args.stage == "metadata":
        write_metadata()
    else:
        stages[args.stage](args.archetype)


if __name__ == "__main__":
    main()
