export const QUOTA = 100;
export const LIMIT = 125;
export const BLADE_CHARGE = .34;
const HITSTOP = .045;
export const WORM_LANE = { halfLength: 11, halfWidth: 4.4 };
export const ABILITIES = [
  { id: "blade", name: "Slow blade", seconds: .62 },
  { id: "bash", name: "Shield bash", seconds: 4.2 },
  { id: "thumper", name: "Thumper", seconds: 8.5 },
  { id: "dash", name: "Sand-step", seconds: 2.2 },
];
const TYPES = {
  trooper_melee: { hp: 48, speed: 9.3, range: 3.5, windup: .52, recovery: 1.15, shield: true },
  trooper_ranged: { hp: 39, speed: 8.4, range: 18, windup: .68, recovery: 1.60, shield: false },
  trooper_heavy: { hp: 100, speed: 6.9, range: 5.7, windup: 1.05, recovery: 1.75, shield: true },
};
export const LANCE = { reach: TYPES.trooper_heavy.range + .65, halfAngle: Math.PI / 6 };
const WAVES = [
  ["trooper_melee", "trooper_ranged", "trooper_heavy", "trooper_melee"],
  ["trooper_ranged", "trooper_melee", "trooper_heavy"],
  ["trooper_heavy", "trooper_ranged", "trooper_melee"],
];
export const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const unit = (x, y) => {
  const length = Math.hypot(x, y);
  return length > .00001 ? { x: x / length, y: y / length } : { x: 0, y: 0 };
};
export const between = (a, b) => unit(b.x - a.x, b.y - a.y);
const plus = (a, dir, amount) => ({ x: a.x + dir.x * amount, y: a.y + dir.y * amount });
const crossDistance = (p, center, direction) =>
  Math.abs((p.x - center.x) * direction.y - (p.y - center.y) * direction.x);

export class Game {
  constructor(world, audio) {
    this.world = world;
    this.audio = audio;
    this.reset("title");
  }

  reset(phase = "playing") {
    this.phase = phase;
    this.time = 0;
    this.player = { ...this.world.playerSpawn, dir: unit(1, -1), kind: "hero",
      hp: 100, shield: 100, shieldDelay: 0, invulnerable: 0, dash: 0, motion: 0, action: 0 };
    this.moveInput = { x: 0, y: 0 };
    this.nodes = this.world.nodes.map((p) => ({ ...p, remaining: 27, kind: "spice_vein" }));
    this.cooldowns = Object.fromEntries(ABILITIES.map(({ id }) => [id, 0]));
    this.enemies = [];
    this.darts = [];
    this.effects = [];
    this.thumper = null;
    this.worm = null;
    this.bladeAt = null;
    this.bladeSwing = null;
    this.bashUntil = 0;
    this.vibration = 0;
    this.wave = 0;
    this.shake = 0;
    this.hitstop = 0;
    this.spice = 0;
    this.kills = 0;
    this.diversions = 0;
    this.harvestClock = 0;
    this.harvesting = null;
    this.reason = null;
    if (phase === "playing") this.spawnWave();
  }

  spawnWave() {
    for (const [i, kind] of WAVES[this.wave].entries()) {
      const index = (i + this.wave) % this.world.enemySpawns.length;
      const spawn = this.world.enemySpawns[index];
      const stats = TYPES[kind];
      this.enemies.push({ ...spawn, kind, stats, hp: stats.hp, dir: between(spawn, this.player),
        recovery: .8 + .27 * i, windup: 0, stagger: 0, vulnerable: 0, motion: 0, action: 0 });
    }
    this.wave++;
  }

  effect(type, position, life, extra = {}) {
    this.effects.push({ ...position, type, life, age: 0, ...extra });
  }

  callout(position, text, tone, lift = 5) {
    this.effect("callout", position, .82, { text, tone, lift });
  }

  aimAt(position) {
    if (position) {
      const aim = between(this.player, position);
      if (aim.x || aim.y) this.player.dir = aim;
    }
  }

