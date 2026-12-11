import argparse
import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageColor
from scipy.ndimage import distance_transform_edt

CONFIG = json.loads(Path(__file__).with_name("config.json").read_text())


def remove_chroma(image, key=CONFIG["chroma_key"], *, cutoff=12, softness=80,
                  edge_despill=False, protect_interior=True):
    if cutoff < 0 or softness <= 0:
        raise ValueError("Chroma cutoff must be nonnegative and softness must be positive")
    rgba = np.array(image.convert("RGBA"), dtype=np.float32)
    rgb = rgba[:, :, :3]
    background = np.array(ImageColor.getrgb(key), dtype=np.float32)
    distance = np.max(np.abs(rgb - background), axis=2)
    matte = np.clip((distance - cutoff) / softness, 0, 1)
    span = background.max() - background.min()
    if edge_despill and span > cutoff + 10:
        high = background > (background.max() + background.min()) / 2
        excess = rgb[..., high].min(axis=2) - rgb[..., ~high].max(axis=2)
        matte = np.clip((span - cutoff - excess) / (span - cutoff - 10), 0, 1)
        if protect_interior:
            interior = np.clip((distance_transform_edt(distance > cutoff) - 6) / 10, 0, 1)
            matte = (matte + (1 - matte) * interior).astype(np.float32)
        matte[distance <= cutoff] = 0
    # Recover foreground color from the estimated foreground/background mixture.
    rgb[:] = (rgb - (1 - matte[:, :, None]) * background) / np.maximum(matte[:, :, None], 1 / 255)
    alpha = rgba[:, :, 3]
    alpha *= matte
    rgb[alpha < 0.5] = 0
    return Image.fromarray(np.rint(rgba.clip(0, 255)).astype(np.uint8))


def power_of_two(n):
    return 1 << (n - 1).bit_length()


def pack_grid(image, columns, rows, frame_size=None, *, chroma=CONFIG["chroma_key"],
              gutter=0, edge_despill=False, protect_interior=True):
    width, height = image.size
    if not 1 <= columns <= width or not 1 <= rows <= height:
        raise ValueError("Grid dimensions must be positive and no larger than the source image")
    fw, fh = frame_size or (width // columns, height // rows)
    if min(fw, fh) < 1:
        raise ValueError("Frame dimensions must be positive")
    if gutter < 0 or 2 * gutter >= min(fw, fh):
        raise ValueError("The gutter must leave room for frame content")
    atlas = Image.new("RGBA", (power_of_two(fw * columns), power_of_two(fh * rows)))
    frames = []
    for row in range(rows):
        for col in range(columns):
            box = (col * width // columns, row * height // rows,
                   (col + 1) * width // columns, (row + 1) * height // rows)
            frame = image.crop(box)
            frame = (remove_chroma(frame, chroma, edge_despill=edge_despill, protect_interior=protect_interior)
                     if chroma else frame.convert("RGBA"))
            frame = frame.resize((fw - 2 * gutter, fh - 2 * gutter), Image.Resampling.LANCZOS)
            x, y = col * fw, row * fh
            atlas.paste(frame, (x + gutter, y + gutter))
            frames.append({"x": x, "y": y, "width": fw, "height": fh})
    return atlas, frames


def main():
    parser = argparse.ArgumentParser(description="Key, resize and pack a sprite grid into a PNG atlas.")
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--grid", nargs=2, type=int, default=(1, 1), metavar=("COLUMNS", "ROWS"))
    parser.add_argument("--frame-size", nargs=2, type=int, metavar=("WIDTH", "HEIGHT"))
    parser.add_argument("--no-key", action="store_true")
    parser.add_argument("--frames-dir", type=Path)
    args = parser.parse_args()
    with Image.open(args.source) as source:
        atlas, frames = pack_grid(source, *args.grid, args.frame_size,
                                  chroma=None if args.no_key else CONFIG["chroma_key"])
    args.output.parent.mkdir(parents=True, exist_ok=True)
    atlas.save(args.output, format="PNG")
    metadata = {"image": args.output.name, "width": atlas.width, "height": atlas.height, "frames": frames}
    args.output.with_suffix(".json").write_text(json.dumps(metadata, indent=2) + "\n")
    if args.frames_dir:
        args.frames_dir.mkdir(parents=True, exist_ok=True)
        for index, frame in enumerate(frames):
            x, y, w, h = (frame[k] for k in ("x", "y", "width", "height"))
            atlas.crop((x, y, x + w, y + h)).save(args.frames_dir / f"{index:03d}.png")


if __name__ == "__main__":
    main()
