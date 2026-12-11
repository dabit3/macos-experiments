import argparse
import json
from concurrent.futures import ThreadPoolExecutor

from PIL import Image

from fal_client import CONFIG, STYLE_KEY, image_uri, run, save_png
from pose_guides import sprite_grid
from postprocess import pack_grid

ASSETS = STYLE_KEY.parent.parent
KEY = CONFIG["chroma_key"]
DESIGNS = {
    "hero": "Section 9 cyber-agent operative. Agile slim adult silhouette, dark charcoal tactical "
            "bodysuit with layered cyan luminescent piping, short dark hair and a narrow bright cyan "
            "wraparound visor. A straight slim katana in a dark back sheath and compact futuristic "
            "SMG are clearly distinct. Keep the helmetless head and cyan visor recognizable.",
    "enforcer": "Heavy corporate cyber-trooper. Wide muscular silhouette, chunky segmented graphite "
                "exo-armor, steel shoulders, pale pink-magenta helmet visor, a compact pulse rifle "
                "with a violet power cell. Taller and visibly broader than the covert cyber-agent.",
    "drone": "Hovering corporate patrol drone. Compact wedge-shaped dark graphite hull, three "
             "distinct thruster vents, one prominent light rose-magenta optic with a white center "
             "in a steel bezel, hard angular panels and cyan-white cold exhaust. No legs.",
    "turret": "Fixed automated defense turret for a catwalk or inverted ceiling mount. Stout "
              "bolted graphite mounting pedestal, squared motor housing, short barrel, separate "
              "pale rose targeting optic and red-violet laser housing. No wheels or legs.",
}
SEEDS = {name: 91 + index * 10 for index, name in enumerate(DESIGNS)}
FRAME_SIZE = (256, 256)
GUTTER = 4
FRAMES = {
    "hero": (
        ("idle", "idle", 6, 0, "Neutral alert stance, both feet grounded, weapon lowered."),
        ("idle", "idle", 6, 2, "Same alert stance, subtle breathing, no displacement."),
        ("run", "run", 8, 1, "Sprinting right, lead foot reaching and opposite elbow forward."),
        ("run", "run", 8, 5, "Opposite sprint stride, with limbs visibly changing positions."),
        ("vault", "vault", 5, 2, "Airborne vault, knees tucked and leading hand extended."),
        ("katana", "slash", 5, 1, "Katana windup, drawing the blade back for a left-to-right cut."),
        ("katana", "slash", 5, 3, "Katana follow-through, blade extended right in a low sweep."),
        ("smg", "shoot", 6, 1, "Aiming the compact SMG right with both hands, recoil posture."),
    ),
    "enforcer": (
        ("idle", "idle", 6, 0, "Armored enforcer idle, pulse rifle lowered in both hands."),
        ("patrol", "walk", 8, 1, "Measured patrol step to the right with one boot extended."),
        ("fire", "shoot", 6, 1, "Shoulder and raise the pulse rifle to aim right."),
        ("hit", "death", 8, 6, "Stagger and go down backward, rifle still held; no blood."),
    ),
    "drone": (
        ("hover", "drone", 4, 0, "Stable hover, magenta lens points slightly right."),
        ("hover", "drone", 4, 1, "Mild upward bob, exposed cyan thrusters."),
        ("scan", "drone", 4, 2, "Scan sweep begins, optic gimbal rotates inward."),
        ("scan", "drone", 4, 3, "Scan sweep continues, optic gimbal turns right and drone dips."),
    ),
    "turret": (
        ("idle", "turret", 4, 0, "Turret idle, short barrel points level right, dim optic."),
        ("lock", "turret", 4, 1, "Target-locked, barrel tilts up slightly and rose optic brightens."),
        ("fire", "turret", 4, 2, "Firing posture, compact barrel recoil, no separate projectile or flash."),
        ("hacked", "turret", 4, 3, "Hacked and disabled, barrel dips and optic turns ice blue."),
    ),
}


def existing_png(path):
    if not path.is_file():
        return False
    with Image.open(path) as image:
        if image.format != "PNG":
            raise ValueError(f"{path} is not a PNG")
        image.verify()
    return True


