import numpy as np
from PIL import Image
from scipy import signal
from scipy.io import wavfile

from nb_fal import CONFIG


def convert(painted, path, duration, seed):
    sample_rate, fft, hop = 32000, 512, 128
    frames = round(duration * sample_rate / hop) + 1
    source = np.asarray(painted.convert("L").resize((frames, 192), Image.Resampling.LANCZOS))[::-1] / 255
    hz = np.fft.rfftfreq(fft, 1 / sample_rate)
    low, high = CONFIG["frequencies"]
    freq = np.geomspace(low, high, source.shape[0])
    magnitude = np.stack([np.interp(hz, freq, col, left=0, right=0) for col in source.T], axis=1) ** 1.65
    rng = np.random.default_rng(seed)
    phase = np.exp(2j * np.pi * rng.random(magnitude.shape))
    for _ in range(25):
        _, audio = signal.istft(magnitude * phase, fs=sample_rate, nperseg=fft, noverlap=fft - hop)
        _, _, rebuilt = signal.stft(audio, fs=sample_rate, nperseg=fft, noverlap=fft - hop)
        phase = rebuilt / np.maximum(np.abs(rebuilt), 1e-8)
    fade = min(len(audio) // 3, sample_rate // 32)
    audio[:fade] *= np.linspace(0, 1, fade)
    audio[-fade:] *= np.linspace(1, 0, fade)
    audio *= 0.88 / max(1e-8, np.max(np.abs(audio)))
    wavfile.write(path, sample_rate, (audio * 32767).astype(np.int16))
