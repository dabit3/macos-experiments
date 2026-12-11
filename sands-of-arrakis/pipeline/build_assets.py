import argparse
import json
from concurrent.futures import ThreadPoolExecutor, as_completed
from functools import partial
from hashlib import sha256

import numpy as np
from PIL import Image, ImageOps
from scipy.io import wavfile

from build_world import image_uri, open_rgb
from fal_client import ASSETS, CONFIG, FalClient
from pose_guides import render_pose_grid, render_worm_strip
from postprocess import slice_atlas
from spectrogram_to_audio import spectrogram_to_audio


CHARACTERS = {
    "hero": ("Fremen desert warrior in a dark weathered brutalist stillsuit with a burnt-orange "
             "cowl, hooked ivory crysknife, and a Holtzman shield belt with a tiny cobalt lamp"),
    "trooper_melee": ("Armored imperial melee trooper in charcoal segmented armor, crimson "
                      "pauldron and slit visor, with a short black melee blade and shield belt"),
    "trooper_ranged": ("Lean imperial scout in ivory-gray angular split cloak armor and amber "
                       "visor, carrying a compact fictional dart-lasgun rifle"),
    "trooper_heavy": ("Massive imperial juggernaut in black basalt armor with muted olive "
                      "inlays, a rectangular tower shield and chunky fictional stun-lance"),
    "sandworm": ("Colossal Arrakis sandworm with rust-brown ridged armored segments and a "
                 "deep circular maw lined with concentric ivory teeth, erupting through ochre sand"),
}
ACTION_POSES = {
    "hero": ("brace", "lunge", "recover", "idle"),
    "trooper_melee": ("brace", "lunge", "recover", "idle"),
    "trooper_ranged": ("aim", "aim", "recoil", "idle"),
    "trooper_heavy": ("brace", "brace", "lunge", "recover"),
}
ACTION_PROMPTS = {
    "hero": "gather into a guarded windup; deliberate low crysknife thrust; retract knife; recover",
    "trooper_melee": "draw blade back; slash forward; follow through; recover guarded stance",
    "trooper_ranged": "raise dart rifle; aim; recoil on firing; lower rifle",
    "trooper_heavy": "raise tower shield; lean into shield; thrust stun-lance forward; recover",
}
PROPS = {
    "spice_vein": (
        "A low isolated desert spice vent made of fractured ochre crust with violet-orange crystals.",
        "full saturated crystal clusters; hot orange-violet shimmer; dimmed partial crystal "
        "clusters; depleted dark crust with only faint purple fragments",
    ),
    "thumper": (
        "A freestanding brutalist Arrakis mechanical thumper with a tall ribbed iron piston "
        "on a circular dusty tripod base, small amber power light.",
        "piston raised; piston striking sand; circular amber dust shockwave expands; ring "
        "fades as piston resets",
    ),
    "vfx_combat": (
        "Stylized energy effects isolated without people, shadows or terrain; luminous painted "
        "edges wide and readable at small resolutions.",
        "blue Holtzman convex shield flash surrounded by blue plasma sparks; collapsing thin blue "
        "rings with cyan sparks; crimson slow-blade slash burst in a broad red arc; fading red "
        "slash arc reduced to a few embers",
    ),
}
SOUNDS = {
    "slow_blade": "A narrow streak glides from 200 Hz to 2.6 kHz and then cuts off; "
                  "a sharp 4–7 kHz transient at .32 s and a very short low tail.",
    "shield_bash": "One bright vertical impact between 110 Hz and 8 kHz at .10 s, with "
                   "ringing bands at 280 Hz, 560 Hz and 1.2 kHz that decay by .65 s.",
    "thumper_pulse": "Two dark mechanical pulses at .14 and .49 s, each with a dense horizontal "
                     "90–180 Hz band and a small 500 Hz stripe; little to no treble.",
    "spice_harvest": "Four short ascending chirps from 650 Hz through 900 Hz and 1.4 kHz to 2.8 kHz, "
                     "with a thin shimmering 5 kHz overtone and a quick magical decay.",
    "worm_roar": "A heavy broad long growl at 80–370 Hz, rising for .25 s and dropping with "
                 "irregular harmonics at 150–1100 Hz, and some diffuse 2.5 kHz grit.",
    "dash_sand": "Diffuse gritty swish between 600 Hz and 7 kHz that sweeps upward, "
                 "peaks around .25 s, and disappears into black by .65 s.",
}


def frame_directions(descriptions):
    return " ".join(f"Frame {i}: {pose.strip()}." for i, pose in enumerate(descriptions.split(";"), 1))


def cached_image(client, name, generate, fingerprint=None):
    path = client.raw_dir / f"{name}.png"
    key = path.with_suffix(".sha256")
    matches = fingerprint is None or (key.is_file() and key.read_text().strip() == fingerprint)
    regenerate = not (path.is_file() and matches)
    if regenerate:
        path = generate()[0]
    with Image.open(path) as image:
        image.verify()
    if regenerate and fingerprint is not None:
        key.write_text(fingerprint + "\n")
    return path


