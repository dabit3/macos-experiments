import argparse
from concurrent.futures import ThreadPoolExecutor

from PIL import Image, ImageDraw

from build import ENTITIES, normal
from chunk_stitcher import HEIGHT, TILE, save_plan, stitch
from fal_client import ASSETS, render, style
from postprocess import grid, key

RAW = ASSETS / "raw"
ART = ASSETS / "processed"
NORM = ASSETS / "normals"


def ui(reference):
    requests = {
        "splash": ("16:9", """Cinematic painted key art for a premium dark science-fiction action game.
A scarred bronze-and-ochre salvage exosuit stands in three-quarter back view at the left lower third, teal helmet slit and amber back reactor glowing.
He stands in dark orange dust against the massive diagonal curve of an orbital ring and a pale crescent planet over a vast starless blue-black void.
At far right a brilliantly illuminated small white-ivory and antique-gold operating theater on the inner ring, sterile vents pulsing teal.
Keep the CENTER UPPER HALF darker and unoccupied so a logo can look strong there.
Nighttime cyan and burnished orange rim lighting, embers, dusty volumetrics, strong deliberate composition, large silhouettes.
Painterly intricate illustrated key art as for a top-down commercial ARPG, legible value shapes, tightly controlled ink navy, cyan, brass palette. No words, letters, logos, characters except the solitary exosuit, borders, or interface."""),
        "wordmark": ("3:2", """One isolated video game logo on uniform pure #FF00FF magenta. Exact text: 'ORBITAL RING' on the large first line,
then 'ELYSIUM BREAK' on the smaller second line. No other letters. Custom angular monumental letterforms, engraved worn pale gunmetal with crisp brass splines
and selective teal enamel inlay. A slim circular orbital orbit motif and small amber star integrated organically through the large wordmark.
Perfect centered legible production game logotype, tight wide composition. No embellishments beyond the emblem and lettering. No ambient haze, shadows, gradient, outline box or environment; only the logo and perfectly solid magenta behind it. Reference only for material palette."""),
        "portrait": ("1:1", """Isolated close portrait of the bronze salvage exosuit, from shoulders to helmet, aging ochre and burnt brass plates, dark glass face visor glimmering turquoise, confident left three-quarter view.
Paint it as a game HUD portrait set inside a precise front-facing circular mechanical medallion made of worn copper and blued steel, concentric rings, anchor lugs, delicate cyan status insets. Centered and fills 88 percent of square. Outside circle is uniform pure #FF00FF magenta. No words, no letters, no shadows outside asset. Use style reference."""),
        "interface": ("1:1", """A meticulous production texture atlas for a commercial dark sci-fi action game interface, arranged as a STRICT EVEN 2 BY 2 GRID.
Top left cell: one empty perfectly rectangular 9-slice frame, broad dark translucent-looking blue-steel central panel, thin burnished gold borders, asymmetrical fine steel and corner ornament, centered and fully straight. Frame nearly fills cell, all four corners visible.
Top right cell: second rectangular 9-slice frame like the first but heavier engraved antique gold ornament, teal indicator gem in the middle of top and bottom edges.
Bottom left cell: an isolated squat copper and black circular mechanical bezel with dark near-black flat interior, fine brass tick marks, and teal luminous ticks.
Bottom right cell: an isolated ornamental gold mission emblem, two symmetrical futuristic lunar laurel blades around a teal medical star, front-facing.
Each of the four assets stays wholly within its own quadrant, centered, evenly spaced, no overlap. Unused background pure uniform #FF00FF magenta. No text, no glyphs, no branding, no arrows."""),
        "command-icons": ("1:1", """A precision 2 BY 2 GRID of exactly four square ability icon paintings for a dark sci-fi top-down action game.
Top left: massive bronze exosuit gauntlet slamming right, hot gold sparks and amber afterimage.
Top right: diagonal elongated cyan plasma rail bolt with white-hot center, striking past oxidized gunmetal.
Bottom left: faceted mint protective dome with turquoise halo over the dark earth.
Bottom right: violet security drone helmet breaking into a digital hex grid, purple arcs.
Square composition within each quadrant, rich hand-painted textures and crisp small-size legibility. Icon color field to edge of each quadrant. No dividers,
no letters, no frames, no backgrounds beyond dark smoky color in each icon. Match the reference's tarnished industrial exosuit materials."""),
    }

    def create(item):
        name, (aspect, prompt) = item
        source = render("edit", RAW / f"edition_{name}.png", prompt, (reference,), aspect)
        with Image.open(source) as image:
            if name == "splash":
                image.thumbnail((1920, 1080), Image.Resampling.LANCZOS)
                image.save(ART / "edition-splash.webp", quality=90)
            elif name == "interface":
                for label, cell in zip(("steel", "brass", "bezel", "insignia"), grid(image, 2, 2)):
                    rgba = key(cell)
                    rgba = rgba.crop(rgba.getbbox())
                    rgba.thumbnail((360, 360), Image.Resampling.LANCZOS)
                    rgba.save(ART / f"edition-{label}.webp", quality=93)
            else:
                rgba = key(image) if name != "command-icons" else image.convert("RGB")
                if name != "command-icons":
                    rgba = rgba.crop(rgba.getbbox())
                rgba.thumbnail((1100, 740) if name == "wordmark" else (512, 512), Image.Resampling.LANCZOS)
                rgba.save(ART / f"edition-{name}.webp", quality=94)

    with ThreadPoolExecutor(max_workers=5) as pool:
        list(pool.map(create, requests.items()))


