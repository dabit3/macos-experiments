import argparse
import json
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage, signal
from scipy.io import wavfile

CONFIG = json.loads(Path(__file__).with_name("config.json").read_text())["spectrogram"]


def reconstruct(image, duration, *, sample_rate=CONFIG["sample_rate"],
                min_hz=CONFIG["min_hz"], max_hz=CONFIG["max_hz"], iterations=32, seed=9):
    if not 0 < min_hz < max_hz <= sample_rate / 2:
        raise ValueError("Require 0 < min_hz < max_hz <= Nyquist")
    if not np.isfinite(duration) or duration <= 0 or iterations < 1:
        raise ValueError("Duration and iteration count must be positive")
    n_fft = 1024
    hop = n_fft // 4
    count = round(duration * sample_rate)
    if not count:
        raise ValueError("Duration must span at least one sample")
    reconstruction_length = max(n_fft, hop * ((count + hop - 1) // hop))
    n_frames = reconstruction_length // hop + 1
    rgba = np.asarray(image.convert("RGBA"), dtype=np.float32) / 255
    brightness = rgba[..., :3].max(axis=-1) * rgba[..., 3]
    if len(brightness) < 2 or brightness.shape[1] < 2:
        raise ValueError("Spectrogram must be at least 2×2 pixels")
    frequencies = np.fft.rfftfreq(n_fft, d=1 / sample_rate)
    band = (frequencies >= min_hz) & (frequencies <= max_hz)
    rows = np.log(max_hz / frequencies[band]) / np.log(max_hz / min_hz) * (image.height - 1)
    columns = np.minimum(1, np.arange(n_frames) * hop / count) * (image.width - 1)
    yy, xx = np.meshgrid(rows, columns, indexing="ij")
    magnitude = np.zeros((len(frequencies), n_frames))
    magnitude[band] = ndimage.map_coordinates(brightness, [yy, xx], order=1, mode="nearest") ** 2
    magnitude[:, np.arange(n_frames) * hop > count] = 0
    if not magnitude.any():
        return np.zeros(count, dtype=np.float32)
    options = {"fs": sample_rate, "nperseg": n_fft, "noverlap": n_fft - hop}
    phase = np.exp(2j * np.pi * np.random.default_rng(seed).random(magnitude.shape))
    for _ in range(iterations):
        _, waveform = signal.istft(magnitude * phase, **options)
        _, _, estimate = signal.stft(waveform, **options)
        phase = np.exp(1j * np.angle(estimate))
    _, waveform = signal.istft(magnitude * phase, **options)
    waveform = waveform[:count]
    fade = min(round(sample_rate * 0.012), count // 2)
    if fade:
        ramp = np.linspace(0, 1, fade)
        waveform[:fade] *= ramp
        waveform[-fade:] *= ramp[::-1]
    peak = np.max(np.abs(waveform))
    if peak:
        waveform *= 0.93 / peak
    return waveform.astype(np.float32)


def main():
    parser = argparse.ArgumentParser(description="Reconstruct a log-frequency painted spectrogram as a WAV.")
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--duration", type=float, required=True, help="Clip length in seconds")
    parser.add_argument("--box", type=int, nargs=4, metavar=("LEFT", "UPPER", "RIGHT", "LOWER"))
    parser.add_argument("--iterations", type=int, default=32)
    parser.add_argument("--seed", type=int, default=9)
    args = parser.parse_args()
    with Image.open(args.source) as source:
        if args.box:
            left, top, right, bottom = args.box
            if not (0 <= left < right <= source.width and 0 <= top < bottom <= source.height):
                parser.error("--box must fall within the source image")
            source = source.crop(args.box)
        waveform = reconstruct(source, args.duration, iterations=args.iterations, seed=args.seed)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    wavfile.write(args.output, CONFIG["sample_rate"], np.rint(waveform * 32767).astype(np.int16))


if __name__ == "__main__":
    main()
