import argparse
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.io import wavfile
from scipy.signal import istft, stft

from fal_client import CONFIG


def spectrogram_to_audio(image, duration, iterations=48, fft_size=1024, frequency_scale="linear"):
    spec = CONFIG["spectrogram"]
    rate = spec["sample_rate"]
    if duration <= 0 or iterations < 1 or fft_size < 16 or fft_size % 4:
        raise ValueError("Expected positive duration and iterations, and an FFT size divisible by 4")
    if frequency_scale not in {"linear", "log"}:
        raise ValueError("Expected linear or log frequency scale")
    hop = fft_size // 4
    samples = round(rate * duration)
    frame_count = max(5, 1 + (samples + hop - 1) // hop)
    rgb = np.asarray(image.convert("RGB"))
    intensity = Image.fromarray(rgb.max(axis=2))
    pixels = np.asarray(intensity.resize((frame_count, image.height), Image.Resampling.BILINEAR))
    bins = np.fft.rfftfreq(fft_size, 1 / rate)
    spacing = np.geomspace if frequency_scale == "log" else np.linspace
    rows = spacing(spec["min_hz"], spec["max_hz"], image.height)
    magnitude = np.stack([np.interp(bins, rows, column, left=0, right=0)
                          for column in pixels[::-1].T], axis=1)
    magnitude = (magnitude / 255) ** 2
    if not np.any(magnitude):
        return rate, np.zeros(samples, dtype=np.int16)

    rng = np.random.default_rng(42)
    complex_spec = magnitude * np.exp(2j * np.pi * rng.random(magnitude.shape))
    options = {"fs": rate, "nperseg": fft_size, "noverlap": fft_size - hop}
    for _ in range(iterations):
        _, wave = istft(complex_spec, **options)
        _, _, rebuilt = stft(wave, **options)
        complex_spec = magnitude * np.exp(1j * np.angle(rebuilt))
    _, wave = istft(complex_spec, **options)
    wave = wave[:samples]
    fade = min(len(wave) // 2, round(.025 * rate))
    if fade:
        ramp = np.linspace(0, 1, fade)
        wave[:fade] *= ramp
        wave[-fade:] *= ramp[::-1]
    peak = np.abs(wave).max(initial=0)
    if peak:
        wave *= .94 / peak
    return rate, np.rint(wave * 32767).astype(np.int16)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Restore audio from a black-backed linear spectrogram")
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--duration", required=True, type=float)
    parser.add_argument("--iterations", type=int, default=48)
    parser.add_argument("--frequency-scale", choices=("linear", "log"), default="linear")
    args = parser.parse_args()
    with Image.open(args.source) as source:
        rate, waveform = spectrogram_to_audio(
            source, args.duration, args.iterations, frequency_scale=args.frequency_scale
        )
    wavfile.write(args.output, rate, waveform)