def world(reference):
    plan = save_plan()
    paths = []
    for idx, x in enumerate((0, 14)):
        layout = plan.crop((x, 0, x + 18, HEIGHT)).resize((18 * TILE, HEIGHT * TILE), Image.Resampling.NEAREST)
        if paths:
            with Image.open(paths[-1]) as prev:
                layout.paste(prev.resize(layout.size).crop((14 * TILE, 0, 18 * TILE, HEIGHT * TILE)))
        guide = RAW / f"edition_map_{idx}_guide.png"
        layout.save(guide)
        setting = (
            "A dense industrial scrap trench at dusk, corroded orange overhead gantries and piled engines in DARK zones, hanging chains, ribbed housings and petrol spills. Thin hot orange hazard lines; turquoise neon from apparatus. The center lanes stay open, dark basalt and rust-plated floors swept by oblique dusty sunlight. The right edge has a straight high vertical segmented airlock bulkhead at the dark column, opened through the three central blue tiles."
            if idx == 0 else
            "Keep the painted strip at the left exactly unchanged. Continue into an ivory-and-antique-gold surgical cathedral on an orbital station: black recesses, gold foil ribs, luminous cyan medical channels, robotic surgical machinery densely piled outside paths, black night / stars behind the exterior hull. Embedded scanning strips lead to a circular raised surgical bed in the middle-right corridor. Strong dark slate shadows and thin turquoise illumination; still unmistakably white and gold."
        )
        paths.append(render("edit", RAW / f"edition_map_{idx}.png", f"""
Paint a production game arena directly over the SECOND image. Keep all geometry and the camera framing exact.
{setting}
High-three-quarter orthographic action RPG. Dense painted details, fine material texture, distinct designed landmarks, luminous intentional color, bold shadows,
dark higher walls at navy shapes only; purple rectangles are cover piles in the exact painted locations. All tan, gray-green and red marker squares must be traversable floor,
not obstacles. No figure, print, HUD, or decorative outer frame. Fill the image edge to edge without perspective vanishing points.
The FIRST image is palette/material reference only. The SECOND is the structural guide; match its proportions and colors to the scene as closely as possible and never reposition blocks.
""", (reference, guide), "4:3"))
    with ThreadPoolExecutor(2) as pool:
        maps = list(pool.map(normal, paths))
    stitch(paths, ART / "edition-arena.webp")
    stitch(maps, NORM / "edition-arena_normal.webp", normal=True)


