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
      this.footstep = this.context.createBuffer(1, Math.ceil(this.context.sampleRate * 0.085), this.context.sampleRate);
      const splash = this.footstep.getChannelData(0);
      for (let i = 0; i < splash.length; i++) {
        const t = i / this.context.sampleRate;
        splash[i] = (Math.random() * 2 - 1) * Math.exp(-t * 59) * 0.6
          + (Math.sin(t * Math.PI * 2 * 227) * 0.48 + Math.sin(t * Math.PI * 2 * 1040) * 0.20)
          * Math.exp(-t * 108);
      }
      this.decoded = Promise.all([...this.raw].map(async ([name, data]) => {
        this.buffers.set(name, await this.context.decodeAudioData(data.slice(0)));
      }));
    }
    await this.context.resume();
    if (!this.ambience) this.startAmbience();
    await this.decoded;
  }

  startAmbience() {
    const context = this.context;
    const rain = context.createBuffer(1, context.sampleRate * 4, context.sampleRate);
    const samples = rain.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
    const source = context.createBufferSource();
    source.buffer = rain;
    source.loop = true;
    const filter = context.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1040;
    filter.Q.value = 0.47;
    const rainLevel = context.createGain();
    rainLevel.gain.value = 0.045;
    source.connect(filter).connect(rainLevel).connect(this.master);
    source.start();
    const droneLevel = context.createGain();
    droneLevel.gain.value = 0.014;
    droneLevel.connect(this.master);
    for (const frequency of [48.9, 73.4, 97.6]) {
      const oscillator = context.createOscillator();
      oscillator.frequency.value = frequency;
      oscillator.connect(droneLevel);
      oscillator.start();
    }
    const swell = context.createOscillator();
    const depth = context.createGain();
    swell.frequency.value = 0.17;
    depth.gain.value = 0.004;
    swell.connect(depth).connect(droneLevel.gain);
    swell.start();
    this.ambience = true;
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.master) this.master.gain.setTargetAtTime(muted ? 0 : 0.78, this.context.currentTime, 0.04);
  }

  play(name) {
    const buffer = name === 'footstep' ? this.footstep : this.buffers.get(name);
    if (this.muted || !buffer || this.context.state !== 'running') return;
    const source = this.context.createBufferSource();
    const gain = this.context.createGain();
    gain.gain.value = name === 'footstep' ? 0.15 : LEVELS[name] ?? 0.4;
    source.buffer = buffer;
    source.playbackRate.value = 0.94 + Math.random() * 0.12;
    source.connect(gain).connect(this.master);
    source.start();
  }
}