def paint(prompt, references, path, *, aspect, seed):
    result = run(CONFIG["endpoints"]["edit"], {
        "prompt": prompt,
        "image_urls": references,
        "resolution": CONFIG["resolution"],
        "aspect_ratio": aspect,
        "output_format": "png",
        "num_images": 1,
        "seed": seed,
    })
    width, height = save_png(result["images"][0], path)
    print(f"Generated {path.name}: {width} × {height}", flush=True)


def design_entity(name, style, assets):
    path = assets / "raw" / "characters" / f"{name}_design.png"
    if existing_png(path):
        print(f"Reused {path.name}", flush=True)
        return path
    paint(
        f"""Make exactly one game-character turnaround design sheet. {DESIGNS[name]}

Use the attached flooded Kowloon district painting only for painterly HD cyberpunk rendering,
material finish and cyan/magenta edge lighting, not as a setting. Isolate four complete views
of the exact same design in an evenly spaced 2 by 2 arrangement: front top left, three-quarter
right top right, right-facing pure side profile bottom left, back bottom right. Keep silhouettes
and proportions identical. Draw readable silhouettes with dark indigo materials, crisp rim lights
and restrained large details. All four views must fit fully in their cells with generously empty
gutters, no touching or overlapping. The background, all gutters and negative spaces must be
flat pure chroma magenta {KEY} with no gradients, shadows, floor, text, borders, glow or decoration.
Optic illumination must not match chroma magenta. No painted scene, scenery or character labels.""",
        [style], path, aspect="1:1", seed=SEEDS[name],
    )
    return path


def paint_animation(name, design, guide, style, path, *, aspect):
    if existing_png(path):
        print(f"Reused {path.name}", flush=True)
        return
    rows = len(FRAMES[name]) // 4
    numbered = "\n".join(f"{index}. {frame[-1]}" for index, frame in enumerate(FRAMES[name], 1))
    paint(
        f"""Paint a production game sprite sheet of the same character in EVERY cell.
The first reference sets the cell layout, position, pose, feet and framing. The second
reference is the exact character identity, body or chassis, wardrobe, equipment, lighting
accents and colors. Reuse that reference's right-facing side profile, not its turnaround
layout. The third reference is only the cyberpunk painting style, not a background.
{DESIGNS[name]}

The sheet must contain exactly {len(FRAMES[name])} complete and equally spaced frames in
4 columns and {rows} row(s), read left to right, top to bottom. Stay strictly inside each
cell with generous blank margins; each cell is centered on that character's same root point.
All poses face RIGHT in strict side view, with the same dimensions, proportions and scale.
For ground contact, place each standing character's feet near the guide's ground line.
Copy the guide silhouettes' poses but remove all guide marks. Paint crisp shape and visible
cyan rim lights, preserving legibility at gameplay sprite scale.

Poses, in order:
{numbered}

Do not add any effects, ground, stage props, text, grid lines, numbers, borders, cast shadows
or labels. Use an absolutely flat pure {KEY} background in all empty spaces and corners.
Use pale saturated highlights for visor lights, not chroma magenta. Do not let any element
enter an adjacent cell. Output only the finished edge-to-edge sprite sheet.""",
        [image_uri(guide), image_uri(design), style], path, aspect=aspect, seed=SEEDS[name] + 1,
    )


def paint_normals(name, albedo, path, *, aspect):
    if existing_png(path):
        print(f"Reused {path.name}", flush=True)
        return
    result = run(CONFIG["endpoints"]["dense_perception"], {
        "image_url": image_uri(albedo),
        "task": "surface_normals",
        "prompt": "Output a camera-space RGB normal map of this sprite sheet. Preserve every "
                  "cell, exact framing, poses, equipment, and silhouettes without moving or "
                  "redesigning anything. Flat forward normals are (128,128,255). The magenta "
                  "background is empty; do not bake it into sprite surface normals.",
        "resolution": CONFIG["resolution"],
        "aspect_ratio": aspect,
        "seed": SEEDS[name] + 2,
    })
    width, height = save_png(result["image"], path)
    print(f"Generated {path.name}: {width} × {height}", flush=True)