def turnaround(client, name, style):
    prompt = (
        "Production turnaround reference for an isometric 2.5D Arrakis desert game. Image 1 "
        "is painterly material and lighting reference only. Design: " + CHARACTERS[name] + ". "
        "Use one straight 4-column row, four equal square panels without drawn borders. "
        "Panel 1 front, panel 2 three-quarter front, panel 3 profile, panel 4 back. "
        "Preserve the same design, scale, materials and pale top-left gold light across all four views. "
        "Show the whole silhouette head to toe, centered and bottom aligned in each panel; "
        "no overlaps or clipping. Exactly solid flat RGB #FF00FF everywhere outside the object, "
        "no cast shadows on the matte, labels, numbers, words, ground plane or graphics."
    )
    return cached_image(client, f"{name}-turnaround", lambda: client.edit(
        f"{name}-turnaround", prompt, [style], aspect_ratio="4:1", resolution="1K",
        background="opaque", thinking_level="minimal",
    ))


def pose_reference(name):
    if name == "sandworm":
        return render_worm_strip()
    return render_pose_grid(("stride", "idle", "return_stride", "idle") + ACTION_POSES[name], 4)


def character_sheet(client, name, style, design):
    guide = pose_reference(name)
    guide.save(client.raw_dir / f"{name}-pose-guide.png")
    worm = name == "sandworm"
    movement = (
        "a low mound starts to break; the worm pushes its armored head above the sand; "
        "the massive ribbed worm towers and opens its circular maw; the worm tips forward "
        "and sinks in a trailing plume"
        if worm else "left foot forward; passing pose; right foot forward; passing pose; " + ACTION_PROMPTS[name]
    )
    layout = ("one row of four equal square cells" if worm else
              "two rows of four identical cells: top row movement, bottom row action")
    prompt = (
        f"Paint a game animation sprite sheet of {CHARACTERS[name]}. Use {layout}. "
        "IMAGE 1 supplies the game style; IMAGE 2 is the approved design, same character and gear "
        "in every frame; IMAGE 3 gives the frame grid and poses, not the final appearance. "
        "Fixed 3/4 isometric game camera looking slightly downward, subject facing screen right "
        "toward the viewer, matching scale and bottom-center anchor at 91% height in every cell. "
        + frame_directions(movement) +
        " Keep each head, weapon, foot and plume fully within its own cell, with breathing space. "
        "Gold edge lights on dark shapes; readable miniature silhouette. Flat, uniform, opaque "
        "RGB #FF00FF outside the subject including in negative spaces. No labels, numbers, "
        "dividers, floor, scenery, extra people or dropped shadows on magenta."
    )
    return cached_image(client, f"{name}-animation", lambda: client.edit(
        f"{name}-animation", prompt, [style, image_uri(open_rgb(design)), image_uri(guide)],
        aspect_ratio="4:1" if worm else "21:9", resolution="1K", background="opaque",
    ))


def prop_sheet(client, name, style):
    description, frames = PROPS[name]
    prompt = (
        "Paint one painterly isometric game sprite sheet, exactly 4 evenly spaced frames "
        "in 1 row. Image 1 is style and sunlight reference only. " + description + " "
        + frame_directions(frames) +
        " Fixed camera, scale, and center across every frame; anchor bottom center at 91% "
        "height. Wide clear margins and no clipping. For the matte use flat uniform RGB #FF00FF "
        "outside sprite silhouettes; no tinted haze on matte, text, digits, panel border, or UI."
    )
    return cached_image(client, f"{name}-animation", lambda: client.edit(
        f"{name}-animation", prompt, [style], aspect_ratio="4:1", resolution="1K", background="opaque",
    ))


def make_atlas(name, painted):
    sheet = open_rgb(painted)
    rows = 2 if name in ACTION_POSES else 1
    sheet = ImageOps.expand(sheet, (0, 0, -sheet.width % 4, -sheet.height % rows),
                            fill=CONFIG["palette"]["chroma_key"])
    atlas, metadata = slice_atlas(sheet, 4, rows, CONFIG["resolution"]["sprite_frame"])
    atlas.save(ASSETS / "processed" / f"{name}_atlas.png")
    (ASSETS / "processed" / f"{name}_atlas.json").write_text(json.dumps(metadata, indent=2) + "\n")
    return atlas


