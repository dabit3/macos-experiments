import math
from concurrent.futures import ThreadPoolExecutor

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

import build_assets as studio
import world
from fal_client import CONFIG, ROOT, call

RAW = ROOT / "assets/raw"
PROCESSED = ROOT / "assets/processed"
NORMALS = ROOT / "assets/normals"
STYLE = ROOT / "assets/style/sunset-key.png"
W, H = 2240, 1440
COAST_PROMPT = """Hand-painted aerial 2.5D background for a premium arcade kart racer. Use the
second input as a georeferenced exact layout, NOT just inspiration. Preserve every ROAD angle, width,
and scene coordinate. The gray ribbon must be clear continuous dark slate asphalt with subtle fine
wet streaks, clear of all objects. Teal blocks: dense candy Art Deco blocks, angular rooftop patios,
turquoise swimming pools, glowing coral lobbies, market canopies, royal palms and polished sidewalks.
Gray-purple verge: coral and ivory low racing curb, sidewalks with palm shadows, colored inlaid
lights. Purple shore: pale pink sand, lounge furniture well off the track. Indigo water: vivid
cyan-lavender translucent shallows turning into cobalt deep water, individual wave foam strokes and
small docked boats. Uniform warm coral sunset light from upper left, blue-violet shadows. Materials
detailed, distinct neighborhoods, crisp clean shapes with hand-painted detail. True overhead camera
no horizon, no text, no cars on course, no labels, no black borders. First reference is palette & rendering only."""
PALETTES = [
    "pearl turquoise superkart with two warm white stripes, purple tinted windshield",
    "persimmon red superkart with cream number-free racing stripe, ivory rear wing",
    "mango gold open-cockpit circuit kart with a cream stripe, dark teal helmet and black exposed wheels",
    "violet open-cockpit circuit kart with pink stripes, pale lilac helmet and exposed wheels",
    "police intercept kart, pearl white body, navy hood, cyan and red rooftop lightbar, no lettering",
]


def edit(prompt, output, ratio, seed, guides=(), resolution=None):
    call("edit", {"prompt": prompt, "image_urls": [studio.ref(STYLE, 900),
          *[studio.ref(g, 1100, True) for g in guides]], "aspect_ratio": ratio,
          "resolution": resolution or CONFIG["resolution"], "seed": seed,
          "num_images": 1, "output_format": "png"}, output)


def landscape():
    plan = Image.open(ROOT / "assets/plan/map_plan.png")
    overlap = 208
    span = W//2 + overlap//2
    west_raw, east_raw = RAW / "sunset-west.png", RAW / "sunset-east.png"
    west_guide = plan.crop((0, 0, span, H))
    edit(COAST_PROMPT + " The west is a pastel waterside market and sunny hotel district.",
         west_raw, "4:5", 201, [west_guide], "2K")
    west = Image.open(west_raw).convert("RGB").resize((span, H), Image.Resampling.LANCZOS)
    east_guide = plan.crop((W-span, 0, W, H))
    east_guide.paste(west.crop((span-overlap, 0, span, H)))
    edit(COAST_PROMPT + " Continue the painted left edge from the second input without changing it. "
         "The east is an art-deco marina with a grand waterfront tower, geometric pool and lights.",
         east_raw, "4:5", 202, [east_guide], "2K")
    east = Image.open(east_raw).convert("RGB").resize((span, H), Image.Resampling.LANCZOS)
    merged = Image.new("RGB", (W, H))
    merged.paste(west)
    merged.paste(east, (W-span, 0))
    ramp = Image.linear_gradient("L").rotate(90).resize((overlap, H))
    merged.paste(Image.composite(east.crop((0, 0, overlap, H)), west.crop((span-overlap, 0, span, H)), ramp),
                 (W-span, 0))
    merged.save(PROCESSED / "sunset-coast.webp", quality=91)
    studio.normal(merged, NORMALS / "sunset-coast.webp", merged.size)


