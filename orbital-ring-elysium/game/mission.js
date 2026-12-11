export const abilities = [
  { name: 'Exo-Punch', cooldown: 1.05, color: [1, .51, .15] },
  { name: 'Rail Rifle', cooldown: .28, color: [.2, .8, 1] },
  { name: 'Shield Dome', cooldown: 8, color: [.2, 1, .67] },
  { name: 'Drone Hack', cooldown: 6, color: [.78, .35, 1] }
];
export const domeDuration = 3.25;

const unit = {
  scout: { row: 1, hp: 58, radius: 16, speed: 105, interval: 1.6, range: 355, damage: 9, score: 140 },
  turret: { row: 2, hp: 100, radius: 20, speed: 0, interval: 2.15, range: 470, damage: 14, score: 240 },
  warden: { row: 3, hp: 145, radius: 23, speed: 75, interval: 1.7, range: 425, damage: 18, score: 380 }
};
export const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
export const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
export const direction = (a, b) => Math.atan2(b.y - a.y, b.x - a.x);
const turn = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

export class Mission {
  constructor(geometry, sound = () => {}) {
    const {tile, tiles} = geometry;
    Object.assign(this, {tile, tiles, width: tiles[0].length * tile, height: tiles.length * tile,
      sound, stage: 0, elapsed: 0, score: 0, enemies: [], caches: [], gates: [],
      shots: [], fx: [], particles: [], flashes: [], damageInk: [], outcome: null, notice: '', noticeTime: 0,
      heat: 0, shake: 0, impactPause: 0});
    for (const [row, cells] of tiles.entries()) {
      for (const [col, type] of cells.entries()) {
        const center = {x: (col + .5) * tile, y: (row + .5) * tile};
        if (type === 'start') this.hero = {...center, hp: 100, radius: 14, facing: 0, shield: 0, phase: 0, moving: false, cooldown: [0, 0, 0, 0]};
        else if (type === 'medbay') this.medbay = center;
        else if (type === 'breach') this.gates.push(center);
        else if (type === 'cache') this.caches.push({...center, used: false});
        else if (unit[type]) this.enemies.push({...center, ...unit[type], maxHp: unit[type].hp, type, sector: col < 15 ? 0 : 1,
          cooldown: 1.15 + this.enemies.length * .21, phase: 0, facing: Math.PI, control: 0, hit: 0, moving: false});
      }
    }
  }

  announce(text, time = 2.4) {
    this.notice = text;
    this.noticeTime = time;
  }

  blocked(x, y) {
    const type = this.tiles[Math.floor(y / this.tile)]?.[Math.floor(x / this.tile)];
    return !type || type === 'wall' || type === 'cover' || (type === 'breach' && this.stage === 0);
  }

  free(x, y, radius) {
    return !this.blocked(x - radius, y - radius) && !this.blocked(x + radius, y - radius)
      && !this.blocked(x - radius, y + radius) && !this.blocked(x + radius, y + radius);
  }

  move(entity, dx, dy) {
    if (this.free(entity.x + dx, entity.y, entity.radius)) entity.x += dx;
    if (this.free(entity.x, entity.y + dy, entity.radius)) entity.y += dy;
  }

  locomote(entity, vx, vy, dt, frameDistance) {
    const grip = 1 - Math.exp(-(vx || vy ? 22 : 34) * dt);
    entity.vx = (entity.vx ?? 0) * (1 - grip) + vx * grip;
    entity.vy = (entity.vy ?? 0) * (1 - grip) + vy * grip;
    const {x, y} = entity;
    this.move(entity, entity.vx * dt, entity.vy * dt);
    const traveled = Math.hypot(entity.x - x, entity.y - y);
    entity.moving = traveled > 12 * dt;
    if (entity.moving) entity.phase += traveled / frameDistance;
  }

  turnPose(entity, dt, heading = entity.facing) {
    const from = entity.poseFacing ?? entity.facing;
    entity.poseFacing = from + turn(from, heading) * (1 - Math.exp(-24 * dt));
  }

  clearLine(a, b) {
    const d = distance(a, b), n = Math.ceil(d / 12);
    for (let i = 1; i <= n; i++) {
      if (this.blocked(a.x + (b.x - a.x) * i / n, a.y + (b.y - a.y) * i / n)) return false;
    }
    return true;
  }