def make_normals(client, name, atlas):
    humanoid = name in ACTION_POSES
    size = (atlas.width, atlas.width) if humanoid else atlas.size
    offset = (size[1] - atlas.height) // 2
    opaque = Image.new("RGB", size, "#303030")
    opaque.paste(atlas.convert("RGB"), (0, offset), atlas.getchannel("A"))
    source = image_uri(opaque)
    raw = cached_image(client, f"{name}-normal", lambda: client.dense_perception(
        f"{name}-normal", source, aspect_ratio="1:1" if humanoid else "4:1",
        resolution="1K", prompt="Pixel-aligned camera-space surface normals for every sprite "
        "in this sheet. Preserve the exact positions and outlines. Ignore painted colors and "
        "shadows; treat the empty dark-gray matte as flat positive camera Z.",
    ), fingerprint=sha256(source.encode("ascii")).hexdigest())
    normal = open_rgb(raw).resize(size, Image.Resampling.BILINEAR)
    normal = normal.crop((0, offset, atlas.width, offset + atlas.height))
    normal.putalpha(atlas.getchannel("A"))
    normal.save(ASSETS / "normals" / f"{name}_normal.png")
    return normal.size


def remove_spectrogram_frame(image):
    bright = np.asarray(image.convert("L")) > 175

    def margins(lines):
        wide = lines.mean(axis=1) > .97
        return next((i for i, row in enumerate(wide[:len(wide) // 10]) if not row), 0)

    top, bottom = margins(bright), margins(bright[::-1])
    left, right = margins(bright.T), margins(bright.T[::-1])
    if top and bottom and left and right:
        return image.crop((left, top, image.width - right, image.height - bottom))
    return image


def make_sound(client, name):
    prompt = (
        "Paint the raw magnitude raster of a short Arrakis sound effect for audio synthesis. "
        "This is a data image, not illustration, graph poster, or interface. Pure #000000 "
        "background, white and grayscale ONLY. Horizontal time is exactly 0.0 s at the left "
        "edge to 0.8 s at the right edge. Vertical position is logarithmic frequency: 80 Hz "
        "at the bottom edge, 280 Hz at 25%, 1.06 kHz at 50%, 3.8 kHz at 75%, and 14 kHz "
        "at the top edge. Brighter pixels are louder. Leave unused frequencies pure black. "
        + SOUNDS[name] + " No labels, axes, borders, grids, decoration, or margins."
    )
    path = cached_image(client, f"{name}-spectrogram", lambda: client.generate(
        f"{name}-spectrogram", prompt, aspect_ratio="4:1", resolution="1K",
        background="opaque", thinking_level="minimal",
    ))
    with Image.open(path) as spec:
        rate, wave = spectrogram_to_audio(
            remove_spectrogram_frame(spec), .8, fft_size=2048, frequency_scale="log"
        )
    if not wave.any():
        raise ValueError(f"{name} spectrogram rendered a silent waveform")
    wavfile.write(ASSETS / "audio" / f"{name}.wav", rate, wave)
    return len(wave), rate


def run_jobs(pool, jobs, failures):
    pending = {pool.submit(job): name for name, job in jobs.items()}
    results = {}
    for future in as_completed(pending):
        name = pending[future]
        try:
            results[name] = future.result()
        except Exception as exc:
            failures.append((name, str(exc)))
            print(f"{name}: FAILED: {exc}", flush=True)
        else:
            print(f"{name}: complete", flush=True)
    return results


def build_assets(client, selected):
    for directory in (client.raw_dir, *(ASSETS / part for part in ("processed", "normals", "audio"))):
        directory.mkdir(parents=True, exist_ok=True)
    style = open_rgb(ASSETS / "style" / "style_key.png")
    style.thumbnail((1280, 1280))
    style_ref = image_uri(style, "JPEG", quality=89)
    failures = []
    with ThreadPoolExecutor(max_workers=4) as pool:
        initial = {
            **{f"design:{name}": partial(turnaround, client, name, style_ref)
               for name in CHARACTERS if name in selected},
            **{f"sprite:{name}": partial(prop_sheet, client, name, style_ref)
               for name in PROPS if name in selected},
            **{f"audio:{name}": partial(make_sound, client, name)
               for name in SOUNDS if name in selected},
        }
        first = run_jobs(pool, initial, failures)
        animation = run_jobs(pool, {
            name: partial(character_sheet, client, name, style_ref, first[f"design:{name}"])
            for name in CHARACTERS if f"design:{name}" in first
        }, failures)
        animation.update({name: first[f"sprite:{name}"] for name in PROPS if f"sprite:{name}" in first})
        atlases = run_jobs(pool, {
            name: partial(make_atlas, name, path) for name, path in animation.items()
        }, failures)
        run_jobs(pool, {
            f"normal:{name}": partial(make_normals, client, name, atlas)
            for name, atlas in atlases.items()
        }, failures)
    if failures:
        raise SystemExit(f"{len(failures)} asset jobs failed; rerun to reuse successful raw images")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Build fal character, VFX, prop, and sound assets")
    options = tuple((*CHARACTERS, *PROPS, *SOUNDS))
    parser.add_argument("--only", nargs="+", choices=options, default=options)
    args = parser.parse_args()
    build_assets(FalClient(), set(args.only))
