import argparse
import json
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np
from PIL import Image
from scipy import ndimage

from chunk_stitcher import composite_neighbors
from fal_client import CONFIG, STYLE_KEY, image_uri, run, save_png

ASSETS = STYLE_KEY.parent.parent
SIZE = (3840, 1080)
CHUNK_WIDTH = 1440
OVERLAP = 240
CHUNK_STARTS = (0, 1200, 2400)
SECTORS = ("Insertion Docks", "Central Server Atrium", "Extraction Core")
CHUNK_NOTES = (
    "Maintenance docks, low truss catwalks, rain hitting flood channels, rust and amber safety beacons.",
    "Tall packed server cabinets, cool cyan cores, cable looms and receding utility towers.",
    "Fortified server vault, angular flood barriers, denser magenta neon and a terminal bay at upper right.",
)
SURFACES = {
    "backdrop": ("#17283F", "Deep navy: distant backdrop and navigable air."),
    "catwalk_lower": ("#E4A342", "Ochre: low steel decks, preserve both edges and the deck top."),
    "catwalk_middle": ("#AFAFFF", "Periwinkle: middle steel decks, preserve both edges and the deck top."),
    "catwalk_upper": ("#F5DF70", "Yellow: high steel decks, preserve both edges and the deck top."),
    "vault_wall": ("#E15445", "Vermilion: grippable vertical steel, exposed ribs and bright edge strips."),
    "blocker": ("#A28669", "Tan: impassable reinforced concrete pillars at exactly these footprints."),
    "water": ("#007B90", "Blue teal: flooded water hazard, reflecting light beneath the steel decks."),
    "stealth_cover": ("#28694E", "Dark green: shadowy recessed cover behind the play plane, not a wall."),
    "spawn": ("#B9F34A", "Lime: spawn marker, draw empty air here."),
    "guard_patrol": ("#FF91B3", "Pink: guard patrol volume, draw empty air here."),
    "drone_patrol": ("#8CF7FA", "Pale aqua: drone patrol volume, draw empty air here."),
    "turret_mount": ("#8A53CC", "Violet: turret placement, paint a compact empty docking bracket only."),
    "extraction": ("#FFF4F4", "Off-white: paint the small extraction console housing here."),
}
LAYOUT = {
    "catwalk_lower": [(0, 850, 1260, 46), (1340, 850, 1110, 46), (2530, 850, 1310, 46)],
    "catwalk_middle": [(300, 635, 480, 33), (900, 635, 740, 33), (1790, 635, 690, 33),
                       (2610, 635, 560, 33), (3270, 635, 440, 33)],
    "catwalk_upper": [(920, 415, 510, 31), (1580, 415, 500, 31), (2270, 415, 510, 31),
                      (3000, 415, 750, 31)],
    "vault_wall": [(780, 635, 36, 215), (1430, 415, 42, 220), (1750, 635, 40, 215),
                   (2228, 415, 42, 220), (2574, 635, 36, 215), (2958, 415, 42, 220)],
    "blocker": [(1095, 741, 68, 109), (1970, 741, 68, 109), (3190, 730, 62, 120),
                (2760, 545, 55, 90)],
    "water": [(0, 920, 3840, 160)],
    "stealth_cover": [(310, 765, 138, 85), (984, 558, 105, 77), (1470, 765, 120, 85),
                      (1920, 550, 120, 85), (2630, 765, 145, 85), (3395, 343, 115, 72)],
    "spawn": [(160, 790, 42, 60)],
    "guard_patrol": [(500, 790, 225, 60), (1203, 575, 180, 60), (1660, 790, 220, 60),
                     (2120, 575, 180, 60), (2820, 790, 228, 60), (3090, 355, 240, 60)],
    "drone_patrol": [(520, 480, 190, 64), (1790, 265, 240, 64), (2720, 185, 250, 64),
                     (3370, 472, 230, 64)],
    "turret_mount": [(680, 587, 48, 48), (2355, 587, 48, 48), (3560, 367, 48, 48)],
    "extraction": [(3670, 350, 54, 65)],
}


def make_plan():
    plan = Image.new("RGB", SIZE, SURFACES["backdrop"][0])
    for surface, rectangles in LAYOUT.items():
        for x, y, width, height in rectangles:
            box = (x, y, x + width, y + height)
            if not (0 <= x < box[2] <= SIZE[0] and 0 <= y < box[3] <= SIZE[1]):
                raise ValueError(f"Out-of-bounds {surface} rectangle: {box}")
            plan.paste(SURFACES[surface][0], box)
    return plan


