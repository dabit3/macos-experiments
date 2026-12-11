import argparse
import json
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image, ImageColor, ImageOps
from scipy.ndimage import distance_transform_edt

from build_characters import existing_png, paint
from fal_client import CONFIG, STYLE_KEY, image_uri
from postprocess import remove_chroma

ASSETS = STYLE_KEY.parent.parent
KEY = CONFIG["chroma_key"]
KEY_PROMPT = (
    f"Isolate the artwork on absolutely flat, solid RGB {KEY}, edge to edge outside the artwork. "
    "No ground, cast shadow, reflections in the background, gradients, plate or supporting scenery. "
    "No saturated fuchsia in the foreground; use muted plum for violet accents. Crisp, well-separated edges."
)
ART = {
    "bg_skyline": (
        (1920, 1080), "16:9", 90210,
        "Paint an original panoramic background plate: the FAR skyline of a flooded Kowloon at midnight, "
        "for a side-scrolling cyberpunk action game. Match the palette and painterly brush texture of the "
        "supplied style key, not its composition. Massive brutalist server megastructures recede into humid, "
        "layered midnight-teal haze. Sparse plum and cold cyan holographic signs, shafts of rain and pinprick "
        "windows establish immense scale. Shape the architecture with soft value separation and leave the lower "
        "quarter dark with deep atmospheric perspective so brighter foreground catwalks remain instantly readable. "
        "Architectural elevation with depth, no hero, no foreground platform, no UI or overlaid lettering. "
        "Compose the outer edges as quiet silhouettes in complementary mist so the plate works during a slow pan.",
    ),
    "title_logo": (
        (1024, 384), "3:2", 90211,
        'Design a bespoke game title lockup, spelling precisely "SECTION 9" above "GHOST PROTOCOL". No other text. '
        "Flat front-facing orthographic view. Make SECTION 9 a memorable, proprietary-looking silhouette "
        "of heavy extended angular letterforms, with a few stencil cuts and a distinctive numeral 9. "
        "Brushed titanium, dark cut recesses, narrow cyan edge light, and one restrained plum chromatic offset. "
        "The subtitle is smaller but optically letterspaced and unambiguously legible, in cold off-white. "
        "The attitude is premium tactical stealth cover art, not a sports logo, neon sign or SaaS masthead. "
        "No reference-game logos or shapes copied. Design for a shallow wide horizontal lockup about 2.7:1 "
        "centered with ample empty key-color margins.",
    ),
    "hud_portrait": (
        (256, 256), "1:1", 90212,
        "A hand-painted HUD portrait bust of exactly the operative in the character reference. Keep the distinct "
        "cyan optic visor and dark stealth collar, graphite armor with selective teal and steel rim lighting, "
        "and cool rain reflections. Focus on the silhouette of the helmet and shoulders, three-quarter turn, "
        "with the visor as the center of interest at 48px. Deliberate graphic brushwork; clear values, "
        "not a photograph. No border, insignia, text or scene. Keep the entire bust within the square.",
    ),
    "ability_icons": (
        (1024, 256), "4:1", 90213,
        "Four bespoke painted action glyphs for this game's HUD, in exactly four equal, imaginary square cells "
        "in one horizontal row. Centers at 12.5%, 37.5%, 62.5%, and 87.5% of the image width. "
        "No marks crossing cells; all four icons have equal visual weight and at least 15% clear padding "
        "on each side in each cell. From left to right: (1) one sweeping crescent of a steel katana slash with "
        "a cold white cutting edge; (2) a compact suppressed cyber-SMG horizontal profile with an obvious "
        "suppressor, angled grip and one cyan strip; (3) a masked phantom face with an interrupted refractive "
        "optic ring; (4) a radial neural circuit interrupted by a central EMP spike. Distinct silhouettes with "
        "high-contrast painterly cel highlights, ink-black recesses, teal optics and hints of muted plum. "
        "They must read at 32px. No letters, labels, digits, borders, cell panels, boxes, or UI mockup.",
    ),
    "victory_banner": (
        (1024, 256), "3:2", 90214,
        'A premium cyberpunk stealth-game mission-complete banner spelling exactly "EXTRACTION COMPLETE", '
        "no other text. One line of sharply cut brushed-alloy lettering with a cyan edge highlight, "
        "front-on and instantly legible. Precise broken brackets and restrained etched steel rails flank "
        "the wording; accent with a single fine teal registration stroke, not a large rectangular card. "
        "Shallow, wide 4:1 lockup in the center with generous key-color margins. "
        "The emotion is calm success in a hostile place, not an arcade jackpot or website notification.",
    ),
}


