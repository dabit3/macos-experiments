const GRAVITY = 1750;
const SPEED = 325;
const JUMP = 750;
const HALF_WIDTH = 18;
const BODY = 68;
const HACK_RANGE = 380;
const HACK_COST = 28;
const STRIDE_STEP = 16;
const COYOTE_TIME = 0.10;
const JUMP_BUFFER = 0.12;
const SHOT_SPEED = 680;
const DEFLECT_COLOR = [0.25, 0.96, 1];

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const distance = (x, y, tx, ty) => Math.hypot(x - tx, y - ty);
const inside = (x, y, rect) => x >= rect.x && x <= rect.x + rect.width
  && y >= rect.y && y <= rect.y + rect.height;
const lookY = (unit) => unit.y - (unit.kind === 'drone' ? 0 : unit.kind === 'turret' ? 31 : 47);
const overlaps = (left, right, min, max) => right > min && left < max;

const SECURITY = {
  guard: { hp: 60, range: 320, speed: 56, delay: 0.82, damage: 11, charge: 0.24 },
  drone: { hp: 42, range: 300, speed: 68, delay: 0.95, damage: 8 },
  turret: { hp: 75, range: 340, speed: 0, delay: 0.74, damage: 13, charge: 0.32 },
};

const EFFECTS = {
  vfx_cloak: { duration: 0.50, color: [0.15, 0.86, 1], radius: 235, size: 0.75 },
  vfx_hack: { duration: 0.55, color: [0.46, 0.63, 1], radius: 410, size: 0.95 },
  vfx_slash: { duration: 0.40, color: [0.24, 0.90, 1], radius: 330, size: 0.83 },
  vfx_muzzle: { duration: 0.30, color: [1, 0.60, 0.24], radius: 330, size: 0.59 },
};

export class Engine {
  constructor(level, { sound = () => {}, notify = () => {} } = {}) {
    this.level = level;
    this.solids = [...level.vaultableWalls, ...level.blockers];
    this.sound = sound;
    this.notify = notify;
    this.reset();
  }

  reset() {
    this.mode = 'title';
    this.time = 0;
    this.effects = [];
    this.traces = [];
    this.projectiles = [];
    this.deflections = 0;
    this.sparks = [];
    this.footfalls = [];
    this.ghosts = [];
    this.hitStop = 0;
    this.kick = null;
    this.alert = 'GHOST';
    this.damageFlash = 0;
    this.stats = { takedowns: 0, hacks: 0, alerts: 0 };
    this.hero = {
      ...this.level.spawn, vx: 0, vy: 0, facing: 1, hp: 100, energy: 100, grounded: true,
      cloak: false, cover: false, vault: null, dropUntil: 0, action: 'idle', actionUntil: 0,
      regenAt: 0, lastDamage: -2, firedAt: -2, hackTarget: null, lungeUntil: 0, lungeFacing: 1,
      lastGrounded: 0, jumpUntil: -1, takeoffAt: -2, stride: 0,
      atlas: 'hero_idle', frame: 0, actionStart: 0, skidAt: -2, wallSparkAt: -2,
      cooldown: { katana: 0, smg: 0, cloak: 0, hack: 0 },
    };
    this.units = [
      ...this.level.enemies,
      ...this.level.turrets.map((turret) => ({ ...turret, kind: 'turret' })),
    ].map((unit, index) => ({
      ...unit, id: index + 1, y0: unit.y, facing: index % 2 ? 1 : -1,
      hp: SECURITY[unit.kind].hp, trace: 0, hackedUntil: 0, fireAt: 0, firedAt: -2, deadAt: -2, hitAt: -2,
      charge: null,
    }));
  }

  start() {
    this.reset();
    this.mode = 'playing';
  }

  stop(reason) {
    this.mode = reason;
    this.hero.cloak = false;
    this.notify(reason === 'victory' ? 'Extraction link established.' : 'Operative signal lost.');
    this.sound(reason === 'victory' ? 'sfx_hack' : 'sfx_alert');
  }

  sector() {
    return this.level.sectors.findLast((sector) => this.hero.x >= sector.x) || this.level.sectors[0];
  }

  canExtract() {
    const { x, y } = this.level.extraction;
    return distance(this.hero.x, this.hero.y, x, y) < 83;
  }

