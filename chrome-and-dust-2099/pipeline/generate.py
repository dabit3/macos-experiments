import json
from concurrent.futures import ThreadPoolExecutor

from PIL import Image, ImageOps

from chunk_stitcher import guide
from fal_client import ASSETS, paint
from pose_guides import motion_guide, render
from postprocess import grid, key
from spectrogram_to_audio import synthesize

RAW = ASSETS / "raw"
OUT = ASSETS / "processed"
NORMALS = ASSETS / "normals"
KEY = "#FF00FF"
WEAPONS = ("revolver", "scattergun", "plasma", "visor")
ENEMIES = ("needle scout synth", "rust-cloaked raider", "broad teal armored ward synth",
           "rogue masked synth with white coat and amber circular core")


def key_art():
    compositions = (
        ("key-art", "Landscape 16:9 game title background. Place hunter on the far right, "
                    "occupying the rightmost third. Keep the left half dark, low contrast, "
                    "and clear with layered smoke and a softly visible ruined skyline."),
        ("key-art-portrait", "Portrait 2:3 game title background. Show hunter in upper middle "
                             "third looking sideways, with a ruined skyline, backlit by a "
                             "pale dusty sun. Lower half is dark and quiet for title and menu."),
    )
    for stem, framing in compositions:
        source = paint(RAW / f"{stem}.png",
                       "Paint original AAA science-fiction game key art, tactile high-end "
                       "digital oils, arresting chiaroscuro. A lone frontier bounty hunter "
                       "with a squared dark ceramic breathing helmet, two tiny mint lights, "
                       "weathered bronze armor, and ragged soot-black cape. Standing in the "
                       "shadow of an immense ruined concrete megastructure, layered distant "
                       "orange dust veiling the larger city. Keep the palette restrained: "
                       "oxide red, rust, dark graphite and pale gold with a hint of mint. "
                       "Specific crafted artifact detail in the helmet, atmospheric scale "
                       "beyond. No writing, logos, title, graphics, UI or frames. " + framing,
                       aspect="16:9" if stem == "key-art" else "2:3")
        artwork = Image.open(source).convert("RGB")
        artwork.thumbnail((1920, 1440), Image.Resampling.LANCZOS)
        artwork.save(OUT / f"{stem}.webp", quality=91)


def normal(src):
    return paint(RAW / f"{src.stem}_normal.png", references=(src,), mode="normals")


def belt_surfaces():
    ref = OUT / "key-art.webp"
    source = paint(RAW / "belt_surfaces.png",
                   "AAA sci-fi game texturing. Exactly four orthographic material swatches "
                   "in a 2x2 grid without borders or gutters. NO perspective, shadows or "
                   "lighting baked in. Top left: near-black weathered concrete with interrupted "
                   "board-formed ribs and exposed metal. Top right: weathered chalk limestone "
                   "cladding, big discolored geometric insets. Bottom left: patinated dark "
                   "bronze with scratched vertical maintenance ribs and sparse turquoise inlays. "
                   "Bottom right: gray-brown urban ground with broken asphalt, worn tram rail "
                   "grooves and soft drifts of ochre dust. Detailed digital oil storytelling "
                   "surfaces from the pictured world; low contrast without repetitive speckles.",
                   (ref,))
    for src, dest, suffix in ((source, OUT, ""), (normal(source), NORMALS, "_normal")):
        atlas = grid(Image.open(src), 2, 2, 512, 512)
        for i, name in enumerate(("basalt", "limestone", "bronze", "asphalt")):
            x, y = i % 2 * 512, i // 2 * 512
            atlas.crop((x,y,x+512,y+512)).convert("RGB").save(
                dest / f"{name}{suffix}.webp", quality=89)


