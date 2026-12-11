import numpy as np
from scipy.io import wavfile
from scipy.signal import istft, stft

from fal_client import CFG


def synthesize(image, duration, path):
    rate, fft, hop = 32000, 1024, 160
    frames = round(rate * duration / hop) + 1
    pixels = np.asarray(image.convert("L").resize((frames, image.height)), dtype=float) / 255
    low, high = CFG["frequency_hz"]
    y = np.geomspace(low, high, image.height)
    freq = np.fft.rfftfreq(fft, 1 / rate)
    mag = np.stack([np.interp(freq, y, col[::-1], left=0, right=0)
                    for col in pixels.T], axis=1) ** 1.35
    mag *= np.clip(freq / 160, 0, 1)[:, None]
    phase = np.exp(2j * np.pi * np.random.default_rng(CFG["seed"]).random(mag.shape))
    for _ in range(28):
        _, wave = istft(mag * phase, fs=rate, nperseg=fft, noverlap=fft-hop)
        _, _, estimate = stft(wave, fs=rate, nperseg=fft, noverlap=fft-hop)
        phase = np.exp(1j * np.angle(estimate[:, :frames]))
    wave[:160] *= np.linspace(0, 1, 160)
    wave[-640:] *= np.linspace(1, 0, 640)
    wave *= 0.88 / max(0.001, abs(wave).max())
    wavfile.write(path, rate, (wave * 32767).astype(np.int16))
