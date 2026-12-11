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
  function surfaceAt(x,y) {
    const gx=Math.floor(x/track.stride), gy=Math.floor(y/track.stride);
    if (gx<0 || gx>=track.width/track.stride || gy<0 || gy>=track.height/track.stride) return 0;
    return +track.mask[gy*track.width/track.stride+gx];
  }
  const pickPositions = Array.from({length:6},(_,i)=>{
    const nominal=270+i*circuit/6;
    for (const shift of [0,38,-38,76,-76]) {
      const row=[-45,0,45].map(lane=>onRoute(nominal+shift,lane));
      if (row.every(box=>[-17,0,17].every(dx=>[-17,0,17].every(dy=>surfaceAt(box.x+dx,box.y+dy)>=4)))) return row;
    }
    return [];
  }).flat();
  const boostPads = [.115, .405, .74].map((f, i) => onRoute(circuit * f, i === 1 ? 32 : -24));
  const field = [
    ["Mako", 1, 348, "#fb6957"], ["Sol", 2, 336, "#ffbd54"],
    ["Vesper", 3, 342, "#c78bff"], ["Pepper", 1, 329, "#ff8066"],
    ["Lucky", 2, 338, "#ffe893"], ["Saint", 3, 323, "#a38cff"],
    ["Rook", 2, 331, "#edc366"]
  ];
  const abilities = [
    { name: "Nitro", color: "#69fff0" },
    { name: "EMP", color: "#76baff" },
    { name: "Oil Slick", color: "#d996ff" },
    { name: "Jammer", color: "#ffd18b" },
    { name: "Cash Drop", color: "#ffa76c" }
  ];
  const tiers = [0, .37, .88, 1.47];
  const turboColors = ["#fff4c8", "#57dfff", "#ffad45", "#ff7ce9"];
  const gridArc = i => -28 - Math.floor(i / 2) * 88;
  const gridLane = i => i % 2 ? 41 : -41;
  const gridPosition = i => onRoute(gridArc(i), gridLane(i));

  class Race {
    constructor() {
      this.reset();
      this.mode = "title";
    }
    reset(seed = Date.now()) {
      this.mode = "race";
      this.seed = seed >>> 0 || 1;
      const spawn = gridPosition(7);
      this.player = { ...spawn, speed: 0, move: spawn.angle, skin: 0 };
      this.progress = gridArc(7);
      this.t = 0;
      this.countdown = 3;
      this.rocket = -1;
      this.position = 8;
      this.heat = 14;
      this.lap = 1;
      this.gate = 1;
      this.invul = 0;
      this.boost = 0;
      this.jam = 0;
      this.drift = 0;
      this.driftSide = 0;
      this.tier = 0;
      this.shake = 0;
      this.padCooldown = 0;
      this.item = -1;
      this.roll = 0;
      this.rivals = field.map(([name, skin, pace, color], i) => ({
        ...gridPosition(i), id: i, name, skin, pace, color, speed: 0, stun: 0, finished: 0,
        progress: gridArc(i), lane: gridLane(i), boost: 0
      }));
      this.police = [];
      this.effects = [];
      this.slicks = [];
      this.drops = [];
      this.events = [{kind:"count"}];
      this.boxes = pickPositions.map(p => ({ ...p, ready: 0 }));
      this.near = nearest(this.player.x, this.player.y);
      this.finishTime = 0;
      this.standings = [];
    }
    random() {
      this.seed = (Math.imul(1664525, this.seed) + 1013904223) >>> 0;
      return this.seed / 4294967296;
    }
    turbo(seconds, kind) {
      this.boost = Math.max(this.boost, seconds);
      this.player.speed = Math.max(this.player.speed, 310);
      this.events.push({ kind });
    }
    use() {
      if (this.mode !== "race" || this.item < 0 || this.roll > 0) return;
      const i = this.item;
      this.item = -1;
      const p = this.player;
      this.effects.push({ x: p.x, y: p.y, kind: i, start: this.t });
      this.events.push({ kind: "ability", id: i });
      this.heat = clamp(this.heat + 8, 0, 100);
      if (i === 0) this.turbo(1.65, "itemTurbo");
      if (i === 1) {
        for (const car of [...this.rivals, ...this.police]) if (distance(p, car) < 315) car.stun = 2.1;
      }
      if (i === 2) this.slicks.push({ x: p.x - Math.cos(p.angle) * 38,
        y: p.y - Math.sin(p.angle) * 38, until: this.t + 11 });
      if (i === 3) {
        this.heat = Math.max(0, this.heat - 55);
        this.jam = 7;
      }
      if (i === 4) {
        const target = this.rivals.filter(car => !car.finished).sort((a, b) =>
          (a.progress < this.progress) - (b.progress < this.progress) || distance(a,p) - distance(b,p))[0];
        if (target) this.drops.push({x: p.x, y: p.y, target, end: this.t + 4.5});
      }
    }
    hit(slow, kind = "hit") {
      if (this.invul > 0) return false;
      this.player.speed *= slow;
      this.invul = 1.05;
      this.shake = .36;
      this.events.push({ kind });
      return true;
    }
    recover() {
      if (this.mode !== "race" || this.countdown > 0 || (this.near.distance < 95 && Math.abs(this.player.speed) > 38)) return;
      const rest = onRoute(this.near.s);
      Object.assign(this.player, rest, { speed: 0, move: rest.angle });
      this.boost = this.drift = this.tier = this.driftSide = 0;
      this.events.push({ kind: "recovery" });
    }
    policeCar(s, lane) {
      return { ...onRoute(s, lane), skin: 4, progress: s, lane, stun: 0, speed: 0, police: true };
    }
    finish() {
      this.finishTime = this.t;
      this.standings = [{name:"You",color:"#69fff0",time:this.t,skin:0},
        ...this.rivals.map(car=>{
          const left=Math.max(0,circuit*3-car.progress);
          const delay=Math.min(left/75,Math.max(0,car.stun));
          const time=car.finished || this.t+Math.max(.01,delay+(left-delay*75)/car.pace);
          return {name:car.name,color:car.color,time,skin:car.skin,estimated:!car.finished};
        })].sort((a,b)=>a.time-b.time)
          .map((row,i)=>({...row,position:i+1}));
      this.position=this.standings.find(row=>row.name==="You").position;
      this.mode = "results";
      this.events.push({kind: this.position <= 3 ? "podium" : "finish"});
    }
    updateRivals(dt) {
      const p = this.player;
      for (const car of this.rivals) {
        car.stun -= dt;
        car.boost -= dt;
        const gap = this.progress - car.progress;
        const assist = clamp(gap * .09, -32, 33);
        const aim = car.finished ? 150 : car.stun > 0 ? 75 : car.pace + assist + (car.boost > 0 ? 79 : 0);
        car.speed += clamp(aim - car.speed, -420*dt, (275 + car.id * 7)*dt);
        if (!car.finished) {
          car.progress += car.speed * dt;
          if (car.progress >= circuit * 3) {
            car.progress = circuit * 3;
            car.finished = this.t + car.id * .0001;
          }
        }
        const arc = car.progress + (car.finished ? (this.t-car.finished)*150 : 0);
        const wiggle = Math.sin(arc * .007 + car.id * 2.13) * 17;
        const pass = Math.abs(gap) < 28 ? (car.id % 2 ? 15 : -15) : 0;
        const lane = car.lane + wiggle + pass;
        Object.assign(car, onRoute(arc, lane));
        if (!car.finished && car.stun <= 0 && car.boost <= -3 && this.random() < dt * .075) {
          car.boost = .64;
        }
      }
      if (this.t > 7 && this.police.length === 0) {
        this.police.push(this.policeCar(this.progress + 367, 45));
        this.events.push({kind: "pursuit"});
      }
      if (this.lap === 3 && this.police.length === 1) {
        this.police.push(this.policeCar(this.progress - 148, -45));
      }
      for (const car of this.police) {
        car.stun -= dt;
        const delta = this.progress - car.progress;
        const velocity = this.jam > 0 || car.stun > 0 ? 65 : clamp(329 + delta * .18, 220, 400);
        car.progress += velocity * dt;
        const lane = car.lane + Math.sin(this.t * 1.1 + car.lane) * 20;
        Object.assign(car, onRoute(car.progress, lane), {speed:velocity});
        if (this.jam <= 0 && car.stun <= 0 && distance(p,car) < 38 && this.hit(.55, "policeHit")) {
          this.heat = Math.min(100, this.heat + 23);
        }
      }
      for (const car of [...this.rivals, ...this.police]) {
        if (car.stun <= 0) {
          for (const slick of this.slicks) {
            if (slick.until > this.t && distance(car,slick) < 33) {
              car.stun = 2.4;
              slick.until = this.t;
            }
          }
        }
        if (!car.police && distance(p,car) < 31 && this.hit(.88)) {
          car.stun = Math.max(car.stun, .28);
        }
      }
      for (const drop of this.drops) {
        const dist = distance(drop, drop.target);
        if (dist < 25) {
          drop.target.stun = 2.5;
          this.effects.push({x: drop.target.x, y: drop.target.y, kind: 4, start:this.t});
          drop.end = this.t;
        } else {
          const step = Math.min(dist, dt * 690) / dist;
          drop.x += (drop.target.x - drop.x) * step;
          drop.y += (drop.target.y - drop.y) * step;
        }
      }
    }
    update(dt, controls) {
      if (this.mode !== "race") return;
      if (this.countdown > 0) {
        if (controls.go && this.rocket < 0) this.rocket = this.countdown;
        if (!controls.go) this.rocket = -1;
        const before = Math.ceil(this.countdown);
        this.countdown = Math.max(0, this.countdown - dt);
        if (Math.ceil(this.countdown) < before) this.events.push({kind: this.countdown > 0 ? "count" : "go"});
        if (this.countdown === 0 && this.rocket > .05 && this.rocket < 1.06) this.turbo(.77, "rocket");
        return;
      }
      this.t += dt;
      this.boost -= dt;
      this.jam -= dt;
      this.invul -= dt;
      this.shake = Math.max(0, this.shake - dt);
      this.padCooldown -= dt;
      this.effects = this.effects.filter(f => this.t - f.start < 1);
      this.slicks = this.slicks.filter(f => f.until > this.t);
      this.drops = this.drops.filter(f => f.end > this.t);
      if (this.roll > 0) {
        this.roll -= dt;
        if (this.roll <= 0) {
          const odds = this.position > 3 ? [0, 0, 1, 1, 2, 3, 4, 4] : [0, 1, 2, 2, 3, 4];
          this.item = odds[Math.floor(this.random() * odds.length)];
          this.events.push({kind: "item", id: this.item});
        }
      }

      const p = this.player;
      const {x: oldX, y: oldY} = p;
      const going = controls.back ? -1 : controls.go ? 1 : 0;
      const surface = surfaceAt(p.x,p.y);
      const road = surface >= 4, verge = surface === 3;
      if (controls.drift && road && p.speed > 100 && going > 0 && (this.driftSide || Math.abs(controls.turn) > .18)) {
        if (!this.driftSide) this.driftSide = Math.sign(controls.turn);
        this.drift += dt * (.8 + Math.abs(controls.turn) * .44);
        const tier = tiers.findLastIndex(value => this.drift >= value);
        if (tier > this.tier) this.events.push({kind:"charge", id:tier});
        this.tier = tier;
      } else if (this.driftSide) {
        if (this.tier && road && going > 0 && !controls.drift) this.turbo([0,.55,.89,1.32][this.tier], "turbo");
        this.drift = this.tier = this.driftSide = 0;
      }
      const drifting = this.driftSide !== 0;
      const max = !road ? verge ? 226 : 138 : this.boost > 0 ? 513 : drifting ? 361 : 392;
      p.speed += going * dt * (going > 0 ? this.boost > 0 ? 696 : 488 : 490);
      p.speed *= Math.exp(-dt * (going ? .62 : 1.35));
      p.speed = clamp(p.speed, -99, max);
      const turn = drifting ? controls.turn * .69 + this.driftSide * .31 : controls.turn;
      p.angle = wrap(p.angle + turn * dt * (drifting ? 4.15 : 3.18) *
        clamp(Math.abs(p.speed) / 125, .24, 1) * (p.speed < -3 ? -1 : 1), TAU);
      p.move += angleDelta(p.move, p.angle) * (1 - Math.exp(-dt * (drifting ? 4 : 14)));
      p.x = clamp(p.x + Math.cos(p.move) * p.speed * dt, 8, track.width - 8);
      p.y = clamp(p.y + Math.sin(p.move) * p.speed * dt, 8, track.height - 8);
      this.near = nearest(p.x, p.y);
      if (!road && !verge && this.near.distance > track.road / 2 + 28 && this.near.distance < 133) {
        if (Math.abs(p.speed) > 93) this.hit(.62, surface === 0 ? "splash" : "hit");
      }
      this.heat = clamp(this.heat + dt * (this.jam > 0 ? -3 : 1.25 + Number(drifting)), 0, 100);

      const gate = gatePositions[this.gate];
      if (p.speed > 0 && Math.cos(p.angle - gate.angle) > .25 && crossesGate(gate, oldX, oldY, p)) {
        if (this.gate === 0) {
          this.lap++;
          if (this.lap > 3) {
            this.progress = 3 * circuit;
            this.finish();
            return;
          }
          this.events.push({kind: this.lap === 3 ? "finalLap" : "lap"});
        }
        this.gate = (this.gate + 1) % gates.length;
      }
      const minProgress = this.gate === 1 ? (this.lap - 1) * circuit
        : (this.lap - 1) * circuit + gatePositions[this.gate ? this.gate - 1 : gatePositions.length - 1].s;
      const maxProgress = this.gate ? (this.lap - 1) * circuit + gatePositions[this.gate].s : this.lap * circuit;
      const middle = (minProgress + maxProgress) / 2;
      const virtualProgress = middle + wrap(this.near.s - middle + circuit / 2, circuit) - circuit / 2;
      this.progress = clamp(virtualProgress, minProgress - (this.lap === 1 && this.gate === 1 ? 320 : 26), maxProgress);
      if (controls.item) this.use();
      if (this.item < 0 && this.roll <= 0) {
        for (const box of this.boxes) {
          if (box.ready <= this.t && distance(p, box) < 29) {
            box.ready = this.t + 5;
            this.roll = .88;
            this.events.push({kind:"roulette"});
            break;
          }
        }
      }
      if (this.padCooldown <= 0) {
        for (const pad of boostPads) {
          const dx = p.x - pad.x, dy = p.y - pad.y;
          if (Math.abs(dx*Math.cos(pad.angle)+dy*Math.sin(pad.angle)) < 27 &&
              Math.abs(dy*Math.cos(pad.angle)-dx*Math.sin(pad.angle)) < 26) {
            this.turbo(.82, "pad");
            this.padCooldown = 1;
            break;
          }
        }
      }
      this.updateRivals(dt);
      this.position = 1 + this.rivals.filter(car => car.progress > this.progress).length;
    }
  }
  globalThis.Vice = { Race, track, nearest, onRoute, circuit, gatePositions, gateHalfWidth, abilities, surfaceAt,
    boostPads, turboColors };
})();
