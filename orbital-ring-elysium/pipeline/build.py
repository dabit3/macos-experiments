import argparse
import json
from concurrent.futures import ThreadPoolExecutor

from PIL import Image

from chunk_stitcher import chunks, save_plan, stitch
from fal_client import ASSETS, render, style
from pose_guides import guide
from postprocess import grid, key, pack
from spectrogram_to_audio import reconstruct

RAW = ASSETS / "raw"
PROCESSED = ASSETS / "processed"
NORMALS = ASSETS / "normals"
AUDIO = ASSETS / "audio"

ENTITIES = (
    ("exo", "Amber and ochre reinforced salvage exosuit, dark titanium joints, compact right-arm rail device, turquoise chest and shoulder lights"),
    ("scout", "Hovering squat scout security machine, angular graphite shell, white panels, two violet lift pods and red single optical sensor"),
    ("turret", "Small ground-based ivory and orange security turret on two broad feet, dark optics, twin scarlet barrel lamps"),
    ("warden", "Tall broad ivory and antique-gold heavy security automaton, orange red rectangular visor, heavy gauntlets and black ceramic joints"),
)
ABILITIES = (
    ("punch", "amber crescent shockwave", "bass impact at 15%, ragged amber rumble falling from 700 Hz to 80 Hz"),
    ("rail", "straight electric cyan plasma bolt with white core", "needle-bright broadband crack at 9%, quick cyan descending whine from 9 kHz to 2 kHz"),
    ("shield", "circular mint energy membrane and ring", "three parallel mint harmonic tones blooming from 400 to 1100 Hz, then dissolving"),
    ("hack", "lavender expanding digital scan ring and broken arcs", "three stepped violet chirps between 800 Hz and 4 kHz, final wide dissolving burst"),
)


def normal(image, aspect="auto"):
    return render("normal", RAW / f"{image.stem}_normal.png",
                  "Camera-space RGB surface normals only, aligned exactly to source composition. Preserve footprint and broad bevels. The empty background is flat.", (image,), aspect)


def world(reference, workers):
    plan = save_plan()
    images = chunks(plan, reference)
    normals = list(workers.map(normal, images))
    stitch(images, PROCESSED / "arena.webp")
    stitch(normals, NORMALS / "arena_normal.webp", normal=True)


def character(reference, index, entity):
    label, description = entity
    design = render("edit", RAW / f"{label}_design.png", f"""
Character turnaround for a painterly tactical action game using the reference's material treatment and design language.
{description}. Four equal columns, camera shows front, 3/4, side, back respectively.
All silhouettes isolated, no overlap, solid uniform #FF00FF pure magenta backdrop, no shadows under feet, no typography, no dividers.
""", (reference,), "4:1")
    pose = RAW / f"{label}_pose.png"
    guide(pose, index)
    sheet = render("edit", RAW / f"{label}_motion.png", f"""
Draw a polished four-frame walking cycle of a single game sprite. Character identity from second image: {description}.
Use each pose in the third image exactly, one fully isolated figure in the center of each quarter of the image,
in near-overhead three-quarter view facing right, as seen from above, consistent size. Follow high definition painterly
style in first image. Solid uniform #FF00FF background, no shadows on background, no typography, no dividers,
wide strip with four equal square cells, centered full-body sprites with generous space around every sprite.
""", (reference, design, pose), "4:1")
    return sheet, normal(sheet, "4:1")


def characters(reference, workers):
    results = list(workers.map(lambda pair: character(reference, *pair), enumerate(ENTITIES)))
    pack([r[0] for r in results], [r[1] for r in results],
         PROCESSED / "actors.webp", NORMALS / "actors_normal.webp")