def oblique_circuit():
    plan = Image.open(ROOT / "assets/plan/map_plan.png").convert("RGB")
    raw = RAW / "ocean-drive-oblique.png"
    edit("""Draw one continuous playable video game race circuit, no interface, no vehicles, no text.
Image two is an exact terrain plan: trace its entire gray-purple road band pixel for pixel,
with the same curb, four corners, hairpins, and junctions. Do not reshape the circuit or
add any intersections. Fill the entire image, no horizon, skyline, frame or margins.
Use fixed north-up 3/4 parallel projection: every roof foreshortened, south-facing
walls visible, and all walls descend vertically toward the bottom of the picture.
The semantic plan is already projected onto the floor; DO NOT rotate or warp it. Keep
building feet away from the road, with even tall roofs clear of the road silhouette.
In teal districts use dense, modest-scale 2–4 story Art Deco hotels, restaurants, rooftop
patios, sidewalks and palms. A midsize hotel spans about twice the width of the adjacent
street; avoid giant individual towers. Sand zones have palms, boardwalks and lifeguard
stands. Blue zones have deep ocean, foam, docks and scattered boats. Paint detailed wet
charcoal asphalt, fine dashed ivory lines, no colored edge outlines, dark blue-hour
shadows, turquoise and pink light pools, small warm glowing windows, no pastel wash.
Consistent painterly illustrated game art, natural light falloff, unified dusk palette.
The first reference is only brush/material style; second is authoritative geometry.""",
         raw, "3:2", 324, [plan], "4K")
    art = Image.open(raw).convert("RGB").resize((W, H), Image.Resampling.LANCZOS)
    art.save(PROCESSED / "ocean-drive-oblique.webp", quality=93)
    studio.normal(art, NORMALS / "ocean-drive-oblique.webp", art.size)
    palms = [(313,1135,388,1197), (558,1174,632,1238), (679,1185,752,1249),
             (1054,1175,1132,1241), (1414,1151,1480,1209), (1585,1124,1658,1184)]
    alpha = Image.new("L", art.size)
    for bounds in palms:
        crop = np.asarray(art.crop(bounds), dtype=np.int32)
        r, g, b = crop.transpose(2,0,1)
        mask = np.clip((g-b-6)*36,0,255)*np.clip((g-r+4)*63,0,255)//255
        alpha.paste(Image.fromarray(mask.astype(np.uint8)), bounds[:2])
    alpha.save(PROCESSED / "ocean-canopies.png")
    script = "globalThis.OCEAN_CANOPIES = " + repr([list(bounds) for bounds in palms]) + ";\n"
    (PROCESSED / "ocean-canopies.js").write_text(script)


