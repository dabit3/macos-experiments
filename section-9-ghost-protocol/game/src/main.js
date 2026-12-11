import { AudioBank } from './audio.js';
import { Engine } from './engine.js';
import { Renderer, jsonAsset } from './renderer.js';

const byId = (id) => document.getElementById(id);
const app = byId('app');
const canvas = byId('scene');
const play = byId('play');
const again = byId('again');
const audio = new AudioBank();
const pressed = new Set();
const held = new Set();
const touches = new Map();
const cooldowns = { katana: 0.35, smg: 0.16, cloak: 0.23, hack: 0.8 };
const dock = [...document.querySelectorAll('[data-ability]')];
const controlKeys = {
  KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
  Space: 'jump', KeyW: 'jump', ArrowUp: 'jump', KeyS: 'drop', ArrowDown: 'drop',
  KeyJ: 'katana', KeyK: 'smg', KeyL: 'cloak', ShiftLeft: 'cloak', ShiftRight: 'cloak', KeyE: 'hack',
};
let renderer;
let engine;
let paused = false;
let shownMode = '';
let mouseDown = false;
let aim = null;
let frameCount = 0;

function clearInput() {
  held.clear();
  pressed.clear();
  touches.clear();
  mouseDown = false;
  aim = null;
}

function togglePause() {
  if (engine?.mode !== 'playing') return;
  paused = !paused;
  clearInput();
  renderOverlay();
}

window.addEventListener('keydown', (event) => {
  if (event.code === 'Escape' && !event.repeat && engine?.mode === 'playing') {
    event.preventDefault();
    togglePause();
    return;
  }
  if (event.code === 'KeyR' && !event.repeat && engine?.mode === 'lost') {
    event.preventDefault();
    redeploy();
    return;
  }
  if (event.code === 'KeyM' && !event.repeat) audio.setMuted(!audio.muted);
  const action = controlKeys[event.code];
  if (!action || paused || engine?.mode !== 'playing') return;
  event.preventDefault();
  const alreadyHeld = action === 'cloak' && [...held].some((code) => controlKeys[code] === 'cloak');
  held.add(event.code);
  if (!event.repeat && !alreadyHeld) pressed.add(action);
});
window.addEventListener('keyup', (event) => held.delete(event.code));
window.addEventListener('blur', clearInput);

canvas.addEventListener('pointerdown', (event) => {
  if (event.pointerType !== 'mouse') event.preventDefault();
});
canvas.addEventListener('mousedown', (event) => {
  if (engine?.mode !== 'playing' || paused) return;
  if (event.button === 0) {
    mouseDown = true;
    pressed.add('clickFire');
    aim = { x: event.clientX, y: event.clientY };
  } else if (event.button === 2) pressed.add('katana');
});
canvas.addEventListener('mousemove', (event) => {
  if (mouseDown) aim = { x: event.clientX, y: event.clientY };
});
window.addEventListener('mouseup', (event) => {
  if (event.button === 0) mouseDown = false;
});
canvas.addEventListener('contextmenu', (event) => event.preventDefault());

for (const button of document.querySelectorAll('[data-touch]')) {
  const { touch } = button.dataset;
  button.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    if (event.button !== 0 || paused || engine?.mode !== 'playing') return;
    button.setPointerCapture(event.pointerId);
    touches.set(event.pointerId, touch);
    pressed.add(touch);
  });
  for (const change of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    button.addEventListener(change, (event) => touches.delete(event.pointerId));
  }
  button.addEventListener('click', (event) => {
    if (event.detail === 0 && !paused && engine?.mode === 'playing') pressed.add(touch);
  });
}

function controls() {
  const active = new Set([...held].map((key) => controlKeys[key]).concat([...touches.values()]));
  const input = {
    left: active.has('left'), right: active.has('right'),
    jump: pressed.has('jump'), drop: pressed.has('drop'), hack: pressed.has('hack'),
    cloak: pressed.has('cloak'), katana: pressed.has('katana'),
    smg: mouseDown || active.has('smg') || pressed.has('smg') || pressed.has('clickFire'),
  };
  if (aim && (mouseDown || pressed.has('clickFire'))) {
    const point = renderer.worldPoint(aim.x, aim.y);
    input.aimX = point.x;
    input.aimY = point.y;
  }
  pressed.clear();
  return input;
}

function meter(bar, amount) {
  bar.firstElementChild.style.transform = `scaleX(${amount / 100})`;
  bar.setAttribute('aria-valuenow', Math.ceil(amount));
}

