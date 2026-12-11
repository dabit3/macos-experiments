"""Paint stitched valley UV chunks, forestry, and the three siege creatures."""
import sys
from concurrent.futures import ThreadPoolExecutor

import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy.ndimage import distance_transform_edt

from fal_client import ROOT, paint, style_key
from postprocess import atlas, keyed, resize

ASSETS = ROOT / "assets"
RAW, ART, NORMAL = (ASSETS / name for name in ("raw", "processed", "normals"))


def paired(name, source, cols, rows, cell, ratio="1:1"):
    frames = atlas(source, cols, rows, cell, ART / f"{name}.png", chroma=True, fit=True)
    normal = paint("normal", name + "_n", "Tangent-space RGB surface normals, preserve exact framing.", (source,), ratio)
    atlas(normal, cols, rows, cell, NORMAL / f"{name}.png", boxes=frames)


def valley(style):
    plan = Image.open(ASSETS / "plan/map_plan.png").convert("RGB")
    rgb = np.asarray(plan)
    river = np.all(rgb == (41, 86, 123), axis=-1)
    river = np.asarray(Image.fromarray(river).convert("L").resize((832, 768), Image.Resampling.BICUBIC)
                       .filter(ImageFilter.GaussianBlur(8))) > 126
    field = np.clip(.5 + (distance_transform_edt(river) - distance_transform_edt(~river)) / 176, 0, 1)
    Image.fromarray(np.uint8(field * 255)).save(ART / "shore.png")
    colors = {
        (41, 86, 123): (23, 76, 89), (173, 151, 92): (113, 106, 66),
        (51, 56, 72): (45, 55, 58), (75, 78, 96): (60, 65, 63),
        (116, 121, 130): (66, 72, 66),
    }
    guide = Image.new("RGB", plan.size)
    guide.putdata([colors.get(tuple(p), (56, 81, 56)) for p in rgb.reshape(-1, 3)])
    guide = guide.resize((832, 768), Image.Resampling.BICUBIC).filter(ImageFilter.GaussianBlur(12))
    previous = None
    for i, x in enumerate((0, 352)):
        crop = guide.crop((x, 0, x + 480, 768)).resize((768, 768))
        if previous:
            last = Image.open(previous).convert("RGB").resize((768, 768))
            crop.paste(last.crop((563, 0, 768, 768)), (0, 0))
        layout = RAW / f"wilds_guide{i}.png"
        crop.save(layout)
        source = paint("edit", f"wilds_ground{i}", """Paint an EXACT top-down UV scan for a grounded 2.5D dark fantasy game, directly over reference TWO. First reference sets palette and painterly fidelity only. Preserve the placement of each terrain mass. Never use repeating tiles, diamonds, checkerboard, gridlines or borders. No props, trees, roofs, grass sprites, walls, buildings, structures, cast shadow or perspective. Painted detail must be finely textured but broad and continuous: moss, crushed pine needles, slate pebbles, soil, grass meeting dirt with irregular soft transition, submerged gravel along a teal river, long weathered black rock at the cavern. Keep color zones, preserve already painted left strip exactly. Texture should be rich like hand-painted terrain in a premium fantasy game.""", (style, layout))
        previous = source
        resize(source, (960, 960), ART / f"wilds{i}.webp")
        normal = paint("normal", f"wilds_ground{i}_n", "Tangent RGB surface normals. Preserve exact framing, no perceived map height.", (source,))
        resize(normal, (768, 768), NORMAL / f"wilds{i}.png")
    face = paint("edit", "wilds_strata", "A single continuous flat texture scan of a natural Welsh slate cliff, broad continuous horizontal strata with long irregular laminated ribbons, deep recesses and pale broken edges, thin mossy veins, no perspective, no ground, no sky, no bricks, no tiling grid. Follow dark green slate palette of reference.", (style,))
    resize(face, (768, 768), ART / "strata.webp")
    normal = paint("normal", "wilds_strata_n", "Tangent RGB normals; preserve exact framing.", (face,))
    resize(normal, (768, 768), NORMAL / "strata.png")


def forest(style):
    source = paint("edit", "wilds_forest", """Eight isolated steep isometric sprites on exact solid #FF00FF on a strict 4 columns by 2 rows uniform grid, generous margins between objects, no shadow or lettering. Match premium dark fantasy painterly realism of reference. Same scale of detail. First row: wide deep teal old growth hemlock; narrow tall windswept pine with crooked copper trunk; squat young golden spruce; stunted dark dead spruce with broken limbs. Second row: fallen mossy log with roots and tiny mushrooms; century-old iron ore mine cart laden with turquoise ore over two stubby rails; fractured engraved stone well ruin with tumbled masonry; low bush of vivid giant ferns and yellow wildflowers. Each sprite fully contained in its cell, not touching any other.""", (style,), "16:9")
    paired("wildwood", source, 4, 2, 224, "16:9")


