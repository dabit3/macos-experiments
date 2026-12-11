import argparse
import json
from concurrent.futures import ThreadPoolExecutor

import numpy as np
from PIL import Image, ImageDraw
from scipy.io import wavfile

from fal_client import CONFIG, STYLE_KEY, image_uri, run, save_png
from postprocess import pack_grid
from spectrogram_to_audio import reconstruct

ASSETS = STYLE_KEY.parent.parent
KEY = CONFIG["chroma_key"]
CELL = 256
GUTTER = 6
VFX = {
    "vfx_cloak": (0.5, "A vertically oriented aqua refraction field, thin glass-like broken outline.",
                  ("Tiny refracted slivers appear along the center, transparent empty interior.",
                   "The slim vertical outline curls outward into a broken aqua refraction field.",
                   "Peak: a tall ripple of layered glass arcs and cyan edge highlights, no solid fill.",
                   "Two thin fading cyan shards remain at opposite sides of the vertical ripple.")),
    "vfx_hack": (0.55, "A lavender-and-teal cyber intrusion targeting sigil made of circuitry.",
                 ("A few small square network nodes wink on near the center.",
                  "Segmented circuit traces connect the nodes in a partial circular lock.",
                  "Peak: a bright violet circular EMP lock with aqua digital traces and square sparks.",
                  "The lock dissolves into a handful of faint disconnected square fragments.")),
    "vfx_slash": (0.4, "A razor-thin crescent energy trail from a rightward katana attack.",
                  ("A short narrow ice-white crescent arcs upward on the right.",
                   "The arc lengthens rapidly forward into a curved cyan blade trail.",
                   "Peak: a long bright ice-white cutting crescent, cyan edge and short trailing filaments.",
                   "A thin broken blue crescent fades into two short slivers.")),
    "vfx_muzzle": (0.3, "A short horizontal amber-pale-blue flash pointing right, anchored left of center.",
                   ("A tiny pale amber ignition point appears just left of center.",
                    "The bright point stretches to the right in a tight asymmetric starburst.",
                    "Peak: an intense white-yellow point sprays three narrow orange needles to the right.",
                    "Leave just a dim blue-amber spark and a small fading orange streak.")),
}
SFX = {
    "sfx_cloak": (0.5,
                  "0–14%: a faint narrow aqua ribbon near 700–900 Hz wakes up from black. "
                  "14–44%: the main glassy ribbon rises continuously from 900 Hz to 3.5 kHz, "
                  "with a soft doubled line one octave higher. 44–52%: a tight bright glint "
                  "at 3.5–7 kHz; 52–87%: the ribbon bends back down to 1.1 kHz and fades. "
                  "38–77%: a few tiny pale dots between 7 and 11 kHz. 87–100%: fade to black."),
    "sfx_hack": (0.55,
                 "5–20%: bright flat 800 Hz bar with faint 1.6 kHz harmonic. 21–35%: a second "
                 "precise bar at 1.3 kHz; 36–49%: a third bar at 2.1 kHz. 51–54%: one hard "
                 "white vertical spike from 250 Hz to 8 kHz for an EMP lock. 54–94%: a deep "
                 "resonant pair of fading bars near 165 and 345 Hz, plus a dim 2.1 kHz tail."),
    "sfx_katana": (0.4,
                  "3–30%: thin swept band starts at 350 Hz, rises to 1.3 kHz and increases in brightness. "
                  "29–54%: widening diagonal fan of blue-white comb lines moving from 1.3 kHz to 6 kHz. "
                  "53–57%: razor-bright tight vertical transient spanning 650 Hz to 13 kHz. "
                  "57–90%: rapidly dimming metallic trails near 3.1, 5.3 and 8.2 kHz."),
    "sfx_smg": (0.3,
                "5–11%: tight bright white broad-band crack across 400 Hz to 11 kHz with very steep sides. "
                "8–37%: strong low punch from 115 to 330 Hz, brightest earliest and falling quickly. "
                "13–51%: dull descending band from 1.5 kHz to 570 Hz. 25–66%: just a faint "
                "grainy high-frequency residue around 2.5–4.5 kHz. Last third nearly black."),
    "sfx_alert": (0.45,
                  "7–34%: abrupt bright horizontal line at 1.6 kHz, with thinner harmonic at 3.2 kHz. "
                  "34–43%: black gap. 43–74%: equally abrupt slightly higher line at 2.45 kHz, with "
                  "thin harmonic at 4.9 kHz. 74–91%: second tone narrows and fades in place. "
                  "Keep the two clean tones distinct with no broadband noise."),
    "sfx_vault": (0.35,
                  "9–14%: short warm boot-impact stripe from 95 to 760 Hz. 12–45%: descending "
                  "low thud band from 310 Hz to 105 Hz, losing brightness quickly. 27–68%: "
                  "thin bright servo ribbon zips upward from 620 Hz to 2.6 kHz, then falls to "
                  "1.4 kHz by 81%. 68–91%: faint narrow metallic harmonic near 4.2 kHz."),
}
SEEDS = {name: 201 + index * 3 for index, name in enumerate((*VFX, *SFX))}


