import argparse
import base64
import io
import shutil

from PIL import Image

from chunk_stitcher import chunk_boxes, conditioned_chunk, preserve_neighbors, stitch
from fal_client import ASSETS, CONFIG, FalClient
from world_plan import make_plan, save_plan


STYLE_PROMPT = (
    "Isometric 2.5D brutalist monumental painterly HD 2D game style key: a desert spice "
    "basin on Arrakis, sweeping ochre sand dunes, monolithic dark basalt fortifications "
    "and outcrops, harsh golden sun upper left casting sharp shadows, shimmering "
    "orange-violet spice veins. Small desert warrior in a layered dusty stillsuit with "
    "glowing blue Holtzman shield rim light facing armored imperial troopers. "
    "Readable tactical composition, cinematic hazy air, hand-painted material detail, "
    "ochre, burnt sienna and charcoal palette. No text, borders, or UI."
)


def image_uri(image, format="PNG", **options):
    data = io.BytesIO()
    image.save(data, format=format, **options)
    return f"data:image/{format.lower()};base64,{base64.b64encode(data.getvalue()).decode()}"


def open_rgb(path):
    with Image.open(path) as image:
        return image.convert("RGB")


def build_world(client):
    resolution = CONFIG["resolution"]
    plan_path = ASSETS / "plan" / "map_plan.png"
    if not plan_path.exists():
        save_plan(*make_plan())
    plan = open_rgb(plan_path)
    if plan.size != (resolution["plan"],) * 2:
        raise ValueError(f"Expected a square semantic plan of side {resolution['plan']}")

    style_path = ASSETS / "style" / "style_key.png"
    if not style_path.exists():
        style = client.generate("style-key", STYLE_PROMPT, aspect_ratio="16:9",
                                resolution=resolution["style"], background="opaque")[0]
        style_path.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(style, style_path)
    print("Style key:", open_rgb(style_path).size, flush=True)
    style = open_rgb(style_path)
    style.thumbnail((1280, 1280))
    style_ref = image_uri(style, "JPEG", quality=89)

    size = resolution["map"]
    plan = plan.resize((size, size), Image.Resampling.NEAREST)
    boxes = chunk_boxes(size, resolution["overlap"] * size // resolution["plan"])
    finished = {}
    palette = CONFIG["palette"]
    prompt = (
        "Repaint only IMAGE 1 as one edge-to-edge square of a seamless gameplay terrain "
        "texture, EXACTLY straight-down orthographic, no perspective projection. IMAGE 2 "
        "is only a painterly material, color and sunlight reference; ignore its layout and "
        "do not copy any people. Keep the positions and outlines of every shape in IMAGE 1. "
        f"{palette['walkable_sand']} means light golden ochre sand, {palette['deep_open_sand']} "
        f"deeper bronze dune sand with very fine curved wind ripple lines, {palette['rock_outcrop']} "
        f"dark fractured natural basalt, {palette['monolith_wall']} flat charcoal monumental fortress "
        f"wall tops with carved seams, {palette['spice_vein']} dense orange and violet mineral "
        f"crystal streaks, {palette['thumper_pad']} a low stone ring half-sunk in sand. "
        f"{palette['player_spawn']} and {palette['enemy_spawn']} are spawn placeholders; "
        "paint them as ordinary surrounding sand. Where IMAGE 1 is already painted along an edge, "
        "continue that painted material and terrain naturally through the editable interior. "
        "Consistent harsh golden sunlight from image upper left, ochre and charcoal palette, fine "
        "hand-painted grit on sand and rock, grounded geology. No sky, text, UI, frame, figures, "
        "buildings other than the marked walls, or new objects. Fill the whole image."
    )
    for x, y in boxes:
        name = f"map-chunk-{x}-{y}"
        base, mask = conditioned_chunk(plan, (x, y), boxes, finished)
        raw = client.raw_dir / f"{name}.png"
        if not raw.exists():
            options = {"aspect_ratio": "1:1", "resolution": resolution["chunk"],
                       "background": "opaque"}
            if finished:
                options["mask_url"] = image_uri(mask)
            raw = client.edit(name, prompt, [image_uri(base), style_ref], **options)[0]
        source = open_rgb(raw)
        finished[x, y] = preserve_neighbors(source, base, mask)
        print(f"{name}: {source.size} -> {base.size}", flush=True)

    albedo = stitch(size, boxes, finished)
    (ASSETS / "processed").mkdir(parents=True, exist_ok=True)
    albedo.save(ASSETS / "processed" / "map_albedo.png")
    normals = client.dense_perception(
        "map-normal", image_uri(albedo, "JPEG", quality=96, subsampling=0),
        aspect_ratio="1:1", resolution="2K",
        prompt="Pixel-aligned camera-space surface normals for this straight-down terrain. "
               "Ignore color and illumination; preserve surface orientation of dunes, "
               "rock and wall faces. Neutral flat areas point along positive camera Z.",
    )[0]
    normal = open_rgb(normals)
    (ASSETS / "normals").mkdir(parents=True, exist_ok=True)
    normal.resize(albedo.size, Image.Resampling.BILINEAR).save(ASSETS / "normals" / "map_normal.png")
    print(f"Dense-perception normal: {normal.size} -> {albedo.size}", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Build the fal-painted basin and paired surface normals")
    parser.parse_args()
    build_world(FalClient())
