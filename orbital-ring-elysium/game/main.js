import { abilities, domeDuration, Mission } from './mission.js';
import { ArenaView } from './renderer.js';
import { Controls } from './input.js';

const el = id => document.getElementById(id);
const canvas = el('arena'), hud = el('hud'), briefing = el('briefing'), result = el('result');
const launch = el('launch'), loading = el('loading'), retry = el('retry');
const menu = el('controls-menu'), bindings = el('bindings'), back = el('controls-back');
const menuHint = el('menu-hint'), titleChoices = [launch, menu];
const map = el('map'), scope = map.getContext('2d');
const battle = el('battle-ink'), ink = battle.getContext('2d');
const buttons = [...document.querySelectorAll('[data-ability]')];
const bestKey = 'orbital-ring-elysium.best';
const stages = [
  ['Scrapyard', 'Clear the scrapyard'],
  ['Airlock', 'Breach the bulkhead'],
  ['Elysium', 'Secure the orbital ward'],
  ['Med-bay', 'Reach the medical beacon']
];
const offline = globalThis.ELY_FILES;
const art = Object.fromEntries(Object.entries({arena: 'edition-arena', actors: 'edition-motion', combat: 'edition-combat', effects: 'effects'}).flatMap(([name, file]) => [
  [name, '../assets/processed/' + file + '.webp'], [name + 'Normal', '../assets/normals/' + file + '_normal.webp']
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
    this.ambience = null;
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
      this.context.resume().then(() => {
        if (!this.ambience) this.startAmbience();
      }).catch(() => {});
    } catch {
      // The arena remains playable if audio is unavailable.
    }
  }
  startAmbience() {
    const context = this.context, gain = context.createGain(), swell = context.createOscillator();
    const depth = context.createGain(), filter = context.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 195;
    gain.gain.value = .012;
    swell.frequency.value = .17;
    depth.gain.value = .005;
    swell.connect(depth).connect(gain.gain);
    for (const frequency of [41.2, 61.74, 83.1]) {
      const voice = context.createOscillator();
      voice.type = 'triangle';
      voice.frequency.value = frequency;
      voice.connect(filter);
      voice.start();
    }
    filter.connect(gain).connect(context.destination);
    swell.start();
    this.ambience = filter;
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
let mission, view, geometry, mapBase, assetsReady = false;
let prev = performance.now(), freeze = 0, inkDrawn = false;
const defeatHold = .44;
let mapTime = -1;
const pending = new Set();
let selected = 0;

function selectChoice(index, focus = false) {
  selected = index;
  titleChoices.forEach((choice, i) => choice.toggleAttribute('data-selected', i === selected));
  if (focus) titleChoices[selected].focus();
}

function showBindings(open) {
  bindings.hidden = !open;
  launch.parentElement.hidden = open;
  menu.setAttribute('aria-expanded', open);
  (open ? back : menu).focus();
}

function makeMap(plan) {
  const base = document.createElement('canvas');
  base.width = map.width;
  base.height = map.height;
  const ink = base.getContext('2d');
  const sx = base.width / plan.tiles[0].length, sy = base.height / plan.tiles.length;
  plan.tiles.forEach((row, y) => row.forEach((tile, x) => {
    const warm = x < 15;
    ink.fillStyle = ({wall: '#101720', cover: warm ? '#4b382e' : '#334454', breach: '#7e5a43'})[tile]
      ?? (warm ? '#795a42' : '#426375');
    ink.fillRect(x * sx, y * sy, sx, sy);
  }));
  return base;
}

function updateMap(m) {
  scope.drawImage(mapBase, 0, 0);
  const sx = map.width / m.width, sy = map.height / m.height;
  const box = view.view;
  scope.strokeStyle = '#d9e9df80';
  scope.strokeRect(box.x * sx, box.y * sy, box.width * sx, box.height * sy);
  function marker(point, color, size) {
    scope.fillStyle = color;
    scope.fillRect(point.x * sx - size / 2, point.y * sy - size / 2, size, size);
  }
  for (const enemy of m.active()) marker(enemy, enemy.control ? '#c7a0ff' : '#ff8866', 4);
  if (m.stage === 1) m.gates.forEach(gate => marker(gate, '#e9c17f', 4));
  if (m.stage >= 2) marker(m.medbay, '#88ffbe', 7);
  marker(m.hero, '#e1ffff', 6);
}

function start() {
  if (!assetsReady || !bindings.hidden || (mission && !mission.outcome)) return;
  if (mission?.outcome === 'lost' && result.hidden) return;
  audio.unlock();
  controls.reset();
  pending.clear();
  freeze = 0;
  mission = new Mission(geometry, index => audio.play(index));
  view.frame(mission, true);
  mapTime = -1;
  briefing.hidden = result.hidden = true;
  hud.hidden = false;
  document.activeElement?.blur?.();
  updateHud();
}

function updateHud() {
  const m = mission, h = m.hero;
  if (audio.ambience) audio.ambience.frequency.value = m.stage < 2 ? 195 : 112;
  el('sector').textContent = stages[m.stage][0];
  el('objective').textContent = stages[m.stage][1];
  const threats = m.enemies.filter(e => e.hp > 0 && e.sector === (m.stage >= 2 ? 1 : 0)).length;
  el('subobjective').textContent = m.stage === 1 ? 'Airlock →'
    : m.stage === 3 ? 'Beacon →'
    : threats + (threats === 1 ? ' hostile' : ' hostiles');
  el('hp').textContent = h.hp;
  el('life').style.width = h.hp + '%';
  el('life').parentNode.setAttribute('aria-valuenow', h.hp);
  const shield = Math.round(100 * h.shield / domeDuration);
  el('dome').style.width = shield + '%';
  el('dome').parentNode.setAttribute('aria-valuenow', shield);
  el('score').textContent = String(m.score).padStart(5, '0');
  const notice = m.noticeTime ? m.notice : '';
  if (el('comms').textContent !== notice) el('comms').textContent = notice;
  const keys = controls.mode === 'gamepad' ? ['A', 'RT', 'LB', 'RB'] : ['Space', 'LMB', 'Q', 'E'];
  buttons.forEach((button, index) => {
    button.style.setProperty('--sweep', (1 - h.cooldown[index] / abilities[index].cooldown) * 360 + 'deg');
    button.querySelector('kbd').textContent = keys[index];
  });
  if (m.elapsed >= mapTime) {
    updateMap(m);
    mapTime = m.elapsed + .12;
  }
}

function end() {
  const win = mission.outcome === 'won';
  best = Math.max(best, mission.score);
  try { localStorage.setItem(bestKey, String(best)); } catch {}
  result.dataset.outcome = mission.outcome;
  el('result-label').textContent = win ? 'Victory' : 'Defeat';
  el('result-title').textContent = win ? 'MED-BAY SECURED' : 'SIGNAL LOST';
  el('result-score').textContent = 'SCORE ' + mission.score + '  /  BEST ' + best;
  result.hidden = false;
  hud.hidden = true;
  retry.focus();
}

function drawInk(m) {
  const width = battle.clientWidth, height = battle.clientHeight;
  if (!m.damageInk.length) {
    if (inkDrawn) ink.clearRect(0, 0, battle.width, battle.height);
    inkDrawn = false;
    return;
  }
  if (battle.width !== width || battle.height !== height) {
    battle.width = width;
    battle.height = height;
  }
  ink.clearRect(0, 0, width, height);
  inkDrawn = true;
  const box = view.view;
  ink.font = '700 23px Rajdhani, monospace';
  ink.textAlign = 'center';
  ink.lineWidth = 3;
  for (const mark of m.damageInk) {
    const x = (mark.x - box.x) * width / box.width;
    const y = (mark.y - box.y) * height / box.height - (.63 - mark.ttl) * 53;
    ink.globalAlpha = Math.min(1, mark.ttl * 4);
    ink.fillStyle = '#ffe6aa';
    ink.strokeStyle = '#1c1119';
    ink.strokeText(mark.hp, x, y);
    ink.fillText(mark.hp, x, y);
  }
  ink.globalAlpha = 1;
}

const controls = new Controls(canvas, el('pad'), start, () => assetsReady && bindings.hidden && (!mission || !!mission.outcome));
launch.addEventListener('click', start);
retry.addEventListener('click', start);
menu.addEventListener('click', () => showBindings(true));
back.addEventListener('click', () => showBindings(false));
titleChoices.forEach((choice, index) => {
  choice.addEventListener('pointerenter', () => selectChoice(index));
  choice.addEventListener('focus', () => selectChoice(index));
});
addEventListener('keydown', event => {
  if (briefing.hidden) return;
  if (!bindings.hidden) {
    if (event.code === 'Escape') showBindings(false);
    return;
  }
  if (!assetsReady || event.ctrlKey || event.altKey || event.metaKey) return;
  menuHint.hidden = true;
  if (event.code === 'ArrowUp' || event.code === 'ArrowDown') {
    event.preventDefault();
    selectChoice(1 - selected, true);
  } else if (!titleChoices.includes(document.activeElement) && event.code !== 'Tab') {
    selectChoice(selected, true);
  }
});
canvas.addEventListener('webglcontextlost', event => {
  event.preventDefault();
  assetsReady = false;
  mission = null;
  hud.hidden = result.hidden = true;
  briefing.hidden = false;
  launch.disabled = true;
  menuHint.hidden = true;
  loading.textContent = 'Graphics interrupted. Reload to play.';
});

function loop(now) {
  const frameTime = Math.max(0, (now - prev) / 1000);
  const dt = Math.min(.075, frameTime);
  prev = now;
  const input = controls.poll(view?.view, mission?.hero);
  if (mission?.outcome === 'lost' && result.hidden) {
    mission.hero.death += dt;
    mission.elapsed += dt;
    mission.shake = Math.max(0, mission.shake - dt);
    view.frame(mission, false, frameTime);
    view.draw(mission);
    if (mission.hero.death >= defeatHold) end();
  } else if (!mission || mission.outcome) {
    if (!bindings.hidden) {
      if (input.padBack || input.padConfirm) showBindings(false);
    } else if (!briefing.hidden && assetsReady) {
      if (input.padMove) {
        selectChoice(input.padMove < 0 ? 0 : 1, true);
        menuHint.hidden = true;
      }
      if (input.padConfirm) titleChoices[selected].click();
      else if (input.padStart) start();
    } else if (input.padStart || input.padConfirm) start();
  } else if (document.visibilityState === 'visible') {
    for (const action of input.actions) pending.add(action);
    const activeTime = Math.max(0, dt - freeze);
    freeze = Math.max(0, freeze - dt);
    if (activeTime > 0) {
      const steps = Math.ceil(activeTime / .025);
      for (let i = 0; i < steps; i++) {
        mission.step(activeTime / steps, {...input, actions: pending});
        pending.clear();
        if (mission.impactPause > 0) {
          freeze = mission.impactPause;
          mission.impactPause = 0;
          break;
        }
      }
    }
    view.frame(mission, false, frameTime);
    view.draw(mission, input.aim);
    drawInk(mission);
    updateHud();
    if (mission.outcome === 'won') end();
  }
  requestAnimationFrame(loop);
}

async function initialize() {
  try {
    view = new ArenaView(canvas);
    audio.preload();
    const [plan, atlas] = await Promise.all([data('../assets/plan/geometry.json'), data('../assets/processed/atlas.json')]);
    geometry = plan;
    mapBase = makeMap(plan);
    await view.load(Object.fromEntries(Object.entries(art).map(([name, path]) => [name, source(path)])), atlas);
    assetsReady = true;
    launch.disabled = false;
    loading.textContent = '';
    menuHint.hidden = false;
    requestAnimationFrame(loop);
  } catch (error) {
    loading.textContent = 'Unable to start: ' + error.message;
  }
}

initialize();
