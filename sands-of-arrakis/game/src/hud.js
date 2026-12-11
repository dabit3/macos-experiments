import { ABILITIES, BLADE_CHARGE, LIMIT, QUOTA, WORM_LANE } from "./game.js";
import { SIZE } from "./world.js";

const $ = (id) => document.getElementById(id);
const padded = (value) => String(value).padStart(2, "0");
const surf = { outside: "#140f0f", walkable_sand: "#725036", deep_open_sand: "#9c7348",
  rock_outcrop: "#382924", monolith_wall: "#281f1d", spice_vein: "#ac7254",
  thumper_pad: "#827052", player_spawn: "#725036", enemy_spawn: "#9c7348" };

function clock(value) {
  const seconds = Math.max(0, Math.ceil(value));
  return `${padded(Math.floor(seconds / 60))}:${padded(seconds % 60)}`;
}

function setText(element, text) {
  if (element.textContent !== text) element.textContent = text;
}

function makeMeter(id, denominator = 100, showMax = true) {
  const bar = $(`${id}-meter`), label = $(`${id}-value`);
  let previous;
  return (value) => {
    const rounded = Math.round(value);
    if (rounded === previous) return;
    previous = rounded;
    bar.style.setProperty("--value", `${100 * rounded / denominator}%`);
    bar.setAttribute("aria-valuenow", rounded);
    setText(label, showMax ? `${rounded} / ${denominator}` : String(rounded));
  };
}

class TacticalMap {
  constructor(world, canvas) {
    this.ctx = canvas.getContext("2d");
    this.scale = canvas.width / SIZE;
    const terrain = document.createElement("canvas");
    terrain.width = terrain.height = canvas.width;
    const ctx = terrain.getContext("2d");
    for (let y = 0; y < terrain.height; y++) {
      for (let x = 0; x < terrain.width; x++) {
        ctx.fillStyle = surf[world.surface((x + .5) / this.scale, (y + .5) / this.scale)];
        ctx.fillRect(x, y, 1, 1);
      }
    }
    ctx.strokeStyle = "#f2deab24";
    ctx.beginPath();
    for (let pos = 26.5; pos < terrain.width; pos += 26) {
      ctx.moveTo(pos, 0); ctx.lineTo(pos, terrain.height);
      ctx.moveTo(0, pos); ctx.lineTo(terrain.width, pos);
    }
    ctx.stroke();
    this.terrain = terrain;
    this.last = -Infinity;
  }

  draw(game, now) {
    if (now - this.last < 1 / 20) return;
    this.last = now;
    const ctx = this.ctx, scale = this.scale;
    ctx.drawImage(this.terrain, 0, 0);
    const dot = (p, color, radius, ring = false) => {
      ctx.beginPath();
      ctx.arc(p.x * scale, p.y * scale, radius, 0, Math.PI * 2);
      if (ring) {
        ctx.strokeStyle = color;
        ctx.stroke();
      } else {
        ctx.fillStyle = color;
        ctx.fill();
      }
    };
    for (const node of game.nodes) {
      if (!node.remaining) continue;
      ctx.shadowColor = "#eb81c3";
      ctx.shadowBlur = 6;
      dot(node, "#ffd1e8", 2.6 + Math.sin(now * 3 + node.x) * .45);
      ctx.shadowBlur = 0;
    }
    if (game.thumper) {
      dot(game.thumper, "#ffd085", 2.7);
      dot(game.thumper, "#ffba63dc", 3 + (now * 9) % 10, true);
    }
    if (game.worm) {
      const worm = game.worm;
      ctx.save();
      ctx.translate(worm.x * scale, worm.y * scale);
      ctx.rotate(Math.atan2(worm.dir.y, worm.dir.x));
      ctx.fillStyle = worm.breached ? "#f04125cc" : "#db462b77";
      const { halfLength, halfWidth } = WORM_LANE;
      ctx.fillRect(-halfLength * scale, -halfWidth * scale, 2 * halfLength * scale, 2 * halfWidth * scale);
      ctx.restore();
      dot(worm, "#ffd4a0", 4 + (now * 8) % 6, true);
    }
    for (const enemy of game.enemies) {
      dot(enemy, "#582322", 3.7);
      dot(enemy, enemy.kind === "trooper_heavy" ? "#ffd085" : "#ff7962", 2.5);
    }
    ctx.save();
    ctx.translate(game.player.x * scale, game.player.y * scale);
    ctx.rotate(Math.atan2(game.player.dir.y, game.player.dir.x));
    ctx.beginPath();
    ctx.moveTo(6, 0); ctx.lineTo(-4, 3.8); ctx.lineTo(-2, 0); ctx.lineTo(-4, -3.8);
    ctx.closePath();
    ctx.fillStyle = "#aaf1ff";
    ctx.strokeStyle = "#101829";
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.fill();
    ctx.restore();
  }
}

