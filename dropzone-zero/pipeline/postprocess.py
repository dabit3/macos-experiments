"""Matte chroma-keyed art, slice regular sprite sheets, and resize textures."""

import argparse
import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageColor
from scipy.ndimage import distance_transform_edt

CONFIG = json.loads(Path(__file__).with_name("config.json").read_text())


def chroma_key(image, tolerance=36, softness=104):
    if tolerance < 0 or softness < 1:
        raise ValueError("Expected a nonnegative tolerance and positive softness")
    rgba = np.asarray(image.convert("RGBA"), dtype=np.float32)
    rgb = rgba[..., :3]
    key = np.array(ImageColor.getrgb(CONFIG["palette"]["chroma_key"]))
    distance = np.max(np.abs(rgb - key), axis=-1)
    matte = np.clip((distance - tolerance) / softness, 0, 1)[..., None]
    partially_keyed = (matte > 0) & (matte < 1)
    foreground = (rgb - (1 - matte) * key) / np.maximum(matte, 1 / 255)
    rgba[..., :3] = np.where(partially_keyed, foreground, rgb)
    rgba[..., 3:] *= matte
    rgba[..., :3] = np.where(rgba[..., 3:] > 0, rgba[..., :3], 0)
    return Image.fromarray(np.clip(rgba, 0, 255).round().astype(np.uint8), "RGBA")


def despill_magenta(image):
    pixels = np.array(image.convert("RGBA"), dtype=np.float32)
    red, green, blue, alpha = np.moveaxis(pixels, -1, 0)
    distance = distance_transform_edt(np.pad(alpha > 0, 1))[1:-1, 1:-1]
    rim = np.clip((4 - distance) / 2, 0, 1)
    spill = np.maximum(0, np.minimum(red, blue) - green - 6) * rim * (alpha > 0)
    red -= spill * 0.65
    blue -= spill * 0.65
    green += spill * 0.35
    return Image.fromarray(pixels.round().astype(np.uint8))


def power_of_two(image):
    size = tuple(1 << (length - 1).bit_length() for length in image.size)
    return image.resize(size, Image.Resampling.LANCZOS)


def slice_sheet(image, columns, rows):
    width, height = image.size
    if columns < 1 or rows < 1 or width % columns or height % rows:
        raise ValueError("Sheet dimensions must divide evenly into the requested grid")
    width, height = width // columns, height // rows
    return [
        image.crop((x * width, y * height, (x + 1) * width, (y + 1) * height))
        for y in range(rows)
        for x in range(columns)
    ]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--key", action="store_true")
    parser.add_argument("--pot", action="store_true")
    parser.add_argument("--grid", type=int, nargs=2, metavar=("COLUMNS", "ROWS"))
    args = parser.parse_args()
    with Image.open(args.input) as source:
        image = chroma_key(source) if args.key else source.copy()
    frames = slice_sheet(image, *args.grid) if args.grid else [image]
    for index, frame in enumerate(frames):
        output = args.output
        if args.grid:
            output = output.with_stem(f"{output.stem}-{index:02d}")
        output.parent.mkdir(parents=True, exist_ok=True)
        (power_of_two(frame) if args.pot else frame).save(output)


if __name__ == "__main__":
    main()
