"""Paint first-person viewmodels, muzzle animation, and paired normal maps."""

import argparse

import numpy as np
from PIL import Image, ImageDraw, ImageFont

from fal_client import ROOT, FalClient, save_images
from postprocess import chroma_key, despill_magenta, slice_sheet

ASSETS = ROOT / "assets"
RAW = ASSETS / "raw"
STYLE = ASSETS / "style/style_key.png"
PROCESSED = ASSETS / "processed"
NORMALS = ASSETS / "normals"
KEY = "#FF00FF"
VFX = "vfx_muzzle_sheet"
WEAPONS = {
    "weapon_rifle": "Compact sci-fi tactical rifle, slate steel receiver, ergonomic polymer body and restrained cyan details.",
    "weapon_shotgun": "Heavy pump combat shotgun with bulky dark-steel barrel shroud, ribbed foregrip, and amber safety markings.",
    "weapon_railgun": "Futuristic heavy railgun with striking glowing cyan energy coils and an angular graphite chassis.",
}
WEAPON_PROMPT = (
    "Create one painted overlay sprite for a playable first-person science-fiction game. "
    "Use the reference only for bold painterly shading, cool steel materials and color palette. "
    "Strict first-person POV from the wielder's eyes, not a side profile or third-person view: "
    "show the back and top of the weapon and the right hand gripping it, right forearm entering "
    "from the lower-right edge of the image, foreshortened muzzle pointing away toward upper-left. "
    "The tip of the muzzle sits just left of horizontal center at about 45% of the image height, "
    "with the weapon body continuing toward the lower-right. One snug charcoal armored glove "
    "and forearm, a supporting hand only if anatomically natural. Graphic, slightly stylized "
    "painted hard-surface highlights. Solid pure #FF00FF magenta chroma-key backdrop across "
    "the whole square. No floor, text, UI, borders, muzzle flash, shadow, scenery, or character face. "
)
BASE_PROMPT = (
    "Use the arena reference exclusively for the vibrant cyan and amber hand-painted sci-fi style. "
    "Draw a single game billboard asset in a square: a compact, centered luminous muzzle flash "
    "with pointed white-hot core, gold flame shards, a thin cyan energy halo and tiny sparks. "
    "It is an isolated VFX flash, no object or weapon, with the entire effect inside the middle "
    "70 percent of the frame. Pure solid #FF00FF chroma-key background; no glow or shadows in the background, no text."
)
VFX_PROMPT = (
    "Image 1 is a numbered sheet of the same flash sprite repeated four times; image 2 is "
    "the art-direction reference only. Edit all four numbered cells in this single 4:1 output. "
    "Keep four equal-size square cells on one row, keep the effect centered in each cell and "
    "respect generous clean margins. Assign these chronological phases to the numbered cells: "
    "1. Onset: tiny sharp white-hot ignition, gold pointed edges. "
    "2. Peak flash: largest bright starburst with amber spikes and a crisp cyan energy halo. "
    "3. Spark bloom: expanding gold and pale cyan sparks moving away from a substantially smaller core. "
    "4. Smoke decay: small delicate desaturated blue-gray wisps with only a few fading sparks. "
    "Keep each phase on the same solid pure #FF00FF magenta backdrop and remove all numbers in the final image. "
    "Do not add borders, labels, weapons, scenery, repeated frames or extra elements."
)


def resize_cells(image, count, size):
    if image.width != count * image.height:
        raise ValueError(f"Expected a {count}:1 sheet, found {image.width}x{image.height}")
    atlas = Image.new(image.mode, (count * size, size))
    for index, frame in enumerate(slice_sheet(image, count, 1)):
        atlas.paste(frame.resize((size, size), Image.Resampling.LANCZOS), (index * size, 0))
    return atlas


