import json
from concurrent.futures import ThreadPoolExecutor
from PIL import Image, ImageDraw

from chunk_stitcher import chunk_guide
from fal_client import CONFIG, ROOT, paint, style_key
from pose_guides import poses
from postprocess import atlas, resize
from spectrogram_to_audio import convert

ASSETS = ROOT / "assets"
RAW = ASSETS / "raw"
PLAN = ASSETS / "plan"
ART = ASSETS / "processed"
NORMAL = ASSETS / "normals"
NAMES = ("builder", "skitter", "stalker", "golem")
DESIGNS = ("rust-orange hooded human pioneer in weathered leather with a small mining pick",
           "low angular black wolf-like cave skitter with cobalt eyes",
           "tall lean slate cave stalker with raised shoulders and teal eyes",
           "large broad hulking layered granite golem with amber seams")
ITEMS = ("spruce pine with brown trunk", "grey fractured granite boulder", "grey boulder with turquoise iron veins",
         "stacked granite rampart block", "timber torch with flame", "small mounted twin-crossbow wooden turret",
         "bright orange campfire with stones", "dark cavern opening framed by leaning layered granite")
EFFECTS = ("mine", "torch", "wall", "turret")


def layout():
    surfaces = {
        "grass": ("#547b48", 0), "trail": ("#ad975c", 0), "water": ("#29567b", 0),
        "ridge": ("#747982", 1), "cave": ("#333848", 0), "forest": ("#215640", 0),
        "granite": ("#a6acb4", 0), "iron": ("#50b6a6", 0), "camp": ("#f9ad4e", 0),
        "nest": ("#bc5872", 0), "ledge": ("#4b4e60", 2),
    }
    plan = Image.new("RGB", (26, 24))
    draw = ImageDraw.Draw(plan)
    timber = {(7, 9), (8, 9), (8, 13), (9, 14), (10, 14), (5, 7), (6, 6), (10, 4), (12, 5), (5, 18), (7, 19), (11, 17), (14, 16), (15, 18), (16, 5), (17, 4), (4, 14), (11, 20), (18, 19), (15, 21)}
    granite = {(12, 8), (12, 9), (13, 8), (8, 12), (11, 14), (14, 14), (15, 11), (17, 9), (18, 6), (17, 16), (21, 15), (22, 13), (19, 19), (5, 5), (8, 4)}
    iron = {(17, 11), (18, 10), (19, 13), (20, 10), (21, 12), (22, 10), (23, 15), (20, 14)}
    for y in range(plan.height):
        for x in range(plan.width):
            t = "grass"
            if x < (3 + (y // 4) % 3) or (y > 20 and x < 10):
                t = "water"
            if 9 <= y <= 12 and 6 <= x < 18 or 9 <= x <= 11 and 4 <= y <= 17:
                t = "trail"
            if x > 17 and 7 <= y <= 16:
                t = "cave"
            if x == 0 or x == 25 or y in (0, 23) or y in (1, 22) and 7 < x < 22 or x in (23, 24) and y < 7:
                t = "ridge"
            if x >= 18 and (y in (7, 8, 17, 18) or x == 24 and y not in (10, 13)) or x >= 22 and y >= 19:
                t = "ledge" if (x + y) % 3 else "ridge"
            if t == "grass" and (x * 13 + y * 17) % 23 < 5:
                t = "forest"
            for points, kind in ((timber, "forest"), (granite, "granite"), (iron, "iron")):
                if (x, y) in points:
                    t = kind
            if (x, y) == (11, 11):
                t = "camp"
            if (x, y) in ((24, 10), (24, 13), (15, 3)):
                t = "nest"
            draw.point((x, y), surfaces[t][0])
    plan.save(PLAN / "map_plan.png")
    (PLAN / "surface_legend.json").write_text(json.dumps(surfaces, indent=2) + "\n")
    return plan


def build():
    for folder in (RAW, ART, NORMAL, ASSETS / "audio"):
        folder.mkdir(parents=True, exist_ok=True)
    style = style_key()
    resize(style, (1600, 900), ART / "cover.webp")
    plan = layout()
    ref = (style,)

    def normal(name, source, ratio="1:1"):
        return paint("normal", name, "Tangent-space RGB normal map, keep exact framing and orientation. Red positive right, green positive up, blue towards camera. Smooth blue on empty areas.", (source,), ratio)

    def world():
        previous = None
        for i, bounds in enumerate(((0, 0, 14, 24), (12, 0, 26, 24))):
            guide = chunk_guide(plan, bounds, RAW / f"chunk_guide{i}.png", previous)
            source = paint("edit", f"chunk{i}", """Use reference 1 for painterly material direction only. Paint directly over reference 2 as an EXACT overhead orthographic UV surface, not a scene with perspective. Preserve geometry and colors, no objects, sprites, text or grid. Green is moss and grass; navy is river; tan trail; slate is granite; blue-black cavern stone; turquoise mineral seams. Paint fine detail at a consistent scale. Preserve any already-painted seam strip on the left.""", (*ref, guide))
            previous = source
            resize(source, (768, 768), ART / f"chunk{i}.webp")
            resize(normal(f"chunk{i}_normal", source), (768, 768), NORMAL / f"chunk{i}.png")

    def materials():
        ingredients = "moss and grass; sandy gravel; dark reflective river water; fractured granite; graphite cavern floor; root-strewn evergreen duff; fresh pale granite chippings; teal iron ore"
        source = paint("edit", "materials", f"""Create a production UV atlas in a precise 4 columns x 2 rows uniform grid, seamless material swatches filling each cell border to border. Row-major: {ingredients}. Flat directly overhead, even ambient white lighting, photoreal painterly grounded PBR from reference. No borders, no bevels, no grid lines, no text or labels.""", ref, "16:9")
        atlas(source, 4, 2, 256, ART / "materials.webp")
        atlas(normal("materials_normal", source, "16:9"), 4, 2, 256, NORMAL / "materials.png")

    def actors():
        design = paint("edit", "turnarounds", "Four character design turnaround rows. Each row in exact order: front, 3/4, side, back; all four full-body figures same scale on neutral background. Each row is exclusively one subject. Top to bottom rows: " + "; ".join(DESIGNS) + ". Painted photorealistic game character costume design, no typography.", ref)
        guide = poses(RAW / "poses.png")

        def actor(i):
            name = NAMES[i]
            portrait = RAW / f"{name}_identity.png"
            page = Image.open(design)
            page.crop((0, page.height*i//4, page.width, page.height*(i+1)//4)).save(portrait)
            source = paint("edit", name, f"""Paint only this subject: {DESIGNS[i]}. Reference 1 is visual style, reference 2 is turnaround identity, reference 3 is a pose/placement guide. Create exactly four large full body sprites in a strict 2x2 grid, same 3/4 isometric facing toward camera-right, same scale, centered one pose in each cell. Row major: stride contact left, stride passing, stride contact right, stride passing. For nonhumans reinterpret the stride with appropriate limbs. Show entire silhouette and equipment. Exact uniform pure #FF00FF background with NO shadow, ground, dividers, or text. Semi-realistic, clearly readable at small scale. Never overlap cells.""", (*ref, portrait, guide))
            frames = atlas(source, 2, 2, 192, ART / f"{name}.png", chroma=True, fit=True)
            atlas(normal(f"{name}_normal", source), 2, 2, 192, NORMAL / f"{name}.png", boxes=frames)
        with ThreadPoolExecutor(4) as pool:
            list(pool.map(actor, range(4)))

    def props():
        source = paint("edit", "props", "Create 8 fully isolated realistic painterly isometric 2.5D game objects, strict 4-column by 2-row uniform grid, one object centered inside each cell. In row-major order exactly: " + "; ".join(ITEMS) + ". Three-quarter steep isometric elevated front view. Leave margins between sprites. Pure solid #FF00FF background, no floor, no cast shadows, no text, no guides. Match the reference visual style and material realism.", ref, "16:9")
        frames = atlas(source, 4, 2, 256, ART / "props.png", chroma=True, fit=True)
        atlas(normal("props_normal", source, "16:9"), 4, 2, 256, NORMAL / "props.png", boxes=frames)
        anchor = paint("edit", "spark_anchor", "One isolated bright amber center spark burst, radial chips and warm light, painted realistic game effect. Center composition, empty uniform pure #FF00FF background, no ground or shadows.", ref)
        tile = Image.open(anchor).convert("RGB").resize((256, 192))
        guide = Image.new("RGB", (1024, 1024), "black")
        for i in range(16):
            guide.paste(tile, (i % 4 * 256, i // 4 * 192))
        guide.save(RAW / "effects_guide.png")
        effect = paint("edit", "effects", """Preserve exact guide grid and framing. Upper 75%: 4 columns x 4 rows of isolated VFX on solid pure chroma magenta: row 1 stone mining chips; row 2 torch gold sparks; row 3 wall-placement pale dust; row 4 turret hot orange impact. In every row: 1 tiny bright onset, 2 strongest explosive burst, 3 expanding sparse debris, 4 faint drifting particles. In bottom 25% paint FOUR separate audio spectrograms horizontally, one under each column. Pure black around marks, no labels or grid. For each, time is left to right .55 seconds, frequency log vertical 80 Hz to 14 kHz. First: fast broadband mining crack with two smaller high clicks. Second: smooth midrange rising crackle fading. Third: heavy short low thud with fine high debris. Fourth: sharp harmonic twang then wide falling burst. Paint energy levels with brightness. No typography anywhere.""", (*ref, anchor, RAW / "effects_guide.png"))
        effect_normal = normal("effects_normal", effect)
        for path, dest, chroma in ((effect, ART, True), (effect_normal, NORMAL, False)):
            image = Image.open(path)
            image.crop((0, 0, image.width, round(image.height * .75))).save(RAW / f"strip_{dest.name}.png")
            atlas(RAW / f"strip_{dest.name}.png", 4, 4, 128, dest / "effects.png", chroma=chroma)
        image = Image.open(effect)
        for i, name in enumerate(EFFECTS):
            audio = image.crop((image.width * i // 4, round(image.height * .75), image.width * (i+1) // 4, image.height))
            audio.save(ASSETS / f"audio/{name}_spectrogram.png")
            convert(audio, ASSETS / f"audio/{name}.wav", .55, CONFIG["frequency"])

    with ThreadPoolExecutor(4) as pool:
        futures = [pool.submit(job) for job in (world, materials, actors, props)]
        for future in futures:
            future.result()
    manifest = {"props": [4, 2, "props.png", "props.png"],
                "effects": [4, 4, "effects.png", "effects.png"],
                "undergrowth": [4, 2, "undergrowth.png", "undergrowth.png"],
                "miner": [4, 6, "miner.png", "miner.png"],
                "strata": [1, 1, "strata.webp", "strata.png"],
                "cliff-bank": [2, 2, "cliff-bank.png", "cliff-bank.png"],
                "wildwood": [4, 2, "wildwood.png", "wildwood.png"]}
    manifest.update({f"wilds-{name}": [4, 3, f"wilds-{name}.png", f"wilds-{name}.png"] for name in NAMES[1:]})
    (ART / "atlases.json").write_text(json.dumps(manifest, indent=2) + "\n")


if __name__ == "__main__":
    build()
