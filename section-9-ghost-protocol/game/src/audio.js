const NAMES = ['cloak', 'hack', 'katana', 'smg', 'alert', 'vault'].map((name) => `sfx_${name}`);
const LEVELS = { sfx_cloak: 0.42, sfx_hack: 0.35, sfx_katana: 0.70,
  sfx_smg: 0.69, sfx_alert: 0.29, sfx_vault: 0.34 };

export class AudioBank {
  constructor() {
    this.buffers = new Map();
    this.raw = new Map();
    this.muted = false;
  }

  async load() {
    await Promise.all(NAMES.map(async (name) => {
      const url = new URL(`../../assets/audio/${name}.wav`, import.meta.url);
      const response = await fetch(url);
      if (!response.ok) throw new Error(`${name}.wav: HTTP ${response.status}`);
      this.raw.set(name, await response.arrayBuffer());
    }));
  }

  async unlock() {
    if (!this.context) {
      this.context = new AudioContext();
      this.master = this.context.createGain();
      this.master.gain.value = this.muted ? 0 : 0.78;
      this.master.connect(this.context.destination);
      this.decoded = Promise.all([...this.raw].map(async ([name, data]) => {
        this.buffers.set(name, await this.context.decodeAudioData(data.slice(0)));
      }));
    }
    await this.context.resume();
    await this.decoded;
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.master) this.master.gain.setTargetAtTime(muted ? 0 : 0.78, this.context.currentTime, 0.04);
  }

  play(name) {
    const buffer = this.buffers.get(name);
    if (this.muted || !buffer || this.context.state !== 'running') return;
    const source = this.context.createBufferSource();
    const gain = this.context.createGain();
    gain.gain.value = LEVELS[name] ?? 0.4;
    source.buffer = buffer;
    source.playbackRate.value = 0.94 + Math.random() * 0.12;
    source.connect(gain).connect(this.master);
    source.start();
  }
}
