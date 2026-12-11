import argparse
from base64 import b64encode
from concurrent.futures import ThreadPoolExecutor
import json

from PIL import Image, ImageDraw

from chunk_stitcher import SIZE, context, stitch
from nb_fal import ROOT, render
from pose_guides import guide
from postprocess import atlas
from spectrogram_to_audio import convert

ASSETS = ROOT / "assets"
RAW = ASSETS / "raw"
STYLE = ASSETS / "style/style_key.png"
PLAY = ASSETS / "processed"
PLAN = ASSETS / "plan/map_plan.png"
NORMALS = ASSETS / "normals"
AUDIO = ASSETS / "audio"
STYLE_PROMPT = (
    "Original AAA neo-noir game style key for Rainrunner 2049, an isometric 2.5D painted overhead shot "
    "of a rain-soaked futuristic Asian night market beneath an elevated transit line. A small anonymous "
    "detective in a charcoal raincoat stands in the broad wet pedestrian street. Cinematic real materials, "
    "bold pools of icy cyan and warm amber practical lights, bruised indigo shadows, dark roofs with corrugated "
    "metal, translucent cyan holo signs and one orange noodle shop lantern, reflected neon in asphalt puddles, "
    "rain mist, rich detailed slick concrete and moody chiaroscuro, legible silhouettes, diagonal isometric "
    "architecture. No text or borders."
)
SURFACES = {
    "roof": "#17303f", "lane": "#434d55", "market": "#575154", "tram": "#54483e",
    "planter": "#244a48", "kiosk": "#58405a", "bollard": "#1b4864", "platform": "#4a5955",
    "detective": "#89e6ef", "clue": "#ffd161", "hostile": "#d64561", "extract": "#62e1b6"
}
MARKERS = {"detective": [(84, 84)], "clue": [(77, 64), (46, 47), (23, 32)],
           "hostile": [(18, 50), (22, 19), (51, 22), (68, 57), (40, 74), (69, 77)],
           "extract": [(82, 86)]}
CAST = {
    "detective": "tall detective in black split-tail rain trench coat, pale face, sleek dark haircut, cyan collar and giant steel ion pistol",
    "stalker": "lean synthetic in off-white poncho, oxidized black legs and feral red visor, elongated metal gauntlets",
    "gunner": "upright synthetic smuggler in dark red jacket with orange visor, holding an oversized industrial sci-fi gun",
    "warden": "massive squat enforcer android with gunmetal riot armor, mustard shoulder plates and bright violet sensor",
}
GADGETS = {
    "blaster": ("amber-white horizontal plasma muzzle flash", "brief bright broadband attack and a falling bass tail", 0.23),
    "scanner": ("thin cyan sonar ring viewed at a shallow angle", "two rising narrow blue harmonics amid quiet mid-frequency ripples", 0.58),
    "dash": ("violet elliptical motion wake with electric sparks", "purple downward shear with crackling high scattered frequencies", 0.44),
    "patch": ("green concentric healing glow over a small cross", "two rising soft emerald harmonic steps with fast decay", 0.52),
}


def project(x, y):
    return (round(768 + 7.1 * (x - y)), round(237 + 3.5 * (x + y)))