def existing_png(path):
    if not path.is_file():
        return False
    with Image.open(path) as image:
        if image.format != "PNG":
            raise ValueError(f"{path} is not a PNG")
        image.verify()
    print(f"Reused {path.name}", flush=True)
    return True


def generate_png(operation, payload, path):
    result = run(CONFIG["endpoints"][operation], {
        "resolution": CONFIG["resolution"],
        **payload,
    })
    image = result["image"] if operation == "dense_perception" else result["images"][0]
    width, height = save_png(image, path)
    print(f"Generated {path.name}: {width} × {height}", flush=True)


def seed_grid(name):
    tile = Image.new("RGB", (CELL, CELL), KEY)
    draw = ImageDraw.Draw(tile)
    if name == "vfx_cloak":
        draw.arc((72, 23, 182, 233), 98, 256, fill="#74e4ef", width=5)
        draw.arc((75, 22, 190, 229), 277, 73, fill="#b9fafb", width=6)
        draw.arc((85, 41, 174, 215), 17, 70, fill="#42adb7", width=4)
    elif name == "vfx_hack":
        for angle in (0, 90, 180, 270):
            draw.arc((62, 62, 194, 194), angle + 13, angle + 69, fill="#c8a5fc", width=8)
        for x, y in ((66, 118), (119, 66), (181, 119), (118, 181)):
            draw.rectangle((x, y, x + 14, y + 14), fill="#88f9ed")
    elif name == "vfx_slash":
        draw.arc((54, 48, 208, 193), 281, 41, fill="#adf6ff", width=12)
        draw.arc((46, 46, 207, 194), 290, 24, fill="#f1ffff", width=4)
    elif name == "vfx_muzzle":
        draw.polygon([(76, 128), (109, 124), (108, 110), (128, 119), (192, 128),
                      (128, 137), (107, 147), (110, 133)], fill="#ffd385")
        draw.polygon([(82, 128), (114, 122), (162, 128), (115, 133)], fill="#fff4d8")
    else:
        raise ValueError(f"Unknown VFX seed: {name}")
    grid = Image.new("RGB", (CELL * 4, CELL), KEY)
    for index in range(4):
        grid.paste(tile, (CELL * index, 0))
    return grid


