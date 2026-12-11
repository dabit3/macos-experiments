from PIL import Image, ImageDraw

from fal_client import ASSETS, CONFIG, render

TILE = CONFIG["tile"]
WIDTH, HEIGHT = 32, 14
# RGB values are the interchange format for the painter and the collision export.
SURFACES = {
    "scrap": "#c47a48", "ward": "#e8e4d1", "wall": "#28263a",
    "cover": "#68506c", "start": "#ffd15b", "scout": "#e84e73",
    "turret": "#d62d43", "warden": "#791f74", "breach": "#35a5c5",
    "medbay": "#60deac", "cache": "#849feb",
}
MARKERS = {
    "start": [(2, 7)], "scout": [(6, 5), (11, 9), (20, 7), (24, 4)],
    "turret": [(12, 5), (21, 10), (28, 4)], "warden": [(26, 8), (28, 9)],
    "breach": [(15, 6), (15, 7), (15, 8)], "medbay": [(29, 7)],
    "cache": [(13, 7), (23, 7)],
}


def create_plan():
    image = Image.new("RGB", (WIDTH, HEIGHT), SURFACES["wall"])
    draw = ImageDraw.Draw(image)
    draw.rectangle((1, 2, 14, 11), fill=SURFACES["scrap"])
    draw.rectangle((16, 2, 30, 11), fill=SURFACES["ward"])
    for rect in [(4, 3, 5, 4), (8, 6, 9, 7), (5, 9, 6, 10), (12, 10, 13, 11),
                 (18, 3, 19, 4), (19, 8, 19, 9), (23, 5, 24, 5), (25, 9, 25, 10)]:
        draw.rectangle(rect, fill=SURFACES["cover"])
    for name, points in MARKERS.items():
        for point in points:
            draw.point(point, fill=SURFACES[name])
    return image


def save_plan():
    import json
    from PIL import ImageColor
    path = ASSETS / "plan"
    plan = create_plan()
    plan.resize((WIDTH * TILE, HEIGHT * TILE), Image.Resampling.NEAREST).save(path / "map_plan.png")
    legend = {color: name for name, color in SURFACES.items()}
    (path / "surface_legend.json").write_text(json.dumps(legend, indent=2) + "\n")
    lookup = {ImageColor.getrgb(color): name for color, name in legend.items()}
    with Image.open(path / "map_plan.png") as painted_plan:
        tiles = [[lookup[painted_plan.getpixel((x * TILE, y * TILE))] for x in range(WIDTH)] for y in range(HEIGHT)]
    export = {"tile": TILE, "tiles": tiles}
    (path / "geometry.json").write_text(json.dumps(export, separators=(",", ":")) + "\n")
    return plan


def chunks(plan, style):
    raw = ASSETS / "raw"
    left, right = (0, 0, 18, HEIGHT), (14, 0, WIDTH, HEIGHT)
    outputs = []
    for index, box in enumerate((left, right)):
        guide = plan.crop(box).resize((18 * TILE, HEIGHT * TILE), Image.Resampling.NEAREST)
        if outputs:
            with Image.open(outputs[-1]) as neighbor:
                neighbor = neighbor.resize(guide.size, Image.Resampling.LANCZOS)
                guide.paste(neighbor.crop((14 * TILE, 0, 18 * TILE, HEIGHT * TILE)), (0, 0))
        guide_path = raw / f"chunk_{index}_guide.png"
        guide.save(guide_path)
        instruction = (
            "Paint the left yard: rust-red floor, sun-bleached industrial concrete, ribbed cargo containers, amber dust."
            if index == 0 else
            "Continue exactly from the painted strip on the left. Paint the rest as an ivory ceramic and gold orbital hospital deck, with mint channels and blue-black abyss outside."
        )
        outputs.append(render("edit", raw / f"chunk_{index}.png", f"""
Second image defines exact arena layout. First image is paint style only. {instruction}
Paint over the second reference at exactly the same footprint and framing, all the way to the edges.
Near-orthographic high-overhead action game view, broad playable lanes. Indigo areas are exterior structure and void, purple blocks are raised equipment and waist-high cover.
Amber, mint, pale ivory and all red dots are flat traversable floor. Cyan column center is a flush airlock threshold; paint its three square tiles open, like a bridging floor.
Avoid adding any clutter to lanes. No characters, weapons, icons, symbols, text, UI, perspective convergence, margin or letterboxing.
""", (style, guide_path), "4:3"))
    return outputs


def stitch(paths, output, normal=False):
    size = (18 * TILE, HEIGHT * TILE)
    with Image.open(paths[0]) as source, Image.open(paths[1]) as target:
        left = source.convert("RGB").resize(size, Image.Resampling.LANCZOS)
        right = target.convert("RGB").resize(size, Image.Resampling.LANCZOS)
    join = 14 * TILE
    cross = 4 * TILE
    result = Image.new("RGB", (WIDTH * TILE, HEIGHT * TILE))
    result.paste(left)
    result.paste(right, (join, 0))
    ramp = Image.linear_gradient("L").transpose(Image.Transpose.TRANSPOSE).resize((cross, size[1]))
    result.paste(left.crop((join, 0, join + cross, size[1])), (join, 0), Image.eval(ramp, lambda v: 255 - v))
    result.save(output, "WEBP", quality=88 if not normal else 93)
