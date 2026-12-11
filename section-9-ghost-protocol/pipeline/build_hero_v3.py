import argparse
import json
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image

from build_characters import DESIGNS, existing_png, paint
from fal_client import CONFIG, STYLE_KEY, image_uri, run, save_png
from pose_guides import HERO_FLOOR, HERO_V3, hero_v3_grid
from postprocess import remove_chroma

ASSETS = STYLE_KEY.parent.parent
KEY = CONFIG["chroma_key"]
SIZE = 256
ROOT = 128
SEEDS = {"run": 92301, "idle": 92311, "jump": 92321, "attack": 92331}
ANIMATIONS = {
    "run": {"run": list(range(8))},
    "idle": {"idle": list(range(4))},
    "jump": {"jump": list(range(4)), "vault": [0, 1, 2, 3]},
    "attack": {"katana": list(range(4)), "smg": list(range(4, 8))},
}


def generate(action, assets, style):
    raw = assets / "raw/hero_v3"
    name = f"hero_{action}"
    guide, albedo, normal = [raw / f"{name}{suffix}.png" for suffix in ("_guide", "", "_normal")]
    guide.parent.mkdir(parents=True, exist_ok=True)
    rows = len(HERO_V3[action]) // 4
    aspect = "16:9" if rows == 2 else "4:1"
    hero_v3_grid(action, key=KEY, cell_width=224 if rows == 2 else 256).save(guide)
    seed = SEEDS[action]
    if existing_png(albedo):
        print(f"Reused {albedo.name}", flush=True)
    else:
        sequence = "\n".join(f"{index + 1}. {pose[0]}" for index, pose in enumerate(HERO_V3[action]))
        paint(
            f"""Paint exactly FOUR columns and {rows} equal-height rows of game animation, one whole
operative per cell, following the layout of reference 1 precisely. Reference 1 is an ordered
kinematic silhouette guide: pose, scale, relative foot positions and sideways silhouette. Reference 2 is the
same operative's turnaround; match its strict side face and outfit, NOT its sheet layout. Reference 3 is only
the painterly steel/cyan game palette, not scenery. {DESIGNS['hero']}

This is ONE operative animated right-facing at a fixed camera angle. Match the guide's limb silhouettes,
making the far-side arm and leg subtly cooler/darker so frames read distinctly, including the opposite limb
passes. Keep the same head size, short hair silhouette, visor geometry, boot construction and body proportions
in all cells. The character should occupy approximately 68% of each square cell's height when standing; preserve
the guide's little changes in vertical position. Match its ground line for the lowest boot in the running frames
and keep both feet fixed in the breathing frames. Leave at least 10% blank corner margins, all weapons inside
their cell. For attack only, use the weapon shown in the guide, distinguishing the katana from the compact SMG.
In locomotion the equipment stays stowed. An SMG flash is added in-engine: show only the weapon and recoil pose.

Pose sequence, left to right, top to bottom:
{sequence}

Do not paint any grid lines, pose marks, text, floor, environment, cast shadow, additional figures, motion trails,
sparks, or effect wisps. Every empty pixel is flat pure {KEY}. Distinct, tight opaque contours, graphite armor and
cool cyan highlights, absolutely no hot-magenta foreground colors. Return only the complete sprite sheet.""",
            [image_uri(guide), image_uri(assets / "raw/characters/hero_design.png"), style],
            albedo, aspect=aspect, seed=seed,
        )
    if existing_png(normal):
        print(f"Reused {normal.name}", flush=True)
    else:
        result = run(CONFIG["endpoints"]["dense_perception"], {
            "image_url": image_uri(albedo),
            "task": "surface_normals",
            "prompt": "Camera-space RGB surface normals. Do not reposition, rescale, reinterpret or "
                      "crop any character cell. Preserve pixel-level placement and empty chroma background.",
            "resolution": CONFIG["resolution"],
            "aspect_ratio": aspect,
            "seed": seed + 1,
        })
        width, height = save_png(result["image"], normal)
        print(f"Generated {normal.name}: {width} × {height}", flush=True)
    pack(action, albedo, normal, assets)


