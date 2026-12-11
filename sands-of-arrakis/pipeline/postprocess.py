import argparse
import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageColor

from fal_client import CONFIG


def chroma_key(image, inner=0.85, outer=0.12):
    if not 0 <= outer < inner <= 1:
        raise ValueError("Expected 0 <= outer < inner <= 1")
    pixels = np.asarray(image.convert("RGBA"), dtype=np.float32) / 255
    key = np.array(ImageColor.getrgb(CONFIG["palette"]["chroma_key"])) / 255
    rgb = pixels[:, :, :3]
    magenta = np.minimum(rgb[:, :, 0], rgb[:, :, 2]) - rgb[:, :, 1]
    coverage = 1 - np.clip((magenta - outer) / (inner - outer), 0, 1)
    rgb[:] = np.clip((rgb - (1 - coverage[:, :, None]) * key)
                    / np.maximum(coverage[:, :, None], 1e-6), 0, 1)
    pixels[:, :, 3] *= coverage
    pixels[pixels[:, :, 3] == 0, :3] = 0
    return Image.fromarray(np.rint(pixels * 255).astype(np.uint8))


def power_of_two(value):
    return 1 << (value - 1).bit_length()


def slice_atlas(sheet, cols, rows, frame_size, count=None):
    width, height = sheet.size
    if cols < 1 or rows < 1 or width % cols or height % rows or frame_size < 1:
        raise ValueError("Expected a grid dividing the sheet exactly and a positive frame size")
    count = cols * rows if count is None else count
    if not 0 <= count <= cols * rows:
        raise ValueError("Frame count exceeds the grid")
    cell_w, cell_h = width // cols, height // rows
    scale = frame_size / max(cell_w, cell_h)
    target = (max(1, round(cell_w * scale)), max(1, round(cell_h * scale)))
    atlas = Image.new("RGBA", (power_of_two(cols * frame_size), power_of_two(rows * frame_size)))
    sheet = chroma_key(sheet)
    frames = []
    for i in range(count):
        col, row = i % cols, i // cols
        left, top = col * cell_w, row * cell_h
        source = sheet.crop((left, top, left + cell_w, top + cell_h))
        frame = source.resize(target, Image.Resampling.LANCZOS)
        x, y = col * frame_size, row * frame_size
        atlas.paste(frame, (x + (frame_size - target[0]) // 2, y + frame_size - target[1]))
        frames.append({"x": x, "y": y, "width": frame_size, "height": frame_size,
                       "pivot": [0.5, 1.0]})
    return atlas, {"width": atlas.width, "height": atlas.height, "frames": frames}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Chroma-key and slice a uniform grid into a PNG atlas")
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--cols", required=True, type=int)
    parser.add_argument("--rows", required=True, type=int)
    parser.add_argument("--count", type=int)
    parser.add_argument("--frame-size", type=int, default=CONFIG["resolution"]["sprite_frame"])
    args = parser.parse_args()
    with Image.open(args.source) as source:
        atlas, metadata = slice_atlas(source, args.cols, args.rows, args.frame_size, args.count)
    atlas.save(args.output)
    args.output.with_suffix(".json").write_text(json.dumps(metadata, indent=2) + "\n")