def belt_loadout():
    source = paint(RAW / "belt_loadout.png",
                   "Perfect 2x2 same-size cell atlas of original-scifi FIRST PERSON shooter "
                   "weapon artwork. Pure flat #FF00FF background for chroma key. Each cell "
                   "is a separate view from the eyes of the same bounty hunter wearing "
                   "weathered dark armor gloves. Weapon emerges from bottom RIGHT, points "
                   "toward center vanishing point, strong foreshortening. See far more back "
                   "than side of weapon. In top left: long compact massive steel revolver "
                   "with engraved ceramic insets, metal cylinder and one small pale green "
                   "light on its rear sight. In top right: break-action twin-tube scattergun, "
                   "stubby square black housing and bright bronze muzzle. In bottom left: "
                   "a gloved ready-to-throw hand holding a mint plasma charge with a grid shell. "
                   "In bottom right: same hand activating a tiny mint scanner. Large shapes "
                   "and sharply rendered premium texture, tactile oil paint, material "
                   "contrast; no letters, UI, crosshair, shadows outside the object or borders. "
                   "Hands must touch only the bottom/right of their own cell, never other cells.",
                   (OUT / "key-art.webp", ASSETS / "style/hunter_design.webp"))
    grid(Image.open(source), 2, 2, 640, 480, key).save(OUT / "belt-loadout.webp", quality=91)


def belt_landmarks():
    source = paint(
        RAW / "belt_landmarks.png",
        "A strict 2x2 atlas of four original sci-fi environment props, each one separately "
        "silhouetted on absolutely flat #FF00FF backdrop, in the gritty painted concept art "
        "style of the reference. Keep each asset inside its square with a 5 percent margin "
        "all around. They must all read as structures, no humans or text whatsoever. Top left: "
        "rectangular maintenance hatch of graphite and bronze, pale mint sign strip, chunky "
        "cabling and mechanical sockets, FRONT orthographic view, upright. Top right: tall, "
        "slender crooked wayfinding tower with 3 copper signal lamps and ceramic backlit fins, "
        "front view. Bottom left: isolated low heap of debris, cracked slabs, twisted rebar, "
        "old conduits and dust, front side view with real depth. Bottom right: very wide "
        "derelict tram bridge span with broken oxidized rails, frayed cables hanging down, "
        "front elevation. Color naturally desaturated, rich glancing material details, "
        "opaque flat magenta background for chroma key, no floor shadows, grid lines or text.",
        (OUT / "key-art.webp",),
    )
    grid(Image.open(source), 2, 2, 512, 512, key).save(
        OUT / "belt-landmarks.webp", quality=92)
    grid(Image.open(normal(source)), 2, 2, 512, 512).convert("RGB").save(
        NORMALS / "belt-landmarks_normal.webp", quality=90)


def belt_opponents():
    poses = RAW / "belt_enemy_motion_guide.png"
    motion_guide(poses)
    opponents = (
        ("scout", "needle", "lean ivory machine, exposed black pistons, one bright turquoise eye"),
        ("raider", "rust-cloaked", "rust-cloaked masked scavenger, magnetic carbine, angular maroon cloth"),
        ("ward", "broad", "heavy dark teal riot shell, oversized pauldrons, amber visor and chest plates"),
        ("rogue", "rogue", "tall ivory-coated synth, ribbed black ceramic mask, glowing amber sternum"),
    )

    def opponent(entry):
        kind, design_name, look = entry
        source = paint(RAW / f"belt_{kind}_motion.png",
                       f"Paint a strict EXACT 4-column by 4-row 16-frame sprite atlas; every cell "
                       f"shows the SAME original full-body {kind}: {look}. Match the existing "
                       "enemy costume faithfully. Use the 4x4 diagram as positional and body pose "
                       "guide. Read left to right in each row. Row 1: idle then left contact, "
                       "left compression, left passing. Row 2: left lift, right contact, "
                       "right compression, right passing. Row 3: right lift, planted three-quarter "
                       "left pivot, planted three-quarter right pivot, weapon raising. "
                       "Row 4: firing brace aimed toward camera (no muzzle flash), stagger on hit, "
                       "buckling knees, collapsing onto the ground. The eight consecutive gait "
                       "frames are one cyclic run, alternate distinct articulated feet and knees "
                       "and arm counter-swing. Flat front three-quarter field of view, no camera "
                       "motion, exactly identical character proportions and scale in every frame, "
                       "boots on same baseline and figure fully inside its cell with space around "
                       "it. Premium textured illustration, visible silhouette. Perfectly flat "
                       "#FF00FF backdrop. No shadows, words, bars, effects, lines or scenery.",
                       (OUT / "key-art.webp", ASSETS / "style" / f"{design_name}_design.webp", poses))
        grid(Image.open(source), 4, 4, 256, 256, key).save(
            OUT / f"belt-{kind}-motion.webp", quality=90)
        grid(Image.open(normal(source)), 4, 4, 256, 256).convert("RGB").save(
            NORMALS / f"belt-{kind}-motion_normal.webp", quality=90)

    with ThreadPoolExecutor(max_workers=4) as pool:
        list(pool.map(opponent, opponents))


