((root) => {
  const cooldowns = { blaster: .225, scanner: 2.15, dash: 2.85, patch: 1 };
  const dossiers = [
    ["Torn transit tag", "A transit tag from a line decommissioned in ’41."],
    ["Burned voiceprint", "Someone recorded a baseline. Someone else erased the name."],
    ["Stolen baseline", "The voice is yours. Red signatures incoming."]
  ];
  const threats = {
    stalker: { health: 2, speed: 14, reach: 3, damage: 16, delay: .95, color: "#ff6868" },
    gunner: { health: 3, speed: 8, reach: 25, damage: 12, delay: 1.55, color: "#ffad72" },
    warden: { health: 6, speed: 6, reach: 19, damage: 21, delay: 2.1, color: "#e496ff" }
  };
  const clamp = (x, low, high) => Math.max(low, Math.min(x, high));
  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const unit = (x, y) => {
    const length = Math.hypot(x, y) || 1;
    return [x / length, y / length];
  };
  const place = ([x, y]) => ({ x, y });
  const project = (x, y) => [768 + 7.1 * (x - y), 237 + 3.5 * (x + y)];
  const unproject = (x, y) => {
    const u = (x - 768) / 7.1, v = (y - 237) / 3.5;
    return place([(v + u) / 2, (v - u) / 2]);
  };
  const direction = ([x, y]) => (x + y < 0 ? 2 : 0) + (x >= y ? 1 : 0);
  const strideLength = { detective: 8, stalker: 9, gunner: 6, warden: 7.5 };
  const face = (actor, direction, now) => {
    if (actor.direction !== direction) actor.turned = now;
    actor.direction = direction;
  };
  const pose = (actor, now) => {
    if (actor.gone) return 20 + clamp(Math.floor((now - actor.fell) * 9), 0, 3);
    if (actor.flash > 0) return actor.flash > .08 ? 16 : 17;
    if (actor.dashing > 0) return actor.dashing > .165 ? 18 : 19;
    if (actor.telegraph) return 12;
    if (actor.action > 0 && (!actor.moving || actor.action > .12)) {
      return actor.action > .24 ? 13 : actor.action > .13 ? 14 : 15;
    }
    if (now - actor.turned < .085) return 3;
    if (actor.moving) return 4 + Math.floor((actor.stride || 0) * 8) % 8;
    const breath = Math.floor(now * 4) % 4;
    return breath === 3 ? 1 : breath;
  };

  class Mission {
    constructor(sector) {
      this.sector = sector;
      this.player = { ...place(sector.markers.detective[0]), health: 100, direction: 2, facing: [-.7, -.7],
        moving: false, patches: 2, dashing: 0, immune: 0, action: 0, vx: 0, vy: 0 };
      this.evidence = sector.markers.clue.map((point, index) => ({
        ...place(point), index, name: dossiers[index][0], message: dossiers[index][1], logged: false
      }));
      this.exit = place(sector.markers.extract[0]);
      this.enemies = [];
      this.fallen = [];
      this.bolts = [];
      this.effects = [];
      this.events = [];
      this.cooldowns = Object.fromEntries(Object.keys(cooldowns).map(id => [id, 0]));
      this.phase = "investigate";
      this.time = 0;
      this.found = 0;
      this.down = 0;
      this.shots = 0;
      this.hits = 0;
      this.shake = 0;
      this.hitStop = 0;
    }

    solid(x, y) {
      return x < 1 || x > 99 || y < 1 || y > 99 || this.sector.walls[Math.round(y)][Math.round(x)] === "1";
    }

    clearPath(from, to) {
      if (this.solid(to.x, to.y)) return false;
      const dx = to.x - from.x, dy = to.y - from.y;
      const sx = Math.sign(dx), sy = Math.sign(dy);
      const endX = Math.round(to.x), endY = Math.round(to.y);
      let x = Math.round(from.x), y = Math.round(from.y);
      let tx = sx ? (x + sx * .5 - from.x) / dx : Infinity;
      let ty = sy ? (y + sy * .5 - from.y) / dy : Infinity;
      while (x !== endX || y !== endY) {
        if (x !== endX && y !== endY && tx === ty) {
          if (this.solid(x + sx, y) || this.solid(x, y + sy)) return false;
          x += sx;
          y += sy;
          tx += 1 / Math.abs(dx);
          ty += 1 / Math.abs(dy);
        } else if (y === endY || x !== endX && tx < ty) {
          x += sx;
          tx += 1 / Math.abs(dx);
        } else {
          y += sy;
          ty += 1 / Math.abs(dy);
        }
        if (this.solid(x, y)) return false;
      }
      return true;
    }

    route(from, to) {
      const stride = this.sector.walls.length;
      const encode = (x, y) => Math.round(x) + stride * Math.round(y);
      const start = encode(from.x, from.y), goal = encode(to.x, to.y);
      const visited = new Int16Array(stride * stride).fill(-1);
      const queue = new Int16Array(visited.length);
      queue[0] = visited[start] = start;
      let head = 0, tail = 1;
      while (head < tail && visited[goal] < 0) {
        const next = queue[head++];
        for (const cell of [next - 1, next + 1, next - stride, next + stride]) {
          if (visited[cell] !== -1 || this.solid(cell % stride, Math.floor(cell / stride))) continue;
          visited[cell] = next;
          queue[tail++] = cell;
        }
      }
      if (visited[goal] < 0) return null;
      const route = [];
      for (let cell = goal; cell !== start; cell = visited[cell]) route.push(place([cell % stride, Math.floor(cell / stride)]));
      return route.find(point => this.clearPath(from, point)) || route.at(-1);
    }

    move(actor, dx, dy) {
      const to = { x: actor.x + dx, y: actor.y + dy };
      if (this.clearPath(actor, to)) {
        actor.x = to.x;
        actor.y = to.y;
      } else {
        if (this.clearPath(actor, { x: to.x, y: actor.y })) actor.x = to.x;
        if (this.clearPath(actor, { x: actor.x, y: to.y })) actor.y = to.y;
      }
    }

    step(actor, dx, dy, dt, type = actor.type) {
      const x = actor.x, y = actor.y;
      this.move(actor, dx, dy);
      const length = Math.hypot(actor.x - x, actor.y - y);
      actor.moving = length > dt * .35;
      if (!actor.moving) return false;
      const previous = actor.stride || 0;
      actor.stride = (previous + length / strideLength[type]) % 1;
      return Math.floor(previous * 2) !== Math.floor(actor.stride * 2);
    }

    activate(id, aim) {
      const p = this.player;
      if (this.phase === "won" || this.phase === "lost" || this.cooldowns[id] > 0) return;
      if (id === "patch" && (!p.patches || p.health === 100)) return;
      this.cooldowns[id] = cooldowns[id];
      this.events.push({ sound: id });
      if (id === "blaster") {
        this.shots++;
        p.action = .29;
        this.shake = Math.max(this.shake, 2.1);
        const [dx, dy] = aim ? unit(aim.x - p.x, aim.y - p.y) : p.facing;
        if (dx || dy) p.facing = [dx, dy];
        face(p, direction(p.facing), this.time);
        this.bolts.push({ x: p.x, y: p.y, vx: p.facing[0] * 87, vy: p.facing[1] * 87,
          damage: 1, age: 0, ttl: .94, color: "#ffc77e", friendly: true });
        this.effect("blaster", { x: p.x + dx * 2.2, y: p.y + dy * 2.2 }, .24, "#ffd09a");
      } else if (id === "scanner") {
        this.effect(id, p, .74, "#71ffe7");
        const found = this.evidence.filter(clue => !clue.logged && distance(p, clue) < 13);
        for (const clue of found) {
          clue.logged = true;
          this.found++;
          this.events.push({ text: clue.message });
        }
        if (!found.length && this.phase === "investigate") this.events.push({ text: "Nothing in range. Follow the amber signal." });
        if (this.found === this.evidence.length && this.phase === "investigate") this.ambush();
      } else if (id === "dash") {
        p.dashing = .24;
        p.vx *= .25;
        p.vy *= .25;
        p.immune = Math.max(p.immune, .47);
        p.dashDirection = [...p.facing];
        this.effect(id, p, .51, "#b2a0ff");
        for (const enemy of this.enemies) {
          if (distance(p, enemy) < 18) {
            enemy.stun = 1.8;
            if (--enemy.health <= 0) this.kill(enemy);
          }
        }
      } else if (id === "patch") {
        p.patches--;
        p.health = Math.min(100, p.health + 36);
        this.effect(id, p, .63, "#89f6ac");
      }
    }

    effect(id, point, ttl, color) {
      this.effects.push({ id, x: point.x, y: point.y, age: 0, ttl, color });
    }

    ambush() {
      const order = ["stalker", "gunner", "warden", "stalker", "gunner", "stalker"];
      this.enemies = this.sector.markers.hostile.map((point, i) => {
        const type = order[i % order.length], spec = threats[type];
        return { ...place(point), type, spec, health: spec.health, attack: 1.3 + i * .18,
          stun: .9 + i * .15, direction: 0, moving: false, action: 0, gone: false };
      });
      this.phase = "ambush";
    }

    kill(enemy) {
      if (enemy.gone) return;
      enemy.gone = true;
      this.down++;
      this.fallen.push({ ...enemy, fell: this.time, expires: this.time + .86 });
      this.effect("death", enemy, .53, enemy.spec.color);
    }

    hurt(damage) {
      const p = this.player;
      if (p.immune > 0) return;
      p.immune = .31;
      p.flash = .18;
      this.shake = 7;
      p.health = Math.max(0, p.health - damage);
      this.effect("impact", p, .28, "#ff5556");
      if (!p.health) {
        p.gone = true;
        p.fell = this.time;
        this.phase = "lost";
      }
    }

    update(dt, controls = {}) {
      if (this.phase === "won" || this.phase === "lost") return;
      this.time += dt;
      this.shake = Math.max(0, this.shake - dt * 25);
      this.hitStop = Math.max(0, this.hitStop - dt);
      if (this.hitStop > 0) return;
      const p = this.player;
      p.flash = Math.max(0, (p.flash || 0) - dt);
      p.immune = Math.max(0, p.immune - dt);
      p.action = Math.max(0, p.action - dt);
      for (const key of Object.keys(this.cooldowns)) this.cooldowns[key] = Math.max(0, this.cooldowns[key] - dt);
      let [x, y] = controls.move || [0, 0];
      const magnitude = clamp(Math.hypot(x, y), 0, 1);
      [x, y] = unit(x / 7.1 + y / 3.5, -x / 7.1 + y / 3.5);
      if (magnitude > .06 && !p.dashing) {
        p.facing = [x, y];
        face(p, direction(p.facing), this.time);
      }
      let contact;
      if (p.dashing > 0) {
        p.dashing = Math.max(0, p.dashing - dt);
        contact = this.step(p, p.dashDirection[0] * dt * 69, p.dashDirection[1] * dt * 69, dt, "detective");
      } else {
        const ramp = 1 - Math.exp(-dt * (magnitude > .06 ? 17 : 26));
        p.vx += (x * 22 * magnitude - p.vx) * ramp;
        p.vy += (y * 22 * magnitude - p.vy) * ramp;
        contact = this.step(p, p.vx * dt, p.vy * dt, dt, "detective");
      }
      if (contact && !p.dashing) {
        this.effect("splash", p, .26, "#98d3dc");
      }
      for (const act of controls.acts || []) this.activate(act, controls.aim);
      for (const enemy of this.enemies) this.enemyStep(enemy, dt);
      this.bolts = this.bolts.filter(bolt => this.boltStep(bolt, dt));
      this.enemies = this.enemies.filter(e => !e.gone);
      this.fallen = this.fallen.filter(e => e.expires > this.time);
      for (const effect of this.effects) effect.age += dt;
      this.effects = this.effects.filter(e => e.age < e.ttl);
      if (this.phase === "ambush" && !this.enemies.length) {
        this.phase = "extract";
        this.events.push({ text: "Sector clear. Get back to the green extraction point." });
      }
      if (this.phase === "extract" && distance(p, this.exit) < 5) this.phase = "won";
    }

    enemyStep(enemy, dt) {
      if (enemy.gone || this.phase === "lost") return;
      const p = this.player, spec = enemy.spec;
      enemy.attack -= dt;
      enemy.action = Math.max(0, enemy.action - dt);
      enemy.stun -= dt;
      enemy.flash = Math.max(0, (enemy.flash || 0) - dt);
      enemy.moving = false;
      if (enemy.stun > 0) {
        enemy.telegraph = 0;
        return;
      }
      const canSee = this.clearPath(enemy, p);
      if (enemy.telegraph) {
        enemy.telegraph = Math.max(0, enemy.telegraph - dt);
        if (enemy.telegraph) return;
        enemy.action = .32;
        enemy.attack = spec.delay;
        if (!canSee || distance(enemy, p) > spec.reach) return;
        const [x, y] = enemy.attackAim;
        if (enemy.type === "stalker") {
          this.move(enemy, x * 1.2, y * 1.2);
          this.hurt(spec.damage);
        } else this.bolts.push({ x: enemy.x, y: enemy.y, vx: x * 27, vy: y * 27, damage: spec.damage,
          age: 0, ttl: 1.3, color: spec.color, friendly: false });
        return;
      }
      if (!canSee && (this.time >= (enemy.reroute || 0) || !enemy.turn || distance(enemy, enemy.turn) < .48)) {
        enemy.turn = this.route(enemy, p);
        enemy.reroute = this.time + .4;
      }
      const target = (!canSee && enemy.turn) || p;
      const [x, y] = unit(target.x - enemy.x, target.y - enemy.y);
      face(enemy, direction([x, y]), this.time);
      if (!canSee || distance(enemy, p) > spec.reach) {
        const pace = enemy.type === "warden" ? .78 + .44 * Math.cos((enemy.stride || 0) * Math.PI * 4) ** 2 : 1;
        if (this.step(enemy, x * spec.speed * dt * pace, y * spec.speed * dt * pace, dt) && enemy.type === "warden") {
          this.effect("splash", enemy, .26, "#aeb8cb");
        }
        return;
      }
      if (enemy.attack > 0) {
        if (enemy.type === "gunner" && enemy.action <= 0 && distance(enemy, p) > 8) {
          const side = Math.sign(Math.sin(this.time * 1.3 + enemy.x * .1));
          this.step(enemy, -y * side * dt * 4.5, x * side * dt * 4.5, dt);
        }
        return;
      }
      enemy.telegraph = enemy.type === "stalker" ? .22 : .38;
      enemy.attackAim = [x, y];
    }

    boltStep(bolt, dt) {
      const p = this.player;
      const to = { x: bolt.x + bolt.vx * dt, y: bolt.y + bolt.vy * dt };
      bolt.age += dt;
      if (bolt.age >= bolt.ttl || !this.clearPath(bolt, to)) return false;
      bolt.x = to.x;
      bolt.y = to.y;
      if (bolt.friendly) {
        const hit = this.enemies.find(e => !e.gone && distance(e, bolt) < (e.type === "warden" ? 2.9 : 2.35));
        if (hit) {
          this.hits++;
          hit.health -= bolt.damage;
          hit.stun = Math.max(hit.stun, .17);
          hit.flash = .14;
          this.hitStop = .028;
          this.shake = Math.max(this.shake, 4.5);
          const [dx, dy] = unit(bolt.vx, bolt.vy);
          const recoil = hit.type === "warden" ? .45 : 1.2;
          this.move(hit, dx * recoil, dy * recoil);
          this.effect("impact", hit, .24, hit.spec.color);
          if (hit.health <= 0) this.kill(hit);
          return false;
        }
      } else if (distance(p, bolt) < 2) {
        this.hurt(bolt.damage);
        return false;
      }
      return true;
    }
  }

  const api = { Mission, project, unproject, distance, clamp, cooldowns, pose };
  if (typeof module === "object") module.exports = api;
  else root.Rainrunner = api;
})(globalThis);
