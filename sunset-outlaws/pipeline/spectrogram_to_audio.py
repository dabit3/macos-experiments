import numpy as np
from scipy import signal
from scipy.io import wavfile

from fal_client import CONFIG


def synthesize(image, out, seconds):
    rate, fft, hop = 22050, 512, 96
    frames = round(rate*seconds/hop) + 1
    lo, hi = CONFIG["frequency"]
    hz = np.fft.rfftfreq(fft, 1/rate)
    freqs = np.geomspace(lo, hi, image.height)
    painted = np.asarray(image.convert("L").resize((frames, image.height))).astype(float)[::-1]/255
    rows = np.arange(image.height)
    coordinates = np.interp(hz, freqs, rows)
    mag = np.array([np.interp(coordinates, rows, column) for column in painted.T]).T ** 2
    mag[(hz < lo) | (hz > hi)] = 0
    state = mag * np.exp(2j*np.pi*np.random.default_rng(8347).random(mag.shape))
    for _ in range(28):
        _, time = signal.istft(state, fs=rate, nperseg=fft, noverlap=fft-hop)
        _, _, recovered = signal.stft(time, fs=rate, nperseg=fft, noverlap=fft-hop)
        state = mag * np.exp(1j*np.angle(recovered[:, :frames]))
    _, time = signal.istft(state, fs=rate, nperseg=fft, noverlap=fft-hop)
    time = time[:round(rate*seconds)]
    time[:220] *= np.linspace(0, 1, 220)
    time[-880:] *= np.linspace(1, 0, 880)
    wavfile.write(out, rate, np.int16(time*27000/max(1e-7,np.max(np.abs(time)))))