def plan():
    image = Image.new("RGB", SIZE, SURFACES["roof"])
    draw = ImageDraw.Draw(image)

    def area(name, x1, y1, x2, y2):
        draw.polygon([project(x, y) for x, y in ((x1, y1), (x2, y1), (x2, y2), (x1, y2))],
                     fill=SURFACES[name])

    area("lane", 0, 0, 100, 100)
    area("market", 9, 22, 45, 96)
    area("tram", 1, 7, 98, 18)
    area("platform", 71, 57, 98, 98)
    for name, box in [
        ("planter", (11, 74, 21, 89)), ("planter", (55, 79, 62, 89)),
        ("kiosk", (61, 20, 77, 30)), ("kiosk", (25, 52, 35, 60)),
        ("bollard", (84, 36, 90, 43)), ("bollard", (46, 62, 51, 68)),
    ]:
        area(name, *box)
    for name, coordinates in MARKERS.items():
        for x, y in coordinates:
            px, py = project(x, y)
            draw.ellipse((px - 4, py - 4, px + 4, py + 4), fill=SURFACES[name])
    image.save(PLAN)
    solid = [bytes.fromhex(SURFACES[name][1:]) for name in ("roof", "kiosk", "bollard", "planter")]
    walls = image.load()
    grid = ["".join("1" if bytes(walls[project(x, y)]) in solid else "0" for x in range(101)) for y in range(101)]
    for file, data in [
        (PLAN.with_name("surface_legend.json"), SURFACES),
        (PLAY / "sector.js", {"walls": grid, "markers": MARKERS}),
    ]:
        value = json.dumps(data, indent=2)
        file.write_text(("window.SECTOR = " + value + ";" if file.suffix == ".js" else value) + "\n")


def normal(sheet, label, prompt):
    return render("normals", RAW / (label + "_normal.png"), prompt, [sheet])


def world():
    prompt = (
        "Paint the second reference, the semantic map tile, into the exact overhead isometric rainy "
        "neo-noir elaborated material style of the FIRST reference. The SEMANTIC IMAGE is the exact composition "
        "to reproduce edge to edge (do not recenter, crop or add framing). Dark navy southeast-facing exterior "
        "roof/street edge; neutral gray giant empty central open walkable wet asphalt and concrete; warm gray "
        "mid-tone patches are flat inset market pavement and tram tracks. Purple and teal rectangles inside "
        "the pavement diamond are small tightly bounded low obstacles only. Preserve all masses, diagonals and "
        "negative space exactly. Render textures, puddles, cables, painted marks and grounded practical "
        "lighting; dark futuristic market booths, cyan light bars and amber lanterns ONLY around the edges. "
        "Ground view from about 48 degrees above; no foreground obstructions, people, labels or text. "
    )
    left = render("edit", RAW / "market-west.png", prompt, [STYLE, context(PLAN, RAW / "plan-west.png")], "4:5")
    right = render("edit", RAW / "market-east.png", prompt + "Keep the already painted left border strip as-is, extend it seamlessly.",
                   [STYLE, context(PLAN, RAW / "plan-east.png", left)], "4:5")
    color = stitch(left, right)
    color.save(RAW / "market.png")
    color.save(PLAY / "market.webp", quality=91)
    for side, file in (("west", left), ("east", right)):
        normal(file, "market-" + side, "Camera-space normals for a wet ground plane and market roofs, ignore color and reflections.")
    stitch(RAW / "market-west_normal.png", RAW / "market-east_normal.png").save(NORMALS / "market.webp", lossless=True)


def character(item):
    name, description = item
    design = render("edit", RAW / f"{name}-design.png",
                    f"Four-view production turnaround front, three-quarter, profile, and back, {description}. "
                    "Same cinematic painted realism as style reference. Full body, bright solid #FF00FF background, no text.",
                    [STYLE])
    poses = guide(RAW / f"{name}-poses.png")
    sheet = render("edit", RAW / f"{name}.png",
                   f"Exactly four columns x four rows, no borders or letters; paint the exact costume and materials from reference two ({description}) "
                   "over each mannequin in reference three, keeping consistent scale and feet contacts. Front three-quarter facing left, "
                   "front three-quarter right, back three-quarter left, back three-quarter right, one per row. Columns are idle, "
                   "walk contact left, walk contact right, leaning action. Each cell must contain an entire isolated figure, "
                   "from boots to head, on an EXACT pure magenta #FF00FF background, no shadows, 48-degree overhead game camera.",
                   [STYLE, design, poses], "3:4")
    norm = normal(sheet, name, "Camera-space normals for each character; ignore the flat magenta background.")
    flags, directions = atlas(sheet, norm, 4, 4, 128)
    flags.save(PLAY / f"{name}.webp", quality=94)
    directions.save(NORMALS / f"{name}.webp", lossless=True)


