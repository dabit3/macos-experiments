import numpy as np
from PIL import Image
from scipy.io.wavfile import write
from scipy.signal import stft, istft


def convert(picture, out, duration, frequency=(80, 14000)):
    rate, fft, hop = 32000, 1024, 128
    pixels = np.array(picture.convert("RGB").resize((round(duration * rate / hop), 256)), dtype=float)
    intensity = (pixels.max(axis=2)[::-1] / 255) ** 2
    bands = np.geomspace(*frequency, len(intensity))
    bins = np.fft.rfftfreq(fft, 1 / rate)
    mag = np.stack([np.interp(bins, bands, col, left=0, right=0) for col in intensity.T], axis=1)
    rng = np.random.default_rng(23)
    phase = np.exp(2j * np.pi * rng.random(mag.shape))
    for _ in range(36):
        _, samples = istft(mag * phase, fs=rate, nperseg=fft, noverlap=fft-hop)
        _, _, estimate = stft(samples, fs=rate, nperseg=fft, noverlap=fft-hop)
        phase = np.exp(1j * np.angle(estimate[:, :mag.shape[1]]))
    samples *= .75 / max(1e-6, np.max(np.abs(samples)))
    samples[:160] *= np.linspace(0, 1, 160)
    samples[-800:] *= np.linspace(1, 0, 800)
    write(out, rate, np.int16(samples * 32767))
