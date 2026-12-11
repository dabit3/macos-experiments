"""Paint arena textures and reconstruct their normal maps with fal."""

import argparse
import json
from concurrent.futures import ThreadPoolExecutor

import numpy as np
from PIL import Image, ImageColor

from chunk_stitcher import stitch
from fal_client import ROOT, FalClient, save_images

ASSETS = ROOT / "assets"
RAW = ASSETS / "raw"
STYLE = ASSETS / "style/style_key.png"
PROCESSED = ASSETS / "processed"
NORMALS = ASSETS / "normals"
MATERIAL_SIZE = 1024
CHUNK_SIZE = 1024

GROUND_PROMPT = (
    "Paint one quadrant of a continuous stylized sci-fi arena ground texture atlas. "
    "Image 1 is for palette, brushwork and material appearance ONLY; image 2 is the mandatory "
    "square top-down layout. Preserve the exact boundaries and orientation of image 2. "
    "Return the ground from a true vertical orthographic map view to UV-map onto a flat floor, "
    "without perspective, vanishing point, horizon, walls, objects, people, labels, cast shadows, "
    "or directional lighting. Keep a uniform fine scale of detail: cool desaturated blue-gray "
    "concrete slab seams, weathering and subtle cracks; muted ochre worn painted asphalt and "
    "small tactical dashes exactly in the road and pad areas. Dark perimeter and purple storm "
    "areas become charcoal concrete and subdued dark slate, respectively. Container and "
    "barricade footprints become ground concrete, not 3D objects. Tiny spawn-color cells are "
    "ground concrete, not brightly colored or labeled. Never add roads or markings away from the "
    "layout. Fill the whole square with this painted ground and continue the design to the edge. "
)

MATERIAL_PROMPTS = {
    "wall_concrete": (
        "Blue-gray weathered cast concrete perimeter wall. Broad, subdued worn patches, "
        "fine aggregate, small pits and occasional hairline cracks. No horizontal trim, "
        "corner edges, huge marks or identifiable damage. Medium-dark cold gray."
    ),
    "container_metal": (
        "Corrugated tactical shipping container side, evenly spaced vertical flat-topped "
        "steel ribs running off the top and bottom edges, weathered desaturated teal "
        "paint, fine scratches and subtle chipped highlights. No doors, fittings or borders."
    ),
    "cover_holo": (
        "Dark gunmetal tactical energy barricade surfacing, layered angular steel plates "
        "with delicate repeating cyan luminous slits embedded flush in the steel. "
        "Saturated cold cyan accents on dark navy graphite, not opaque full-screen glow."
    ),
}
TILE_PROMPT = (
    "Use the reference for its stylized painted science-fiction art direction and palette "
    "only; discard the reference viewpoint and composition. Render a perfect square "
    "seamless repeatable game-engine albedo material texture, close-up flat orthographic "
    "straight-on material swatch filling the entire square edge to edge. Opposite edges "
    "must wrap with matching forms and colors in both axes. Uniform illumination, "
    "no cast shadows, no directional light, no perspective, no background, no props, "
    "no frame, no lettering. "
)


def match_seam(pixels, axis, cut, width):
    """Feather a pair of edges (use cut=0 to wrap)."""
    work = np.moveaxis(pixels, axis, 0)
    size = len(work)
    left = (cut - 1 - np.arange(width)) % size
    right = (cut + np.arange(width)) % size
    weight = np.linspace(1, 0, width, dtype=np.float32)
    weight = (weight * weight * (3 - 2 * weight)).reshape(-1, 1, 1)
    average = (work[left] + work[right]) / 2
    work[left] += (average - work[left]) * weight
    work[right] += (average - work[right]) * weight


