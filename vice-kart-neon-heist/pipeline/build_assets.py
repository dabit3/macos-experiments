import base64
import io
from concurrent.futures import ThreadPoolExecutor

import numpy as np
from PIL import Image, ImageDraw

from fal_client import CONFIG, ROOT, STYLE, STYLE_PROMPT, call
from spectrogram_to_audio import convert
from world import WIDTH, HEIGHT, build_plan

ASSETS = ROOT / "assets"
RAW = ASSETS / "raw"
PROCESSED = ASSETS / "processed"
NAMES = ["nitro", "emp", "oil", "jammer"]
MAP_PROMPT = """Strict overhead nearly orthographic hand-painted game map, looking straight down,
NOT a street-level scene. Paint over second input flat map at EXACT registration. Keep all shapes.
Indigo = midnight ocean, lavender = golden beach and foam, dark teal = small pink and teal
Art Deco city blocks, parks with palms, pool courtyards and parking lots, violet gray ribbon
= uninterrupted smooth dark wet charcoal asphalt road, muted plum = sidewalks. No text, no cars,
no arrows. Lots of illustrative filigree OFF the road, individual palms with magenta uplighting,
bluish shimmering wet glass, orange windows and whitecaps. Maintain road position and width exactly.
First reference is only painterly style and palette; ignore its camera and layout."""


def ref(image, maximum, lossless=False):
    if not isinstance(image, Image.Image):
        image = Image.open(image)
    copy = image.convert("RGB")
    copy.thumbnail((maximum, maximum), Image.Resampling.LANCZOS)
    buffer = io.BytesIO()
    copy.save(buffer, "PNG" if lossless else "JPEG", quality=90)
    return "data:image/" + ("png" if lossless else "jpeg") + ";base64," + base64.b64encode(buffer.getvalue()).decode()


def edit(prompt, output, ratio, guides=(), seed=101):
    call("edit", {"prompt": prompt, "image_urls": [ref(STYLE, 900), *[ref(g, 1100, True) for g in guides]],
                  "resolution": CONFIG["resolution"], "aspect_ratio": ratio, "seed": seed,
                  "num_images": 1, "output_format": "png"}, output)


def normal(source, output, size):
    raw = RAW / (output.stem + "-fal.png")
    call("normals", {"image_url": ref(source, 1300), "task": "surface_normals", "seed": 183,
                     "resolution": "1K", "thinking_level": "minimal",
                     "prompt": "Pixel aligned tangent surface normals, flat horizontal ground should be RGB 128,128,255."}, raw)
    Image.open(raw).convert("RGB").resize(size, Image.Resampling.LANCZOS).save(output, "WEBP", lossless=True)