def derive_level(plan):
    pixels = np.asarray(plan.convert("RGB"), dtype=np.uint32)
    rgb = (pixels[..., 0] << 16) | (pixels[..., 1] << 8) | pixels[..., 2]
    codes = {surface: int(color[1:], 16) for surface, (color, _) in SURFACES.items()}
    unknown = set(np.unique(rgb)) - set(codes.values())
    if unknown:
        raise ValueError(f"Unknown plan colors: {', '.join(f'#{code:06X}' for code in sorted(unknown))}")

    def rectangles(surface):
        mask = rgb == codes[surface]
        components, _ = ndimage.label(mask)
        found = []
        for sy, sx in ndimage.find_objects(components):
            if not mask[sy, sx].all():
                raise ValueError(f"Nonrectangular {surface} at {sx.start}, {sy.start}")
            found.append({"x": sx.start, "y": sy.start, "width": sx.stop - sx.start,
                          "height": sy.stop - sy.start})
        return sorted(found, key=lambda rect: (rect["x"], rect["y"]))

    def marker(rect, *, grounded=True):
        return {"x": rect["x"] + rect["width"] // 2,
                "y": rect["y"] + (rect["height"] if grounded else rect["height"] // 2)}

    width, height = plan.size
    spawns = rectangles("spawn")
    exits = rectangles("extraction")
    if len(spawns) != 1 or len(exits) != 1:
        raise ValueError("The plan must contain exactly one spawn and one extraction terminal")
    platforms = [
        {**rect, "tier": tier}
        for tier in ("lower", "middle", "upper")
        for rect in rectangles(f"catwalk_{tier}")
    ]
    enemies = [
        {**marker(rect, grounded=kind == "guard"), "kind": kind, "patrol": rect}
        for kind in ("guard", "drone")
        for rect in rectangles(f"{kind}_patrol")
    ]
    return {
        "width": width,
        "height": height,
        "sectors": [{"name": name, "x": index * width // 3,
                     "width": (index + 1) * width // 3 - index * width // 3}
                    for index, name in enumerate(SECTORS)],
        "platforms": platforms,
        "vaultableWalls": rectangles("vault_wall"),
        "blockers": rectangles("blocker"),
        "waterHazards": rectangles("water"),
        "stealthZones": rectangles("stealth_cover"),
        "spawn": marker(spawns[0]),
        "enemies": enemies,
        "turrets": [{**marker(rect), "mount": rect} for rect in rectangles("turret_mount")],
        "extraction": {**marker(exits[0]), "bounds": exits[0]},
    }


def write_json(path, data):
    path.write_text(json.dumps(data, indent=2) + "\n")


def write_plan(assets):
    directory = assets / "plan"
    directory.mkdir(parents=True, exist_ok=True)
    map_path = directory / "map_plan.png"
    make_plan().save(map_path)
    write_json(directory / "surface_legend.json", {
        color: {"surface": surface, "description": description}
        for surface, (color, description) in SURFACES.items()
    })
    with Image.open(map_path) as image:
        plan = image.copy()
    level = derive_level(plan)
    write_json(directory / "level_data.json", level)
    print(f"Plan: {plan.width} × {plan.height} RGB; {len(level['platforms'])} platforms, "
          f"{len(level['vaultableWalls'])} vault walls, {len(level['enemies'])} patrols, "
          f"{len(level['turrets'])} turrets", flush=True)
    return plan


def chunk_prompt(index):
    legend = "\n".join(f"{color}: {description}" for color, description in SURFACES.values())
    anchor = (
        "The first 240 pixels (leftmost one sixth) of the first reference are already painted and "
        "must remain visually unaltered. Continue their geometry, shadows, materials, and lighting "
        "smoothly to the right. Render the whole canvas, including that existing strip."
        if index else "Paint the entire semantic plan."
    )
    return f"""Create a single orthographic side-scrolling game environment tile. This is tile
{index + 1}/3 of the flooded Kowloon server district, {SECTORS[index]}. {CHUNK_NOTES[index]}

Reference image ONE is the spatial blueprint. It alone controls composition and positions,
including the extents, gaps and top edges of platforms. Reference image TWO is the style key
for its detailed 2D painting, teal rain, magenta holograms, reflective materials and restrained
cyan light. Do not copy the style key's separate platform geometry. Do not reframe, crop, zoom,
tilt, add vanishing points, or translate any object in the spatial blueprint. The side-on camera
must see horizontal catwalk surfaces edge-on. All tiers in reference ONE run dead horizontal
at top-edge Y = 38.4%, 58.8%, and 78.7% of the canvas respectively, and the water starts at 85.2%.
Preserve all gaps at each tier. Do not add walkable ledges in empty spaces. Decorative background
details should be visibly farther back, subdued, and never mistaken for a collision surface.
{anchor}

Replace the flat plan colors with finished art, following this legend:
{legend}

Keep all space immediately above decks clear for side-scrolling characters to be composited over
later. Keep the same exact 4:3 proportions. No characters, vehicles, bots, signs with readable
words, logos, frame, margin, labels, or HUD. Produce one edge-to-edge painted tile."""


def load_chunk(path, size):
    with Image.open(path) as image:
        if image.format != "PNG" or abs(image.width / image.height / (size[0] / size[1]) - 1) > 0.02:
            raise ValueError(f"{path} is not a PNG of the expected {size[0]}:{size[1]} aspect ratio")
        return image.convert("RGB").resize(size, Image.Resampling.LANCZOS)


def render_normal(image, directory, destination, *, index, reuse):
    if reuse and destination.is_file():
        print(f"Normals {index + 1}: reused {destination.name}", flush=True)
    else:
        source = directory / f"normal_source_{index + 1:02}.png"
        image.save(source)
        result = run(CONFIG["endpoints"]["dense_perception"], {
            "image_url": image_uri(source),
            "task": "surface_normals",
            "prompt": "Camera-space RGB surface normals for real-time lighting. Preserve exact object "
                      "positions, shapes, and outlines; keep the source framing. Flat facing-camera "
                      "surfaces are neutral (128,128,255), with red X, green Y, blue Z components.",
            "aspect_ratio": "4:3",
            "resolution": CONFIG["resolution"],
            "seed": 9 + index,
        })
        width, height = save_png(result["image"], destination)
        print(f"Normals {index + 1}: {destination.name} {width} × {height}", flush=True)
    return load_chunk(destination, image.size)


def stitch(chunks, overlap, *, normals=False):
    if not chunks:
        raise ValueError("At least one chunk is required")
    width, height = chunks[0].size
    if any(chunk.size != (width, height) for chunk in chunks) or not 1 < overlap <= width // 2:
        raise ValueError("Chunks must have matching sizes and nonintersecting overlap strips")
    total_width = width + (len(chunks) - 1) * (width - overlap)
    world = Image.new("RGB", (total_width, height))
    world.paste(chunks[0], (0, 0))
    t = np.linspace(0, 1, overlap, dtype=np.float32)[None, :, None]
    blend_weight = t * t * (3 - 2 * t)
    for index, chunk in enumerate(chunks[1:], start=1):
        x = index * (width - overlap)
        previous = np.asarray(world.crop((x, 0, x + overlap, height)), dtype=np.float32)
        following = np.asarray(chunk.crop((0, 0, overlap, height)), dtype=np.float32)
        blended = previous + (following - previous) * blend_weight
        world.paste(Image.fromarray(np.rint(blended.clip(0, 255)).astype(np.uint8)), (x, 0))
        world.paste(chunk.crop((overlap, 0, width, height)), (x + overlap, 0))
    if normals:
        vectors = np.asarray(world, dtype=np.float32) / 127.5 - 1
        lengths = np.linalg.norm(vectors, axis=-1, keepdims=True)
        vectors /= lengths
        world = Image.fromarray(np.rint((vectors + 1) * 127.5).astype(np.uint8))
    return world


def render_world(plan, assets, *, reuse=False):
    raw = assets / "raw"
    size = CHUNK_WIDTH, plan.height
    style_uri = image_uri(STYLE_KEY)
    albedos = []
    normals = []
    with TemporaryDirectory(prefix="section9-world-") as workspace, ThreadPoolExecutor(max_workers=2) as workers:
        directory = Path(workspace)
        for index, x in enumerate(CHUNK_STARTS):
            name = f"chunk_{index + 1:02}"
            destination = raw / f"{name}_albedo.png"
            reuse = reuse and destination.is_file()
            if reuse:
                print(f"Albedo {index + 1}: reused {destination.name}", flush=True)
            else:
                reference = plan.crop((x, 0, x + CHUNK_WIDTH, plan.height))
                neighbors = {"left": albedos[-1]} if albedos else {}
                source = directory / f"{name}_plan.png"
                composite_neighbors(reference, neighbors, OVERLAP).save(source)
                print(f"Painting {index + 1}: {SECTORS[index]}", flush=True)
                result = run(CONFIG["endpoints"]["edit"], {
                    "image_urls": [image_uri(source), style_uri],
                    "prompt": chunk_prompt(index),
                    "aspect_ratio": "4:3",
                    "num_images": 1,
                    "output_format": "png",
                    "resolution": CONFIG["resolution"],
                    "seed": 9 + index,
                })
                width, height = save_png(result["images"][0], destination)
                print(f"Albedo {index + 1}: {destination.name} {width} × {height}", flush=True)
            albedos.append(load_chunk(destination, size))
            normals.append(workers.submit(render_normal, albedos[-1], directory, raw / f"{name}_normal.png",
                                          index=index, reuse=reuse))
        normal_chunks = [future.result() for future in normals]
    outputs = (
        (assets / "processed/world_albedo.png", stitch(albedos, OVERLAP)),
        (assets / "normals/world_normal.png", stitch(normal_chunks, OVERLAP, normals=True)),
    )
    for path, image in outputs:
        if image.size != plan.size:
            raise ValueError(f"{path.name} does not match the semantic plan size")
        path.parent.mkdir(parents=True, exist_ok=True)
        image.save(path)
        print(f"{path.name}: {image.width} × {image.height} RGB", flush=True)


def main():
    parser = argparse.ArgumentParser(description="Build the semantic and painted Kowloon district.")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--plan-only", action="store_true", help="Write the semantic plan without calling fal")
    mode.add_argument("--reuse-raw", action="store_true", help="Resume a build with existing raw chunks")
    args = parser.parse_args()
    plan = write_plan(ASSETS)
    if not args.plan_only:
        render_world(plan, ASSETS, reuse=args.reuse_raw)


if __name__ == "__main__":
    main()