  findHackTarget() {
    const h = this.hero;
    return this.units
      .filter((unit) => unit.hp > 0 && unit.kind !== 'guard' && unit.hackedUntil <= this.time)
      .map((unit) => ({ unit, range: distance(h.x, h.y - 43, unit.x, lookY(unit)) }))
      .filter(({ range }) => range <= HACK_RANGE)
      .sort((a, b) => a.range - b.range)[0]?.unit ?? null;
  }

  cast(input) {
    const h = this.hero;
    if (input.hack && this.canExtract()) {
      this.stop('victory');
      return;
    }
    if (input.cloak && this.time >= h.cooldown.cloak) {
      if (h.cloak || h.energy >= 18) {
        h.cloak = !h.cloak;
        if (h.cloak) h.energy -= 7;
        h.cooldown.cloak = this.time + 0.23;
        h.regenAt = this.time + 0.55;
        this.effect('vfx_cloak', h.x, h.y - 44, h.facing);
        this.sound('sfx_cloak');
      } else {
        this.notify('Cloak requires more charge.');
      }
    }
    if (input.hack && this.time >= h.cooldown.hack) {
      const target = this.findHackTarget();
      if (target && h.energy >= HACK_COST) {
        target.hackedUntil = this.time + 10;
        target.trace = 0;
        target.charge = null;
        h.hackTarget = target.id;
        h.cooldown.hack = this.time + 0.8;
        h.energy -= HACK_COST;
        h.regenAt = this.time + 0.85;
        this.stats.hacks++;
        this.effect('vfx_hack', target.x, lookY(target), 1);
        this.shake(Math.sign(target.x - h.x), -0.45, 7);
        this.sound('sfx_hack');
        this.notify(`${target.kind === 'drone' ? 'Drone' : 'Turret'} commandeered · 10s`);
      } else {
        h.hackTarget = null;
        this.notify(target ? 'Breach requires 28 charge.' : 'No hackable unit in range.');
      }
    }
    if (input.katana && this.time >= h.cooldown.katana) {
      this.breakCloak();
      h.cooldown.katana = this.time + 0.35;
      h.action = 'katana';
      h.actionStart = this.time;
      h.actionUntil = this.time + 0.26;
      h.lungeUntil = this.time + 0.10;
      h.lungeFacing = h.facing;
      const x = h.x + 47 * h.facing;
      this.effect('vfx_slash', x, h.y - 46, h.facing);
      this.shake(h.facing, -0.35, 9);
      this.sound('sfx_katana');
      for (const unit of this.units) {
        if (unit.hp > 0 && unit.hackedUntil <= this.time
            && distance(x, h.y - 45, unit.x, lookY(unit)) < 77
            && !this.blocked(h.x, h.y - 44, unit.x, lookY(unit))) {
          this.hit(unit, 66, h.facing, [0.37, 0.96, 1]);
          if (!unit.hp) {
            this.hitStop = 0.045;
            this.shake(h.facing, -0.48, 15);
          }
        }
      }
    }
    if (input.smg && this.time >= h.cooldown.smg) {
      this.breakCloak();
      h.cooldown.smg = this.time + 0.16;
      h.firedAt = this.time;
      if (h.action !== 'katana' || this.time >= h.actionUntil) {
        h.action = 'smg';
        h.actionStart = this.time;
        h.actionUntil = this.time + 0.14;
      }
      const x = h.x;
      const y = h.y - 51;
      const aim = Number.isFinite(input.aimX) && distance(x, y, input.aimX, input.aimY) > 20
        ? Math.atan2(input.aimY - y, input.aimX - x) : h.facing === 1 ? 0 : Math.PI;
      const dx = Math.cos(aim);
      const dy = Math.sin(aim);
      let range = 560;
      for (let i = 8; i < range; i += 8) {
        if (this.solids.some((block) => inside(x + dx * i, y + dy * i, block))) range = i;
      }
      let target = null;
      for (const unit of this.units) {
        if (unit.hp <= 0 || unit.hackedUntil > this.time) continue;
        const tx = unit.x - x;
        const ty = lookY(unit) - y;
        const ahead = tx * dx + ty * dy;
        if (ahead > 0 && ahead < range && Math.abs(tx * dy - ty * dx) < 32) {
          target = unit;
          range = ahead;
        }
      }
      if (target) this.hit(target, 22, dx);
      else if (range < 560) this.sparks.push({ x: x + dx * range, y: y + dy * range,
        direction: -dx, color: [1, 0.70, 0.31], start: this.time });
      this.trace(x, y, x + dx * range, y + dy * range, [1, 0.74, 0.38], 0.095, 2);
      this.effect('vfx_muzzle', x + 28 * h.facing, y, h.facing);
      this.shake(-dx, -0.36 - dy * 0.4, 4);
      this.sound('sfx_smg');
    }
  }