def tile(image, index, rows):
    x, y = index % 4, index // 4
    return image.crop((x * image.width // 4, y * image.height // rows,
                       (x + 1) * image.width // 4, (y + 1) * image.height // rows))


def silhouette(alpha):
    points = alpha >= 144
    rows = np.flatnonzero(points.sum(axis=1) >= max(3, alpha.shape[1] // 110))
    if rows.size < alpha.shape[0] // 4:
        raise ValueError("Missing or incomplete foreground in a painted pose")
    top, bottom = rows[[0, -1]]
    y0, y1 = top + (bottom - top) * 33 // 100, top + (bottom - top) * 55 // 100
    root = int(np.median(np.nonzero(points[y0:y1 + 1])[1]))
    return top, bottom, root


def align(frame, normal, target, scale):
    size = round(frame.width * scale), round(frame.height * scale)
    frame = frame.resize(size, Image.Resampling.LANCZOS)
    normal = normal.resize(size, Image.Resampling.BILINEAR)
    _, bottom, root = silhouette(np.asarray(frame)[..., 3])
    position = (ROOT - root, target - bottom)
    albedo_tile = Image.new("RGBA", (SIZE, SIZE))
    normal_tile = Image.new("RGB", (SIZE, SIZE))
    albedo_tile.paste(frame, position)
    normal_tile.paste(normal, position)
    rgba = np.array(albedo_tile)
    alpha = rgba[..., 3]
    meaningful = alpha > 15
    if meaningful[[0, -1], :].any() or meaningful[:, [0, -1]].any():
        raise ValueError("Painted sprite would clip after aligning the cell")
    rgb = rgba[..., :3].astype(np.int16)
    if np.any((np.minimum(rgb[..., 0], rgb[..., 2]) - rgb[..., 1] > 100) & meaningful):
        raise ValueError("Excess magenta contamination in keyed sprite")
    rgba[alpha == 0, :3] = 0
    normals = np.dstack((np.asarray(normal_tile), alpha))
    normals[alpha == 0, :3] = 0
    return Image.fromarray(rgba), Image.fromarray(normals)


def pack(action, albedo_path, normal_path, assets):
    count = len(HERO_V3[action])
    rows = count // 4
    with Image.open(albedo_path) as albedo, Image.open(normal_path) as normals:
        if abs((albedo.width / albedo.height) / (normals.width / normals.height) - 1) > 0.02:
            raise ValueError(f"{action}: paired sheets have different aspect ratios")
        expected = 16 / 9 if rows == 2 else 4
        if abs((albedo.width / albedo.height) / expected - 1) > 0.02:
            raise ValueError(f"{action}: painted sheet does not match its pose guide aspect")
        images = [remove_chroma(tile(albedo, index, rows), edge_despill=True, protect_interior=False)
                  for index in range(count)]
        maps = [tile(normals, index, rows).convert("RGB").resize(image.size, Image.Resampling.BILINEAR)
                for index, image in enumerate(images)]
    bounds = [silhouette(np.asarray(frame)[..., 3]) for frame in images]
    spans = [bottom - top + 1 for top, bottom, _ in bounds]
    targets = (HERO_FLOOR, 187, 186, 215) if action == "jump" else (HERO_FLOOR,) * count
    reference_height = spans[0] if action == "jump" else np.median(spans)
    scale = 170 / reference_height
    atlas = Image.new("RGBA", (SIZE * 4, SIZE * rows))
    normal_atlas = Image.new("RGBA", atlas.size)
    frames = []
    for index, (image, normal, target) in enumerate(zip(images, maps, targets)):
        frame_scale = scale if action in {"jump", "attack"} else float(np.clip(170 / spans[index], scale * 0.94, scale * 1.06))
        try:
            frame, frame_normal = align(image, normal, target, frame_scale)
        except ValueError as error:
            raise ValueError(f"{action} frame {index + 1}: {error}") from error
        x, y = index % 4 * SIZE, index // 4 * SIZE
        atlas.paste(frame, (x, y))
        normal_atlas.paste(frame_normal, (x, y))
        frames.append({"x": x, "y": y, "width": SIZE, "height": SIZE, "pivot": {"x": ROOT, "y": HERO_FLOOR},
                       "pose": HERO_V3[action][index][0]})
    image_dir, normal_dir = (assets / group / "sprites" for group in ("processed", "normals"))
    for directory in (image_dir, normal_dir):
        directory.mkdir(parents=True, exist_ok=True)
    name = f"hero_{action}"
    atlas.save(image_dir / f"{name}.png")
    normal_atlas.save(normal_dir / f"{name}_normal.png")
    (image_dir / f"{name}.json").write_text(json.dumps({
        "image": f"{name}.png", "normal": f"{name}_normal.png", "width": atlas.width, "height": atlas.height,
        "columns": 4, "rows": rows, "frames": frames, "animations": ANIMATIONS[action],
    }, indent=2) + "\n")
    print(f"Packed {name}: {atlas.width} × {atlas.height} RGBA, {count} frames, aligned pivots", flush=True)


def main():
    parser = argparse.ArgumentParser(description="Render and process the four v3 hero animation atlases.")
    parser.add_argument("--assets", type=Path, default=ASSETS)
    parser.add_argument("--only", nargs="+", choices=HERO_V3)
    args = parser.parse_args()
    style = image_uri(args.assets / "style/style_key.png")
    names = args.only or HERO_V3
    with ThreadPoolExecutor(max_workers=len(names)) as pool:
        futures = [pool.submit(generate, action, args.assets, style) for action in names]
        for future in futures:
            future.result()


if __name__ == "__main__":
    main()