def colossus():
    ref = (OUT / "key-art.webp",)
    prompts = (
        ("colossus", "16:9 isolated ruined monumental statue, broad front three-quarter view. A fallen "
         "fifty-meter bronze human head tilted on its temple facing the viewer, half buried in fragments "
         "of colossal weathered stone and torn bronze armor, one vacant eye socket, fragmented crown; "
         "ancient derelict civic megastructure sculpture. One cohesive low, wide silhouette, opaque flat "
         "#FF00FF background, no outside shadows, no lettering.", "16:9"),
        ("dust-belt-kit", "Exactly 3 columns and 2 rows with six evenly spaced isolated game prop sprites "
         "on pure flat #FF00FF, no separators. Row 1: richly weathered bronze brutalist checkpoint gate "
         "trim in a broad horizontal canopy with small burnt amber lamps (no posts, front orthographic view); "
         "tall torn rust-red fabric banner with a cream abstract sun emblem; wrecked low-profile six-wheel "
         "dune utility rover in broad three-quarter side view. Row 2: tangled hanging cables like a dark U; "
         "dusty mound of rubble and rebar, broad and low; luminous amber sci-fi transit LED sign with "
         "two chevrons and a transit icon, no lettering. All separate, fit fully inside each grid cell. "
         "Paint chipped enamel and layered surface detail; no floors or outside shadows.", "3:2"),
    )

    def asset(entry):
        name, prompt, aspect = entry
        src = paint(RAW / f"{name}.png", "Paint premium original sci-fi video game concept art. " + prompt,
                    ref, aspect=aspect)
        for path, dest in ((src, OUT), (normal(src), NORMALS)):
            image = Image.open(path)
            color = dest == OUT
            if name == "dust-belt-kit":
                image = grid(image, 3, 2, 448, 448, key) if color else grid(image, 3, 2, 448, 448).convert("RGB")
            else:
                image = key(image) if color else image.convert("RGB")
                image.thumbnail((1600, 900), Image.Resampling.LANCZOS)
            image.save(dest / f"{path.stem}.webp", quality=92)

    with ThreadPoolExecutor(max_workers=2) as pool:
        list(pool.map(asset, prompts))


def design(name, prompt):
    reference = ASSETS / "style" / f"{name}_design.webp"
    if reference.exists():
        return reference
    raw = paint(RAW / f"{name}_design.png", prompt, aspect="16:9")
    sheet = Image.open(raw).convert("RGB")
    sheet.thumbnail((1536, 1536))
    sheet.save(reference, quality=90)
    return reference


