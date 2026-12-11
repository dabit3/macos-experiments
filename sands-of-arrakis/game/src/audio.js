import { ASSETS } from "./world.js";

const SOUNDS = ["slow_blade", "shield_bash", "thumper_pulse", "spice_harvest", "worm_roar", "dash_sand"];

export class AudioBank {
  constructor() {
    this.muted = false;
    this.buffers = new Map();
    this.preload = Promise.allSettled(SOUNDS.map(async (name) => {
      const response = await fetch(new URL(`audio/${name}.wav`, ASSETS));
      if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`);
      return [name, await response.arrayBuffer()];
    }));
  }

  unlock() {
    try {
      if (!this.context) {
        this.context = new AudioContext();
        this.master = this.context.createGain();
        this.master.gain.value = this.muted ? 0 : .33;
        this.master.connect(this.context.destination);
        this.preload.then((files) => Promise.allSettled(files.filter((item) => item.status === "fulfilled")
          .map(async ({ value: [name, data] }) => {
            this.buffers.set(name, await this.context.decodeAudioData(data));
          })));
      }
      if (this.context.state !== "running") this.context.resume().catch(() => {});
    } catch {
      // Audio is optional when the device cannot open an output context.
    }
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.master) this.master.gain.value = muted ? 0 : .33;
  }

  play(name, volume = 1) {
    const buffer = this.buffers.get(name);
    if (!buffer || this.muted || this.context.state !== "running") return;
    const source = this.context.createBufferSource();
    const gain = this.context.createGain();
    source.buffer = buffer;
    source.playbackRate.value = .94 + Math.random() * .12;
    gain.gain.value = volume;
    source.connect(gain).connect(this.master);
    source.onended = () => { source.disconnect(); gain.disconnect(); };
    source.start();
  }
}