def scenery():
    overlap = 152
    split = WIDTH // 2
    plan = Image.open(ASSETS / "plan/map_plan.png")
    left = RAW / "coast-west.png"
    right = RAW / "coast-east.png"
    size = (split + overlap // 2, HEIGHT)
    edit(MAP_PROMPT + " This is the western half of a coastal circuit.", left, "4:5",
         [plan.crop((0, 0, size[0], HEIGHT))], 102)
    west = Image.open(left).convert("RGB").resize(size, Image.Resampling.LANCZOS)
    guide = plan.crop((split - overlap // 2, 0, WIDTH, HEIGHT))
    guide.paste(west.crop((size[0] - overlap, 0, size[0], HEIGHT)))
    edit(MAP_PROMPT + " Preserve the ALREADY PAINTED left edge from the layout input. Continue it seamlessly.",
         right, "4:5", [guide], 103)
    east = Image.open(right).convert("RGB").resize(size, Image.Resampling.LANCZOS)
    world = Image.new("RGB", (WIDTH, HEIGHT))
    world.paste(west)
    world.paste(east, (WIDTH - size[0], 0))
    mask = Image.linear_gradient("L").rotate(90).resize((overlap, HEIGHT))
    world.paste(Image.composite(east.crop((0, 0, overlap, HEIGHT)),
                                west.crop((size[0]-overlap, 0, size[0], HEIGHT)), mask),
                (split - overlap // 2, 0))
    out = PROCESSED / "coast.webp"
    world.save(out, quality=88)
    normal(world, ASSETS / "normals/coast.webp", world.size)


def key(image):
    pixels = np.asarray(image.convert("RGB"), dtype=float)
    r, g, b = pixels.transpose(2, 0, 1)
    matte = np.clip((np.minimum(r, b) - g - 40) / 95, 0, 1) * np.clip((np.minimum(r,b) - 110) / 95, 0, 1)
    alpha = np.where(matte > .85, 0, (1 - matte) * 255).astype(np.uint8)
    image = image.convert("RGBA")
    image.putalpha(Image.fromarray(alpha))
    return image


def cells(image, cols, rows):
    w, h = image.size
    return [image.crop((x*w//cols, y*h//rows, (x+1)*w//cols, (y+1)*h//rows))
            for y in range(rows) for x in range(cols)]


def atlases(image, cols, rows, size, path):
    atlas = Image.new("RGBA", (cols * size, rows * size))
    for index, cell in enumerate(cells(image, cols, rows)):
        sprite = key(cell)
        box = sprite.getbbox()
        if box:
            sprite = sprite.crop(box)
            sprite.thumbnail((size-10, size-10), Image.Resampling.LANCZOS)
            atlas.paste(sprite, (index%cols * size + (size-sprite.width)//2,
                                 index//cols * size + (size-sprite.height)//2))
    atlas.save(path, "WEBP", lossless=True)
    return atlas


def vehicles():
    designs = RAW / "vehicle-design.png"
    edit("""Production design sheet, 4 x 4 equal cells on pure #ff00ff solid magenta background.
Each row one car from front, 3/4, side, rear angles: cyan wedge supercar with cream twin stripes;
white and black police coupe with blue red lights; armored cream interceptor SUV with red light bar;
violet rival sports coupe with gold stripe. Center each vehicle with generous empty margins.
Painterly hard-edged arcade sprites, no lettering, no grid lines, no cast shadows.""", designs, "1:1", seed=104)
    guide = Image.new("RGB", (1024, 256), "#ff00ff")
    draw = ImageDraw.Draw(guide)
    for x in range(128, 1024, 256):
        draw.polygon([(x-85,128), (x-64,84), (x+51,84), (x+84,101), (x+84,155),
                      (x+51,172), (x-64,172)], fill="#486671")
    sheet = RAW / "vehicle-sprites.png"
    edit("""Exact 4-column single-row overhead sprite atlas on perfectly flat pure #FF00FF background.
Third image is pose guide: replace each silhouette with its corresponding vehicle from identity sheet
(second image, row order), nose pointed RIGHT exactly, overhead camera, see roof and slightly near side.
Car in center of each equally-sized cell, all cars same size and scale. Left to right:
mint getaway supercar with two cream racing stripes, white black patrol coupe, cream armored SUV,
violet rival coupe with gold stripe. No lettering, no grid, no shadows on background.""",
         sheet, "4:1", [designs, guide], 105)
    image = atlases(Image.open(sheet), 4, 1, 256, PROCESSED / "vehicles.webp")
    normal(image, ASSETS / "normals/vehicles.webp", image.size)


def effects():
    static = RAW / "effect-keys.png"
    edit("""Four centered small game effect icons, in exactly four equal rows and one column.
Pure perfectly flat #FF00FF background, no shadows or text. Top to bottom: cyan-white rocket
exhaust flare, ice blue electrical ball, black-purple iridescent slick, warm gold radio jamming burst.
Bright energetic hand-painted effects, separate each image with ample magenta margins.""", static, "1:4", seed=106)
    repeated = Image.new("RGB", (1024, 1024), "#ff00ff")
    for i, cell in enumerate(cells(Image.open(static).convert("RGB"), 1, 4)):
        for j in range(4):
            repeated.paste(cell.resize((256, 256)), (j*256, i*256))
    sheet = RAW / "effect-frames.png"
    edit("""Animate this exact 4 by 4 atlas. Each row's four cells are one effect, same hue and
identity as reference. Columns: 1 small spark onset, 2 wider bright expansion, 3 fully expanded
burst arc, 4 wisps and discrete particles falling away. Row 1 cyan rocket afterburn,
row 2 electric ice blue EMP arc, row 3 black iridescent oil spray, row 4 warm gold jammer pulse.
Pure flat #FF00FF background and ample magenta padding. No text, no grids, no merging cells.""",
         sheet, "1:1", [repeated], 107)
    atlas = atlases(Image.open(sheet), 4, 4, 128, PROCESSED / "effects.webp")
    normal(atlas, ASSETS / "normals/effects.webp", atlas.size)


def audio():
    sheet = RAW / "painted-spectrograms.png"
    edit("""Make a data image, not an illustration: four discrete non-overlapping same-size square
spectrograms in one 2x2 image, each panel pure black background with only thin bright bands,
no labels, borders, ticks, gradients or grid. In each panel, horizontal axis is 0-0.75 seconds;
vertical axis is log frequency from bottom 80 Hz to top 11 kHz. Upper left nitro:
bright rising parallel bass whoosh bands begin bottom left and sweep up to middle, fade right.
Upper right EMP: quick bright vertical broadband attack at 12% time with downward sweeping
electric harmonics and faded high sparks. Bottom left oil: two low-mid clusters of horizontal
dim noisy violet static with a short loud swipe. Bottom right jammer: three short strong narrow
gold mid-high descending tone pairs followed by a soft tail. Keep each of the 4 panels independent.""",
         sheet, "1:1", seed=108)
    for index, (name, image) in enumerate(zip(NAMES, cells(Image.open(sheet), 2, 2))):
        convert(image, ASSETS / "audio" / (name + ".wav"), .75, index)


if __name__ == "__main__":
    call("generate", {"prompt": STYLE_PROMPT, "resolution": CONFIG["resolution"], "seed": 100,
                      "aspect_ratio": "16:9", "num_images": 1, "output_format": "png"}, STYLE)
    build_plan()
    Image.open(STYLE).convert("RGB").resize((1600, 900), Image.Resampling.LANCZOS).save(
        PROCESSED / "title.webp", quality=90)
    with ThreadPoolExecutor() as pool:
        jobs = [pool.submit(job) for job in (scenery, vehicles, effects, audio)]
        for job in jobs:
            job.result()
