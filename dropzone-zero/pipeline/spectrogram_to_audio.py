"""Reconstruct WAV sound effects from black-background painted spectrograms."""

import argparse
import json
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import signal
from scipy.io import wavfile

CONFIG = json.loads(Path(__file__).with_name("config.json").read_text())["audio"]


def reconstruct(image, duration, settings=CONFIG):
    rate = settings["sample_rate"]
    fft_size, hop = settings["fft_size"], settings["hop_size"]
    low, high = settings["min_hz"], settings["max_hz"]
    if not np.isfinite(duration) or duration <= 0:
        raise ValueError("Duration must be positive and finite")
    if not 0 <= low < high <= rate / 2:
        raise ValueError("Frequency bounds must be within the Nyquist range")
    if fft_size < 2 or not 0 < hop < fft_size or settings["iterations"] < 1:
        raise ValueError("Invalid STFT settings")

    samples = round(rate * duration)
    columns = 1 + max((samples + hop - 1) // hop, (fft_size + hop - 1) // hop)
    pixels = np.asarray(image.convert("RGB"), dtype=np.float32).max(axis=2) / 255
    intensity = np.asarray(
        Image.fromarray(pixels).resize((columns, image.height), Image.Resampling.BILINEAR)
    )[::-1]
    bins = np.fft.rfftfreq(fft_size, 1 / rate)
    rows = np.linspace(low, high, image.height)
    magnitude = np.stack([
        np.interp(bins, rows, intensity[:, col], left=0, right=0)
        for col in range(columns)
    ], axis=1)
    if not np.any(magnitude):
        return np.zeros(samples, dtype=np.int16)

    options = dict(fs=rate, window="hann", nperseg=fft_size, noverlap=fft_size - hop)
    rng = np.random.default_rng(0)
    phase = np.exp(2j * np.pi * rng.random(magnitude.shape))
    for _ in range(settings["iterations"]):
        _, wave = signal.istft(magnitude * phase, **options)
        _, _, estimate = signal.stft(wave, **options)
        phase = np.exp(1j * np.angle(estimate))
    _, wave = signal.istft(magnitude * phase, **options)
    wave = wave[:samples]
    fade = min(round(0.008 * rate), samples // 2)
    if fade:
        ramp = np.linspace(0, 1, fade)
        wave[:fade] *= ramp
        wave[-fade:] *= ramp[::-1]
    peak = np.max(np.abs(wave), initial=0)
    if peak:
        wave *= (0.94 * np.iinfo(np.int16).max) / peak
    return np.rint(wave).astype(np.int16)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--duration", type=float, default=CONFIG["duration"])
    args = parser.parse_args()
    with Image.open(args.input) as image:
        pcm = reconstruct(image, args.duration)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    wavfile.write(args.output, CONFIG["sample_rate"], pcm)


if __name__ == "__main__":
    main()
