(() => {
  const { Mission, distance } = Rainrunner;
  const overlay = document.getElementById("overlay");
  const ctx = overlay.getContext("2d");
  const hud = new RainHUD(ctx);
  const keys = new Set(), taps = new Set(), shots = new Set();
  const keyboard = { KeyF: "blaster", KeyQ: "scanner", Space: "dash", KeyE: "patch" };
  const stick = { id: null, x: 0, y: 0, cx: 0, cy: 0 };
  const pointer = { active: false, x: 0, y: 0 };
  let renderer, mission, transmission, error, paused = false, selected = false;
  let muted = false, audio, gain, samples = {}, snap = true, last = 0, clock = 0, resultAt;
  let touch = matchMedia("(pointer: coarse)").matches;

  async function wakeAudio() {
    if (!audio) {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio) return;
      audio = new Audio();
      gain = audio.createGain();
      gain.gain.value = muted ? 0 : .42;
      gain.connect(audio.destination);
      const rain = audio.createBuffer(1, audio.sampleRate * 4, audio.sampleRate);
      const data = rain.getChannelData(0);
      let low = 0;
      for (let i = 0; i < data.length; i++) {
        low = .81 * low + .19 * (Math.random() * 2 - 1);
        data[i] = low;
      }
      const bed = audio.createBufferSource(), level = audio.createGain();
      bed.buffer = rain;
      bed.loop = true;
      level.gain.value = .14;
      bed.connect(level).connect(gain);
      bed.start();
      for (const freq of [49, 73.42, 98.5]) {
        const osc = audio.createOscillator(), volume = audio.createGain();
        osc.type = "sine";
        osc.frequency.value = freq;
        volume.gain.value = .018;
        osc.connect(volume).connect(gain);
        osc.start();
      }
      for (const [id, bytes] of Object.entries(window.RAIN_AUDIO || {})) {
        const raw = Uint8Array.from(atob(bytes), item => item.charCodeAt(0));
        audio.decodeAudioData(raw.buffer).then(buffer => { samples[id] = buffer; }).catch(console.warn);
      }
    }
    if (audio.state === "suspended") await audio.resume();
  }

  function play(id) {
    if (!audio || !samples[id]) return;
    const shot = audio.createBufferSource();
    shot.buffer = samples[id];
    shot.playbackRate.value = .95 + Math.random() * .1;
    shot.connect(gain);
    shot.start();
  }

  function resetInput() {
    keys.clear(); taps.clear(); shots.clear();
    pointer.active = false;
    stick.id = null; stick.x = stick.y = 0;
  }

  function start() {
    if (!renderer) return;
    wakeAudio();
    mission = new Mission(SECTOR);
    transmission = { text: touch ? "Move with the stick. Tap scan near an amber signal." :
      "WASD to move. Press Q near an amber signal to scan.", start: 0 };
    resetInput();
    paused = selected = false;
    resultAt = undefined;
    snap = true;
  }

  function togglePause() {
    if (!mission || ["won", "lost"].includes(mission.phase)) return;
    paused = !paused;
    selected = false;
    resetInput();
  }

  function mute() {
    muted = !muted;
    if (!muted) wakeAudio();
    if (gain) gain.gain.value = muted ? 0 : .42;
  }

  (async () => {
    try {
      const view = new RainRenderer(document.getElementById("world"), overlay);
      await view.load();
      await hud.load();
      renderer = view;
    } catch (failure) {
      error = failure;
      console.error(failure);
    }
  })();

  function moveStick(e) {
    const x = (e.clientX - stick.cx) / 31, y = (e.clientY - stick.cy) / 31;
    const d = Math.max(1, Math.hypot(x, y));
    stick.x = x / d;
    stick.y = y / d;
  }

  overlay.addEventListener("pointerdown", e => {
    if (e.button !== 0) return;
    if (e.pointerType === "touch") touch = true;
    const hit = hud.at(e.clientX, e.clientY), id = hit?.id;
    if (id === "mute") { mute(); return; }
    if (id === "start") { start(); return; }
    if (id === "resume") { togglePause(); return; }
    if (!mission || paused || ["won", "lost"].includes(mission.phase)) return;
    if (!id && e.pointerType === "touch") return;
    e.preventDefault();
    overlay.setPointerCapture(e.pointerId);
    if (id === "stick") {
      if (stick.id !== null) return;
      stick.id = e.pointerId;
      stick.cx = hit.x + hit.w / 2;
      stick.cy = hit.y + hit.h / 2;
      pointer.active = false;
      moveStick(e);
    } else {
      pointer.active = !id && e.pointerType !== "touch";
      pointer.x = e.clientX;
      pointer.y = e.clientY;
      const ability = id || "blaster";
      if (ability === "blaster") shots.add(e.pointerId);
      taps.add(ability);
    }
  });
  overlay.addEventListener("pointermove", e => {
    if (e.pointerId === stick.id) moveStick(e);
    else if (e.pointerType !== "touch") {
      pointer.active = true;
      pointer.x = e.clientX;
      pointer.y = e.clientY;
    }
  });
  for (const type of ["lostpointercapture", "pointerup", "pointercancel"]) overlay.addEventListener(type, e => {
    shots.delete(e.pointerId);
    if (e.pointerId === stick.id) { stick.id = null; stick.x = stick.y = 0; }
  });

  window.addEventListener("keydown", e => {
    const { code, repeat } = e;
    if (code === "KeyM" && !repeat) { mute(); return; }
    if (!mission || paused || ["won", "lost"].includes(mission.phase)) {
      if (paused && (code === "ArrowUp" || code === "ArrowDown") && !repeat) selected = !selected;
      if (!repeat && ["Enter", "Space"].includes(code)) {
        e.preventDefault();
        if (paused && !selected) togglePause();
        else start();
      } else if (paused && code === "Escape" && !repeat) togglePause();
      return;
    }
    if (code === "Escape" && !repeat) { togglePause(); return; }
    if (code in keyboard || code.startsWith("Arrow") || /^Key[WASD]$/.test(code)) {
      e.preventDefault();
      keys.add(code);
      if (!repeat && code in keyboard) taps.add(keyboard[code]);
    }
  });
  window.addEventListener("keyup", e => keys.delete(e.code));
  window.addEventListener("blur", () => { if (mission && !paused) togglePause(); });

  function controls() {
    const x = Number(keys.has("KeyD") || keys.has("ArrowRight")) - Number(keys.has("KeyA") || keys.has("ArrowLeft"));
    const y = Number(keys.has("KeyS") || keys.has("ArrowDown")) - Number(keys.has("KeyW") || keys.has("ArrowUp"));
    const acts = new Set(taps);
    taps.clear();
    if (shots.size || keys.has("KeyF")) acts.add("blaster");
    let aim;
    if (acts.has("blaster")) {
      if (pointer.active) {
        aim = mission.enemies.find(enemy => renderer.actorAt(enemy, pointer.x, pointer.y)) ||
          renderer.aim(pointer.x, pointer.y);
      } else {
        aim = [...mission.enemies].sort((a, b) => distance(mission.player, a) - distance(mission.player, b))
          .find(enemy => mission.clearPath(mission.player, enemy));
      }
    }
    return { move: [x + stick.x, y + stick.y], acts, aim };
  }

  function frame(now) {
    const dt = Math.min(.15, (now - (last || now)) / 1000);
    last = now;
    clock += dt;
    if (mission) {
      const result = ["won", "lost"].includes(mission.phase);
      if (!paused && !result) {
        const input = controls(), steps = Math.max(1, Math.ceil(dt * 60));
        for (let i = 0; i < steps; i++) mission.update(dt / steps, input);
        for (const e of mission.events.splice(0)) {
          if (e.sound) play(e.sound);
          if (e.text) transmission = { text: e.text, start: mission.time };
        }
      }
      const outcome = mission.phase === "won" || mission.phase === "lost";
      if (outcome) {
        resultAt ??= clock;
        for (const effect of mission.effects) effect.age += dt * .17;
        mission.effects = mission.effects.filter(effect => effect.age < effect.ttl);
        mission.shake = Math.max(0, mission.shake - dt * 4);
      }
      const elapsed = outcome ? clock - resultAt : 0;
      renderer.render(mission, outcome ? resultAt + Math.min(2.5, elapsed) * .15 : clock, snap, touch, elapsed);
      snap = false;
      hud.begin(renderer.width, renderer.height);
      if (outcome) hud.result(mission.phase, mission, elapsed);
      else {
        hud.game(mission, clock, paused ? null : transmission, touch, stick);
        if (paused) hud.pause(selected);
      }
    } else {
      if (renderer) renderer.resize();
      else {
        if (overlay.width !== overlay.clientWidth) overlay.width = overlay.clientWidth;
        if (overlay.height !== overlay.clientHeight) overlay.height = overlay.clientHeight;
      }
      hud.begin(overlay.clientWidth, overlay.clientHeight);
      hud.title(clock, Boolean(renderer), error);
    }
    hud.mute(muted);
    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
})();