  nextCorner(a, b) {
    const size = this.tiles[0].length, t = this.tile;
    const index = p => Math.floor(p.y / t) * size + Math.floor(p.x / t);
    const from = index(a), to = index(b);
    if (from === to) return b;
    const queue = [from], first = new Map([[from, from]]);
    for (let i = 0; i < queue.length; i++) {
      const node = queue[i];
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const col = node % size + dx, row = Math.floor(node / size) + dy, n = row * size + col;
        if (col < 0 || col >= size || first.has(n) || this.blocked((col + .5) * t, (row + .5) * t)) continue;
        const step = node === from ? n : first.get(node);
        if (n === to) return {x: (step % size + .5) * t, y: (Math.floor(step / size) + .5) * t};
        queue.push(n);
        first.set(n, step);
      }
    }
    return a;
  }

  active() {
    return this.enemies.filter(e => e.hp > 0 && (!e.sector || this.stage >= 2));
  }

  nearest(origin, predicate) {
    let best = null, bestDistance = Infinity;
    for (const enemy of this.active()) {
      const d = distance(origin, enemy);
      if (d < bestDistance && predicate(enemy, d)) {
        best = enemy;
        bestDistance = d;
      }
    }
    return best;
  }

  spark(x, y, color, count = 12) {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2, speed = 35 + Math.random() * 180;
      this.particles.push({x, y, dx: Math.cos(angle) * speed, dy: Math.sin(angle) * speed, color,
        ttl: .17 + Math.random() * .37, size: 1.5 + Math.random() * 3.5});
    }
  }

  damage(enemy, hp) {
    if (enemy.hp <= 0) return;
    this.damageInk.push({x: enemy.x, y: enemy.y - 32, hp: Math.min(hp, enemy.hp), ttl: .63});
    enemy.hp = Math.max(0, enemy.hp - hp);
    enemy.hit = .18;
    this.spark(enemy.x, enemy.y, [1, .41, .19], enemy.hp ? 7 : 23);
    if (!enemy.hp) {
      enemy.death = 0;
      this.score += enemy.score;
    }
  }

  wound(hp) {
    if (this.hero.shield > 0) {
      this.spark(this.hero.x, this.hero.y, abilities[2].color, 6);
      return;
    }
    this.hero.hp = Math.max(0, this.hero.hp - hp);
    this.hero.hit = .18;
    this.heat = .42;
    this.shake = Math.max(this.shake, .18);
    if (this.hero.hp <= 0) {
      this.hero.death = 0;
      this.outcome = 'lost';
    }
  }

  cast(index, assisted) {
    const hero = this.hero;
    if (hero.cooldown[index] > 0 || this.outcome) return;
    if (assisted && index !== 2) {
      const target = this.nearest(hero, (e, d) => !e.control && (index !== 3 || e.type !== 'warden' && d < 370) && this.clearLine(hero, e));
      if (target) hero.facing = direction(hero, target);
    }
    const angle = hero.facing, dx = Math.cos(angle), dy = Math.sin(angle);
    const ability = abilities[index];
    let x = hero.x, y = hero.y, size = 145, ttl = .42, end;
    hero.cooldown[index] = ability.cooldown;
    hero.attack = hero.attackDuration = index === 1 ? .19 : .28;
    hero.attackKind = index;
    if (index === 0) {
      x += dx * 30;
      y += dy * 30;
      for (const enemy of this.active()) {
        const align = Math.cos(direction(hero, enemy) - angle);
        if (!enemy.control && distance(hero, enemy) <= enemy.radius + 84 && align > -.22 && this.clearLine(hero, enemy)) {
          this.damage(enemy, 76);
          if (enemy.speed) enemy.knock = {x: dx * 290, y: dy * 290, ttl: .16};
          this.impactPause = .045;
          this.shake = .24;
        }
      }
    } else if (index === 1) {
      const limit = 730;
      let reach = 8;
      for (; reach < limit; reach += 6) {
        if (this.blocked(hero.x + dx * reach, hero.y + dy * reach)) break;
      }
      let hit = null;
      for (const enemy of this.active()) {
        if (enemy.control) continue;
        const vx = enemy.x - hero.x, vy = enemy.y - hero.y;
        const along = vx * dx + vy * dy, across = Math.abs(vx * dy - vy * dx);
        if (along > 0 && along < reach && across < enemy.radius + 6) {
          hit = enemy;
          reach = along;
        }
      }
      if (hit) {
        this.damage(hit, 36);
        this.shake = Math.max(this.shake, .105);
      }
      end = {x: hero.x + dx * reach, y: hero.y + dy * reach};
      x += dx * Math.min(85, reach * .45);
      y += dy * Math.min(85, reach * .45);
      size = 150;
      ttl = .19;
      this.spark(end.x, end.y, ability.color, 7);
    } else if (index === 2) {
      hero.shield = domeDuration;
      size = 178;
    } else {
      const target = this.nearest(hero, (enemy, d) => enemy.type !== 'warden' && !enemy.control && d < 370
        && Math.cos(direction(hero, enemy) - angle) >= -.05 && this.clearLine(hero, enemy));
      if (target) {
        target.control = 7;
        target.cooldown = .1;
        end = target;
      } else {
        hero.cooldown[index] = 1.1;
        this.announce('No target');
      }
      size = 173;
    }
    this.fx.push({index, x, y, size, ttl, life: ttl, angle, origin: {...hero}, end});
    this.flashes.push({x, y, color: ability.color, radius: index === 3 ? 290 : 225, ttl: .38, life: .38});
    this.sound(index);
  }

  enemyTurn(enemy, dt) {
    const hero = this.hero;
    const target = enemy.control ? this.nearest(enemy, (e, d) => !e.control && e !== enemy && d < 530) : hero;
    const previousTarget = enemy.warning?.target;
    enemy.hit = Math.max(0, enemy.hit - dt);
    enemy.attack = Math.max(0, (enemy.attack ?? 0) - dt);
    enemy.warning = null;
    enemy.control = Math.max(0, enemy.control - dt);
    enemy.cooldown -= dt;
    enemy.moving = false;
    let vx = 0, vy = 0;
    if (!target) return;
    const d = distance(enemy, target);
    if (d > 640) return;
    const visible = this.clearLine(enemy, target);
    enemy.facing = direction(enemy, target);
    const windup = enemy.type === 'warden' ? .58 : enemy.type === 'turret' ? .45 : .23;
    const charging = visible && d <= enemy.range && enemy.cooldown <= windup;
    if (charging && enemy.type === 'turret' && previousTarget !== target) enemy.cooldown = windup;
    if (enemy.speed && !enemy.knock && !charging && (!visible || d > (enemy.type === 'warden' ? 95 : 185))) {
      if (!visible) {
        enemy.pathTime = (enemy.pathTime ?? 0) - dt;
        if (enemy.pathTime <= 0 || distance(enemy, enemy.corner) < 11) {
          enemy.corner = this.nextCorner(enemy, target);
          enemy.pathTime = .25;
        }
      }
      const goal = visible ? target : enemy.corner;
      const angle = direction(enemy, goal);
      vx = Math.cos(angle) * enemy.speed;
      vy = Math.sin(angle) * enemy.speed;
      enemy.facing = angle;
    }
    this.locomote(enemy, vx, vy, dt, enemy.type === 'warden' ? 12 : 15);
    this.turnPose(enemy, dt);
    if (charging && enemy.cooldown > 0) enemy.warning = {target, x: target.x, y: target.y, charge: 1 - enemy.cooldown / windup};
    if (!visible || d > enemy.range || enemy.cooldown > 0) return;
    enemy.cooldown = enemy.interval;
    enemy.attack = enemy.attackDuration = .23;
    const color = enemy.control ? [.62, .35, 1] : [1, .25, .3];
    const angle = direction(enemy, target);
    const muzzle = Math.min(enemy.radius + 8, distance(enemy, target));
    this.flashes.push({x: enemy.x + Math.cos(angle) * muzzle, y: enemy.y + Math.sin(angle) * muzzle,
      color, radius: 120, ttl: .16, life: .16});
    for (const spread of enemy.type === 'warden' ? [-.11, 0, .11] : [0]) {
      const a = angle + spread;
      this.shots.push({x: enemy.x + Math.cos(a) * muzzle, y: enemy.y + Math.sin(a) * muzzle,
        angle: a, speed: enemy.control ? 410 : 280, ttl: 1.9, friendly: !!enemy.control,
        damage: enemy.control ? 36 : enemy.damage, color});
    }
  }

  step(dt, controls) {
    if (this.outcome) return;
    this.elapsed += dt;
    this.heat = Math.max(0, this.heat - dt);
    this.shake = Math.max(0, this.shake - dt);
    this.noticeTime = Math.max(0, this.noticeTime - dt);
    const hero = this.hero;
    const axis = Math.max(1, Math.hypot(controls.x, controls.y));
    this.locomote(hero, controls.x / axis * 252, controls.y / axis * 252, dt, 20);
    if (controls.aim) hero.facing = direction(hero, controls.aim);
    else if (Math.hypot(controls.x, controls.y) > .1) hero.facing = Math.atan2(controls.y, controls.x);
    hero.shield = Math.max(0, hero.shield - dt);
    hero.attack = Math.max(0, (hero.attack ?? 0) - dt);
    hero.hit = Math.max(0, (hero.hit ?? 0) - dt);
    hero.cooldown = hero.cooldown.map(c => Math.max(0, c - dt));
    for (const index of controls.actions) this.cast(index, !controls.aim);
    const movingHeading = axis > 1 || Math.hypot(controls.x, controls.y) > .1 ?
      Math.atan2(controls.y, controls.x) : Math.atan2(hero.vy, hero.vx);
    this.turnPose(hero, dt, hero.moving && !hero.attack && !hero.hit ? movingHeading : hero.facing);
    for (const enemy of this.active()) this.enemyTurn(enemy, dt);
    for (const enemy of this.enemies) {
      if (enemy.knock) {
        const k = enemy.knock;
        this.move(enemy, k.x * dt, k.y * dt);
        k.x *= Math.pow(.025, dt);
        k.y *= Math.pow(.025, dt);
        if ((k.ttl -= dt) <= 0) enemy.knock = null;
      }
      if (!enemy.hp) enemy.death += dt;
    }
    for (const shot of this.shots) {
      shot.x += Math.cos(shot.angle) * shot.speed * dt;
      shot.y += Math.sin(shot.angle) * shot.speed * dt;
      shot.ttl -= dt;
      const target = shot.friendly ? this.nearest(shot, (e, d) => !e.control && d < e.radius + 4) : hero;
      if (this.blocked(shot.x, shot.y)) shot.ttl = 0;
      else if (target && distance(shot, target) < target.radius + 4) {
        shot.ttl = 0;
        if (shot.friendly) this.damage(target, shot.damage);
        else this.wound(shot.damage);
      }
      if (shot.ttl <= 0) this.spark(shot.x, shot.y, shot.color, 3);
    }
    this.shots = this.shots.filter(shot => shot.ttl > 0);
    this.fx = this.fx.filter(effect => (effect.ttl -= dt) > 0);
    this.flashes = this.flashes.filter(light => (light.ttl -= dt) > 0);
    for (const p of this.particles) {
      p.x += p.dx * dt;
      p.y += p.dy * dt;
      p.ttl -= dt;
    }
    this.particles = this.particles.filter(p => p.ttl > 0);
    this.damageInk = this.damageInk.filter(mark => (mark.ttl -= dt) > 0);
    if (this.outcome) return;
    for (const cache of this.caches) {
      if (!cache.used && hero.hp < 100 && distance(hero, cache) < 25) {
        cache.used = true;
        hero.hp = Math.min(100, hero.hp + 43);
        this.announce('Field patch');
      }
    }
    if (this.stage === 0 && !this.enemies.some(e => e.hp > 0 && !e.sector)) {
      this.stage = 1;
      this.announce('Bulkhead unlocked', 3.5);
    }
    if (this.stage === 1 && hero.x >= this.gates[0].x + this.tile * .5) {
      this.stage = 2;
      this.announce('Ring breach', 3.5);
    }
    if (this.stage === 2 && !this.enemies.some(e => e.hp > 0 && e.sector)) {
      this.stage = 3;
      this.announce('Med-bay online', 3.5);
    }
    if (this.stage === 3 && distance(hero, this.medbay) <= 34) {
      this.score += 1000 + Math.max(0, 200 - Math.floor(this.elapsed)) * 5;
      this.outcome = 'won';
    }
  }
}