  press(id, target) {
    if (this.phase !== "playing" || this.cooldowns[id] > 0) return;
    const p = this.player;
    if (id === "blade") {
      if (this.bladeAt !== null || this.bladeSwing) return;
      this.aimAt(target);
      this.bladeAt = this.time;
    } else if (id === "bash") {
      this.cooldowns.bash = ABILITIES[1].seconds;
      this.bashUntil = this.time + .52;
      this.shake = Math.max(this.shake, 3);
      p.action = .42;
      p.shield = Math.min(100, p.shield + 24);
      this.effect("shield", p, .55);
      this.audio.play("shield_bash");
      for (const enemy of this.enemies) {
        if (enemy.hp > 0 && distance(enemy, p) < 6.7) {
          enemy.stagger = .8;
          enemy.windup = 0;
          enemy.vulnerable = .85;
          this.slide(enemy, between(p, enemy), 1.2);
          this.hitstop = HITSTOP;
          this.shake = Math.max(this.shake, 7);
          this.callout(enemy, "STAGGERED", "shield");
        }
      }
    } else if (id === "thumper") {
      const pad = this.world.pads.find((spot) => distance(p, spot) < 5);
      const site = pad ?? plus(p, p.dir, 3.8);
      if (!this.world.passable(site.x, site.y) || this.world.surface(site.x, site.y) === "spice_vein") {
        this.callout(p, "BLOCKED", "spice", 8);
        return;
      }
      this.cooldowns.thumper = ABILITIES[2].seconds;
      this.thumper = { ...site, kind: "thumper", until: this.time + 12, pulseAt: this.time + 1.45,
        nextAt: this.time + 4.8, used: false };
      this.audio.play("thumper_pulse");
      this.effect("pulse", site, 1.15);
    } else if (id === "dash") {
      const d = this.moveInput;
      if (d.x || d.y) p.dir = d;
      this.cooldowns.dash = ABILITIES[3].seconds;
      p.dash = .225;
      p.dashDir = p.dir;
      p.invulnerable = Math.max(p.invulnerable, .33);
      this.effect("dust", p, .44);
      this.audio.play("dash_sand");
    }
  }

  release(id, cancel = false) {
    if (id !== "blade" || this.bladeAt === null) return;
    const slow = this.time - this.bladeAt >= BLADE_CHARGE;
    this.bladeAt = null;
    if (cancel || this.phase !== "playing") return;
    this.bladeSwing = { slow, dir: this.player.dir, at: this.time + (slow ? .14 : .065) };
    this.player.action = .49;
    this.cooldowns.blade = slow ? ABILITIES[0].seconds : .27;
  }

  resolveBlade() {
    const { slow, dir } = this.bladeSwing;
    this.bladeSwing = null;
    const p = this.player;
    let deflected = false, hits = 0;
    for (const enemy of this.enemies) {
      if (enemy.hp <= 0) continue;
      const to = between(p, enemy);
      if (distance(p, enemy) > (slow ? 6.3 : 5.1) || to.x * dir.x + to.y * dir.y < -.05) continue;
      if (!slow && enemy.stats.shield && enemy.vulnerable <= 0) {
        this.effect("shield", enemy, .39);
        this.callout(enemy, "DEFLECTED", "shield");
        deflected = true;
        continue;
      }
      const damage = slow ? 54 : 18;
      enemy.hp -= damage;
      this.callout(enemy, `-${damage}`, "strike", 7);
      if (slow && enemy.hp <= 0) this.hitstop = HITSTOP;
      enemy.stagger = slow ? .58 : .18;
      enemy.windup = 0;
      hits++;
    }
    if (deflected) this.audio.play("shield_bash");
    if (!deflected || hits) {
      this.effect("strike", plus(p, dir, 2.8), .45, { dir, slow });
      this.audio.play("slow_blade");
      if (slow && hits) this.callout(p, "SLOW BLADE", "strike", 9);
    }
    this.shake = Math.max(this.shake, hits ? (slow ? 8 : 4) : 1.7);
  }

  slide(entity, direction, amount) {
    const count = Math.ceil(amount / .65);
    const step = amount / (count || 1);
    for (let i = 0; i < count; i++) {
      const x = entity.x + direction.x * step, y = entity.y + direction.y * step;
      if (this.world.passable(x, y)) { entity.x = x; entity.y = y; }
      else {
        if (this.world.passable(x, entity.y)) entity.x = x;
        if (this.world.passable(entity.x, y)) entity.y = y;
      }
    }
  }

  setMove(x, y) {
    this.moveInput = unit(x + y * 1.7, -x + y * 1.7);
  }

  damage(amount, source, bypass = false) {
    const p = this.player;
    if (p.invulnerable) return;
    if (!bypass) {
      const blocked = Math.min(p.shield, amount * .55);
      p.shield -= blocked;
      amount -= blocked;
      if (blocked > 0) this.effect("shield", p, .29);
    }
    p.hp = Math.max(0, p.hp - amount);
    this.callout(p, `-${Math.round(amount)}`, "strike", 7);
    p.shieldDelay = 2.4;
    p.invulnerable = .33;
    this.shake = Math.max(this.shake, 6);
    if (p.hp === 0) {
      this.reason = source;
      this.phase = "defeat";
    }
  }