def matte_luminous(image):
    rgb = np.array(image.convert("RGB"), dtype=np.float32) / 255
    red, green, blue = np.moveaxis(rgb, -1, 0)
    coverage = 1 - np.maximum(0, np.minimum(red, blue) - green)
    key = np.array([1, 0, 1], dtype=np.float32)
    foreground = (rgb - (1 - coverage[..., None]) * key) / np.maximum(coverage[..., None], 1 / 255)
    ramp = np.clip((coverage - 0.07) / 0.12, 0, 1)
    alpha = coverage * ramp**2 * (3 - 2 * ramp)
    rgba = np.dstack((np.where(alpha[..., None] > 0, foreground, 0), alpha))
    return Image.fromarray(np.uint8((rgba.clip(0, 1) * 255).round()))


def matte(name, count, size):
    with Image.open(RAW / f"{name}_paint.png") as source:
        if name == VFX:
            sheet = resize_cells(matte_luminous(source), count, size)
        else:
            sheet = despill_magenta(resize_cells(chroma_key(source, tolerance=40, softness=64), count, size))
    sheet.save(PROCESSED / f"{name}.png")


def paint_weapon(name):
    images = FalClient().edit(WEAPON_PROMPT + WEAPONS[name], [str(STYLE)], "1:1")
    save_images(images, RAW / f"{name}_paint.png")
    matte(name, 1, 1024)


def numbered_tiles(base, size=512):
    tile = base.convert("RGB").resize((size, size), Image.Resampling.LANCZOS)
    guide = Image.new("RGB", (4 * size, size), KEY)
    for index in range(4):
        guide.paste(tile, (index * size, 0))
    font = ImageFont.load_default()
    for index in range(4):
        stamp = Image.new("RGB", (12, 12), "#171626")
        ImageDraw.Draw(stamp).text((3, 0), str(index + 1), fill="white", font=font)
        guide.paste(stamp.resize((36, 36), Image.Resampling.NEAREST), (index * size + 15, 15))
    return guide


def paint_vfx():
    client = FalClient()
    base = RAW / "vfx_muzzle_base.png"
    save_images(client.edit(BASE_PROMPT, [str(STYLE)], "1:1"), base)
    guide = RAW / "vfx_muzzle_numbered.png"
    with Image.open(base) as source:
        numbered_tiles(source).save(guide)
    save_images(client.edit(VFX_PROMPT, [str(guide), str(STYLE)], "4:1"), RAW / f"{VFX}_paint.png")
    matte(VFX, 4, 512)


def paint_normal(name):
    raw = RAW / f"{name}_normal_paint.png"
    save_images(FalClient().dense(str(RAW / f"{name}_paint.png")), raw)
    prepare_normal(name)


def prepare_normal(name):
    raw = RAW / f"{name}_normal_paint.png"
    with Image.open(raw) as source, Image.open(PROCESSED / f"{name}.png") as albedo:
        frame_count = albedo.width // albedo.height
        normals = np.array(resize_cells(source.convert("RGB"), frame_count, albedo.height), dtype=np.float32)
        alpha = albedo.getchannel("A")
        vectors = normals / 127.5 - 1
        vectors /= np.maximum(np.linalg.norm(vectors, axis=2, keepdims=True), 1e-6)
        vectors[np.asarray(alpha) == 0] = (0, 0, 1)
        normal = Image.fromarray(np.uint8(((vectors + 1) * 127.5).round().clip(0, 255)))
        normal.putalpha(alpha)
    normal.save(NORMALS / f"{name}_normal.png")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    stages = parser.add_subparsers(dest="stage", required=True)
    stages.add_parser("weapon").add_argument("name", choices=WEAPONS)
    stages.add_parser("vfx")
    stages.add_parser("normal").add_argument("name", choices=[*WEAPONS, VFX])
    stages.add_parser("prepare-vfx")
    args = parser.parse_args()
    if args.stage == "vfx":
        paint_vfx()
    elif args.stage == "weapon":
        paint_weapon(args.name)
    elif args.stage == "prepare-vfx":
        matte(VFX, 4, 512)
        prepare_normal(VFX)
    else:
        paint_normal(args.name)


if __name__ == "__main__":
    main()