def gadget(item):
    name, (subject, audio, duration) = item
    base = render("edit", RAW / f"{name}-static.png",
                  f"Single centered special-effect sprite: {subject}, high quality painted sci-fi game art, on perfectly flat #FF00FF.",
                  [STYLE], "1:1")
    tile = Image.open(base).convert("RGB")
    tile.thumbnail((400, 400), Image.Resampling.LANCZOS)
    grid = Image.new("RGB", (1024, 1024), "#ff00ff")
    for row in range(2):
        for col in range(2):
            grid.paste(tile, (col * 512 + (512 - tile.width) // 2, row * 384 + (384 - min(tile.height, 384)) // 2))
    ImageDraw.Draw(grid).rectangle((0, 768, 1023, 1023), fill="#000000")
    grid.save(RAW / f"{name}-guide.png")
    sheet = render("edit", RAW / f"{name}.png",
                   f"Produce a square dual animation and audio sheet for {subject}. Keep exact template positions and flat "
                   "#FF00FF background throughout the top 75%. Four equal cells (two rows and two columns). "
                   "1 top-left: ignite at compact scale. 2 top-right: full luminous expansion. "
                   "3 bottom-left: stretch and fragment. 4 bottom-right: faint trail dissolving. "
                   f"Bottom 25% MUST be a pure black spectrogram field with no text, axes or outlines. The sound is {audio}. "
                   f"Time runs left to right over {duration} seconds. Frequencies are log spaced: 80Hz bottom to 14kHz top.",
                   [STYLE, base, RAW / f"{name}-guide.png"], "1:1")
    norm = normal(sheet, name, "Camera-space surface normals for luminous effects; ignore the bottom black panel.")
    flags, normals = atlas(sheet, norm, 2, 2, 128, .75)
    flags.save(PLAY / f"{name}.webp", lossless=True)
    normals.save(NORMALS / f"{name}.webp", lossless=True)
    image = Image.open(sheet)
    spectrum = image.crop((0, image.height * 3 // 4, image.width, image.height))
    spectrum.resize((512, 128), Image.Resampling.LANCZOS).save(AUDIO / f"{name}-spectrum.png")
    convert(spectrum, AUDIO / f"{name}.wav", duration, 2049)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("phase", choices=["style", "world", "characters", "effects", "all"])
    parser.add_argument("--style-request")
    args = parser.parse_args()
    for folder in (RAW, PLAY, PLAN.parent, NORMALS, AUDIO):
        folder.mkdir(parents=True, exist_ok=True)
    if args.phase in ("style", "all"):
        render("generate", STYLE, STYLE_PROMPT, request_id=args.style_request)
    if args.phase in ("world", "all"):
        plan()
        world()
    if args.phase in ("characters", "all"):
        with ThreadPoolExecutor(max_workers=4) as jobs:
            list(jobs.map(character, CAST.items()))
    if args.phase in ("effects", "all"):
        with ThreadPoolExecutor(max_workers=4) as jobs:
            list(jobs.map(gadget, GADGETS.items()))
        bank = {key: b64encode((AUDIO / f"{key}.wav").read_bytes()).decode("ascii") for key in GADGETS}
        (AUDIO / "bank.js").write_text("window.RAIN_AUDIO = " + json.dumps(bank) + ";\n")
    (PLAY / "atlases.js").write_text("window.ATLASES = {character: [4, 4], gadget: [2, 2]};\n")
    textures = [folder / f"{name}.webp" for folder in (PLAY, NORMALS)
                for name in ("market", *CAST, *GADGETS)]
    if all(file.exists() for file in textures):
        offline = {file.relative_to(ASSETS).as_posix(): "data:image/webp;base64," + b64encode(file.read_bytes()).decode("ascii")
                   for file in textures}
        (PLAY / "offline-textures.js").write_text("window.OFFLINE_TEXTURES = " + json.dumps(offline) + ";\n")


if __name__ == "__main__":
    main()