def arena():
    plan = Image.open(ASSETS / "plan/map_plan.png").convert("RGB")
    prior = None
    for i, x in enumerate((0, 11)):
        prompt_guide = RAW / f"district_{i}_guide.png"
        guide(plan, x, 11, prompt_guide, prior)
        prior = paint(RAW / f"district_{i}.png", "Top-down orthographic environmental paintover "
                      "of the semantic floor-plan reference, exactly edge-to-edge with no frames. "
                      "Match all cell boundaries: dark squares are dark ruined rooftops, warm "
                      "terracotta and the colored spawn spots are all dusty roads. Remove all bright "
                      "guide colors. Match the reference painting's copper-black palette and "
                      "tactile distressed concrete. Keep prepainted left edge if present.",
                      (prompt_guide,))
        for src, dest in ((prior, OUT), (normal(prior), NORMALS)):
            Image.open(src).convert("RGB").resize((512, 512), Image.Resampling.LANCZOS).save(
                dest / f"{src.stem}.webp", quality=86)


def surfaces():
    source = paint(RAW / "surfaces.png", "A 2x2 game material atlas, four perfectly equal "
                   "seamless flat orthographic close-up terrain swatches, absolutely no margins, "
                   "no lines separating cells, no perspective and no text. Top left dark weathered "
                   "brutalist concrete facade with shallow vertical grooves and small corroded panel "
                   "seams; top right copper concrete with subtle geometric vents; bottom left "
                   "rusted deeply dark gridded steel facade with narrow cyan windows; bottom right "
                   "amber desert ground with crumbled dust and asphalt, subtle mid-value contrast. "
                   "Apply the style reference's very gritty painted weathering.")
    for src, dest in ((source, OUT), (normal(source), NORMALS)):
        atlas = grid(Image.open(src), 2, 2, 256, 256)
        for index, name in enumerate(("wall", "copper", "steel", "dust")):
            i, j = index % 2 * 256, index // 2 * 256
            suffix = "_normal" if dest == NORMALS else ""
            atlas.crop((i, j, i + 256, j + 256)).convert("RGB").save(
                dest / f"{name}{suffix}.webp", quality=86)


def characters():
    hero = design("hunter", "Turnaround design sheet for a sci-fi "
                 "bounty hunter wearing weathered brown armored gloves and a narrow glowing "
                 "teal visor. Four views in four columns: front, three-quarter, side, back. "
                 "No lettering. Full body in each panel. Flat solid #FF00FF background.")
    sheets = []
    with ThreadPoolExecutor(max_workers=4) as pool:
        for character in ENEMIES:
            slug = character.split()[0]
            sheets.append(pool.submit(design, slug,
                f"Single character design sheet: {character}. Four full-body standing views "
                "in 4 equal columns: front, three-quarter, side, back. No text. Original "
                f"weathered futuristic armor, isolated on perfectly flat {KEY} background."))
    guide_file = RAW / "enemy_pose_guide.png"
    render(guide_file)
    strip = paint(RAW / "opponents.png", "16 separate isolated full body enemy painted sprites "
                  "on EXACT 4x4 equally spaced grid and a uniform #FF00FF chroma background, "
                  "no shadows outside shapes, no text or boundaries. Each row is one identity "
                  "drawn from the corresponding character sheet after the pose guide. Row 1 needle "
                  "scout synth, row 2 rust-cloaked raider, row 3 armored teal ward synth, row 4 "
                  "white-coat amber-core rogue. Every row depicted facing camera. Each row follows "
                  "exact silhouettes in the pose grid: column 1 idle, column 2 stride left, "
                  "column 3 stride right, column 4 attacking. No cell overlap. Strongly lit silhouettes.",
                  (guide_file, *(job.result() for job in sheets)))
    grid(Image.open(strip), 4, 4, 256, 256, key).save(OUT / "opponents.webp", quality=87)
    grid(Image.open(normal(strip)), 4, 4, 256, 256).convert("RGB").save(
        NORMALS / "opponents_normal.webp", quality=88)
    guns = paint(RAW / "loadout.png", "Strict 2x2 grid #FF00FF background, paint four "
                 "FIRST PERSON VIEWMODEL separate posed objects seen from eyes looking "
                 "down pointing FORWARD into scene with near part on low right of each grid cell. "
                 "All assets isolated, with silhouette touching bottom but never touching top. "
                 "Top left dark sci-fi metal heavy revolver held by gloved right arm; top right "
                 "wide double-barrel futuristic scattergun held by both gloved arms; bottom left "
                 "cyan glowing spherical plasma capsule held in open gloved hand; bottom right "
                 "teal glowing compact scanner held in gloved hand. No text, no borders.", (hero,))
    grid(Image.open(guns), 2, 2, 512, 384, key).save(OUT / "loadout.webp", quality=88)
    grid(Image.open(normal(guns)), 2, 2, 512, 384).convert("RGB").save(
        NORMALS / "loadout_normal.webp", quality=88)