def cliffs(style):
    source = paint("edit", "wilds_cliff_chunks", """Premium painterly isometric fantasy action game environment assets, exact 2 by 2 grid on pure #FF00FF. One fully isolated continuous cliff chunk in each cell with generous margin. Four different low, BROAD horizontally stretched silhouettes (twice as wide as tall); rims descending from a broad cap of weathered dark slate, moss and wild grasses, with overhanging angular layers and irregular broken shelves. NOT square blocks, no straight edges or grid, no brick patterns. Flat bottom footline. Southwest three-quarter isometric game camera looking down across the width of the rock. No architecture, cast shadows, lettering, trees or background. Top left layered mossy bank; top right a slate wall with deep cracks; bottom left pale broken shoulder; bottom right a cavern cliff with pronounced ledges. Match the dark teal and muted woodland reference art.""", (style,), "16:9")
    paired("cliff-bank", source, 2, 2, 384, "16:9")


def controls(style):
    source = paint("edit", "wilds_controls", """Dark fantasy game interface production sheet, exact 2 by 2 grid, one fully isolated asset per cell on pure solid #FF00FF, NO text or numbers. Top left: a shallow wide riveted bronze and black forged metal tray with decorative carved stone edges and dark flat center, designed for three inventory resources along one line. Top right: a forged dark iron keyboard keycap with inset charcoal face and bevels, blank, nearly square. Bottom left: a circular low profile engraved bronze compass disk with hollow center, no arrows or letters, for virtual thumbstick base. Bottom right: a circular bronze domed thumbstick cap with dark teal leather center and dark bronze bevel. Noble metalwork matching the style reference, sharp edges, balanced symmetry, compact visual language.""", (style,))
    image = keyed(Image.open(source))
    for i, name in enumerate(("resource-tray", "keycap", "stick-ring", "stick-cap")):
        x, y = i % 2, i // 2
        cell = image.crop((x*image.width//2, y*image.height//2, (x+1)*image.width//2, (y+1)*image.height//2))
        cell = cell.crop(cell.getbbox())
        cell.thumbnail((320, 320), Image.Resampling.LANCZOS)
        cell.save(ART / f"{name}.webp", quality=90)


def enemy(style, name, identity):
    guide = Image.new("RGB", (640, 480), "#ff00ff")
    draw = ImageDraw.Draw(guide)
    for row in range(3):
        for frame in range(4):
            x, y = 80 + frame * 160, 135 + row * 160
            height = (72, 54 + (frame % 2) * 21, 67 - frame * 17)[row]
            extend = (frame % 3 - 1) * 15
            draw.ellipse((x - 19, y - height, x + 19, y - height + 30), fill="#789895")
            draw.line((x, y - height + 22, x - 10, y - 20, x - 15 - extend, y), fill="#75927c", width=12)
            draw.line((x - 10, y - 23, x + 17 + extend, y - 10, x + 21 + extend, y), fill="#a3a49a", width=9)
    path = RAW / f"wilds_{name}_guide.png"
    guide.save(path)
    reference = RAW / f"{name}_identity.png"
    if not reference.exists():
        reference = ART / f"{name}.png"
    source = paint("edit", f"wilds_{name}", f"""High-detail production sprites for a single character: {identity}. Strict 4 columns × 3 rows with one full figure per cell, uniform scale except physically crouching and collapse, whole figure contained with margins. Grounded steep isometric three-quarter facing screen right. SAME identity, costume, body shape across all frames. Cyan silhouette rim, luminous readable eyes, restrained natural material color. Exact pure #FF00FF background; no text, ground, particles or shadows. ROW ONE, four distinct looping locomotion poses: contact left, passing left, contact right, passing right. ROW TWO: monster attack anticipation crouch, strike leap or lunge, impact extension, recovery. ROW THREE: recoil, stagger, collapse, low still body on the ground. Follow pose guide footprint and timing, not its humanoid anatomy if quadruped. Maintain the same bottom footline; graphic hand painted RPG illustration with pinpoint details like the first reference.""", (style, reference, path), "4:3")
    paired(f"wilds-{name}", source, 4, 3, 208, "4:3")


if __name__ == "__main__":
    style = style_key()
    RAW.mkdir(exist_ok=True)
    jobs = {
        "valley": (valley, style), "forest": (forest, style),
        "controls": (controls, style), "cliffs": (cliffs, style),
        "skitter": (enemy, style, "skitter", "low feral armored obsidian wolf with two brilliant cobalt eyes"),
        "stalker": (enemy, style, "stalker", "tall lean predatory shadow beast with long claws, violet undertones and luminous cyan eyes"),
        "golem": (enemy, style, "golem", "enormous hulking stone golem with incandescent amber eyes and glowing seams"),
    }
    with ThreadPoolExecutor(5) as pool:
        for job in [pool.submit(fn, *args) for key, (fn, *args) in jobs.items() if len(sys.argv) == 1 or key in sys.argv[1:]]:
            job.result()
