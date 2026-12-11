import json
from concurrent.futures import ThreadPoolExecutor

from PIL import Image

from fal_client import CONFIG, ROOT, STYLE, paint
from pose_guides import poses
from postprocess import atlas, resize
from spectrogram_to_audio import synthesize

A = ROOT / "assets"
RAW, OUT, NORMALS, AUDIO = (A / name for name in ("raw", "processed", "normals", "audio"))
TILES = 90
GRID = [
    "################",
    "#....#....~....#",
    "#.f..#..b.~.f..#",
    "#....#....~....#",
    "#....#....~....#",
    "#p..sG..o.~a..k#",
    "#....#....~....#",
    "#.f..#..w.~.f..#",
    "#....#....~....#",
    "################",
]
LEGEND = {
    "#": ["wall", "#344958"], ".": ["floor", "#a79a75"], "~": ["chasm", "#162253"],
    "f": ["torch", "#df8028"], "b": ["bow switch", "#ed575d"], "s": ["sentry", "#777da6"],
    "p": ["hero", "#da5b36"], "G": ["gate", "#4d5d4f"], "o": ["ocarina shrine", "#87dfcc"],
    "a": ["hook anchor", "#479fc7"], "k": ["guardian", "#94606f"], "w": ["wisp", "#a993e7"],
}
DESIGNS = {
    "hero": "small adult dark-haired red-caped explorer, spruce green clothing, round brass shield, silver sword",
    "sentry": "weathered squat lichen-crusted limestone knight with brass axe and orange ember visor",
    "wisp": "small hovering violet flame spirit with carved ivory mask and trailing lavender ribbons",
    "guardian": "large limestone golem with chunky asymmetrical gauntlets, worn brass and a bright turquoise circular chest core",
}
ITEMS = {
    "sword": ("a curved golden blade arc", "a thin downsliding 2kHz ribbon and one early wideband slash"),
    "bow": ("a warm gold arrow spark", "a short broadband snap then two descending thin harmonics"),
    "hook": ("a blue hooked chain spark", "three sharp vertical ticks then a falling midrange streak"),
    "ocarina": ("a turquoise musical rune burst", "a steady narrow 800Hz ribbon with two soft harmonics"),
}


def normals(name, albedo):
    return paint("normals", RAW / f"{name}_normal.png", refs=(albedo,))