def pose_guide(count=8):
    guide = Image.new("RGB", (1024, 256*(count//4)), "#ff00ff")
    shape = [(-75,-45),(42,-45),(75,-30),(75,30),(42,45),(-75,45)]
    for i in range(count):
        x, y = 128 + i%4*256, 128 + i//4*256
        angle = i*math.tau/count
        c, s = math.cos(angle), math.sin(angle)
        draw = ImageDraw.Draw(guide)
        draw.polygon([(x+a*c-b*s, y+(a*s+b*c)*.78) for a,b in shape], fill="#406672")
        draw.ellipse((x+c*47-9,y+s*37-9,x+c*47+9,y+s*37+9),fill="#eac865")
    return guide


def solid_atlas(source, cols, rows, size, output=None):
    atlas = Image.new("RGBA", (cols*size, rows*size))
    for i, part in enumerate(studio.cells(source, cols, rows)):
        r, g, b = np.asarray(part.convert("RGB"), dtype=np.float32).transpose(2,0,1)
        magenta = (np.minimum(r,b)-g > np.maximum(r,b)*.47) & (np.abs(r-b) < np.maximum(r,b)*.56)
        labels, _ = ndimage.label(~magenta)
        coverage = np.bincount(labels.ravel())
        coverage[0] = 0
        if not coverage.any():
            raise ValueError(f"Cannot find foreground in atlas cell {i}")
        art = part.convert("RGBA")
        art.putalpha(Image.fromarray(np.uint8(labels == coverage.argmax()) * 255))
        art = art.crop(art.getbbox())
        art.thumbnail((size-10,size-10), Image.Resampling.LANCZOS)
        atlas.paste(art, (i%cols*size+(size-art.width)//2, i//cols*size+(size-art.height)//2))
    if output:
        atlas.save(output, "WEBP", lossless=True)
    return atlas


def racers():
    lineup = RAW / "sunset-lineup.png"
    edit("""A 5-column 2-row design turnaround sheet for five unlockable toy-like getaway superkarts
in a premium racing arcade, one same car per column: upper row front three-quarter, lower row
rear three-quarter. Left to right: """ + "; ".join(PALETTES) + """. Oversized wheels, compact
powerful proportions, clean hand-painted glossy chrome, chunky silhouettes. Pure magenta
#FF00FF background, no shadows, no letters, each cell neatly isolated and evenly spaced.""",
         lineup, "3:2", 208)
    guide = pose_guide()

    def kart(index):
        raw = RAW / f"sunset-kart-{index}.png"
        edit(f"""Produce a perfectly aligned 4-by-2 sprite atlas. Paint ONE same exact
{PALETTES[index]} from column {index+1} of the identity guide, with eight painted camera views.
STRICT THIRD IMAGE layout: position and heading copied exactly, yellow dot marks each nose.
Top row right, lower right, pointed DOWN toward viewer, lower left. Bottom row left,
upper left, pointed UP away (clearly show taillights), upper right. Uniform fixed 65-degree
overhead camera, roofs visible, painterly cel shaded enamel and chrome surfaces with dense
but readable shapes, action toy aesthetic. Exactly eight separated sprites, no text or
frames, ample padding, pure flat #FF00FF magenta everywhere else, no stray shadows.""",
             raw, "16:9", 210+index, [lineup, guide])
        return solid_atlas(Image.open(raw), 4, 2, 128, PROCESSED / f"sunset-kart-{index}.webp")

    with ThreadPoolExecutor(max_workers=5) as pool:
        layers = list(pool.map(kart, range(5)))
    atlas = Image.new("RGBA", (512, 256*len(layers)))
    for i, layer in enumerate(layers):
        atlas.paste(layer, (0, 256*i))
        (PROCESSED / f"sunset-kart-{i}.webp").unlink()
    atlas.save(PROCESSED / "sunset-karts.webp", "WEBP", lossless=True)
    studio.normal(atlas, NORMALS / "sunset-karts.webp", atlas.size)


def articulated_karts(cars=range(5)):
    lineup = RAW / "sunset-lineup.png"
    guide = pose_guide(16)
    motions = [
        "Neutral ride, four firmly planted tires and centered driver.",
        "Leaning left relative to vehicle heading: compressed left suspension, slightly higher right side, "
        "front wheels steered left, helmet leaning left where present, four wheels on the ground.",
        "Leaning right relative to vehicle heading: compressed right suspension, slightly higher left side, "
        "front wheels steered right, helmet leaning right where present, four wheels on the ground.",
        "Power slide: aggressive counter-steer at the front axle and loaded rear suspension; driver braced. "
        "No painted dust, flames, sparks or streaks.",
    ]

    def paint(job):
        car, pose = job
        if car in (2,3):
            color, source, palette = (
                ("gold",1,"persimmon red body to mango gold ochre, red/white driver accents to dark jade")
                if car==2 else ("violet",0,"turquoise body to electric plum, white stripes to pale coral, helmet to lilac")
            )
            raw = RAW / f"ocean-{color}-kart-{pose}.png"
            reference = RAW / f"ocean-kart-{source}-{pose}.png"
            edit(f"""Repaint the second reference, which is the authoritative exact 4 by 4
game sprite atlas. Keep every sub-cell center, vehicle direction, geometry, proportions,
displacement, framing, paint style, and pose unchanged. Colorway only: change {palette}.
Keep the exposed tires, low racing body with rear wing, and helmet
driver. Match all sixteen heading silhouettes exactly. Keep solid pure #FF00FF background.
No numbers, no letters, no ground, no shadows.""", raw, "1:1", 551+(car-2)*4+pose, [reference], "2K")
            return car, pose, solid_atlas(Image.open(raw), 4, 4, 128)
        raw = RAW / f"ocean-kart-{car}-{pose}.png"
        edit(f"""EXACT 4 by 4 atlas of sixteen small painted game sprites. Car identity: {PALETTES[car]},
from column {car+1} of reference two. Follow reference three for exact sub-cell center, rotation and
sequence: zero points right, next sixteen headings advance clockwise in steps of 22.5 degrees.
Fixed orthographic camera, low-topped 3/4 view, neon-edged enamel and ink shadows. Same calibrated size,
body geometry and wheelbase in all sixteen cells. Each centered vehicle uses at most 84 percent of its cell,
is completely separate, empty pure #FF00FF background, no shadows, numbers, grid or text.
One mechanically expressive pose throughout this sheet: {motions[pose]}""",
             raw, "1:1", 480+4*car+pose, [lineup, guide], "2K")
        art = solid_atlas(Image.open(raw), 4, 4, 128)
        return car, pose, art

    with ThreadPoolExecutor(max_workers=5) as pool:
        atlases = {car: Image.new("RGBA", (1024,1024)) for car in cars}
        for car, pose, art in pool.map(paint, ((car,pose) for car in atlases if car not in (2,3) for pose in range(4))):
            atlases[car].paste(art, (512*(pose%2),512*(pose//2)))
        for car, pose, art in pool.map(paint, ((car,pose) for car in atlases if car in (2,3) for pose in range(4))):
            atlases[car].paste(art, (512*(pose%2),512*(pose//2)))
        for car, art in atlases.items():
            art.save(PROCESSED / f"ocean-kart-{car}.webp", "WEBP", lossless=True)


def film_end_card():
    raw = RAW / "ocean-film-end.png"
    edit("""Paint a clean cinematic end-card background for a hand-painted arcade kart racing
commercial, matching the second reference's title illustration. A single turquoise open
cockpit kart with ivory racing stripes, viewed from the rear three quarters, accelerating
away down a wet Ocean Drive at deep blue hour. Hero kart and coral hotel lights occupy the
right third; cyan headlight reflections and blurred palms lead to a glowing horizon.
Left half is dark violet empty road and night air with clean negative space for title typography.
No text, logo, letters, numbers, borders, inset or any interface; full bleed illustrated key art.""",
         raw, "16:9", 742, [PROCESSED / "sunset-title.webp"])
    art = Image.open(raw).convert("RGB")
    art.thumbnail((1920,1080), Image.Resampling.LANCZOS)
    art.save(PROCESSED / "ocean-film-end.webp", quality=93)


def release_stage():
    raw = RAW / "ocean-awards.png"
    edit("""One isolated in-world coastal racing winners' stage, hand-painted game asset.
Wide symmetrical Art Deco structure with three connected bays: elevated central champagne-gold
deck, lower teal left deck, lowest warm coral right deck. Broad flat textured concrete decks
with wet reflections, enamel panels, layered bronze metalwork, glowing neon edge tubes and
small integrated lamps. Racing karts will stand atop the decks; don't paint any vehicles or
people. Fixed north-up 3/4 oblique orthographic view, vertical faces extend toward image bottom,
no diagonal isometric rotation. Deck centers at 20/50/80 percent horizontal; central deck center
at 38 percent down, side decks a little lower. Draw very wide, nearly fill image width,
with empty pure #FF00FF backing and no cast shadow or floor outside entire stage silhouette.
No podium numbers, letters, signage, borders or typography.""",
         raw, "16:9", 538)
    art = studio.key(Image.open(raw))
    art = art.crop(art.getbbox())
    art.thumbnail((1024, 576), Image.Resampling.LANCZOS)
    art.save(PROCESSED / "ocean-awards.webp", lossless=True)
    studio.normal(art, NORMALS / "ocean-awards.webp", art.size)


def release_hud():
    raw = RAW / "ocean-hud.png"
    edit("""Exact 2 by 2 atlas, four independent transparent-cutout game assets on pure #FF00FF.
Top left: front view of premium arcade racing item roulette housing, a wide rounded
inset smoked indigo glass viewport, vintage dashboard art deco brushed bronze casing,
painted ivory reflections, a pair of tiny turquoise indicator lights. Empty dark center
for a large game icon. Top right: compact horizontal enameled grand prix course badge
backplate, asymmetric polished bronze speed lines with dark indigo recessed face,
blank center for typesetting later. Bottom cells empty magenta. Hand-painted with ink
edges and tiny enamel wear, not flat vector, no words, numbers or symbols.""",
         raw, "1:1", 539)
    parts = studio.cells(Image.open(raw), 2, 2)
    for name, part in zip(("roulette", "edition"), parts):
        art = studio.key(part)
        art = art.crop(art.getbbox())
        art.thumbnail((360, 300), Image.Resampling.LANCZOS)
        art.save(PROCESSED / f"ocean-{name}.webp", lossless=True)


def release_street():
    raw = RAW / "ocean-street-life.png"
    edit("""Exact 4 columns by 2 rows game sprite atlas, 8 isolated subjects, pure solid
#FF00FF background. North-up 3/4 oblique orthographic art matching a painterly Art Deco
Miami blue hour street. Each isolated sprite entirely within its cell with margin.
Row 1 left to right: circular iron utility manhole seen on flat ground; a wet asphalt
puddle with silver and teal rim and only reflections inside; worn ivory pair of short
parallel skew-free white directional chevrons painted on the ground pointing right;
horizontal bronze sidewalk drain grill. Row 2 left to right: pedestrian walking east
in pale teal summer outfit; pedestrian walking east in warm cream and coral outfit;
low muted magenta 1980s convertible civilian car pointed right, tail lights;
small street bollard lantern with jade enamel posts and warm interior light.
One subject per cell, no cast shadows, no extra scenery, no grid, no writing.""",
         raw, "16:9", 540)
    solid_atlas(Image.open(raw), 4, 2, 128, PROCESSED / "ocean-street-life.webp")


def pickups():
    raw = RAW / "sunset-gear.png"
    edit("""Six stylized illustrated pickup icons for a premium racing game, no text, no
badges or borders. Perfect 3-column 2-row grid, single floating object in center of each
cell at exact equal scale. Row 1 L-R: glowing electric turquoise nitro canister, cool
blue EMP coil like a spring inside a metal orb, purple oil can pouring a drop. Row 2 L-R:
gold radio jammer with antenna and circuit symbol, hot coral leather bank money duffel
with brass clasps, cyan amber glass and chrome mystery crate with bright lightning bolt
symbol. Thick readable silhouettes, directional painted highlights, art deco luxury
meets handheld racing game, glossy enamel. All backgrounds exact pure #FF00FF, no shadow,
no labels, no grid marks, empty generous padding around every sprite.""", raw, "3:2", 220)
    solid_atlas(Image.open(raw), 3, 2, 160, PROCESSED / "sunset-gear.webp")


def vfx():
    raw = RAW / "sunset-fx.png"
    gear = Image.open(RAW / "sunset-gear.png")
    guide = Image.new("RGB", (1024, 1280), "#ff00ff")
    for row, cell in enumerate(studio.cells(gear, 3, 2)[:5]):
        for col in range(4):
            guide.paste(cell.resize((256,256)), (col*256,row*256))
    edit("""Replace the repeated icon guides with five distinct sequences of painterly arcade
FX. Exact 4 columns x 5 rows, no lettering, no vehicle or object at center, only light energy.
Row 1 cyan exhaust slash; row 2 arctic blue electric shock; row 3 plum iridescent oil vapor;
row 4 amber gold radio-wave jammer; row 5 coral and golden cash streak. In every row column
1 a small pulse, 2 expands and brightens, 3 broad energetic peak, 4 fading scattered wisps.
Set every effect on PERFECT flat chroma magenta #FF00FF everywhere outside it. Keep effects
within their cells, ample margin, never draw guide lines, no borders. Sharp bright cores,
clean arc shapes and clear directional strokes inspired by the style key.""",
         raw, "4:5", 228, [guide])
    image = studio.atlases(Image.open(raw),4,5,128,PROCESSED / "sunset-fx.webp")
    studio.normal(image,NORMALS / "sunset-fx.webp",image.size)


def driver_cast():
    raw = RAW / "sunset-drivers.png"
    edit("""Four bold professional arcade racing driver bust portraits, perfect equal 2x2 grid
on exact solid chroma magenta #FF00FF, no text. Each fills its own square and has generous
margin: upper left turquoise helmet and white racing stripe, upper right fiery red and
cream retro helmet, lower left mango gold helmet with dark teal visor, lower right plum
helmet with an intense pink stripe. Head and upper shoulders, lively three-quarter angles,
hand-painted enamel and chrome, express personality through pose. No insignia, no background,
no grid, no letters or numbers. Same illustration as the style bible.""",raw,"1:1",229)
    solid_atlas(Image.open(raw),2,2,160,PROCESSED / "sunset-drivers.webp")


def title():
    raw = RAW / "sunset-title.png"
    edit("""Premium illustrated game box cover without a SINGLE letter or logo. An arcade
street getaway race at sunset, 16:9. Low cinematic camera: turquoise compact exotic
superkart with two white stripes fills RIGHT center, sliding towards the camera, close behind
an ember-red competitor and a distant pearl white police kart. The silhouettes are expressive
and toy-like with large wheels, sharp aerodynamic noses, glossy enamel. Coastal Florida-like
Art Deco beachfront silhouettes, dense purple palms, flamboyant apricot sky, aquamarine sea,
pink-blue tire smoke and sparks, wet road with glowing warm reflections. Composition dramatic
but clean: LEFT 42 percent is darker muted coastal skyscrapers and smoke with negative space
for a separate title. Painterly textured racing arcade key art, not stock photograph, layered
warm sepia shadows and cyan highlights, rich color gradations, no writing or badges at all.""",
         raw, "16:9", 223, resolution="4K")
    Image.open(raw).convert("RGB").resize((1920, 1080), Image.Resampling.LANCZOS).save(
        PROCESSED / "sunset-title.webp", quality=93)


def street_props():
    raw = RAW / "sunset-street.png"
    edit("""Game sprite sheet of six freestanding Ocean Drive street props matching the
illustrated tropical style key. EXACT 3 columns and 2 rows, centered single sprite per
cell, generous padding. Top row: tall lush royal palm, short windswept palm, tall art deco
streetlight with warm amber glass. Bottom row: coral lifeguard tower on stilts, geometric
neon turquoise and coral abstract marquee on a single post (no text), flowering bougainvillea
in a round ivory planter. See each subject from a high three-quarter aerial angle with a
readable upright silhouette, top and front both visible. Strong amber lighting from upper
left, deep indigo shadows on the subject itself, saturated clean silhouettes. Entire
subject from base to crown in each cell, do not crop. Outside silhouettes use exact flat
chroma #FF00FF, no ground, no drop shadows, no grid, no text.""", raw, "3:2", 230)
    art = solid_atlas(Image.open(raw), 3, 2, 192, PROCESSED / "sunset-street.webp")
    studio.normal(art, NORMALS / "sunset-street.webp", art.size)


def hotels():
    raw = RAW / "sunset-hotels.png"
    edit("""Six isolated Art Deco Ocean Drive building sprites for a dark coastal arcade
game. EXACT 3 columns 2 rows, six distinct whole structures centered on pure #FF00FF.
Use 3/4 oblique game perspective, near wall clearly visible and filling 60 percent of
the image, roof visible but foreshortened. Each building anchored at bottom center.
Top row: cream stepped corner hotel with turquoise vertical strips; plum diner with
curved pink tube lights; dark turquoise oceanfront hotel with gold balcony lamps.
Bottom row: coral beach club with striped canopy; blue-violet Deco theater with abstract
neon sign and no lettering; aubergine seafront apartment with a lit roof terrace.
Rich ink-blue shadows, coral bounce lights, glass lit in mint, violet and gold. Render
crisp clean silhouettes with no ground, no people, ample padding, and no text. Same
hand-painted material language as style key, but blue-hour rather than daylight.""",
         raw, "3:2", 232, resolution="2K")
    art = solid_atlas(Image.open(raw), 3, 2, 256, PROCESSED / "sunset-hotels.webp")
    studio.normal(art, NORMALS / "sunset-hotels.webp", art.size)


if __name__ == "__main__":
    call("generate", {"prompt": """Canonical painterly art bible for a premium coastal arcade
racing game, no letters. In overhead 60-degree camera a glossy turquoise short-wheelbase
superkart with two white stripes drifts along a broad black slate beachfront road; warm
Coral art-deco hotels and sunset shadows cast by pink royal palms, sculptural street
lights, pastel concrete, rolling cyan sea foam and peach sand. Cobalt blue shadows
against flaming apricot sunlit faces. Graphic, confident silhouettes, fine hand-painted
weathering, luxurious illustration, detailed material transitions without clutter, no UI.""",
                      "resolution": "2K", "aspect_ratio": "16:9", "seed": 200,
                      "num_images": 1, "output_format": "png"}, STYLE)
    world.build_plan()
    with ThreadPoolExecutor(max_workers=6) as pool:
        if not (RAW / "sunset-lineup.png").exists():
            racers()
        jobs = [pool.submit(job) for job in (oblique_circuit, articulated_karts, pickups, title, driver_cast,
                                             release_stage, release_hud, release_street, film_end_card)]
        for job in jobs:
            job.result()
        vfx()