def pose(path, actions):
    cols, rows = 8, 4
    cell = 128
    image = Image.new("RGB", (cols * cell, rows * cell), "#ff00ff")
    d = ImageDraw.Draw(image)
    for row in range(rows):
        for col in range(cols):
            direction = col // 2 if actions else col
            phase = col % 2 if actions else row
            offset = (((21, 0), (0, 12), (-21, 0), (0, -12)) if actions else
                      ((21, 0), (15, 9), (0, 12), (-15, 9), (-21, 0), (-15, -9), (0, -12), (15, -9)))[direction]
            x, y = col * cell + 64, row * cell + 59
            stride = (20, 4, -20, -4)[phase] if not actions else 3 - phase * 5
            fallen = actions and row == 3
            fire = actions and row == 1 and phase == 1
            y += 25 * fallen
            step_x, step_y = (stride, 0) if actions else (offset[0] * stride / 21, offset[1] * stride / 15)
            d.line((x - 8, y + 13, x - 13 + step_x + 22 * fallen, y + 36 + step_y - 22 * fallen), "#4d5253", width=9)
            d.line((x + 8, y + 13, x + 13 - step_x + 17 * fallen, y + 36 - step_y - 22 * fallen), "#737f82", width=9)
            d.ellipse((x - 19, y - 12, x + 19, y + 20), fill="#788688")
            nx, ny = x + offset[0] * .35 - 18 * fallen, y - 15 + offset[1] * .35 + 14 * fallen
            d.ellipse((nx - 8, ny - 10, nx + 8, ny + 10), fill="#b1bfc1")
            d.line((x + offset[0] * .3, y + offset[1] * .5, x + offset[0] * (1.6 if fire else 1.1),
                    y + offset[1] * (2.5 if fire else 1.6) + 3), "#4e535b", width=8)
    image.save(path)


def motion(reference):
    def character(item):
        index, (name, desc) = item
        design = render("edit", RAW / f"edition_{name}_design.png", f"""
Production identity turnaround, {desc}. Four equal columns, front, back, left and right.
High-three-quarter commercial action game painterly style. Pure uniform magenta, no text or dividers.
""", (reference,), "4:1")
        sheets = []
        for actions in (False, True):
            label = "actions" if actions else "stride8"
            guide = RAW / f"edition_{name}_{label}_pose.png"
            pose(guide, actions)
            structure = (
                "Eight columns: east twice, south twice, west twice, north twice. Four rows: idle breathing; attack ready and fully extended; hit/stagger and recover; collapsing and fallen flat. Exactly two poses per direction per action."
                if actions else
                "Eight columns, clockwise: east, southeast, south, southwest, west, northwest, north, northeast. Four rows: right heel contacts far ahead with left toe pushing back; right leg plants while the left swings through; left heel contacts far ahead with right toe pushing back; left leg plants while the right swings through. Exaggerate the silhouette changes in knee and arm articulation. Hovering scouts bank with thruster articulation instead; fixed turrets traverse with the base immobile."
            )
            sheet = render("edit", RAW / f"{design.stem}_{label}.png", f"""
Paint this EXACT spritesheet grid centered on the exact positions in image three. Every cell holds the same whole isolated {desc}.
{structure} Match the identity and colors in image two. Image one is the painterly style. Camera fixed high above at top-down three-quarter orthographic.
Pure uniform #FF00FF chroma-key background in every cell, no added text, shadows on the background, no dividers, no panels, no mixed identities. Separate sprites with broad clear gutters.
""", (reference, design, guide), "16:9")
            sheets.append((sheet, normal(sheet, "16:9"), 8))
        return index, sheets

    size = 128
    atlas = Image.new("RGBA", (size * 8, size * 32))
    mapped = Image.new("RGB", atlas.size, (128, 128, 255))
    with ThreadPoolExecutor(4) as pool:
        for index, sheets in pool.map(character, enumerate(ENTITIES)):
            for phase, (sheet, maps, cols) in enumerate(sheets):
                with Image.open(sheet) as albedo, Image.open(maps) as normals:
                    for i, (a, n) in enumerate(zip(grid(albedo, cols, 4), grid(normals, cols, 4))):
                        xy = (i % cols * size, (index * 8 + phase * 4 + i // cols) * size)
                        atlas.paste(key(a).resize((size, size), Image.Resampling.LANCZOS), xy)
                        mapped.paste(n.resize((size, size), Image.Resampling.LANCZOS), xy)
    atlas.save(ART / "edition-motion.webp", quality=91)
    mapped.save(NORM / "edition-motion_normal.webp", quality=93)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("phase", choices=["ui", "world", "motion"])
    globals()[parser.parse_args().phase](style())