def effects(reference):
    plate = render("edit", RAW / "effects_base.png", """
Generate an isolated VFX static design strip for the reference style. Four equal square cells in a row,
containing only the following centered isolated effects respectively: amber crescent shockwave,
a horizontal electric cyan plasma stroke with white core, mint circular energy dome, lavender digital scan ring.
Pure uniform #FF00FF flat magenta background, no words, margins, or panel lines.
""", (reference,), "4:1")
    guide_path = RAW / "effects_frames_guide.png"
    layout = Image.new("RGB", (1024, 1024))
    with Image.open(plate) as image:
        for row, cell in enumerate(grid(image, 4, 1)):
            for col in range(4):
                layout.paste(cell.resize((256, 192)), (col * 256, row * 192))
    layout.save(guide_path)
    sound_notes = "\n".join(f"Row {i + 1} = {effect}; bottom spectrogram panel {i + 1} = {sound}."
                            for i, (_, effect, sound) in enumerate(ABILITIES))
    animation = render("edit", RAW / "effects_motion.png", f"""
Paint a production VFX spritesheet with the exact guide layout (second image). First image is style only.
Top 75%: 4 by 4 grid, each row is a different effect, pure uniform #FF00FF backdrop where transparent.
Numbered cells left to right in each row: 1. Small ignition; 2. Strongest full effect; 3. Expansion into sparse wisps;
4. Thin fading afterimage. No borders, no frames, no words, don't write numbers.
Bottom 25%: four side-by-side equal square painted spectrograms on pure black background. Time left to right, 0.68 seconds.
Frequency is log scale bottom 80 Hz to top 14 kHz. Brightness is magnitude, give strong clear major bands and faint harmonics.
{sound_notes}
""", (reference, guide_path), "1:1")
    mapped = normal(animation, "1:1")
    atlas = Image.new("RGBA", (512, 512))
    n_atlas = Image.new("RGB", atlas.size, (128, 128, 255))
    with Image.open(animation) as image, Image.open(mapped) as nmap:
        cut = round(image.height * 0.75)
        top = image.crop((0, 0, image.width, cut))
        n_top = nmap.crop((0, 0, nmap.width, round(nmap.height * .75)))
        for i, (cell, n_cell) in enumerate(zip(grid(top, 4, 4), grid(n_top, 4, 4))):
            xy = (i % 4 * 128, i // 4 * 128)
            atlas.paste(key(cell).resize((128, 128), Image.Resampling.LANCZOS), xy)
            n_atlas.paste(n_cell.resize((128, 128), Image.Resampling.LANCZOS), xy)
        for i, (cell, ability) in enumerate(zip(grid(image.crop((0, cut, image.width, image.height)), 4, 1), ABILITIES)):
            name = ability[0]
            cell.save(AUDIO / f"{name}_spectrogram.png")
            reconstruct(cell, AUDIO / f"{name}.wav", i)
    atlas.save(PROCESSED / "effects.webp", "WEBP", quality=92)
    n_atlas.save(NORMALS / "effects_normal.webp", "WEBP", quality=94)


def metadata():
    data = dict(cell=128, columns=4, actors=[label for label, _ in ENTITIES],
                effects=[label for label, _, _ in ABILITIES])
    (PROCESSED / "atlas.json").write_text(json.dumps(data, indent=2) + "\n")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("phase", choices=["all", "style", "world", "characters", "effects"], default="all", nargs="?")
    phase = parser.parse_args().phase
    for directory in (RAW, PROCESSED, NORMALS, AUDIO, ASSETS / "plan", ASSETS / "style"):
        directory.mkdir(parents=True, exist_ok=True)
    reference = style()
    with Image.open(reference) as image:
        image.thumbnail((1280, 720), Image.Resampling.LANCZOS)
        image.save(PROCESSED / "cover.webp", "WEBP", quality=88)
    with ThreadPoolExecutor(max_workers=4) as workers:
        if phase in ("all", "world"):
            world(reference, workers)
        if phase in ("all", "characters"):
            characters(reference, workers)
        if phase in ("all", "effects"):
            effects(reference)
    metadata()


if __name__ == "__main__":
    main()