def effects():
    base = paint(RAW / "plasma_static.png", "One small cyan glowing plasma explosion core "
                 "centered with generous padding, crackled charged bright center and ragged cool "
                 "cyan edges, high contrast, #FF00FF solid chroma background, no text, no shadows.")
    tiles = Image.new("RGB", (1024, 1024), KEY)
    square = ImageOps.contain(Image.open(base).convert("RGB"), (256, 256))
    for y in range(4):
        for x in range(4):
            tiles.paste(square, (x * 256, y * 256))
    guide_file = RAW / "vfx_copy_grid.png"
    tiles.save(guide_file)
    strip = paint(RAW / "vfx.png", "Exact edge-to-edge 4 by 4 equally spaced frame atlas. "
                  "Only backgrounds of every cell in top 75 percent pure #FF00FF; no text/borders. "
                  "Gritty stylized sci-fi energy effects. 1 pale tiny muzzle spark, 2 golden large "
                  "muzzle starburst, 3 fading revolver flare, 4 small ember trail; 5 starting pale "
                  "scatter flash, 6 broad orange scatter blast, 7 smoky glowing scatter blast, "
                  "8 a few fading sparks; 9 tight cyan plasma charge, 10 large round cyan plasma "
                  "explosion, 11 expanding blue arc ring, 12 faint dissipating energy ring. Bottom "
                  "quarter pure black with four separate painted log-frequency spectrograms from "
                  "left to right matching revolver, scattergun, plasma, thermal visor. Each x axis "
                  "time advancing right; y log freq ascending from 80 to 14000 Hz. Revolver thin "
                  "bright white transient and fast low frequency decay. Scattergun dense amber "
                  "vertical transient and a short low tail. Plasma rises then booms with a long "
                  "low frequency tail. Visor delicate cyan rising bands from 0.3 to 2 kHz and "
                  "two small sharp beeps. Never draw coordinates, labels or text.", (guide_file,))
    atlas = grid(Image.open(strip), 4, 4, 256, 256, key)
    atlas.save(OUT / "vfx.webp", quality=86)
    grid(Image.open(normal(strip)), 4, 4, 256, 256).convert("RGB").save(
        NORMALS / "vfx_normal.webp", quality=86)
    audio = Image.open(strip)
    for n, (name, duration) in enumerate(zip(WEAPONS, (.35, .46, .76, .54))):
        box = (round(audio.width * n / 4), round(audio.height * .75),
               round(audio.width * (n + 1) / 4), audio.height)
        spectral = audio.crop(box)
        spectral.save(ASSETS / f"audio/{name}_spectrogram.png")
        synthesize(spectral, duration, ASSETS / f"audio/{name}.wav")


def generate(groups):
    jobs = dict(arena=arena, effects=effects, key_art=key_art, belt_surfaces=belt_surfaces,
                belt_loadout=belt_loadout, belt_opponents=belt_opponents, belt_landmarks=belt_landmarks,
                colossus=colossus)
    selected = list(groups or jobs)
    jobs.update(surfaces=surfaces, characters=characters)
    if "key_art" in selected:
        key_art()
        selected.remove("key_art")
    with ThreadPoolExecutor(max_workers=4) as pool:
        for result in pool.map(lambda name: jobs[name](), selected):
            pass


if __name__ == "__main__":
    import sys
    for directory in (RAW, OUT, NORMALS, ASSETS / "audio"):
        directory.mkdir(parents=True, exist_ok=True)
    generate(sys.argv[1:])
