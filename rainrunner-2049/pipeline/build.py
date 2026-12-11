import argparse
from base64 import b64encode
from concurrent.futures import ThreadPoolExecutor
import json

from PIL import Image, ImageDraw

from chunk_stitcher import SIZE
from nb_fal import ROOT, render
from pose_guides import MOTION, motion_guide
from postprocess import atlas, keyed, pixel_art
from spectrogram_to_audio import convert

ASSETS = ROOT / "assets"
RAW = ASSETS / "raw"
STYLE = ASSETS / "style/style_key.png"
PLAY = ASSETS / "processed"
PLAN = ASSETS / "plan/map_plan.png"
NORMALS = ASSETS / "normals"
AUDIO = ASSETS / "audio"
STYLE_PROMPT = (
    "A real screenshot of an exceptionally beautiful hand-pixeled isometric arcade RPG environment: Rainrunner 2049. "
    "Each square pixel cluster has a deliberate hard aliased silhouette; pixel-level readability and contrasting chunky "
    "color ramps like a high-end vintage arcade cabinet, NOT a smooth illustration. Low 2.5D overhead game view showing "
    "broad rain drenched stone street and densely clustered futuristic Asian night market stalls framing the edge, cyan "
    "and amber, asymmetric palette. Strong value hierarchy: slate blue-silver pavement (middle values), bright rich amber "
    "orange noodle stalls (not brown), saturated deep petrol and turquoise reflections, ice cyan holographic signs, purple "
    "shadows as accents. Bright pools are small and concentrated; visibly wet pavement, irregular flat puddles, grates, "
    "rusted rails, wires, neon tubes; no characters, type, HUD, blur, bloom, photography or 3D render. Very dense industrial "
    "layers at the perimeter, rainy night, many intense cyan or yellow lights but mostly midtone paving. Dark shadow border "
    "with crossing maintenance walkway."
)
SURFACES = {
    "roof": "#17303f", "lane": "#434d55", "market": "#575154", "tram": "#54483e",
    "planter": "#244a48", "kiosk": "#58405a", "bollard": "#1b4864", "platform": "#4a5955",
    "detective": "#89e6ef", "clue": "#ffd161", "hostile": "#d64561", "extract": "#62e1b6"
}
MARKERS = {"detective": [(84, 84)], "clue": [(77, 64), (46, 47), (23, 32)],
           "hostile": [(18, 50), (22, 19), (51, 22), (68, 57), (40, 74), (69, 77)],
           "extract": [(82, 86)]}
