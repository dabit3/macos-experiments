import { ABILITIES, LIMIT, QUOTA } from "./game.js";

const $ = (id) => document.getElementById(id);
const padded = (value) => String(value).padStart(2, "0");
const clock = (value) => {
  const seconds = Math.max(0, Math.ceil(value));
  return `${padded(Math.floor(seconds / 60))}:${padded(seconds % 60)}`;
};

function value(id, n, max = 100) {
  const meter = $(`${id}-meter`);
  const rounded = Math.round(n);
  meter.style.setProperty("--value", `${100 * n / max}%`);
  meter.setAttribute("aria-valuenow", rounded);
  $(`${id}-value`).textContent = padded(rounded);
}

export class HUD {
  constructor(game, audio, start) {
    this.game = game;
    this.audio = audio;
    this.start = start;
    this.phase = null;
    this.notice = null;
    $("start").disabled = false;
    $("start").addEventListener("click", start);
    $("again").addEventListener("click", start);
    $("mute").addEventListener("click", () => {
      audio.unlock();
      audio.setMuted(!audio.muted);
      $("mute").ariaPressed = String(audio.muted);
      $("sound-state").textContent = audio.muted ? "OFF" : "ON";
    });
  }

  update() {
    const g = this.game;
    if (g.phase !== this.phase) {
      this.phase = g.phase;
      $("title-screen").hidden = g.phase !== "title";
      $("mission-hud").hidden = g.phase !== "playing";
      $("end-screen").hidden = g.phase !== "victory" && g.phase !== "defeat";
      if (!$("end-screen").hidden) {
        $("end-screen").dataset.outcome = g.phase;
        $("end-label").textContent = g.phase === "victory" ? "EXTRACTION CONFIRMED" : "SIGNAL LOST";
        $("end-title").textContent = g.phase === "victory" ? "BASIN SECURED" : "SIEGE FAILED";
        $("end-detail").textContent = g.phase === "victory"
          ? "Your spice quota is safe. The Imperium can count its dead." : g.reason;
        $("final-spice").textContent = `${g.spice} / ${QUOTA}`;
        $("final-kills").textContent = padded(g.kills);
        $("final-diversions").textContent = padded(g.diversions);
        $("final-time").textContent = clock(g.time);
        $("again").focus({ preventScroll: true });
      }
    }
    if (g.phase !== "playing") return;
    value("spice", g.spice, QUOTA);
    value("health", g.player.hp);
    value("shield", g.player.shield);
    value("worm", g.vibration);
    $("wave").textContent = `0${g.wave} / 03`;
    $("hostiles").textContent = padded(g.enemies.length);
    $("clock").textContent = clock(LIMIT - g.time);
    $("clock").classList.toggle("urgent", LIMIT - g.time < 20);
    $("worm-signal").textContent = g.worm ? (g.worm.diverted ? "DIVERTED" : "BREACH IMMINENT")
      : g.vibration >= 60 ? "UNSTABLE" : g.thumper ? "LURE ACTIVE" : "LOW";
    $("worm-meter").classList.toggle("urgent", g.vibration >= 60);
    $("surface").textContent = g.harvesting ? "HARVESTING SPICE"
      : g.world.surface(g.player.x, g.player.y) === "deep_open_sand" ? "DEEP SAND" : "FIRM GROUND";
    const notice = g.notice && g.time < g.notice.until ? g.notice : null;
    if (notice !== this.notice) {
      this.notice = notice;
      $("notice").hidden = !notice;
      if (notice) {
        $("notice-title").textContent = notice.title;
        $("notice-detail").textContent = notice.detail;
      }
    }
    for (const ability of ABILITIES) {
      const remaining = g.cooldowns[ability.id];
      const slot = $(`slot-${ability.id}`);
      const held = ability.id === "blade" && g.bladeAt !== null;
      const progress = held ? Math.min(1, (g.time - g.bladeAt) / .34) : remaining / ability.seconds;
      slot.style.setProperty("--cooldown", `${progress * 100}%`);
      slot.classList.toggle("cooling", remaining > 0);
      slot.classList.toggle("charging", held);
      slot.querySelector("small").textContent = held ? (progress >= 1 ? "RELEASE" : "CHARGING")
        : remaining > 0 ? `${remaining.toFixed(1)} S` : "READY";
    }
  }
}