  updatePlayer(dt) {
    const p = this.player;
    for (const key of ["invulnerable", "shieldDelay", "action"]) p[key] = Math.max(0, p[key] - dt);
    if (!p.shieldDelay) p.shield = Math.min(100, p.shield + dt * 14);
    const previous = { x: p.x, y: p.y };
    if (p.dash > 0) {
      this.slide(p, p.dashDir, 44 * Math.min(dt, p.dash));
      p.dash = Math.max(0, p.dash - dt);
    } else if (this.moveInput.x || this.moveInput.y) {
      if (this.bladeAt === null && !this.bladeSwing) p.dir = this.moveInput;
      this.slide(p, this.moveInput, dt * (this.bladeAt === null ? 15.5 : 8.5));
    }
    const moved = distance(previous, p);
    p.motion = moved ? p.motion + (p.dash ? dt * 2 : dt) : 0;
    if (moved > .001 && this.world.surface(p.x, p.y) === "deep_open_sand") {
      this.vibration = Math.min(100, this.vibration + moved * (p.dash ? 1.8 : 1.02));
    } else if (this.vibration < 100) {
      const quiet = this.world.surface(p.x, p.y) !== "deep_open_sand";
      this.vibration = Math.max(0, this.vibration - dt * (quiet ? 9 : .9));
    }
  }

  harvest(dt) {
    this.harvesting = this.nodes.find((node) => node.remaining > 0 && distance(node, this.player) < 4.25);
    if (!this.harvesting) { this.harvestClock = 0; return; }
    this.harvestClock += dt;
    if (this.harvestClock < .35) return;
    this.harvestClock -= .35;
    const gain = Math.min(3, this.harvesting.remaining, QUOTA - this.spice);
    this.spice += gain;
    this.harvesting.remaining -= gain;
    this.effect("harvest", this.harvesting, .58, { amount: gain });
    this.callout(this.harvesting, `+${gain} SPICE`, "spice", 3);
    this.audio.play("spice_harvest", .58);
    if (this.spice === QUOTA) this.phase = "victory";
  }

  seek(enemy, direction, amount) {
    const candidates = [0, .6, -.6, 1.2, -1.2, 1.78, -1.78];
    let selected = direction;
    for (const a of candidates) {
      const sin = Math.sin(a), cos = Math.cos(a);
      const alternate = { x: direction.x * cos - direction.y * sin,
        y: direction.x * sin + direction.y * cos };
      const probe = plus(enemy, alternate, 1.45);
      if (this.world.passable(probe.x, probe.y)) { selected = alternate; break; }
    }
    this.slide(enemy, selected, amount);
  }