  breakCloak() {
    if (!this.hero.cloak) return;
    this.hero.cloak = false;
    this.hero.regenAt = this.time + 0.65;
  }

  effect(name, x, y, facing) {
    this.effects.push({ name, x, y, facing, start: this.time, ...EFFECTS[name] });
  }

  trace(x, y, tx, ty, color, duration, width) {
    this.traces.push({ x, y, tx, ty, color, start: this.time, duration, width });
  }

  shake(x, y, strength) {
    if (this.kick?.at === this.time && this.kick.strength > strength) return;
    this.kick = { x, y, strength, at: this.time };
  }

  hit(unit, damage, direction = -unit.facing, color = [1, 0.70, 0.31]) {
    unit.hp = Math.max(0, unit.hp - damage);
    unit.hitAt = this.time;
    this.sparks.push({ x: unit.x, y: lookY(unit), direction, color, start: this.time });
    unit.trace = Math.max(unit.trace, 0.5);
    if (!unit.hp) {
      unit.charge = null;
      unit.deadAt = this.time;
      this.stats.takedowns++;
    }
  }

  blocked(x, y, tx, ty) {
    const steps = Math.ceil(distance(x, y, tx, ty) / 22);
    for (let i = 1; i < steps; i++) {
      if (this.solids.some((block) => inside(x + (tx - x) * i / steps, y + (ty - y) * i / steps, block))) {
        return true;
      }
    }
    return false;
  }

  vaultWall() {
    const h = this.hero;
    return this.level.vaultableWalls.find((wall) =>
      Math.min(Math.abs(wall.x - h.x), Math.abs(wall.x + wall.width - h.x)) <= 59
      && h.y > wall.y + 18 && h.y < wall.y + wall.height + 78);
  }

  vaultTo(wall) {
    const h = this.hero;
    const ledge = this.level.platforms.find((platform) => platform.y === wall.y
      && platform.x < wall.x + wall.width + 10 && platform.x + platform.width > wall.x - 10);
    const tx = ledge
      ? clamp(wall.x + wall.width / 2, ledge.x + 31, ledge.x + ledge.width - 31)
      : wall.x + wall.width / 2;
    h.vault = { start: this.time, x: h.x, y: h.y, tx, ty: wall.y };
    h.vx = 0;
    h.vy = 0;
    h.grounded = false;
    this.sound('sfx_vault');
  }

