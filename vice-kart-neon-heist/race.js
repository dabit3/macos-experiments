(() => {
  "use strict";
  const track = globalThis.VICE_TRACK;
  const { route, gates } = track;
  const TAU = 2 * Math.PI;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const angleDelta = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));
  const wrap = (x, n) => (x % n + n) % n;
  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const length = [0];
  for (let i = 0; i < route.length; i++) {
    const [ax, ay] = route[i], [bx, by] = route[(i + 1) % route.length];
    length.push(length[i] + Math.hypot(bx - ax, by - ay));
  }
  const circuit = length.at(-1);
  function onRoute(s, offset = 0) {
    s = wrap(s, circuit);
    let lo = 0, hi = route.length;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (length[mid] <= s) lo = mid; else hi = mid;
    }
    const [ax, ay] = route[lo], [bx, by] = route[hi % route.length];
    const vx = bx - ax, vy = by - ay, span = length[hi] - length[lo];
    const t = (s - length[lo]) / span;
    return { x: ax + vx * t - vy / span * offset, y: ay + vy * t + vx / span * offset,
      angle: Math.atan2(vy, vx), s };
  }

  function nearest(x, y) {
    let min = Infinity, result = 0;
    for (let i = 0; i < route.length; i++) {
      const [ax, ay] = route[i], [bx, by] = route[(i + 1) % route.length];
      const vx = bx - ax, vy = by - ay;
      const t = clamp(((x - ax) * vx + (y - ay) * vy) / (vx * vx + vy * vy), 0, 1);
      const d = (x - ax - t * vx) ** 2 + (y - ay - t * vy) ** 2;
      if (d < min) {
        min = d;
        result = i + t;
      }
    }
    const i = Math.floor(result);
    return { s: wrap(length[i] + (length[i + 1] - length[i]) * (result - i), circuit),
      distance: Math.sqrt(min) };
  }

  const gatePositions = gates.map(i => onRoute(length[i]));
  const gateHalfWidth = track.road / 2 - 1;

  function crossesGate(gate, x, y, player) {
    const dx = Math.cos(gate.angle), dy = Math.sin(gate.angle);
    const before = (x - gate.x) * dx + (y - gate.y) * dy;
    const after = (player.x - gate.x) * dx + (player.y - gate.y) * dy;
    if (before >= 0 || after < 0) return false;
    const t = -before / (after - before);
    const crossX = x + (player.x - x) * t - gate.x;
    const crossY = y + (player.y - y) * t - gate.y;
    return Math.abs(crossY * dx - crossX * dy) <= gateHalfWidth;
  }
  const pickPositions = Array.from({length: 12}, (_, i) => ({
    ...onRoute(210 + i * circuit / 12, i % 3 === 0 ? 0 : (i % 2 ? -24 : 24)), ability: i % 4
  }));
  const types = [
    { label: "PATROL", speed: 192, hit: 12 },
    { label: "INTERCEPTOR", speed: 246, hit: 19 },
    { label: "RIVAL", speed: 214, hit: 10 }
  ];
  const abilities = [
    { name: "Nitro", color: "#69fff0", letter: "N" },
    { name: "EMP", color: "#76baff", letter: "E" },
    { name: "Oil slick", color: "#d996ff", letter: "O" },
    { name: "Jammer", color: "#ffd18b", letter: "J" }
  ];

  class Race {
    constructor() {
      this.reset();
      this.mode = "title";
    }
    reset() {
      this.mode = "race";
      this.player = { ...onRoute(-38), speed: 0, move: onRoute(-38).angle };
      this.t = 0;
      this.remaining = 72;
      this.hull = 100;
      this.heat = 20;
      this.lap = 1;
      this.gate = 1;
      this.gateFlash = 0;
      this.invul = 0;
      this.boost = 0;
      this.jam = 0;
      this.streak = 0;
      this.inventory = [1, 1, 1, 1];
      this.enemies = [];
      this.effects = [];
      this.slicks = [];
      this.events = [];
      this.pickups = pickPositions.map(p => ({ ...p, ready: 0 }));
      this.near = nearest(this.player.x, this.player.y);
      this.bust = "";
    }
    fire(i) {
      if (this.mode !== "race" || !this.inventory[i]) return;
      this.inventory[i]--;
      const p = this.player;
      this.effects.push({ x: p.x, y: p.y, kind: i, start: this.t });
      this.events.push({ kind: "ability", id: i });
      if (i === 0) this.boost = 2.4;
      if (i === 1) {
        for (const car of this.enemies) if (distance(p, car) < 290) car.stun = 3.5;
      }
      if (i === 2) this.slicks.push({ x: p.x - Math.cos(p.angle) * 38,
        y: p.y - Math.sin(p.angle) * 38, until: this.t + 14 });
      if (i === 3) {
        this.heat = Math.max(5, this.heat - 45);
        this.jam = 6;
      }
    }
    hit(amount) {
      if (this.invul > 0) return;
      this.hull = Math.max(0, this.hull - amount);
      this.invul = 1.25;
      this.events.push({ kind: "hit" });
    }
    recover() {
      if (this.mode !== "race" || (this.near.distance < 70 && Math.abs(this.player.speed) > 35)) return;
      const rest = onRoute(this.near.s);
      Object.assign(this.player, rest, { speed: 0, move: rest.angle });
      this.remaining = Math.max(0, this.remaining - 3);
      this.events.push({ kind: "recovery" });
    }
    enemy(id, s, offset) {
      return { ...onRoute(s, offset), id, offset, stun: 0 };
    }
    update(dt, controls) {
      if (this.mode !== "race") return;
      this.t += dt;
      this.remaining -= dt;
      this.boost -= dt;
      this.jam -= dt;
      this.invul -= dt;
      this.gateFlash -= dt;
      this.effects = this.effects.filter(f => this.t - f.start < .85);
      this.slicks = this.slicks.filter(f => f.until > this.t);

      const p = this.player;
      const {x: oldX, y: oldY} = p;
      const going = controls.go ? 1 : controls.back ? -1 : 0;
      const drift = controls.drift && Math.abs(p.speed) > 80 && !!controls.turn;
      const gx = Math.floor(p.x / track.stride), gy = Math.floor(p.y / track.stride);
      const surface = gx < 0 || gx >= track.width / track.stride || gy < 0 || gy >= track.height / track.stride
        ? 0 : +track.mask[gy * track.width / track.stride + gx];
      const road = surface >= 4, verge = surface === 3;
      const max = !road ? verge ? 140 : 86 : this.boost > 0 ? 382 : drift ? 227 : 265;
      p.speed += going * dt * (going > 0 ? 295 : 375);
      p.speed *= Math.exp(-dt * (going ? .59 : 1.67));
      p.speed = clamp(p.speed, -85, max);
      p.angle = wrap(p.angle + controls.turn * dt * (drift ? 4.4 : 3.25) *
        clamp(Math.abs(p.speed) / 95, .24, 1) * (p.speed < -3 ? -1 : 1), TAU);
      p.move += angleDelta(p.move, p.angle) * (1 - Math.exp(-dt * (drift ? 4.1 : 13)));
      p.x = clamp(p.x + Math.cos(p.move) * p.speed * dt, 8, track.width - 8);
      p.y = clamp(p.y + Math.sin(p.move) * p.speed * dt, 8, track.height - 8);
      this.near = nearest(p.x, p.y);
      if (this.near.distance > track.road / 2 + 25 && this.near.distance < 104 && !road && Math.abs(p.speed) > 75) {
        p.speed *= .72;
        this.hit(5);
      }
      this.streak = drift && road ? this.streak + dt : 0;
      this.heat = clamp(this.heat + dt * (this.jam > 0 ? -.7 : 1.8 + (drift ? .7 : 0)), 4, 100);

      const gate = gatePositions[this.gate];
      if (p.speed > 20 && Math.cos(p.angle - gate.angle) > .25 && crossesGate(gate, oldX, oldY, p)) {
        this.gateFlash = 1.6;
        this.events.push({ kind: "gate" });
        this.remaining = Math.min(72, this.remaining + 3.5);
        if (this.gate === 0) {
          this.lap++;
          if (this.lap > 2) {
            this.mode = "win";
            return;
          }
        }
        this.gate = (this.gate + 1) % gates.length;
      }
      for (const pickup of this.pickups) {
        if (pickup.ready <= this.t && distance(p, pickup) < 30 && this.inventory[pickup.ability] < 3) {
          this.inventory[pickup.ability]++;
          pickup.ready = this.t + 14;
          this.events.push({ kind: "pickup", id: pickup.ability });
        }
      }

      if (this.t >= 3 && this.enemies.length === 0) this.enemies.push(this.enemy(0, this.near.s - 115, 18));
      if (this.heat >= 37 && this.enemies.length === 1) this.enemies.push(this.enemy(2, this.near.s + 240, -20));
      if (this.heat >= 55 && this.enemies.length === 2) this.enemies.push(this.enemy(1, this.near.s - 188, -14));
      for (const car of this.enemies) {
        const lead = wrap(this.near.s - car.s + circuit / 2, circuit) - circuit / 2;
        const type = types[car.id];
        const matchLane = this.jam <= 0 && Math.abs(lead) < 145;
        const center = onRoute(this.near.s);
        const lane = ((p.x-center.x)*-Math.sin(center.angle) + (p.y-center.y)*Math.cos(center.angle));
        car.stun -= dt;
        let velocity = car.stun > 0 ? 45 : type.speed + this.heat * .42;
        if (lead < -32 && car.id !== 2) velocity *= .76;
        if (lead > 410) velocity += 68;
        if (this.jam > 0 && car.id !== 2) velocity *= .64;
        car.s = wrap(car.s + velocity * dt, circuit);
        const target = matchLane && car.stun <= 0 ? clamp(lane, -34, 34) : car.id === 0 ? 18 : -20;
        car.offset += (target - car.offset) * dt * 3;
        Object.assign(car, onRoute(car.s, car.offset));
        for (const slick of this.slicks) {
          if (car.stun <= 0 && distance(car, slick) < 36) {
            car.stun = 4;
            slick.until = this.t;
          }
        }
        if (car.stun <= 0 && distance(p, car) < 29 && (this.jam <= 0 || car.id === 2)) {
          if (this.invul <= 0) p.speed *= .8;
          this.hit(type.hit);
        }
      }
      if (this.hull <= 0 || this.remaining <= 0) {
        this.remaining = Math.max(0, this.remaining);
        this.bust = this.hull <= 0 ? "INTERCEPTED" : "TIME EXPIRED";
        this.mode = "lose";
      }
    }
  }
  globalThis.Vice = { Race, track, nearest, onRoute, circuit, gatePositions, gateHalfWidth, abilities };
})();