  clearMeleePath(enemy, target, dist) {
    const steps = Math.ceil(dist / .05);
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      if (!this.world.passable(enemy.x + (target.x - enemy.x) * t,
        enemy.y + (target.y - enemy.y) * t, 0)) return false;
    }
    return true;
  }

  updateEnemies(dt) {
    const p = this.player;
    for (const enemy of this.enemies) {
      if (enemy.hp <= 0) continue;
      for (const key of ["stagger", "vulnerable", "recovery", "action"]) {
        enemy[key] = Math.max(0, enemy[key] - dt);
      }
      const dist = distance(enemy, p);
      const ranged = enemy.kind === "trooper_ranged", heavy = enemy.kind === "trooper_heavy";
      const stats = enemy.stats;
      enemy.motion = 0;
      if (enemy.stagger) continue;
      if (enemy.windup > 0) {
        enemy.windup = Math.max(0, enemy.windup - dt);
        if (enemy.windup > 0) continue;
        enemy.action = .44;
        enemy.recovery = stats.recovery;
        if (ranged) {
          this.darts.push({ ...plus(enemy, enemy.dir, 1.2), dir: enemy.dir, life: 1.25, friendly: false });
        } else if ((heavy
          ? dist <= LANCE.reach && (p.x - enemy.x) * enemy.dir.x + (p.y - enemy.y) * enemy.dir.y >=
            dist * Math.cos(LANCE.halfAngle)
          : dist < stats.range + .65) && this.clearMeleePath(enemy, p, dist)) {
          this.damage(heavy ? 33 : 17, heavy ? "A lance sweep broke your guard." : "A trooper got through your guard.");
        }
        continue;
      }
      enemy.dir = between(enemy, p);
      const behindCover = !ranged && dist <= stats.range && !this.clearMeleePath(enemy, p, dist);
      if (!enemy.recovery && dist <= stats.range && !behindCover) {
        enemy.windup = stats.windup;
        if (heavy) this.effect("lance", enemy, stats.windup, { dir: enemy.dir });
      } else if (behindCover || dist > stats.range * .77 || ranged && dist < 7.5) {
        const dir = ranged && dist < 7.5 ? between(p, enemy) : enemy.dir;
        const step = stats.speed * dt;
        this.seek(enemy, dir, Math.min(step, Math.max(.01, dist - 1.35)));
        enemy.motion = this.time;
      }
    }
  }

  updateDarts(dt) {
    for (const dart of this.darts) {
      dart.life -= dt;
      const old = { x: dart.x, y: dart.y };
      const position = plus(dart, dart.dir, dt * 36);
      Object.assign(dart, position);
      if (!this.world.passable(dart.x, dart.y, 0)) dart.life = 0;
      if (dart.life <= 0) continue;
      const hitRadius = 1.45 + distance(old, dart) * .45;
      if (!dart.friendly && distance(dart, this.player) < hitRadius + (this.bashUntil > this.time ? 2.2 : 0)) {
        if (this.bashUntil > this.time) {
          dart.friendly = true;
          dart.dir = { x: -dart.dir.x, y: -dart.dir.y };
          dart.life = .7;
          this.effect("shield", dart, .25);
          this.audio.play("shield_bash", .42);
        } else {
          dart.life = 0;
          this.damage(15, "Imperial darts found their mark.");
        }
      } else if (dart.friendly) {
        const target = this.enemies.find((enemy) => distance(dart, enemy) < hitRadius);
        if (target) {
          dart.life = 0;
          target.hp -= 24;
          target.stagger = .3;
        }
      }
    }
    this.darts = this.darts.filter((dart) => dart.life > 0);
  }

  wakeWorm() {
    const p = this.player;
    this.worm = { kind: "sandworm", x: p.x, y: p.y, age: 0, dir: p.dir, diverted: false };
    this.vibration = 100;
    this.audio.play("worm_roar", .85);
  }

  updateWorm(dt) {
    const t = this.thumper;
    if (t && this.time >= t.until) this.thumper = null;
    if (this.thumper && this.time >= t.pulseAt) {
      this.effect("pulse", t, 1.15);
      this.audio.play("thumper_pulse", .72);
      t.pulseAt += 1.45;
    }
    if (!this.worm && (this.vibration >= 100 || (this.thumper && !t.used && this.time >= t.nextAt))) {
      this.wakeWorm();
    }
    const w = this.worm;
    if (!w) return;
    w.age += dt;
    if (w.age < 2.05 && this.thumper && !t.used) {
      if (w.lure !== t) {
        const approach = between(this.player, t);
        if (approach.x || approach.y) w.dir = approach;
        w.lure = t;
      }
      w.diverted = true;
      w.x = t.x;
      w.y = t.y;
    }
    if (w.age >= 2.05 && !w.breached) {
      w.breached = true;
      if (w.diverted) {
        this.diversions++;
        if (this.thumper) t.used = true;
        this.callout(w, "DIVERTED", "spice");
      }
      this.shake = Math.max(this.shake, 16);
      this.effect("breach", w, 1.35);
      this.audio.play("worm_roar");
    }
    if (w.breached && w.age < 3.04) {
      const progress = (w.age - 2.05) * 22 - 10;
      const strike = plus(w, w.dir, progress);
      const caught = (entity) => {
        const along = (entity.x - w.x) * w.dir.x + (entity.y - w.y) * w.dir.y;
        return Math.abs(along) <= WORM_LANE.halfLength &&
          crossDistance(entity, w, w.dir) <= WORM_LANE.halfWidth && distance(strike, entity) < 6.6;
      };
      for (const enemy of this.enemies) if (caught(enemy)) enemy.hp = 0;
      if (caught(this.player)) this.damage(130, "Shai-Hulud took the basin.", true);
    }
    if (w.age > 3.48) { this.worm = null; this.vibration = 10; }
  }

  update(dt) {
    if (this.phase !== "playing") return;
    dt = Math.max(0, Math.min(.05, dt));
    if (this.hitstop > 0) {
      const paused = Math.min(dt, this.hitstop);
      this.hitstop -= paused;
      dt -= paused;
      if (dt <= 0) return;
    }
    this.time += dt;
    if (this.time >= LIMIT) {
      this.reason = "The extraction window closed.";
      this.phase = "defeat";
      return;
    }
    for (const { id } of ABILITIES) this.cooldowns[id] = Math.max(0, this.cooldowns[id] - dt);
    this.shake = Math.max(0, this.shake - dt * 14);
    for (const effect of this.effects) effect.age += dt;
    this.effects = this.effects.filter((effect) => effect.age < effect.life);
    this.updatePlayer(dt);
    if (this.bladeSwing && this.time >= this.bladeSwing.at) this.resolveBlade();
    this.updateEnemies(dt);
    this.updateDarts(dt);
    this.updateWorm(dt);
    const alive = this.enemies.filter((enemy) => enemy.hp > 0);
    this.kills += this.enemies.length - alive.length;
    this.enemies = alive;
    if (this.phase !== "playing") return;
    this.harvest(dt);
    if (this.wave < WAVES.length && (this.spice >= 33 * this.wave || this.time > 37 * this.wave)) this.spawnWave();
  }
}
