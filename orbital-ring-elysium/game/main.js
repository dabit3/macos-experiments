import { abilities, Mission } from './mission.js';
import { ArenaView } from './renderer.js';
import { Controls } from './input.js';

const el = id => document.getElementById(id);
const canvas = el('arena'), hud = el('hud'), briefing = el('briefing'), result = el('result');
const launch = el('launch'), loading = el('loading'), retry = el('retry');
const buttons = [...document.querySelectorAll('[data-ability]')];
const bestKey = 'orbital-ring-elysium.best';
const stages = [
  ['01 / SCRAPYARD', 'Clear the scrapyard'],
  ['02 / AIRLOCK', 'Breach the bulkhead'],
  ['03 / ELYSIUM', 'Secure the orbital ward'],
  ['04 / MED-BAY', 'Reach the medical beacon']
];
const offline = globalThis.ELY_FILES;
const art = Object.fromEntries(['arena', 'actors', 'effects'].flatMap(name => [
  [name, '../assets/processed/' + name + '.webp'], [name + 'Normal', '../assets/normals/' + name + '_normal.webp']
]));
const sounds = ['punch', 'rail', 'shield', 'hack'].map(name => '../assets/audio/' + name + '.wav');
const source = path => offline?.[path] ?? path;
async function data(path) {
  if (offline?.[path]) return offline[path];
  const response = await fetch(path);
  if (!response.ok) throw Error('Asset not found: ' + path);
  return response.json();
}

class AudioBank {
  constructor() {
    this.samples = [];
    this.ready = false;
  }
  preload() {
    this.ready = Promise.all(sounds.map(async path => {
      try {
        const response = await fetch(source(path));
        if (!response.ok) return null;
        return response.arrayBuffer();
      } catch {
        return null;
      }
    }));
  }
  unlock() {
    try {
      if (!this.context) {
        const Context = window.AudioContext || window.webkitAudioContext;
        if (!Context) return;
        this.context = new Context();
        this.ready.then(clips => Promise.all(clips.map(async clip => {
          try { return clip && await this.context.decodeAudioData(clip); } catch { return null; }
        }))).then(clips => { this.samples = clips; });
      }
      this.context.resume().catch(() => {});
    } catch {
      // The arena remains playable if audio is unavailable.
    }
  }
  play(index) {
    const context = this.context, buffer = this.samples[index];
    if (!context || context.state !== 'running' || !buffer) return;
    const sound = context.createBufferSource(), gain = context.createGain();
    sound.buffer = buffer;
    sound.playbackRate.value = .94 + Math.random() * .12;
    gain.gain.value = [.55, .27, .49, .48][index];
    sound.connect(gain).connect(context.destination);
    sound.start();
  }
}

let best = 0;
try { best = Math.max(0, Number(localStorage.getItem(bestKey)) || 0); } catch {}
const audio = new AudioBank();
let mission, view, geometry, assetsReady = false;
let prev = performance.now();

function start() {
  if (!assetsReady || (mission && !mission.outcome)) return;
  audio.unlock();
  controls.reset();
  mission = new Mission(geometry, index => audio.play(index));
  view.frame(mission, true);
  briefing.hidden = result.hidden = true;
  hud.hidden = false;
  document.activeElement?.blur?.();
  updateHud();
}

function updateHud() {
  const m = mission, h = m.hero;
  el('sector').textContent = stages[m.stage][0];
  el('objective').textContent = stages[m.stage][1];
  const threats = m.enemies.filter(e => e.hp > 0 && e.sector === (m.stage >= 2 ? 1 : 0)).length;
  el('subobjective').textContent = m.stage === 1 ? 'Airlock open · east →'
    : m.stage === 3 ? 'Follow the green cross · east →'
    : threats + (threats === 1 ? ' hostile remaining' : ' hostiles remaining');
  el('hp').textContent = h.hp;
  el('life').style.width = h.hp + '%';
  el('life').parentNode.setAttribute('aria-valuenow', h.hp);
  el('score').textContent = String(m.score).padStart(5, '0');
  const notice = m.noticeTime ? m.notice : '';
  if (el('comms').textContent !== notice) el('comms').textContent = notice;
  buttons.forEach((button, index) => {
    button.lastElementChild.style.width = Math.min(100, (1 - h.cooldown[index] / abilities[index].cooldown) * 100) + '%';
  });
}

function end() {
  const win = mission.outcome === 'won';
  best = Math.max(best, mission.score);
  try { localStorage.setItem(bestKey, String(best)); } catch {}
  el('result-label').textContent = win ? 'COMPLETE / EXTRACTION SECURED' : 'TERMINATED / SUIT OFFLINE';
  el('result-title').textContent = win ? 'MED-BAY SECURED.' : 'SIGNAL LOST.';
  el('result-subtitle').textContent = win ? 'The treatment uplink is open. Bring them home.' : 'The ring held. Patch your suit and try the breach again.';
  el('result-score').textContent = 'SCORE ' + mission.score + '  /  BEST ' + best;
  result.hidden = false;
  hud.hidden = true;
  retry.focus();
}

const controls = new Controls(canvas, el('pad'), start, () => assetsReady && (!mission || !!mission.outcome));
launch.addEventListener('click', start);
retry.addEventListener('click', start);
canvas.addEventListener('webglcontextlost', event => {
  event.preventDefault();
  assetsReady = false;
  mission = null;
  hud.hidden = result.hidden = true;
  briefing.hidden = false;
  launch.disabled = true;
  loading.textContent = 'GRAPHICS CONTEXT LOST · RELOAD TO REDEPLOY';
});

function loop(now) {
  const frameTime = Math.max(0, (now - prev) / 1000);
  const dt = Math.min(.075, frameTime);
  prev = now;
  const input = controls.poll(view?.view, mission?.hero);
  if (!mission || mission.outcome) {
    if (input.padStart) start();
  } else if (document.visibilityState === 'visible') {
    const steps = Math.max(1, Math.ceil(dt / .025));
    for (let i = 0; i < steps; i++) {
      mission.step(dt / steps, input);
      input.actions.clear();
    }
    view.frame(mission, false, frameTime);
    view.draw(mission, input.aim);
    updateHud();
    if (mission.outcome) end();
  }
  requestAnimationFrame(loop);
}

async function initialize() {
  try {
    view = new ArenaView(canvas);
    audio.preload();
    const [plan, atlas] = await Promise.all([data('../assets/plan/geometry.json'), data('../assets/processed/atlas.json')]);
    geometry = plan;
    await view.load(Object.fromEntries(Object.entries(art).map(([name, path]) => [name, source(path)])), atlas);
    assetsReady = true;
    launch.disabled = false;
    launch.innerHTML = 'BEGIN BREACH <span>↗</span>';
    loading.textContent = best ? 'FIELD RECORD / ' + best : 'STATUS / UPLINK ACTIVE';
    requestAnimationFrame(loop);
  } catch (error) {
    loading.textContent = 'UNABLE TO DEPLOY · ' + error.message;
  }
}

initialize();