def fit_ui(frame, size, margin):
    sprite = remove_chroma(frame, edge_despill=True, protect_interior=False)
    bounds = sprite.getchannel("A").point(lambda alpha: 255 if alpha > 32 else 0).getbbox()
    if bounds is None:
        raise ValueError("No foreground above the chroma matte")
    content = ImageOps.contain(sprite.crop(bounds), tuple(side - 2 * margin for side in size),
                               Image.Resampling.LANCZOS)
    tile = Image.new("RGBA", size)
    tile.paste(content, ((size[0] - content.width) // 2, (size[1] - content.height) // 2))
    return tile


def process(name, raw, size):
    with Image.open(raw) as image:
        if name == "bg_skyline":
            return ImageOps.fit(image.convert("RGB"), size, Image.Resampling.LANCZOS)
        if name == "ability_icons":
            result = Image.new("RGBA", size)
            for col in range(4):
                frame = image.crop((col * image.width // 4, 0, (col + 1) * image.width // 4, image.height))
                result.paste(fit_ui(frame, (256, 256), 16), (256 * col, 0))
        else:
            result = fit_ui(image, size, 8)
    pixels = np.array(result)
    rgb = pixels[..., :3].astype(np.int16)
    alpha = pixels[..., 3]
    if alpha.max() < 240 or alpha.min() != 0:
        raise ValueError(f"{name}: expected opaque foreground and transparent background")
    spill = (np.minimum(rgb[..., 0], rgb[..., 2]) - rgb[..., 1] > 100) & (alpha > 15)
    if np.any(spill):
        raise ValueError(f"{name}: {np.count_nonzero(spill)} strong magenta spill pixels")
    pixels[alpha == 0, :3] = 0
    return Image.fromarray(pixels)


def build_asset(name, assets, style):
    size, aspect, seed, prompt = ART[name]
    raw = assets / "raw/ui_and_bg" / f"{name}.png"
    if existing_png(raw):
        print(f"Reusing {raw.name}", flush=True)
    else:
        references = [style]
        if name == "hud_portrait":
            references.insert(0, image_uri(assets / "raw/characters/hero_design.png"))
        paint(prompt if name == "bg_skyline" else f"{prompt} {KEY_PROMPT}",
              references, raw, aspect=aspect, seed=seed)
    output_dir = assets / ("processed" if name == "bg_skyline" else "processed/ui")
    output_dir.mkdir(parents=True, exist_ok=True)
    output = output_dir / f"{name}.png"
    result = process(name, raw, size)
    result.save(output, format="PNG")
    print(f"Saved {output.relative_to(assets)}: {result.width} × {result.height} {result.mode}", flush=True)


def build_sky_mask(assets):
    with Image.open(assets / "plan/map_plan.png") as image:
        pixels = np.array(image.convert("RGB"))
    legend = json.loads((assets / "plan/surface_legend.json").read_text())
    sky_color = next(color for color, entry in legend.items() if entry["surface"] == "backdrop")
    sky = np.all(pixels == ImageColor.getrgb(sky_color), axis=2)
    edge = np.clip((distance_transform_edt(sky) - 14) / 105, 0, 1)
    altitude = np.clip((680 - np.arange(sky.shape[0])) / 395, 0, 1)[:, None]
    reveal = np.minimum(edge, altitude)
    reveal = reveal ** 2 * (3 - 2 * reveal)
    mask = Image.fromarray(np.rint(reveal * 255).astype(np.uint8))
    path = assets / "processed/world_sky_mask.png"
    mask.save(path)
    print(f"Saved {path.name}: {mask.width} × {mask.height} L", flush=True)


def main():
    parser = argparse.ArgumentParser(description="Paint or rebuild the skyline and game UI art.")
    parser.add_argument("--assets", type=Path, default=ASSETS)
    parser.add_argument("--only", nargs="+", choices=ART)
    args = parser.parse_args()
    names = args.only or ART
    style = image_uri(args.assets / "style/style_key.png")
    with ThreadPoolExecutor(max_workers=len(names)) as pool:
        futures = [pool.submit(build_asset, name, args.assets, style) for name in names]
        for future in futures:
            future.result()
    if "bg_skyline" in names:
        build_sky_mask(args.assets)


if __name__ == "__main__":
    main()