def pack_sprites(name, albedo_path, normal_path, assets):
    columns, rows = 4, len(FRAMES[name]) // 4
    with Image.open(albedo_path) as source, Image.open(normal_path) as normal:
        if abs(source.width / source.height / (normal.width / normal.height) - 1) > 0.02:
            raise ValueError(f"{name}: albedo and normal sheet aspect ratios do not match")
        albedo, frames = pack_grid(source, columns, rows, FRAME_SIZE,
                                   chroma=KEY, gutter=GUTTER, edge_despill=True)
        normals, normal_frames = pack_grid(normal, columns, rows, FRAME_SIZE,
                                          chroma=None, gutter=GUTTER)
    if frames != normal_frames or albedo.size != normals.size:
        raise ValueError(f"{name}: albedo and normal atlas frames do not match")

    alpha = albedo.getchannel("A")
    masked_normals = Image.new("RGBA", normals.size)
    support = alpha.point([0] + [255] * 255)
    masked_normals.paste(normals, mask=support)
    masked_normals.putalpha(alpha)
    animations = {}
    for index, (entry, frame) in enumerate(zip(FRAMES[name], frames)):
        action = entry[0]
        x, y = frame["x"], frame["y"]
        mask = alpha.crop((x, y, x + frame["width"], y + frame["height"]))
        opaque = mask.point([0] * 128 + [255] * 128).getbbox()
        if not opaque or mask.getextrema() != (0, 255):
            raise ValueError(f"{name}: frame {index + 1} must contain opaque art and keyed transparency")
        frame.update(action=action, pivot={"x": FRAME_SIZE[0] // 2,
                                           "y": FRAME_SIZE[1] // 2 if name == "drone" else opaque[3]})
        animations.setdefault(action, []).append(index)

    output = assets / "processed" / "sprites"
    normal_output = assets / "normals" / "sprites"
    output.mkdir(parents=True, exist_ok=True)
    normal_output.mkdir(parents=True, exist_ok=True)
    albedo.save(output / f"{name}.png")
    normal_file = f"{name}_normal.png"
    masked_normals.save(normal_output / normal_file)
    (output / f"{name}.json").write_text(json.dumps({
        "image": f"{name}.png", "normal": normal_file, "width": albedo.width, "height": albedo.height,
        "columns": columns, "rows": rows, "frames": frames, "animations": animations,
    }, indent=2) + "\n")
    print(f"Packed {name}: {albedo.width} × {albedo.height} RGBA, {len(frames)} frames, matched normal alpha",
          flush=True)


def build_entity(name, style, assets, *, design_only):
    design = design_entity(name, style, assets)
    if design_only:
        return
    aspect = "16:9" if name == "hero" else "4:1"
    guide = assets / "raw" / "characters" / f"{name}_pose_guide.png"
    poses = [(action, count, frame) for _, action, count, frame, _ in FRAMES[name]]
    sprite_grid(poses, 4, cell_size=(224, 252) if name == "hero" else (252, 252)).save(guide)
    sheet = guide.with_name(f"{name}_sheet.png")
    normal = guide.with_name(f"{name}_sheet_normal.png")
    paint_animation(name, design, guide, style, sheet, aspect=aspect)
    paint_normals(name, sheet, normal, aspect=aspect)
    pack_sprites(name, sheet, normal, assets)


def main():
    parser = argparse.ArgumentParser(description="Build Section 9 sprite atlases, resuming existing raw PNGs.")
    parser.add_argument("--design-only", action="store_true", help="Stop after the turnaround designs")
    parser.add_argument("--entity", action="append", choices=DESIGNS, help="Build only a named entity; repeatable")
    args = parser.parse_args()
    names = tuple(dict.fromkeys(args.entity or DESIGNS))
    style = image_uri(STYLE_KEY)
    with ThreadPoolExecutor(max_workers=len(names)) as workers:
        futures = [workers.submit(build_entity, name, style, ASSETS, design_only=args.design_only)
                   for name in names]
        for future in futures:
            future.result()


if __name__ == "__main__":
    main()
