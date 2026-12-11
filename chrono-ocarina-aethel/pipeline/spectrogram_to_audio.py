import numpy as np
from PIL import Image
from scipy.io import wavfile
from scipy.signal import stft, istft


def synthesize(source, target, low, high, seed):
    data = np.asarray(source.convert("L").resize((51, 256)), dtype=np.float64) / 255
    data = np.maximum(data - .10, 0) ** 1.9
    rate, frame, hop = 32000, 1024, 320
    frequencies = np.fft.rfftfreq(frame, 1 / rate)
    log_rows = np.geomspace(low, high, data.shape[0])
    amplitude = np.stack([np.interp(frequencies, log_rows, column[::-1], left=0, right=0)
                          for column in data.T], axis=1)
    rng = np.random.default_rng(seed)
    phases = np.exp(2j * np.pi * rng.random(amplitude.shape))
    for _ in range(32):
        _, signal = istft(amplitude * phases, fs=rate, nperseg=frame, noverlap=frame-hop)
        _, _, spectrum = stft(signal, fs=rate, nperseg=frame, noverlap=frame-hop)
        phases = np.exp(1j * np.angle(spectrum))
    signal[:200] *= np.linspace(0, 1, 200)
    signal[-2400:] *= np.linspace(1, 0, 2400)
    wavfile.write(target, rate, (signal / max(np.max(np.abs(signal)), 1e-12) * 24575).astype(np.int16))
