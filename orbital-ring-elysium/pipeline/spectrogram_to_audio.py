import wave

import numpy as np
from PIL import Image
from scipy.signal import stft, istft

from fal_client import CONFIG


def reconstruct(image, output, seed):
    settings = CONFIG["audio"]
    rate = settings["sampleRate"]
    seconds = settings["seconds"]
    n_fft, hop = 512, 128
    samples = round(seconds * rate)
    frame_count = 1 + (samples + hop - 1) // hop
    lum = np.asarray(image.convert("L").resize((frame_count, image.height)), dtype=float)[::-1] / 255
    frequency = np.fft.rfftfreq(n_fft, 1 / rate)
    low, high = settings["low"], settings["high"]
    ys = np.geomspace(low, high, len(lum))
    magnitude = np.column_stack([np.interp(frequency, ys, col, left=0, right=0) for col in lum.T]) ** 2.1
    rng = np.random.default_rng(seed)
    phase = np.exp(2j * np.pi * rng.random(magnitude.shape))
    args = dict(fs=rate, nperseg=n_fft, noverlap=n_fft - hop)
    for _ in range(24):
        _, signal = istft(magnitude * phase, **args)
        _, _, estimate = stft(signal, **args)
        phase = np.exp(1j * np.angle(estimate[:, :frame_count]))
    _, signal = istft(magnitude * phase, **args)
    signal = signal[:samples]
    fade = round(rate * .045)
    signal[:fade] *= np.linspace(0, 1, fade)
    signal[-fade:] *= np.linspace(1, 0, fade)
    pcm = (signal * (27000 / max(1e-9, np.max(np.abs(signal))))).astype("<i2")
    with wave.open(str(output), "wb") as wav:
        wav.setparams((1, 2, rate, 0, "NONE", "not compressed"))
        wav.writeframes(pcm.tobytes())