def finish(image, size, cut, normal=False):
    pixels = np.array(
        image.convert("RGB").resize((size, size), Image.Resampling.LANCZOS),
        dtype=np.float32,
    )
    for axis in (0, 1):
        match_seam(pixels, axis, cut, size // (16 if cut else 32))
    if normal:
        vectors = pixels / 127.5 - 1
        length = np.linalg.norm(vectors, axis=2, keepdims=True)
        pixels = (vectors / np.maximum(length, 1e-6) + 1) * 127.5
    return Image.fromarray(np.clip(pixels.round(), 0, 255).astype(np.uint8))


def paint_material(name):
    source = RAW / f"{name}_paint.png"
    images = FalClient().edit(TILE_PROMPT + MATERIAL_PROMPTS[name], [str(STYLE)], "1:1")
    save_images(images, source)
    output = PROCESSED / f"{name}.png"
    output.parent.mkdir(parents=True, exist_ok=True)
    with Image.open(source) as image:
        finish(image, MATERIAL_SIZE, 0).save(output)
    print(f"{output}: {MATERIAL_SIZE}x{MATERIAL_SIZE} RGB", flush=True)


def paint_normal(name):
    source = PROCESSED / f"{name}.png"
    raw = RAW / f"{name}_normal_paint.png"
    save_images(FalClient().dense(str(source)), raw)
    with Image.open(source) as albedo, Image.open(raw) as normal:
        size = albedo.width
        cut = size // 2 if name == "arena_floor" else 0
        output = NORMALS / f"{name}_normal.png"
        output.parent.mkdir(parents=True, exist_ok=True)
        finish(normal, size, cut, normal=True).save(output)
    print(f"{output}: {size}x{size} RGB", flush=True)


def chunk_name(column, row):
    return f"chunk_{column}_{row}"


def paint_chunk(plan, column, row, ready, reuse):
    name = chunk_name(column, row)
    source = RAW / f"{name}.png"
    if reuse and source.exists():
        with Image.open(source) as image:
            return image.convert("RGB").resize((CHUNK_SIZE, CHUNK_SIZE), Image.Resampling.LANCZOS)
    span = plan.width // 2
    flat = plan.crop((column * span, row * span, (column + 1) * span, (row + 1) * span))
    flat = flat.resize((CHUNK_SIZE, CHUNK_SIZE), Image.Resampling.NEAREST)
    source.parent.mkdir(parents=True, exist_ok=True)
    flat.save(RAW / f"{name}_plan.png")
    adjacent = {
        side: ready[position]
        for side, position in {"north": (column, row - 1), "west": (column - 1, row)}.items()
        if position in ready
    }
    reference = RAW / f"{name}_reference.png"
    stitch(flat, adjacent, CHUNK_SIZE // 8).convert("RGB").save(reference)
    legend = json.loads((ASSETS / "plan/surface_legend.json").read_text())["surfaces"]
    present = {color for _, color in flat.getcolors(len(legend))}
    palette = ", ".join(
        f"{name} {entry['color']}" for name, entry in legend.items()
        if ImageColor.getrgb(entry["color"]) in present
    )
    instructions = GROUND_PROMPT + f"Image 2 semantic colors: {palette}. "
    if adjacent:
        edges = " and ".join(adjacent)
        instructions += (
            f"The {edges} edge strips in image 2 are already-painted neighbor samples. Match their "
            "style, material scale and exposure. Carry the same surface colors, slab seams, and "
            "road across the shared edge, with no visible transition to the already-painted strips."
        )
    images = FalClient().edit(instructions, [str(STYLE), str(reference)], "1:1")
    save_images(images, source)
    with Image.open(source) as image:
        return image.convert("RGB").resize((CHUNK_SIZE, CHUNK_SIZE), Image.Resampling.LANCZOS)


def paint_floor(reuse):
    with Image.open(ASSETS / "plan/map_plan.png") as source:
        plan = source.convert("RGB")
    if plan.width != plan.height or plan.width % 2:
        raise ValueError("Expected a square map plan that divides into four equal quadrants")
    ready = {}
    with ThreadPoolExecutor(max_workers=2) as pool:
        for wave in (((0, 0),), ((1, 0), (0, 1)), ((1, 1),)):
            jobs = {
                position: pool.submit(paint_chunk, plan, *position, ready.copy(), reuse)
                for position in wave
            }
            ready.update({position: job.result() for position, job in jobs.items()})
    size = 2 * CHUNK_SIZE
    atlas = Image.new("RGB", (size, size))
    for (column, row), paint in ready.items():
        atlas.paste(paint, (column * CHUNK_SIZE, row * CHUNK_SIZE))
    output = PROCESSED / "arena_floor.png"
    output.parent.mkdir(parents=True, exist_ok=True)
    finish(atlas, size, CHUNK_SIZE).save(output)
    print(f"{output}: {size}x{size} RGB", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="phase", required=True)
    material = commands.add_parser("material")
    material.add_argument("name", choices=MATERIAL_PROMPTS)
    normal = commands.add_parser("normal")
    normal.add_argument("name", choices=[*MATERIAL_PROMPTS, "arena_floor"])
    floor = commands.add_parser("floor")
    floor.add_argument("--reuse-chunks", action="store_true")
    args = parser.parse_args()
    if args.phase == "material":
        paint_material(args.name)
    elif args.phase == "normal":
        paint_normal(args.name)
    else:
        paint_floor(args.reuse_chunks)


if __name__ == "__main__":
    main()