  move(dt, input) {
    const h = this.hero;
    const direction = Number(Boolean(input.right)) - Number(Boolean(input.left));
    if (direction) h.facing = direction;
    else if (input.smg && Number.isFinite(input.aimX)) h.facing = input.aimX >= h.x ? 1 : -1;
    if (input.jump) h.jumpUntil = this.time + JUMP_BUFFER;
    const wasGrounded = h.grounded;
    if (wasGrounded) h.lastGrounded = this.time;
    if (this.time <= h.jumpUntil && !h.vault) {
      const wall = this.vaultWall();
      if (wall) {
        h.jumpUntil = -1;
        this.vaultTo(wall);
      } else if (this.time - h.lastGrounded <= COYOTE_TIME) {
        h.jumpUntil = h.lastGrounded = -Infinity;
        h.takeoffAt = this.time;
        h.grounded = false;
        h.vy = -JUMP;
        this.sound('sfx_vault');
      }
    }
    if (h.vault) {
      const v = h.vault;
      const t = clamp((this.time - v.start) / 0.38, 0, 1);
      const rise = Math.min(1, t / 0.73);
      const glide = clamp((t - 0.42) / 0.58, 0, 1);
      h.x = v.x + (v.tx - v.x) * glide;
      h.y = v.y + (v.ty - v.y) * (1 - (1 - rise) ** 2) - Math.sin(t * Math.PI) * 28;
      if (t === 1) {
        h.vault = null;
        h.grounded = true;
        this.footfall('land');
      }
      return;
    }
    if (input.drop && h.grounded) {
      h.dropUntil = this.time + 0.29;
      h.lastGrounded = -Infinity;
      h.vy = 180;
      h.grounded = false;
    }
    const lunging = this.time <= h.lungeUntil;
    if (lunging) {
      h.facing = h.lungeFacing;
      const last = this.ghosts.at(-1);
      if (!last || this.time - last.start >= 0.024) {
        this.ghosts.push({ x: h.x, y: h.y, facing: h.facing, frame: h.frame, start: this.time });
      }
    }
    const target = direction * (h.cloak ? SPEED * 0.91 : SPEED);
    if (wasGrounded && direction * h.vx < -170 && this.time - h.skidAt > 0.24 && !lunging) {
      h.skidAt = this.time;
      this.footfall('skid', Math.sign(h.vx));
    }
    const speedDelta = dt * (wasGrounded ? (direction ? 2350 : 2900) : 1600);
    h.vx = lunging ? h.lungeFacing * 720 : clamp(h.vx, -SPEED, SPEED);
    if (!lunging) h.vx += clamp(target - h.vx, -speedDelta, speedDelta);
    const oldX = h.x;
    h.x = clamp(h.x + h.vx * dt, HALF_WIDTH, this.level.width - HALF_WIDTH);
    let contact = null;
    for (const block of this.solids) {
      if (!overlaps(h.y - BODY, h.y - 0.5, block.y, block.y + block.height)) continue;
      if (oldX + HALF_WIDTH <= block.x && h.x + HALF_WIDTH > block.x) {
        h.x = block.x - HALF_WIDTH;
        contact = block;
      }
      if (oldX - HALF_WIDTH >= block.x + block.width && h.x - HALF_WIDTH < block.x + block.width) {
        h.x = block.x + block.width + HALF_WIDTH;
        contact = block;
      }
    }
    h.vx = (h.x - oldX) / dt;
    const oldY = h.y;
    h.vy += GRAVITY * dt;
    if (!wasGrounded && h.vy > 0 && direction && this.level.vaultableWalls.includes(contact)) {
      h.vy = Math.min(135, h.vy);
      if (this.time - h.wallSparkAt > 0.075) {
        h.wallSparkAt = this.time;
        this.footfall('wall', -direction, h.x + HALF_WIDTH * direction, h.y - 42);
      }
    }
    h.y += h.vy * dt;
    h.grounded = false;
    if (h.vy >= 0) {
      let landing = Infinity;
      const tops = this.time < h.dropUntil ? this.solids : [...this.level.platforms, ...this.solids];
      for (const platform of tops) {
        if (oldY <= platform.y + 0.5 && h.y >= platform.y
          && overlaps(h.x - HALF_WIDTH, h.x + HALF_WIDTH, platform.x, platform.x + platform.width)) {
          landing = Math.min(landing, platform.y);
        }
      }
      if (landing < Infinity) {
        if (!wasGrounded && h.vy > 85) this.footfall('land', 0, h.x, landing);
        h.y = landing;
        h.vy = 0;
        h.grounded = true;
      }
    } else {
      for (const block of this.solids) {
        const bottom = block.y + block.height;
        if (oldY - BODY >= bottom && h.y - BODY < bottom
          && overlaps(h.x - HALF_WIDTH, h.x + HALF_WIDTH, block.x, block.x + block.width)) {
          h.y = bottom + BODY;
          h.vy = 0;
        }
      }
    }
    if (this.level.waterHazards.some((water) => inside(h.x, h.y, water)) || h.y > this.level.height) {
      h.hp = 0;
      this.stop('lost');
    }
  }

  footfall(kind, direction = 0, x = this.hero.x, y = this.hero.y) {
    this.footfalls.push({ kind, x, y, direction, start: this.time });
    if (kind === 'step') this.sound('footstep');
  }

