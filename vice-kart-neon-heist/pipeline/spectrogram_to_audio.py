from fractions import Fraction

import numpy as np
from PIL import Image
from scipy import signal
from scipy.io import wavfile

from fal_client import CONFIG


def convert(image, path, duration, seed):
    rate, size, hop = 24000, 512, 120
    columns = round(duration * rate / hop) + 1
    pixels = np.asarray(image.convert("L").resize((columns, 192)), dtype=float) / 255
    pixels = np.maximum(pixels - .04, 0) ** 1.75
    low, high = CONFIG["frequency_hz"]
    rows = np.geomspace(low, high, len(pixels))
    bins = np.fft.rfftfreq(size, 1 / rate)
    magnitude = np.column_stack([np.interp(bins, rows, col[::-1], left=0, right=0)
                                 for col in pixels.T])
    rng = np.random.default_rng(seed)
    estimate = magnitude * np.exp(2j * np.pi * rng.random(magnitude.shape))
    for _ in range(40):
        _, pcm = signal.istft(estimate, fs=rate, nperseg=size, noverlap=size-hop)
        _, _, complex_spectrum = signal.stft(pcm, fs=rate, nperseg=size, noverlap=size-hop)
        estimate = magnitude * np.exp(1j * np.angle(complex_spectrum[:, :columns]))
    _, pcm = signal.istft(estimate, fs=rate, nperseg=size, noverlap=size-hop)
    fade = 260
    pcm[:fade] *= np.linspace(0, 1, fade)
    pcm[-fade:] *= np.linspace(1, 0, fade)
    pcm *= .82 / max(np.max(np.abs(pcm)), 1e-6)
    src = Fraction(22050, rate)
    wavfile.write(path, 22050, (signal.resample_poly(pcm, src.numerator, src.denominator) * 32767)
                  .astype(np.int16))