FIELD_MARKERS = {
    **MARKERS,
    "clue": [(77, 64), (46, 47), (29, 52)],
    "hostile": [(18, 50), (53, 31), (51, 22), (68, 57), (40, 74), (69, 77)],
}
ARCADE_FOOTPRINT = ((600, 447), (900, 435), (936, 454), (847, 510), (737, 529), (606, 491))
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
EXTRA_EFFECTS = {
    "bolt": "a short narrow glowing horizontal plasma projectile, amber core and white-hot tip",
    "impact": "a hot white and amber collision of tiny angular metal shards and electrical sparks",
    "splash": "a tiny low cyan rain splash and fading puddle ring at ground level",
    "death": "a violent flash of violet electrical discharge and disintegrating replicant fragments",
}
INTERFACE = {
    "title": ("01a2643a-2de2-76f1-bb2a-731853459d26", (800, 450), 96),
    "logo": ("01a2643a-5d6a-7a50-a97c-2ac5a8f2d951", (440, 150), 64),
    "portrait": ("01a2643a-2dd5-7b91-80f4-481099cba0d9", (96, 96), 40),
    "frame": ("01a2643a-2ddf-7cc0-bcc4-569631d627db", (64, 64), 24),
}
RESULT_PLATES = {
    "victory": "ice-cyan neon tubes and a small ice-cyan holographic emblem",
    "defeat": "signal-red neon tubes and a small signal-red holographic emblem",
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
    footprints = Image.new("1", SIZE)
    ImageDraw.Draw(footprints).polygon(ARCADE_FOOTPRINT, fill=1)
    blocked = footprints.load()
    grid = ["".join("1" if blocked[point] or bytes(walls[point]) in solid else "0"
                    for point in (project(x, y) for x in range(101))) for y in range(101)]
    for file, data in [
        (PLAN.with_name("surface_legend.json"), SURFACES),
        (PLAY / "sector.js", {"walls": grid, "markers": FIELD_MARKERS}),
    ]:
        value = json.dumps(data, indent=2)
        file.write_text(("window.SECTOR = " + value + ";" if file.suffix == ".js" else value) + "\n")


def normal(sheet, label, prompt):
    return render("normals", RAW / (label + "_normal.png"), prompt, [sheet])


def world():
    prompt = (
        "Create the final playfield of a premium hand-pixeled top-down isometric cyberpunk game. Preserve the exact "
        "projection, crop, walkable paths, platform edges and footprint of each obstacle from reference ONE, a semantic "
        "layout. Reference TWO is the arcade pixel style only. In the top-left quarter, an enormous turquoise koi "
        "hologram swims above roof-mounted emitters, throwing a powerful turquoise pool and recognizable reflection "
        "across the street. Around center, an opulent vermilion/amber noodle bar arcade with luminous signs, hanging "
        "lanterns and brightly reflected gold columns; keep the center crossing itself open. Lower-right quadrant: an "
        "inlaid jade and magenta illuminated spinner landing circle on flat walkable pavement, spinner moored beside it. "
        "Top-right: towering stepped neo-noir ziggurat with lavender lights, hot pink window reflection in water. "
        "All four edges and all corners completely covered in dark detailed building facades, layered overhangs, "
        "signs, piping, railings, wet roofs and stacked city architecture, NEVER plain or black void. Ground is high "
        "contrast saturated amber, fuchsia and ice-cyan broad light pools with very readable bright jewel-tone puddle "
        "reflections and dark rims. Varied values, not a uniformly blue or dark image. Hard aliased pixel clusters, "
        "no characters, UI, sky or readable words. Full-bleed playfield, no border. Match the semantic plan in 3:2."
    )
    color = render("edit", RAW / "sector-landmarks.png", prompt, [PLAN, STYLE], "3:2")
    pixel_art(Image.open(color), (768, 512), 144).resize(SIZE, Image.Resampling.NEAREST).save(
        PLAY / "market.webp", lossless=True)
    normals = normal(color, "sector-landmarks", "Camera-space normals for wet ground and architecture. Ignore light, rain and reflections.")
    Image.open(normals).convert("RGB").resize(SIZE, Image.Resampling.BILINEAR).save(NORMALS / "market.webp", lossless=True)


def result_plate(item):
    name, lighting = item
    raw = render("edit", RAW / f"ui-{name}.png",
                 "Paint one front-facing wide industrial status monitor for the rain-soaked cyberpunk noir game "
                 "in the reference. Crisp hand-pixeled clusters, not a 3D render. A thin dark brushed gunmetal "
                 "frame with cold wet chrome edges, recessed screws and rain beads along the metal. Follow "
                 f"the inside rim with narrow {lighting} centered in the top rail: an original, abstract stepped "
                 "pyramid corporate mark reminiscent of the Tyrell aesthetic, small enough to stay in the rail. "
                 "Machined rectangular silhouette, symmetrical, broad 3:2 shape. The central 80 percent is "
                 "uniform dark blue-black smoked glass, completely blank for game text to be added later. "
                 "No text, numbers, fantasy ornament, wings, gold, crystals or external glow. Pure #FF00FF "
                 "outside the monitor, tightly cropped with slim magenta margins. Use the reference for game "
                 "style only, no scenery.",
                 [STYLE], "3:2")
    art = pixel_art(Image.open(raw), (480, 320), 96).convert("RGBA")
    alpha = Image.new("L", art.size)
    alpha.putdata([0 if r > 145 and b > 145 and g < min(r, b) * .48 else 255 for r, g, b, _ in art.getdata()])
    art.putalpha(alpha)
    art.crop(alpha.getbbox()).save(PLAY / f"{name}.webp", lossless=True)


def menu_selector():
    raw = render("edit", RAW / "ui-selector.png",
                 "One small, crisp arcade pixel-art menu cursor: a narrow gilded feather curling into "
                 "a right-facing spear point with a teal enamel inlay, weathered bronze pixels and two "
                 "small warm highlights. Like a tiny hand-painted ornamental weapon tip, not a button, "
                 "no backing, border, letters, text, gradient or light bloom. Exactly one small object "
                 "in a flat pure #FF00FF field. Match the reference's restrained game art.",
                 [STYLE], "3:2")
    art = keyed(Image.open(raw))
    alpha = art.getchannel("A").point(lambda value: 255 if value > 128 else 0)
    art.putalpha(alpha)
    art = art.crop(alpha.getbbox())
    art.thumbnail((36, 24), Image.Resampling.BOX)
    art.save(PLAY / "selector.webp", lossless=True)


def character_design(item):
    name, description = item
    design = render("edit", RAW / f"{name}-design.png",
                    f"Four-view production turnaround front, three-quarter, profile, and back, {description}. "
                    "Arcade pixel-art figure with a bold readable silhouette, controlled color ramps, clean pixel "
                    "clusters, and sharper, brighter rim lighting than the style reference environment. Full body, "
                    "bright solid #FF00FF background, no text.",
                    [STYLE])
    return name, design


def character_motion(item):
    name, design, group, moves = item
    label = f"{name}-cycle-{group}"
    poses = motion_guide(RAW / f"{label}-poses.png", group, name)
    sheet = render("edit", RAW / f"{label}.png",
                   "Paint a seamless animation as a sprite atlas with EXACTLY FOUR columns and FOUR rows. "
                   "The FIRST image is the pose atlas and fixes every cell, crop, direction, size and foot placement. "
                   "Trace it precisely in order. The SECOND image fixes the costume and colors; use exactly that "
                   f"one character ({CAST[name]}) in each cell. Front-left, front-right, back-left, back-right rows. "
                   f"Columns in order: {', '.join(moves)}. Each cell contains one complete separate body on pure "
                   "#FF00FF. Crisp hard cluster arcade pixel art, overhead 48-degree camera. Preserve scale, lighting "
                   "and character features across cells. No text, borders, shadows, effects, multiple views per cell "
                   "or trimming. In movement sequences the coat, shoulder and weapon follow the stride.",
                   [poses, design, STYLE], "3:4")
    norm = normal(sheet, label, "Camera-space normals for each character; ignore the flat magenta background.")
    return name, group, atlas(sheet, norm, 4, 4, 64, pixel_colors=40, scale=.137)


def characters():
    with ThreadPoolExecutor(max_workers=12) as jobs:
        designs = list(jobs.map(character_design, CAST.items()))
        tiles = {(name, group): atlases for name, group, atlases in jobs.map(
            character_motion, [(name, design, group, poses) for name, design in designs for group, poses in MOTION])}
    for name in CAST:
        for layer, path in enumerate((PLAY, NORMALS)):
            sheet = Image.new("RGBA", (256 * len(MOTION), 256))
            for i, (group, _) in enumerate(MOTION):
                sheet.paste(tiles[name, group][layer], (256 * i, 0))
            sheet.save(path / f"{name}.webp", lossless=True)


def gadget(item):
    name, (subject, audio, duration) = item
    base = render("edit", RAW / f"{name}-static.png",
                  f"Single centered special-effect sprite: {subject}, crisp high-contrast arcade pixel art on perfectly flat #FF00FF.",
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
    flags, normals = atlas(sheet, norm, 2, 2, 64, .75, pixel_colors=32)
    flags.save(PLAY / f"{name}.webp", lossless=True)
    normals.save(NORMALS / f"{name}.webp", lossless=True)
    image = Image.open(sheet)
    spectrum = image.crop((0, image.height * 3 // 4, image.width, image.height))
    spectrum.resize((512, 128), Image.Resampling.LANCZOS).save(AUDIO / f"{name}-spectrum.png")
    convert(spectrum, AUDIO / f"{name}.wav", duration, 2049)


def effect(item):
    name, subject = item
    sheet = render("edit", RAW / f"{name}.png",
                   f"Draw a perfectly aligned 2 by 2 arcade pixel art animation sheet for {subject}. "
                   "Four isolated frames, each centered in its own equal cell with generous empty padding. "
                   "In reading order: first instant, full shape, fragmentation, final fading specks. "
                   "Use hard pixel clusters with pure #FF00FF background. No lines, labels, gradients or rules.",
                   [STYLE], "1:1")
    norm = normal(sheet, name, "Camera-space normals for luminous effects; ignore the flat magenta background.")
    flags, normals = atlas(sheet, norm, 2, 2, 64, pixel_colors=32)
    flags.save(PLAY / f"{name}.webp", lossless=True)
    normals.save(NORMALS / f"{name}.webp", lossless=True)


def interface():
    for name, (request, size, colors) in INTERFACE.items():
        raw = RAW / f"ui-{name}.png"
        if not raw.exists():
            render("edit", raw, request_id=request)
        art = Image.open(raw).convert("RGB")
        if name in ("logo", "frame"):
            mask = art.point(lambda value: 255 if value > 32 else 0).convert("L")
            art = art.crop(mask.getbbox())
        art = pixel_art(art, size, colors)
        if name in ("logo", "frame"):
            art.putalpha(art.convert("L").point(lambda value: 0 if value < 15 else 255))
        art.save(PLAY / f"{name}.webp", lossless=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("phase", choices=["style", "world", "characters", "effects", "interface", "package", "all"])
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
        characters()
    if args.phase in ("effects", "all"):
        with ThreadPoolExecutor(max_workers=4) as jobs:
            list(jobs.map(gadget, GADGETS.items()))
            list(jobs.map(effect, EXTRA_EFFECTS.items()))
        bank = {key: b64encode((AUDIO / f"{key}.wav").read_bytes()).decode("ascii") for key in GADGETS}
        (AUDIO / "bank.js").write_text("window.RAIN_AUDIO = " + json.dumps(bank) + ";\n")
    if args.phase in ("interface", "all"):
        interface()
        with ThreadPoolExecutor(max_workers=2) as jobs:
            list(jobs.map(result_plate, RESULT_PLATES.items()))
        menu_selector()
    (PLAY / "atlases.js").write_text(f"window.ATLASES = {{character: [{len(MOTION) * 4}, 4], gadget: [2, 2]}};\n")
    textures = [folder / f"{name}.webp" for folder in (PLAY, NORMALS)
                for name in ("market", *CAST, *GADGETS, *EXTRA_EFFECTS)]
    textures.extend(PLAY / f"{name}.webp" for name in (*INTERFACE, *RESULT_PLATES, "selector"))
    if all(file.exists() for file in textures):
        offline = {file.relative_to(ASSETS).as_posix(): "data:image/webp;base64," + b64encode(file.read_bytes()).decode("ascii")
                   for file in textures}
        (PLAY / "offline-textures.js").write_text("window.OFFLINE_TEXTURES = " + json.dumps(offline) + ";\n")


if __name__ == "__main__":
    main()