def world():
    plan = A / "plan/map_plan.png"
    colors = Image.new("RGB", (len(GRID[0]), len(GRID)))
    colors.putdata([tuple(bytes.fromhex(LEGEND[t][1][1:])) for row in GRID for t in row])
    colors.resize((len(GRID[0])*TILES, len(GRID)*TILES), Image.Resampling.NEAREST).save(plan)
    (A / "plan/surface_legend.json").write_text(json.dumps(LEGEND, indent=2) + "\n")
    lookup = {tuple(bytes.fromhex(item[1][1:])): key for key, item in LEGEND.items()}
    png = Image.open(plan).convert("RGB")
    rows = ["".join(lookup[png.getpixel((x*TILES+TILES//2, y*TILES+TILES//2))]
                    for x in range(png.width//TILES)) for y in range(png.height//TILES)]
    (ROOT / "game/map.js").write_text("export const TILE = " + str(TILES) +
                                     ";\nexport const GRID = " + json.dumps(rows, indent=2) + ";\n")
    source = paint("edit", RAW / "temple.png", """Image 2 is the exact level blueprint; image 1 is the style reference only.
    Paint the blueprint edge-to-edge as a richly textured, playable fantasy video game top-down 3/4 tilemap. Preserve
    every pixel boundary of the blueprint's architecture. Three adjacent square rooms from left to right: open mossy
    courtyard, slate-and-brass shrine room, limestone guardian sanctum. Outer border and narrow blue-gray vertical wall
    at 31% width are walls: painted raised limestone with moss, ivy and aged stone reliefs. Leave the opening in that
    wall at 55% of height as walkable stone. Deep narrow vertical blue chasm at 62.5–68.75% width separates the central
    shrine from the sanctum, falling into mist. All flat tan and small brightly colored marker tiles are open WALKABLE
    floor, not objects. Cyan and gold linework in stone floors but no tall objects, no characters, no UI, no text.
    High angle, keep the view orthographic and the center and bottom edges visible; do not add stairs or perspective.""",
                   (plan,), "16:9")
    resize(source, OUT / "temple.png", (1440, 900))
    resize(normals("temple", source), NORMALS / "temple_normal.png", (1440, 900))


def character(entry):
    name, description = entry
    sheet = paint("edit", RAW / f"{name}_design.png",
                  f"Exact 2x2 turnaround design sheet: {description}. Front, three-quarter, side, back. "
                  "Painterly 2D fantasy game sprite matching reference camera. Separate centered full-body views, "
                  "large clean solid pure #FF00FF background, no shadows, no text, no grid lines.", ratio="1:1")
    name_strip = name + "_motion"
    guide = RAW / "pose_guide.png"
    strip = paint("edit", RAW / f"{name_strip}.png",
                  f"Paint a 4 column by 4 row even cell sprite atlas of the {description} in image 2, using image 3 as exact centered "
                  "position and walk stride reference, identity never changes. Rows respectively west, north, east, south; "
                  "columns respectively idle, left stride, passing and right stride. Use same scale and feet registration. "
                  "High top-down 3/4 view. Each cell contains one isolated small silhouette centered within 70% of that cell. "
                  "All background pure flat #FF00FF, no ground, no shadow, absolutely no text or cell borders.",
                  (sheet, guide), "1:1")
    atlas(strip, normals(name_strip, strip), OUT / f"{name}.png", NORMALS / f"{name}_normal.png", 4, 4)


def combat():
    name = "hero_combat"
    guide = RAW / "combat_guide.png"
    poses(guide, combat=True)
    strip = paint("edit", RAW / f"{name}.png",
                  "Paint a precise 4 columns by 4 rows sprite atlas of the explorer from image 2 using pose guide image 3. "
                  "Rows face west, north viewed from behind, east, south viewed from front. In each row show: "
                  "1: raise sword back for a cut; 2: sword fully extended in attack; 3: finishing pose after cut; "
                  "4: defensive stance holding brass shield forward toward the row's direction. Keep full body and weapon "
                  "centered in each equal cell, feet centered horizontally at 75% cell height. Painterly three-quarter "
                  "sprite, same scale, bright red cape. Pure flat #FF00FF background, no effects, labels, shadows or borders.",
                  (RAW / "hero_design.png", guide), "1:1")
    atlas(strip, normals(name, strip), OUT / f"{name}.png", NORMALS / f"{name}_normal.png", 4, 4)


def item(entry):
    name, (description, sound) = entry
    static = paint("edit", RAW / f"{name}_static.png", f"One isolated centered visual effect: {description}. "
                   "Silhouette sized to 65% of square, entirely pure chroma #FF00FF background, no dark mat, text or shadow.",
                   ratio="1:1")
    template = RAW / f"{name}_template.png"
    canvas = Image.new("RGB", (1024, 1024), "black")
    tile = Image.open(static).convert("RGB").resize((256, 256))
    for y in range(3):
        for x in range(4):
            canvas.paste(tile, (x*256, y*256))
    canvas.save(template)
    art = paint("edit", RAW / f"{name}_effect.png",
                f"Follow image 2 exact grid. Top 75%: 4 columns by 3 rows, 12 animation frames of {description}, pure #FF00FF "
                "background in all top cells. 1 tiny ignition; 2 flicker; 3 thin streak; 4 bright onset; 5 expansion; "
                "6 full flash; 7 larger fragments; 8 glowing sparks; 9 dim tail; 10 faint sparks; 11 last particle; 12 nearly gone. "
                "Bottom 25%: an abstract bright white grayscale spectrogram on pitch black occupying entire strip; "
                "no grid or labels. Left-to-right 0–0.5 sec, bottom-to-top log 80 Hz to 14 kHz. Sound shapes: " + sound,
                (template,), "1:1")
    paired = normals(name + "_effect", art)
    for src, suffix in ((art, "color"), (paired, "light")):
        image = Image.open(src)
        image.crop((0, 0, image.width, image.height*3//4)).save(RAW / f"{name}_{suffix}.png")
    atlas(RAW / f"{name}_color.png", RAW / f"{name}_light.png",
          OUT / f"{name}.png", NORMALS / f"{name}_normal.png", 4, 3)
    image = Image.open(art)
    spectrum = image.crop((0, image.height*3//4, image.width, image.height))
    spectrum.resize((512, 128)).save(AUDIO / f"{name}_spectrum.png")
    synthesize(spectrum, AUDIO / f"{name}.wav", *CONFIG["frequency"], list(ITEMS).index(name))


if __name__ == "__main__":
    if not STYLE.is_file():
        raise SystemExit("Generate and review the style key first: python pipeline/fal_client.py")
    Image.open(STYLE).convert("RGB").resize((1920, 1080), Image.Resampling.LANCZOS).save(
        OUT / "title.webp", quality=92, method=6)
    world()
    poses(RAW / "pose_guide.png")
    with ThreadPoolExecutor(max_workers=4) as pool:
        list(pool.map(character, DESIGNS.items()))
        combat()
        list(pool.map(item, ITEMS.items()))
