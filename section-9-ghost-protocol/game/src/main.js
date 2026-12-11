import { AudioBank } from './audio.js';
import { Engine } from './engine.js';
import { Renderer, jsonAsset } from './renderer.js';

const byId = (id) => document.getElementById(id);
const canvas = byId('scene');
const title = byId('title');
const play = byId('play');
const hud = byId('hud');
const result = byId('result');
const dispatch = byId('dispatch');
const audio = new AudioBank();
const pressed = new Set();
const held = new Set();
const touches = new Map();
const abilityLabels = ['katana', 'smg', 'cloak', 'hack'];
const controlKeys = {
  KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
  Space: 'jump', KeyW: 'jump', ArrowUp: 'jump', KeyS: 'drop', ArrowDown: 'drop',
  KeyJ: 'katana', KeyK: 'smg', KeyL: 'cloak', KeyE: 'hack',
};

let renderer;
let engine;
let paused = false;
let shownMode = '';
let mouseDown = false;
let aim = null;
let messageUntil = 0;
let frameCount = 0;

function announce(text) {
  dispatch.textContent = text;
  messageUntil = engine.time + 2.1;
}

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
  const action = controlKeys[event.code];
  if (!action || paused || engine?.mode !== 'playing') return;
  event.preventDefault();
  held.add(event.code);
  if (!event.repeat) pressed.add(action);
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
    if (paused || engine?.mode !== 'playing') return;
    button.setPointerCapture(event.pointerId);
    touches.set(event.pointerId, touch);
    pressed.add(touch);
  });
  for (const change of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    button.addEventListener(change, (event) => touches.delete(event.pointerId));
  }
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

function meter(name, amount) {
  const bar = byId(`${name}-bar`);
  const rounded = Math.max(0, Math.ceil(amount));
  bar.firstElementChild.style.transform = `scaleX(${amount / 100})`;
  bar.setAttribute('aria-valuenow', rounded);
  byId(`${name}-value`).textContent = rounded;
}

function renderHud() {
  const hero = engine.hero;
  const sector = engine.sector();
  meter('hp', hero.hp);
  meter('energy', hero.energy);
  byId('sector').textContent = sector.name;
  byId('sector-number').textContent = `SECTOR 0${engine.level.sectors.indexOf(sector) + 1} / 03`;
  byId('route').firstElementChild.style.transform = `scaleX(${hero.x / engine.level.width})`;
  const threat = byId('threat');
  threat.dataset.level = engine.alert;
  threat.textContent = hero.cloak ? 'CLOAKED' : engine.alert;
  const target = engine.findHackTarget();
  byId('hint').textContent = engine.canExtract() ? 'Press E to uplink and extract.'
    : target ? `Breach in range · ${target.kind.toUpperCase()} [E]`
      : engine.vaultWall() ? 'Wall in reach · press Space to vault.'
        : hero.cover ? 'Inside cover · charge regenerates faster.' : 'Use the vault walls to climb the district.';
  if (engine.time >= messageUntil) dispatch.textContent = '';
  for (const name of abilityLabels) {
    const item = document.querySelector(`[data-ability="${name}"]`);
    item.dataset.active = String(name === 'cloak' && hero.cloak || name === hero.action
      || name === 'hack' && target && hero.energy >= 28 ? true : false);
    const maxTime = { katana: 0.35, smg: 0.16, cloak: 0.23, hack: 0.8 }[name];
    item.lastElementChild.style.transform = `scaleX(${1 - Math.max(0, hero.cooldown[name] - engine.time) / maxTime})`;
  }
}

function renderOverlay() {
  const mode = paused ? 'paused' : engine.mode;
  if (shownMode === mode) return;
  shownMode = mode;
  title.hidden = mode !== 'title';
  hud.hidden = mode === 'title';
  result.hidden = !['lost', 'victory', 'paused'].includes(mode);
  if (result.hidden) return;
  const [heading, description, button] = {
    lost: ['SIGNAL LOST', 'The operative’s link dropped in the district. Redeploy and try a different route.', 'REDEPLOY'],
    victory: ['EXTRACTION COMPLETE', 'The server uplink is secure. Ghost Protocol confirmed.', 'REDEPLOY'],
    paused: ['OPERATION PAUSED', 'The district is holding. Resume when you are ready.', 'RESUME'],
  }[mode];
  byId('result-heading').textContent = heading;
  byId('result-text').textContent = description;
  byId('again').firstChild.textContent = `${button} `;
  const { hacks, takedowns, alerts } = engine.stats;
  byId('result-stats').textContent = `HACKS ${hacks}  /  TAKEDOWNS ${takedowns}  /  ALERTS ${alerts}`;
  byId('again').focus();
}

function redeploy() {
  clearInput();
  paused = false;
  engine.start();
  renderer.initialCamera = true;
  announce('Ghost link established. Move through the docks.');
  renderOverlay();
}

play.addEventListener('click', () => {
  audio.unlock().catch((error) => { console.warn('Audio could not be enabled:', error.message); });
  redeploy();
});
byId('again').addEventListener('click', () => { if (paused) togglePause(); else redeploy(); });
byId('pause').addEventListener('click', togglePause);
byId('title-return').addEventListener('click', () => {
  clearInput();
  paused = false;
  engine.reset();
  renderer.initialCamera = true;
  renderOverlay();
  play.focus();
});
byId('sound').addEventListener('click', (event) => {
  audio.setMuted(!audio.muted);
  event.currentTarget.setAttribute('aria-pressed', audio.muted);
  event.currentTarget.querySelector('span').textContent = audio.muted ? 'Unmute' : 'Mute';
});

let previous;
function loop(now) {
  const dt = previous === undefined ? 1 / 60 : Math.min((now - previous) / 1000, 1 / 20);
  previous = now;
  if (engine.mode === 'playing' && !paused) {
    const input = controls();
    const steps = Math.max(1, Math.ceil(dt / (1 / 60)));
    engine.tick(dt / steps, input);
    for (let step = 1; step < steps; step++) {
      engine.tick(dt / steps, { left: input.left, right: input.right, smg: input.smg,
        aimX: input.aimX, aimY: input.aimY });
    }
    renderHud();
  }
  renderOverlay();
  if (engine.mode !== 'title') renderer.frame(engine, now / 1000, dt);
  frameCount++;
  requestAnimationFrame(loop);
}

async function boot() {
  renderer = new Renderer(canvas);
  const [level] = await Promise.all([jsonAsset('plan/level_data.json'), renderer.load(), audio.load()]);
  engine = new Engine(level, { sound: (name) => audio.play(name), notify: announce });
  window.section9 = Object.freeze({
    inspect: () => ({
      mode: paused ? 'paused' : engine.mode, time: engine.time, hero: structuredClone(engine.hero),
      sector: engine.sector().name, alert: engine.alert, stats: { ...engine.stats },
      effects: engine.effects.map(({ name }) => name),
      hacked: engine.units.filter((unit) => unit.hackedUntil > engine.time).map(({ id, kind }) => ({ id, kind })),
      context: renderer.gl instanceof WebGL2RenderingContext ? 'webgl2' : null,
      glError: renderer.gl.getError(), audioState: audio.context?.state ?? null, clips: audio.buffers.size,
      frameCount,
    }),
  });
  renderOverlay();
  play.disabled = false;
  byId('loading').textContent = '';
  requestAnimationFrame(loop);
}

boot().catch((error) => {
  byId('loading').textContent = error.message;
  console.error(error);
});
