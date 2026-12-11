"""Paint spectrograms with fal and reconstruct game-ready sound effects."""

import argparse

import numpy as np
from PIL import Image
from scipy.io import wavfile

from fal_client import ROOT, FalClient, save_images
from spectrogram_to_audio import CONFIG, reconstruct

ASSETS = ROOT / "assets"
SOUNDS = {
    "rifle": (
        0.25,
        "0–4% silence. At 5–9% time, one razor-thin white vertical broadband crack "
        "from 180 Hz to 14 kHz. A narrow irregular cloud tails diagonally down and right "
        "from 9 kHz to 1.2 kHz over 9–33%. Paint a short low orange bloom at 180–700 Hz "
        "from 8–25%, then sparse dim midrange grit at 30–60%. Past 72%, entirely black.",
    ),
    "shotgun": (
        0.45,
        "0–3% silence. At 4–11% start with a thick irregular white-orange column from "
        "100 Hz to 5 kHz, brightest below 900 Hz. Paint a heavy ragged low bloom "
        "between 80 and 420 Hz extending to 58%, fading into pure black. Scatter tiny sharp "
        "metallic lines from 2.2–8 kHz at 17–32%, one sparse cluster at 35–44%. From 84%, black.",
    ),
    "railgun": (
        0.60,
        "From 3–36% draw a rising bright narrow cyan ribbon sweeping from 350 Hz to 5.8 kHz, "
        "with a dim harmonic just above. At 38–40% time one razor-thin white vertical stripe "
        "across 250 Hz–14 kHz. From 42–88%, draw several thin parallel descending cyan traces "
        "from about 6 kHz down to 450 Hz, smoothly fading, and leave 92–100% pure black.",
    ),
    "cover": (
        0.45,
        "Over 3–50% time draw a steady thin cyan band centered at 250 Hz, with gently rising "
        "harmonic lines around 510 Hz and 1.1 kHz and an intermittent fine 2.4 kHz flicker. "
        "At 58–63% time draw a squat bright orange lock-in strike spanning 100–950 Hz, one "
        "brief teal metallic overtone from 2–4 kHz, and a low yellow smear falling toward "
        "100 Hz from 64–82%. Last 9% pure black.",
    ),
    "hit": (
        0.20,
        "0–5% silence. One thin bright white-violet tick at 6–10% time from 1.4 to 9 kHz; "
        "immediately trail into a compact triangular violet blur from 900 Hz to 4.5 kHz "
        "for 11–30%, with a thin violet 3.1 kHz ring tapering to black by 46%. "
        "Entire second half pure black. Very sparse geometry; no low-frequency boom.",
    ),
}

PROMPT = (
    "Paint an actual audio spectrogram magnitude image, not an illustration of a gun, audio app, "
    "or sound waves. Rectangular flat chart, the entire image is the plotting area; time goes "
    "left at 0% to right at 100%, frequency is LINEAR from 80 Hz at the bottom edge to 14 kHz "
    "at the top edge. Every dark area stays pure black #000000 and every bright mark stores "
    "signal energy. Use visible fine high-contrast colored traces, bright cores with soft "
    "localized falloff for spectral energy. No labels, text, symbols, axes, grid, frame, "
    "annotations, background grain, illustration, margins or gradients except the specified decay. "
)


def prepare_spectrum(image):
    pixels = np.array(image.convert("RGB").resize((1024, 512), Image.Resampling.LANCZOS))
    pixels[pixels.max(axis=2) < 16] = (0, 0, 0)
    return Image.fromarray(pixels)


def paint_sound(name):
    duration, shapes = SOUNDS[name]
    raw = ASSETS / "raw" / f"sfx_{name}_spec_paint.png"
    save_images(FalClient().generate(PROMPT + shapes, "16:9"), raw)
    with Image.open(raw) as image:
        spectrum = prepare_spectrum(image)
    destination = ASSETS / "audio" / f"sfx_{name}"
    spectrum.save(destination.with_name(f"{destination.name}_spec.png"))
    pcm = reconstruct(spectrum, duration)
    if not np.any(pcm):
        raise ValueError(f"Paint produced a silent spectrogram for {name}")
    wavfile.write(destination.with_suffix(".wav"), CONFIG["sample_rate"], pcm)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("name", choices=SOUNDS)
    paint_sound(parser.parse_args().name)
