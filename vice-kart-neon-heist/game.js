(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const { Race, abilities, gatePositions, track } = Vice;
  const race = new Race();
  const play = $("play"), map = $("map"), pen = map.getContext("2d");
  const gear = [...document.querySelectorAll("[data-ability]")];
  const allDrive = [...document.querySelectorAll("[data-drive]")];
  const keyboard = new Set(), touch = new Map();
  const step = 1 / 90;
  let renderer, ready = false, clock = 0, accumulator = 0, lastHUD = -1;
  let notice = "", noticeUntil = 0, previousPad = [];
  let audio, mix, oscillator, contextAudio = [];
  const padNumber = n => String(n).padStart(2, "0");

  const storage = {
    read(key) { try { return localStorage.getItem("vice-kart-" + key); } catch { return null; } },
    write(key, value) { try { localStorage.setItem("vice-kart-" + key, value); } catch { /* Private browsing. */ } }
  };
  let muted = storage.read("mute") === "1";
  const names = ["nitro", "emp", "oil", "jammer"];

  function setSound() {
    $("sound").setAttribute("aria-pressed", String(!muted));
    $("sound").querySelector("span").textContent = muted ? "Sound off" : "Sound on";
    if (mix) mix.gain.setTargetAtTime(muted ? 0 : .43, audio.currentTime, .04);
  }
  function wakeSound() {
    try {
      if (!audio) {
        audio = new AudioContext();
        mix = audio.createGain();
        mix.gain.value = muted ? 0 : .43;
        mix.connect(audio.destination);
        oscillator = audio.createOscillator();
        oscillator.type = "triangle";
        const low = audio.createBiquadFilter(), gain = audio.createGain();
        low.type = "lowpass";
        low.frequency.value = 255;
        gain.gain.value = 0;
        oscillator.connect(low).connect(gain).connect(mix);
        oscillator.start();
        oscillator.motorGain = gain.gain;
        contextAudio = names.map(name => new Audio("assets/audio/" + name + ".wav"));
        for (const clip of contextAudio) {
          clip.preload = "auto";
          audio.createMediaElementSource(clip).connect(mix);
        }
      }
      audio.resume().catch(() => {});
    } catch { /* Audio is optional on browsers that block Web Audio. */ }
  }
  function pulse(kind) {
    if (!audio || !mix || muted) return;
    const tone = audio.createOscillator(), gain = audio.createGain(), now = audio.currentTime;
    const pitches = { pickup: [680,1150], gate: [435,920], hit: [115,39], recovery: [340,228] };
    const [start, end] = pitches[kind];
    tone.type = kind === "hit" ? "sawtooth" : "triangle";
    tone.frequency.setValueAtTime(start, now);
    tone.frequency.exponentialRampToValueAtTime(end, now + .15);
    gain.gain.setValueAtTime(.13, now);
    gain.gain.exponentialRampToValueAtTime(.001, now + .22);
    tone.connect(gain).connect(mix);
    tone.start();
    tone.stop(now + .24);
  }

  function engine(active) {
    if (!oscillator) return;
    const speed = Math.abs(race.player.speed);
    oscillator.frequency.setTargetAtTime(38 + speed * .34, audio.currentTime, .06);
    oscillator.motorGain.setTargetAtTime(active ? .042 + speed * .00022 : 0, audio.currentTime, .07);
  }
  function message(text, seconds = 1.6) {
    notice = text;
    noticeUntil = race.t + seconds;
  }
  function events() {
    for (const event of race.events.splice(0)) {
      if (event.kind === "ability") {
        const clip = contextAudio[event.id];
        if (clip && !muted) {
          clip.currentTime = 0;
          clip.playbackRate = .96 + Math.random() * .09;
          clip.preservesPitch = false;
          clip.play().catch(() => {});
        }
        message(abilities[event.id].name.toUpperCase() + " DEPLOYED");
      } else {
        pulse(event.kind);
        if (event.kind === "gate") message("GATE CLEARED  /  +3.5 SEC");
        if (event.kind === "pickup") message(abilities[event.id].name.toUpperCase() + " ACQUIRED");
        if (event.kind === "hit") message("IMPACT  /  HULL DAMAGED");
        if (event.kind === "recovery") message("BACK ON TRACK  /  −3 SEC");
      }
    }
  }
  function minimap() {
    pen.clearRect(0, 0, map.width, map.height);
    const sx = (map.width-6) / track.width;
    const sy = (map.height-6) / track.height;
    pen.beginPath();
    track.route.forEach(([x,y], i) => pen[i ? "lineTo" : "moveTo"](x*sx+3,y*sy+3));
    pen.closePath();
    pen.lineWidth = 7;
    pen.strokeStyle = "#26344d";
    pen.stroke();
    pen.lineWidth = 2;
    pen.strokeStyle = "#7793aa";
    pen.stroke();
    const dot = ({ x, y }, radius, color) => {
      pen.beginPath();
      pen.arc(x*sx+3, y*sy+3, radius, 0, Math.PI*2);
      pen.fillStyle = color;
      pen.fill();
    };
    for (const car of race.enemies) dot(car, 3, car.id === 2 ? "#ffbe77" : "#ff588d");
    dot(gatePositions[race.gate], 4, "#b2ffcc");
    dot(race.player, 4, "#74dfff");
  }
  function hud() {
    $("lap").firstChild.nodeValue = padNumber(Math.min(race.lap, 2));
    $("gate").firstChild.nodeValue = padNumber(race.gate || 5);
    $("time").textContent = race.remaining.toFixed(1);
    $("time").classList.toggle("low", race.remaining <= 10);
    const level = Math.ceil(race.heat / 20);
    $("wanted").textContent = "◆".repeat(level) + "◇".repeat(5-level);
    $("wanted").setAttribute("aria-label", "Wanted level " + level + " of 5");
    $("hull").textContent = race.hull + "%";
    $("damage").value = race.hull;
    $("speed").textContent = String(Math.round(Math.abs(race.player.speed) * .93)).padStart(3, "0");
    for (const [i, button] of gear.entries()) {
      button.disabled = race.inventory[i] === 0;
      button.lastElementChild.textContent = race.inventory[i];
    }
    const current = race.t < noticeUntil ? notice : "";
    if ($("notice").textContent !== current) $("notice").textContent = current;
    minimap();
  }
  function clear() {
    keyboard.clear();
    touch.clear();
    for (const button of allDrive) delete button.dataset.held;
  }
  function start() {
    if (!ready) return;
    wakeSound();
    for (const clip of contextAudio) {
      clip.pause();
      clip.currentTime = 0;
    }
    clear();
    race.reset();
    document.body.dataset.mode = race.mode;
    lastHUD = -1;
    clock = 0;
    accumulator = 0;
    message("DRIVE  /  FOLLOW THE MINT GATES", 3);
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  }
  function finish() {
    const win = race.mode === "win";
    const oldBest = Number(storage.read("best")) || Infinity;
    const newBest = win && race.t < oldBest;
    if (newBest) storage.write("best", race.t);
    $("result").textContent = win ? "CLEAN GETAWAY" : race.bust;
    $("report").textContent = win ? "Both laps clear. The plates are wiped and the take is yours."
      : race.bust === "TIME EXPIRED" ? "The exit closed before you cleared the coastal loop."
      : "The chase tore through your hull. Next run, give them the slip.";
    $("result-time").textContent = "RUN / " + race.t.toFixed(1) + " SEC";
    $("record").textContent = newBest ? "NEW PERSONAL BEST"
      : oldBest < Infinity ? "BEST / " + oldBest.toFixed(1) + " SEC" : "";
    clear();
    document.body.dataset.mode = race.mode;
    $("result").focus();
  }

  function controls() {
    const key = (...names) => names.some(name => keyboard.has(name));
    const held = name => [...touch.values()].includes(name);
    const pad = navigator.getGamepads?.()[0];
    const pressed = i => !!pad?.buttons[i]?.pressed;
    for (let i = 0; i < gear.length; i++) {
      if (pressed(i+4) && !previousPad[i]) race.fire(i);
      previousPad[i] = pressed(i+4);
    }
    const axis = pad?.axes[0] || 0;
    return {
      go: key("KeyW", "ArrowUp") || held("go") || pressed(0) || pressed(15),
      back: key("KeyS", "ArrowDown") || held("back") || pressed(1),
      drift: key("Space") || held("drift") || pressed(2),
      turn: Number(key("KeyD", "ArrowRight") || held("right")) -
        Number(key("KeyA", "ArrowLeft") || held("left")) || (Math.abs(axis) > .14 ? axis : 0)
    };
  }

  function frame(now) {
    requestAnimationFrame(frame);
    const delta = clock ? Math.min(.1, (now - clock) / 1000) : 0;
    clock = now;
    if (race.mode !== "race") {
      engine(false);
      return;
    }
    accumulator += delta;
    const input = controls();
    while (accumulator >= step) {
      race.update(step, input);
      accumulator -= step;
    }
    events();
    renderer.render(race);
    engine(race.mode === "race");
    if (race.t - lastHUD >= .07) {
      lastHUD = race.t;
      hud();
    }
    if (race.mode !== "race") finish();
  }
  const movement = ["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"];
  window.addEventListener("keydown", event => {
    if (race.mode !== "race") return;
    const code = event.code;
    if (movement.includes(code)) {
      keyboard.add(code);
      event.preventDefault();
    }
    if (event.repeat) return;
    if (/^Digit[1-4]$/.test(code)) race.fire(Number(code.at(-1))-1);
    if (code === "KeyC") race.recover();
    if (code === "KeyR") start();
  });
  window.addEventListener("keyup", event => keyboard.delete(event.code));
  window.addEventListener("blur", clear);
  document.addEventListener("visibilitychange", () => { clock = 0; accumulator = 0; clear(); });
  for (const button of allDrive) {
    button.addEventListener("pointerdown", event => {
      event.preventDefault();
      button.setPointerCapture(event.pointerId);
      touch.set(event.pointerId, button.dataset.drive);
      button.dataset.held = "";
    });
    const release = event => {
      touch.delete(event.pointerId);
      if (![...touch.values()].includes(button.dataset.drive)) delete button.dataset.held;
    };
    for (const name of ["pointerup", "pointercancel", "lostpointercapture"]) button.addEventListener(name, release);
  }
  gear.forEach((button, i) => button.addEventListener("click", () => race.fire(i)));
  $("recover").addEventListener("click", () => race.recover());
  $("restart").addEventListener("click", start);
  $("sound").addEventListener("click", () => {
    muted = !muted;
    storage.write("mute", muted ? "1" : "0");
    if (!muted) wakeSound();
    setSound();
  });
  play.addEventListener("click", start);
  $("retry").addEventListener("click", start);
  $("home").addEventListener("click", () => {
    race.mode = "title";
    document.body.dataset.mode = "title";
    play.focus();
  });
  setSound();
  (async () => {
    try {
      renderer = new ViceRenderer($("world"), $("ink"));
      await renderer.ready;
      ready = true;
      play.disabled = false;
      play.firstElementChild.textContent = "Start heist";
      requestAnimationFrame(frame);
    } catch (error) {
      $("error").hidden = false;
      $("error").textContent = location.protocol === "file:" ?
        "Serve this folder over localhost to load the WebGL textures. See README for the one-line command."
        : error.message;
      play.firstElementChild.textContent = "Circuit unavailable";
    }
  })();
})();