  animate(dt) {
    const h = this.hero;
    if (this.time < h.actionUntil) {
      const progress = (this.time - h.actionStart) / (h.actionUntil - h.actionStart);
      h.atlas = 'hero_attack';
      h.frame = Math.min(3, Math.floor(progress * 4)) + (h.action === 'smg' ? 4 : 0);
      return;
    }
    if (!h.grounded) {
      h.action = 'vault';
      h.atlas = 'hero_jump';
      h.frame = h.vault ? (this.time - h.vault.start < 0.065 ? 0 : 2)
        : this.time - h.takeoffAt < 0.065 ? 0 : h.vy < 0 ? 1 : 3;
    } else if (Math.abs(h.vx) > 8) {
      const starting = h.action !== 'run';
      if (starting) h.stride = 0;
      const previous = Math.floor(h.stride / STRIDE_STEP);
      h.stride += Math.abs(h.vx) * dt;
      const step = Math.floor(h.stride / STRIDE_STEP);
      h.action = 'run';
      h.atlas = 'hero_run';
      h.frame = step % 8;
      if (starting || (step !== previous && step % 4 === 0)) {
        this.footfall('step', -Math.sign(h.vx), h.x + 17 * h.facing);
      }
    } else {
      h.action = 'idle';
      h.atlas = 'hero_idle';
      h.frame = Math.floor(this.time * 2.2) % 4;
    }
  }

  fire(unit, x, y, tx, ty, damage) {
    const angle = Math.atan2(ty - y, tx - x);
    this.projectiles.push({ x, y, vx: Math.cos(angle) * SHOT_SPEED, vy: Math.sin(angle) * SHOT_SPEED,
      damage, reflected: false, expires: this.time + 0.95 });
    unit.firedAt = this.time;
    unit.fireAt = this.time + SECURITY[unit.kind].delay;
  }

  advanceProjectiles(dt) {
    const h = this.hero;
    const parrying = h.action === 'katana' && this.time - h.actionStart <= 0.19;
    this.projectiles = this.projectiles.filter((shot) => {
      if (shot.expires <= this.time) return false;
      const steps = Math.max(1, Math.ceil(Math.hypot(shot.vx, shot.vy) * dt / 8));
      for (let i = 0; i < steps; i++) {
        if (this.solids.some((solid) => inside(shot.x, shot.y, solid))) return false;
        if (!shot.reflected && parrying && (shot.x - h.x) * h.lungeFacing >= -8
          && distance(shot.x, shot.y, h.x + 46 * h.lungeFacing, h.y - 45) < 72) {
          shot.reflected = true;
          shot.vx *= -1.35;
          shot.vy *= -1.35;
          shot.expires = this.time + 0.75;
          this.deflections++;
          this.hitStop = 0.045;
          this.sparks.push({ x: shot.x, y: shot.y, direction: Math.sign(shot.vx),
            color: DEFLECT_COLOR, start: this.time });
          this.shake(h.lungeFacing, -0.55, 10);
          return true;
        }
        if (shot.reflected) {
          const target = this.units.find((unit) => unit.hp > 0 && unit.hackedUntil <= this.time
            && distance(shot.x, shot.y, unit.x, lookY(unit)) < 23);
          if (target) {
            this.hit(target, 42, Math.sign(shot.vx), DEFLECT_COLOR);
            return false;
          }
        } else if (Math.abs(shot.x - h.x) <= HALF_WIDTH && shot.y >= h.y - BODY && shot.y <= h.y) {
          if (this.time - h.lastDamage > 0.2) {
            h.hp = Math.max(0, h.hp - shot.damage);
            h.lastDamage = this.time;
            this.damageFlash = 0.3;
            this.shake(Math.sign(shot.vx), -0.64, 12);
          }
          return false;
        }
        shot.x += shot.vx * dt / steps;
        shot.y += shot.vy * dt / steps;
      }
      return true;
    });
    if (!h.hp) this.stop('lost');
  }