function renderHud() {
  const hero = engine.hero;
  meter(byId('hp-bar'), hero.hp);
  meter(byId('energy-bar'), hero.energy);
  byId('sector-number').textContent = `0${engine.level.sectors.indexOf(engine.sector()) + 1}`;
  const threat = byId('threat');
  threat.parentElement.dataset.level = engine.alert;
  threat.textContent = { GHOST: 'GHOST', TRACE: 'ALERT', ENGAGED: 'COMBAT' }[engine.alert];
  const { x, y } = engine.level.extraction;
  byId('objective').style.transform = `rotate(${Math.atan2(y - hero.y, x - hero.x)}rad)`;
  const breachReady = engine.canExtract() || Boolean(engine.findHackTarget() && hero.energy >= 28);
  for (const item of dock) {
    const name = item.dataset.ability;
    item.dataset.active = String(name === 'cloak' ? hero.cloak : name === hero.action);
    item.dataset.ready = String(name === 'hack' && breachReady);
    item.style.setProperty('--cooldown', `${Math.max(0, hero.cooldown[name] - engine.time) / cooldowns[name]}turn`);
  }
}

function renderOverlay() {
  const mode = paused ? 'paused' : engine.mode;
  if (shownMode === mode) return;
  shownMode = mode;
  app.dataset.mode = mode;
  byId('title').hidden = mode !== 'title';
  byId('hud').hidden = mode !== 'playing';
  const result = byId('result');
  result.hidden = !['lost', 'victory', 'paused'].includes(mode);
  if (result.hidden) return;
  const [heading, button] = {
    lost: ['FLATLINED', '[R] RETRY'], victory: ['', 'PLAY AGAIN'], paused: ['PAUSED', 'RESUME'],
  }[mode];
  byId('result-word').textContent = heading;
  again.textContent = button;
  byId('title-return').hidden = mode !== 'paused';
  byId('victory-art').hidden = byId('result-stats').hidden = mode !== 'victory';
  if (mode === 'victory') {
    const { hacks, takedowns, alerts } = engine.stats;
    byId('rank').textContent = alerts === 0 ? 'S' : alerts <= 3 ? 'A' : 'B';
    const seconds = Math.floor(engine.time);
    byId('time').textContent = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
    byId('kills').textContent = String(takedowns);
    byId('hacks').textContent = String(hacks);
  }
  again.focus();
}

function redeploy() {
  clearInput();
  paused = false;
  engine.start();
  renderer.initialCamera = true;
  renderHud();
  renderOverlay();
}

play.addEventListener('click', () => {
  audio.unlock().catch((error) => { console.warn('Audio could not be enabled:', error.message); });
  redeploy();
});
again.addEventListener('click', () => { if (paused) togglePause(); else redeploy(); });
byId('title-return').addEventListener('click', () => {
  clearInput();
  paused = false;
  engine.reset();
  renderer.initialCamera = true;
  renderOverlay();
  play.focus();
});

let previous;
function loop(now) {
  const elapsed = previous === undefined ? 1 / 60 : (now - previous) / 1000;
  const dt = Math.min(elapsed, 1 / 20);
  previous = now;
  if (engine.mode === 'playing' && !paused) {
    const frozen = Math.min(engine.hitStop, elapsed);
    engine.hitStop -= frozen;
    const stepTime = Math.min(dt, Math.max(0, elapsed - frozen));
    if (stepTime > 0) {
      const input = controls();
      const steps = Math.max(1, Math.ceil(stepTime / (1 / 60)));
      engine.tick(stepTime / steps, input);
      for (let step = 1; step < steps && !engine.hitStop; step++) {
        engine.tick(stepTime / steps, { left: input.left, right: input.right, smg: input.smg,
          aimX: input.aimX, aimY: input.aimY });
      }
      renderHud();
    }
  }
  renderOverlay();
  renderer.frame(engine, now / 1000, dt, !paused && engine.mode === 'playing');
  frameCount++;
  requestAnimationFrame(loop);
}

async function boot() {
  renderer = new Renderer(canvas, byId('signals'));
  const [level] = await Promise.all([jsonAsset('plan/level_data.json'), renderer.load(), audio.load()]);
  engine = new Engine(level, { sound: (name) => audio.play(name) });
  window.section9 = Object.freeze({
    inspect: () => ({
      mode: paused ? 'paused' : engine.mode, time: engine.time, hero: structuredClone(engine.hero),
      sector: engine.sector().name, alert: engine.alert, stats: { ...engine.stats },
      effects: engine.effects.map(({ name }) => name),
      footfalls: engine.footfalls.map(({ kind }) => kind),
      deflections: engine.deflections,
      projectiles: structuredClone(engine.projectiles),
      charges: engine.units.filter(({ charge }) => charge).map(({ id, kind }) => ({ id, kind })),
      hacked: engine.units.filter((unit) => unit.hackedUntil > engine.time).map(({ id, kind }) => ({ id, kind })),
      context: renderer.gl instanceof WebGL2RenderingContext ? 'webgl2' : null,
      glError: renderer.gl.getError(), audioState: audio.context?.state ?? null, clips: audio.buffers.size,
      ambience: Boolean(audio.ambience), camera: [...renderer.camera], hitStop: engine.hitStop,
      frameCount,
    }),
  });
  renderOverlay();
  play.disabled = false;
  requestAnimationFrame(loop);
}

boot().catch((error) => {
  const loading = byId('loading');
  loading.hidden = false;
  loading.textContent = error.message;
  console.error(error);
});