def pack_vfx(name, source_path, normal_path, assets):
    with Image.open(source_path) as source, Image.open(normal_path) as normal:
        if abs(source.width / source.height / (normal.width / normal.height) - 1) > 0.02:
            raise ValueError(f"{name}: albedo and normals must have identical framing")
        image, frames = pack_grid(source, 4, 1, (CELL, CELL), gutter=GUTTER,
                                  edge_despill=True, protect_interior=False)
        normals, _ = pack_grid(normal, 4, 1, (CELL, CELL), gutter=GUTTER, chroma=None)
    alpha = image.getchannel("A")
    masked = Image.new("RGBA", normals.size)
    masked.paste(normals, mask=alpha.point([0] + [255] * 255))
    masked.putalpha(alpha)
    duration, _, _ = VFX[name]
    for frame in frames:
        x = frame["x"]
        y = frame["y"]
        mask = alpha.crop((x, y, x + CELL, y + CELL))
        if mask.getextrema()[1] == 0:
            raise ValueError(f"{name}: empty effect frame at {x},{y}")
        frame.update(duration_ms=duration * 250,
                     pivot={"x": round(CELL * 0.32) if name == "vfx_muzzle" else CELL // 2,
                            "y": CELL // 2})
    output = assets / "processed" / "vfx"
    normal_output = assets / "normals" / "vfx"
    output.mkdir(parents=True, exist_ok=True)
    normal_output.mkdir(parents=True, exist_ok=True)
    image_name, normal_name = f"{name}.png", f"{name}_normal.png"
    image.save(output / image_name)
    masked.save(normal_output / normal_name)
    (output / f"{name}.json").write_text(json.dumps({
        "image": image_name, "normal": normal_name, "width": image.width, "height": image.height,
        "columns": 4, "rows": 1, "duration": duration, "frames": frames,
    }, indent=2) + "\n")
    print(f"Packed {name}: {image.width} × {image.height} RGBA, 4 frames, matched normal alpha", flush=True)


def build_vfx(name, style, assets):
    raw = assets / "raw" / "vfx"
    raw.mkdir(parents=True, exist_ok=True)
    seed_path = raw / f"{name}_seed.png"
    if not seed_path.is_file():
        seed_grid(name).save(seed_path)
    sheet = raw / f"{name}_sheet.png"
    normal = raw / f"{name}_sheet_normal.png"
    if not existing_png(sheet):
        _, description, frames = VFX[name]
        numbered = "\n".join(f"{index}. {frame}" for index, frame in enumerate(frames, 1))
        generate_png("edit", {
            "image_urls": [image_uri(seed_path), style],
            "prompt": f"""Paint a game-ready 2D VFX animation sprite strip at exactly 4:1 aspect.
Reference 1 tiles the same seeded effect in four equal cells, to anchor shape and position.
Reference 2 is the cyberpunk key painting; use only its painterly material and neon language.
Effect: {description}
Depict exactly four complete frames left to right; each frame is contained in one quarter
of the image. Keep the same effect origin as the source. Keep generous empty margins within
each cell, even at the peak. No guides, no UI, no text, no game world, no actor, no physical weapon.
Onset, build, peak, decay (use no frame numbers in the returned art):
{numbered}
The background of every cell, including all gutters and empty spaces, must be flat solid
{KEY}. Do not put shading or bloom across the background. Keep arcs and particles light cyan,
electric lavender or warm amber exactly where specified; never paint the effect in key magenta.
Use lit edges against crisp silhouettes with space between filaments.""",
            "aspect_ratio": "4:1", "output_format": "png", "num_images": 1, "seed": SEEDS[name],
        }, sheet)
    if not existing_png(normal):
        generate_png("dense_perception", {
            "image_url": image_uri(sheet), "task": "surface_normals", "aspect_ratio": "4:1",
            "prompt": "Camera-space RGB normals for the four identical-position drawing cells. "
                      "Use softly beveled surfaces for the painted effect shapes. Do not translate, "
                      "resize, reframe or redraw the shapes. Magenta is empty background.",
            "seed": SEEDS[name] + 1,
        }, normal)
    pack_vfx(name, sheet, normal, assets)


def build_sfx(name, assets):
    duration, description = SFX[name]
    audio = assets / "audio"
    source = audio / "spectrograms" / f"{name}.png"
    if not existing_png(source):
        generate_png("generate", {
            "prompt": f"""Paint a clean data image of an AUDIO SPECTROGRAM ONLY for a short video-game
sound, covering exactly {duration:g} seconds. Flat pure black #000000 background. It is not a graph
illustration; no letters, numbers, axes, logos, borders, grid, horizontal reference lines, equalizer
bars, UI, vignette, paper texture or scenery. The plot must fill the complete edge-to-edge image.
X is linear time: left edge 0%, right edge 100%. Y is strictly LOG frequency: bottom 80 Hz,
roughly one third up 450 Hz, halfway up about 1 kHz, roughly two thirds up 2.5 kHz, and top
14 kHz. Pixel brightness is magnitude: cyan and white bright where a tone is audible; pure black
elsewhere. Render the following regions on that coordinate system with distinct opaque strokes
at least several pixels thick, and leave the remaining canvas black:
{description}""",
            "aspect_ratio": "16:9", "output_format": "png", "num_images": 1, "seed": SEEDS[name],
        }, source)
    with Image.open(source) as image:
        waveform = reconstruct(image, duration, seed=SEEDS[name])
    rms = float(np.sqrt(np.mean(waveform ** 2)))
    if not np.isfinite(rms) or rms <= 0:
        raise ValueError(f"{name}: painted spectrogram reconstructed as silence")
    rate = CONFIG["spectrogram"]["sample_rate"]
    wavfile.write(audio / f"{name}.wav", rate, np.rint(waveform * 32767).astype(np.int16))
    print(f"Synthesized {name}: {duration:.2f}s mono PCM at {rate} Hz, RMS {rms:.4f}", flush=True)


def main():
    parser = argparse.ArgumentParser(description="Build reusable Section 9 effects and painted audio.")
    parser.add_argument("--only", action="append", choices=(*VFX, *SFX),
                        help="Build only this asset; repeat to select several")
    args = parser.parse_args()
    names = tuple(dict.fromkeys(args.only or (*VFX, *SFX)))
    style = image_uri(STYLE_KEY) if any(name in VFX for name in names) else None
    with ThreadPoolExecutor(max_workers=min(len(names), 8)) as workers:
        futures = [
            workers.submit(build_vfx, name, style, ASSETS)
            if name in VFX else workers.submit(build_sfx, name, ASSETS)
            for name in names
        ]
        for future in futures:
            future.result()


if __name__ == "__main__":
    main()