  security(dt) {
    const h = this.hero;
    let maxTrace = 0;
    for (const unit of this.units) {
      if (unit.hp <= 0) continue;
      const rules = SECURITY[unit.kind];
      const uy = lookY(unit);
      const hy = h.y - 47;
      const range = distance(unit.x, uy, h.x, hy);
      if (unit.hackedUntil > this.time) {
        const target = this.units.find((enemy) => enemy !== unit && enemy.hp > 0
          && enemy.hackedUntil <= this.time && distance(unit.x, uy, enemy.x, lookY(enemy)) < 290
          && !this.blocked(unit.x, uy, enemy.x, lookY(enemy)));
        if (target && this.time > unit.fireAt) {
          unit.facing = target.x >= unit.x ? 1 : -1;
          unit.fireAt = this.time + 0.7;
          unit.firedAt = this.time;
          this.trace(unit.x, uy, target.x, lookY(target), [0.12, 0.9, 1], 0.14, 2.4);
          this.hit(target, 21);
        }
        continue;
      }
      const noisy = this.time - h.firedAt < 0.3;
      const facing = (h.x - unit.x) * unit.facing >= -35 || unit.kind === 'turret' || unit.trace >= 0.38;
      const visible = !h.cloak && !this.blocked(unit.x, uy, h.x, hy) && (
        (facing && range < rules.range * (h.cover ? 0.30 : 1) && Math.abs(uy - hy) < 215)
        || (noisy && range < rules.range + 80));
      unit.trace = clamp(unit.trace + (visible ? dt * (noisy ? 3.8 : 1.65) : -dt * 1.1), 0, 1);
      maxTrace = Math.max(maxTrace, unit.trace);
      if (visible) unit.facing = h.x >= unit.x ? 1 : -1;
      else if (unit.patrol) {
        const min = unit.patrol.x + 13;
        const max = unit.patrol.x + unit.patrol.width - 13;
        unit.x = clamp(unit.x + unit.facing * rules.speed * dt, min, max);
        if (unit.x === min || unit.x === max) unit.facing *= -1;
      }
      if (unit.kind === 'drone') unit.y = unit.y0 + Math.sin(this.time * 2.4 + unit.id) * 9;
      if (!visible) unit.charge = null;
      else if (unit.charge) {
        const { ends, x, y } = unit.charge;
        if (this.time >= ends) {
          this.fire(unit, unit.x, uy, x, y, rules.damage);
          unit.charge = null;
        } else if (ends - this.time > 0.09) Object.assign(unit.charge, { x: h.x, y: hy });
      } else if (unit.trace >= 0.93 && this.time >= unit.fireAt) {
        if (rules.charge) unit.charge = { x: h.x, y: hy, start: this.time, ends: this.time + rules.charge, originY: uy };
        else this.fire(unit, unit.x, lookY(unit), h.x, hy, rules.damage);
      }
    }
    const alert = maxTrace > 0.89 ? 'ENGAGED' : maxTrace > 0.18 ? 'TRACE' : 'GHOST';
    if (alert === 'ENGAGED' && this.alert !== 'ENGAGED') {
      this.sound('sfx_alert');
      this.stats.alerts++;
    }
    this.alert = alert;
  }

  tick(dt, input = {}) {
    if (this.mode !== 'playing' || dt <= 0) return;
    dt = Math.min(dt, 1 / 30);
    this.time += dt;
    const h = this.hero;
    this.move(dt, input);
    if (this.mode !== 'playing') return;
    h.cover = this.level.stealthZones.some((zone) => inside(h.x, h.y - 37, zone));
    this.cast(input);
    if (this.mode !== 'playing') return;
    if (h.cloak) {
      h.energy = Math.max(0, h.energy - 19 * dt);
      if (!h.energy) this.breakCloak();
    } else if (this.time >= h.regenAt) h.energy = Math.min(100, h.energy + (h.cover ? 30 : 19) * dt);
    this.animate(dt);
    this.advanceProjectiles(dt);
    if (this.mode !== 'playing') return;
    this.security(dt);
    this.damageFlash = Math.max(0, this.damageFlash - dt);
    this.effects = this.effects.filter((item) => this.time - item.start < item.duration);
    this.traces = this.traces.filter((item) => this.time - item.start < item.duration);
    this.sparks = this.sparks.filter((item) => this.time - item.start < 0.27);
    this.footfalls = this.footfalls.filter((item) => this.time - item.start < 0.24);
    this.ghosts = this.ghosts.filter((item) => this.time - item.start < 0.17);
  }
}
