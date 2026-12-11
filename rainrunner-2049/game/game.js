(() => {
  const { Mission, distance, clamp, cooldowns } = Rainrunner;
  const byId = id => document.getElementById(id);
  const get = (...ids) => Object.fromEntries(ids.map(id => [id, byId(id)]));
  const ui = get("world", "overlay", "mute", "brief", "start", "hud", "phase", "objective", "objective-detail",
    "evidence", "radar", "heading", "transmission", "health", "health-count", "patch-count", "stick", "dialog",
    "stamp", "result", "result-detail", "again", "again-title", "restart");
  const radar = ui.radar.getContext("2d");
  const evidenceItems = [...ui.evidence.children];
  const buttons = [...document.querySelectorAll("[data-act]")];
  const keys = new Set();
  const taps = new Set();
  const keyboard = { KeyF: "blaster", KeyQ: "scanner", Space: "dash", KeyE: "patch" };
  const stick = { id: null, x: 0, y: 0 };
  const pointer = { active: false, fire: false, x: 0, y: 0 };
  let mission, renderer, muted = false, audio, gain, samples = {}, paused = false, last = 0, clock = 0;
  let touchFire = false, messageUntil = 0, snap = true;

  async function wakeAudio() {
    if (!audio) {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio) return;
      audio = new Audio();
      gain = audio.createGain();
      gain.gain.value = muted ? 0 : .42;
      gain.connect(audio.destination);
      const rain = audio.createBuffer(1, audio.sampleRate * 3, audio.sampleRate);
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

  ui.mute.addEventListener("click", () => {
    muted = !muted;
    ui.mute.textContent = muted ? "SOUND OFF" : "SOUND ON";
    ui.mute.setAttribute("aria-pressed", String(muted));
    if (!muted) wakeAudio();
    if (gain) gain.gain.value = muted ? 0 : .42;
  });

  function resetInput() {
    keys.clear();
    taps.clear();
    pointer.active = pointer.fire = touchFire = false;
    stick.id = null;
    stick.x = stick.y = 0;
    ui.stick.style.setProperty("--dx", "0px");
    ui.stick.style.setProperty("--dy", "0px");
  }

  function start() {
    wakeAudio();
    if (!renderer) return;
    mission = new Mission(SECTOR);
    resetInput();
    messageUntil = 0;
    ui.transmission.textContent = "";
    ui.transmission.hidden = false;
    ui.brief.hidden = true;
    ui.dialog.hidden = true;
    ui.hud.hidden = false;
    ui.start.blur();
    ui.again.blur();
    ui.restart.blur();
    paused = false;
    snap = true;
  }

  function dialog(title, detail, action, stamp = "CASE FILE 09") {
    ui.stamp.textContent = stamp;
    ui.result.textContent = title;
    ui["result-detail"].textContent = detail;
    ui["again-title"].textContent = action;
    ui.restart.hidden = !paused;
    ui.transmission.hidden = true;
    ui.dialog.hidden = false;
    ui.again.focus({ preventScroll: true });
  }

  function togglePause() {
    if (!mission || ["won", "lost"].includes(mission.phase)) return;
    paused = !paused;
    resetInput();
    if (paused) dialog("Signal held.", "The market can wait. Resume when you’re ready.", "RESUME", "CHANNEL PAUSED");
    else {
      ui.dialog.hidden = true;
      ui.transmission.hidden = false;
      ui.again.blur();
    }
  }

  ui.start.addEventListener("click", start);
  ui.again.addEventListener("click", () => paused ? togglePause() : start());
  ui.restart.addEventListener("click", () => { if (paused) start(); });
  (async () => {
    try {
      const view = new RainRenderer(ui.world, ui.overlay);
      await view.load();
      renderer = view;
      ui.start.disabled = false;
      ui.start.firstChild.textContent = "ENTER SECTOR ";
    } catch (error) {
      ui.start.firstChild.textContent = "SECTOR UNAVAILABLE ";
      ui.brief.querySelector("p").textContent = error.message;
      console.error(error);
    }
  })();

  for (const button of buttons) {
    const id = button.dataset.act;
    button.addEventListener("pointerdown", e => {
      if (!mission || paused) return;
      e.preventDefault();
      button.setPointerCapture(e.pointerId);
      taps.add(id);
      if (id === "blaster") {
        touchFire = true;
        pointer.active = false;
      }
    });
    for (const type of ["lostpointercapture", "pointerup", "pointercancel"]) {
      button.addEventListener(type, () => { if (id === "blaster") touchFire = false; });
    }
    button.addEventListener("click", e => { if (!e.detail && !paused) taps.add(id); });
  }

  function updateStick(e) {
    if (e.pointerId !== stick.id) return;
    const rect = ui.stick.getBoundingClientRect();
    const x = (e.clientX - rect.left - rect.width / 2) / 36;
    const y = (e.clientY - rect.top - rect.height / 2) / 36;
    const d = Math.max(1, Math.hypot(x, y));
    stick.x = x / d;
    stick.y = y / d;
    ui.stick.style.setProperty("--dx", stick.x * 28 + "px");
    ui.stick.style.setProperty("--dy", stick.y * 28 + "px");
  }

  ui.stick.addEventListener("pointerdown", e => {
    if (stick.id !== null || paused) return;
    stick.id = e.pointerId;
    ui.stick.setPointerCapture(e.pointerId);
    pointer.active = false;
    updateStick(e);
  });
  ui.stick.addEventListener("pointermove", updateStick);
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
    ui.stick.addEventListener(type, e => {
      if (stick.id !== e.pointerId) return;
      stick.id = null;
      stick.x = stick.y = 0;
      ui.stick.style.setProperty("--dx", "0px");
      ui.stick.style.setProperty("--dy", "0px");
    });
  }

  function aimAt(e) {
    pointer.active = true;
    pointer.x = e.clientX;
    pointer.y = e.clientY;
  }
  ui.overlay.addEventListener("pointermove", e => { if (e.pointerType !== "touch") aimAt(e); });
  ui.overlay.addEventListener("pointerdown", e => {
    if (!mission || paused || e.button !== 0) return;
    e.preventDefault();
    ui.overlay.setPointerCapture(e.pointerId);
    aimAt(e);
    pointer.fire = true;
    taps.add("blaster");
  });
  for (const type of ["lostpointercapture", "pointerup", "pointercancel"]) {
    ui.overlay.addEventListener(type, () => { pointer.fire = false; });
  }

  window.addEventListener("keydown", e => {
    if (!mission) return;
    if (e.code === "Escape" && !e.repeat) togglePause();
    if (paused || e.target.closest?.("button") && ["Enter", "Space"].includes(e.code)) return;
    if (e.code in keyboard || e.code.startsWith("Arrow") || /^Key[WASD]$/.test(e.code)) {
      e.preventDefault();
      keys.add(e.code);
      if (!e.repeat && e.code in keyboard) taps.add(keyboard[e.code]);
    }
  });
  window.addEventListener("keyup", e => keys.delete(e.code));
  window.addEventListener("blur", () => { if (mission && !paused) togglePause(); });

  function controls() {
    const x = Number(keys.has("KeyD") || keys.has("ArrowRight")) - Number(keys.has("KeyA") || keys.has("ArrowLeft"));
    const y = Number(keys.has("KeyS") || keys.has("ArrowDown")) - Number(keys.has("KeyW") || keys.has("ArrowUp"));
    const acts = new Set(taps);
    taps.clear();
    if (pointer.fire || touchFire || keys.has("KeyF")) acts.add("blaster");
    let aim;
    if (acts.has("blaster")) {
      if (pointer.active) {
        aim = mission.enemies.find(enemy => {
          const [x, y] = renderer.screen(enemy.x, enemy.y);
          const size = enemy.type === "warden" ? 99 : 78;
          return Math.abs(x - pointer.x) < 24 * renderer.camera.zoom
            && pointer.y > y - size * renderer.camera.zoom && pointer.y < y + 10;
        }) || renderer.aim(pointer.x, pointer.y);
      } else {
        aim = [...mission.enemies].sort((a, b) => distance(mission.player, a) - distance(mission.player, b))
          .find(enemy => mission.clearPath(mission.player, enemy));
      }
    }
    return { move: [x + stick.x, y + stick.y], acts, aim };
  }

  const phases = {
    investigate: ["01 / INVESTIGATE", "Recover the baseline", "Pulse near the amber signals."],
    ambush: ["02 / AMBUSH", "Survive the crossfire", "Rogue replicants remaining: "],
    extract: ["03 / EXTRACT", "Get out of Sector 09", "Head back to the green beacon."],
    won: ["04 / CLOSED", "Baseline secured", "Extraction confirmed."],
    lost: ["04 / OFFLINE", "Signal dropped", "Field unit lost."]
  };

  function drawRadar(m) {
    radar.clearRect(0, 0, 130, 83);
    const dot = (x, y, r, color) => {
      radar.fillStyle = color;
      radar.beginPath();
      radar.arc(65 + (x - y) * .59, 7 + (x + y) * .33, r, 0, Math.PI * 2);
      radar.fill();
    };
    radar.strokeStyle = "#48737b";
    radar.fillStyle = "#0b222c";
    radar.beginPath();
    radar.moveTo(65, 7);
    radar.lineTo(124, 40);
    radar.lineTo(65, 73);
    radar.lineTo(6, 40);
    radar.closePath();
    radar.fill();
    radar.stroke();
    for (const c of m.evidence) if (!c.logged) dot(c.x, c.y, 2.6, "#ffd074");
    for (const e of m.enemies) dot(e.x, e.y, 2.5, e.spec.color);
    if (m.phase === "extract") dot(m.exit.x, m.exit.y, 3.8, "#73ffc1");
    dot(m.player.x, m.player.y, 3, "#e4ffff");
  }

  function sync(m) {
    const [phase, headline, detail] = phases[m.phase];
    ui.phase.textContent = phase;
    ui.objective.textContent = headline;
    ui["objective-detail"].textContent = detail + (m.phase === "ambush" ? m.enemies.length : "");
    evidenceItems.forEach((item, i) => item.classList.toggle("logged", m.evidence[i].logged));
    ui.health.value = m.player.health;
    ui["health-count"].textContent = String(m.player.health);
    ui["patch-count"].textContent = "E · " + m.player.patches;
    const nearest = m.phase === "investigate" ? m.evidence.filter(e => !e.logged) : m.phase === "extract" ? [m.exit] : m.enemies;
    ui.heading.textContent = nearest.length ? Math.round(Math.min(...nearest.map(a => distance(m.player, a)))) + " m" : "–– m";
    for (const button of buttons) {
      const id = button.dataset.act;
      button.style.setProperty("--cooldown", clamp(m.cooldowns[id] / cooldowns[id], 0, 1) * 100 + "%");
    }
    drawRadar(m);
    for (const e of m.events.splice(0)) {
      if (e.sound) play(e.sound);
      if (e.text) {
        ui.transmission.textContent = e.text;
        messageUntil = m.time + 4.25;
      }
    }
    if (m.time > messageUntil && ui.transmission.textContent) ui.transmission.textContent = "";
  }

  function frame(now) {
    const dt = Math.min(.15, (now - (last || now)) / 1000);
    last = now;
    clock += dt;
    if (mission) {
      if (!paused) {
        const input = controls();
        const steps = Math.max(1, Math.ceil(dt / (1 / 60)));
        for (let i = 0; i < steps; i++) mission.update(dt / steps, input);
        sync(mission);
        if (ui.dialog.hidden && mission.phase === "won") dialog("Case closed.", `Three fragments secured. ${mission.down} replicants down. Someone will come looking for the voice you found.`, "PLAY AGAIN", "EXTRACTION CONFIRMED");
        else if (ui.dialog.hidden && mission.phase === "lost") dialog("Signal lost.", `Baseline fragments recovered: ${mission.found} / 3. The night market keeps its secrets.`, "REDEPLOY", "FIELD UNIT OFFLINE");
      }
      renderer.render(mission, clock, snap);
      snap = false;
    }
    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
})();