export class HUD {
  constructor(game, audio, start) {
    this.game = game;
    this.phase = null;
    this.map = new TacticalMap(game.world, $("minimap"));
    this.spice = makeMeter("spice", QUOTA);
    this.health = makeMeter("health");
    this.shield = makeMeter("shield");
    this.worm = makeMeter("worm", 100, false);
    this.slots = ABILITIES.map((ability) => [ability, $(`slot-${ability.id}`)]);
    const play = $("start");
    play.disabled = false;
    play.addEventListener("click", start);
    play.focus({ preventScroll: true });
    $("replay").addEventListener("click", start);
    const mute = $("mute");
    mute.addEventListener("click", () => {
      audio.unlock();
      audio.setMuted(!audio.muted);
      mute.ariaPressed = String(audio.muted);
    });
  }

  update(now = 0) {
    const g = this.game;
    if (g.phase !== this.phase) {
      this.phase = g.phase;
      $("title-screen").hidden = g.phase !== "title";
      $("mission-hud").hidden = g.phase !== "playing";
      $("end-screen").hidden = g.phase !== "victory" && g.phase !== "defeat";
      if (!$("end-screen").hidden) {
        const banner = $("result-banner");
        banner.src = `../assets/ui/${g.phase}_banner.png`;
        banner.alt = g.phase === "victory" ? "Victory" : "Defeat";
        setText($("final-spice"), `${g.spice} / ${QUOTA}`);
        setText($("final-kills"), String(g.kills));
        setText($("final-time"), clock(g.time));
        $("replay").focus({ preventScroll: true });
      }
    }
    if (g.phase !== "playing") return;
    this.spice(g.spice);
    this.health(g.player.hp);
    this.shield(g.player.shield);
    this.worm(g.vibration);
    setText($("wave"), `${g.wave}/3`);
    setText($("clock"), clock(LIMIT - g.time));
    $("clock").classList.toggle("urgent", LIMIT - g.time < 20);
    $("worm-meter").classList.toggle("warning", g.vibration >= 65);
    $("worm-meter").classList.toggle("danger", g.vibration >= 91 || Boolean(g.worm));
    for (const [{ id, seconds }, slot] of this.slots) {
      const remaining = g.cooldowns[id];
      const held = id === "blade" && g.bladeAt !== null;
      const progress = held ? Math.min(1, (g.time - g.bladeAt) / BLADE_CHARGE) : remaining / seconds;
      slot.style.setProperty("--cooldown", `${progress * 100}%`);
      slot.classList.toggle("cooling", remaining > 0);
      slot.classList.toggle("charging", held);
      slot.classList.toggle("charged", held && progress >= 1);
      slot.classList.toggle("active", (id === "bash" && g.bashUntil > g.time) ||
        (id === "dash" && g.player.dash > 0) || (id === "thumper" && Boolean(g.thumper)));
    }
    this.map.draw(g, now);
  }
}
