(function () {
  "use strict";
  const ITEMS = {
    sprint: { name: "OCEAN DRIVE", desc: "Street sprint · Beat the clock", color: "#ffd393" },
    convoy: { name: "HEATWAVE", desc: "Rival convoy · Take out both cars", color: "#ff7890" },
    enforcer: { name: "THE LOCKDOWN", desc: "Turf defense · Hold the ring", color: "#b79cfb" },
    garage: { name: "NIGHTSHIFT", desc: "Neon garage · Spend your cash", color: "#8cede1" }
  };
  const ABILITIES = [
    { name: "Drift", key: "Drift", id: "drift", cost: 0, cd: .47, color: "#ffd393" },
    { name: "Nitro", key: "Shift", id: "boost", cost: 18, cd: 2.1, color: "#80f7d5" },
    { name: "Ram", key: "Q", id: "ram", cost: 16, cd: 1.25, color: "#ff846e" },
    { name: "Pulse", key: "E", id: "pulse", cost: 26, cd: 3.4, color: "#c3a7ff" }
  ];
  const ROUTE = [[480,456], [640,456], [839,456], [839,350], [839,284]];
  const W = 960, H = 576, TAU = Math.PI * 2;
  const clamp = (x, lo, hi) => Math.min(Math.max(x, lo), hi);
  const angleDiff = (to, from) => Math.atan2(Math.sin(to-from), Math.cos(to-from));
  const dist = (p, q) => Math.hypot(p.x-q.x, p.y-q.y);
  const near = (p,q,r) => dist(p,q) <= r;

  function district(data) {
    const { cell, surfaces, legend } = data, zones = {};
    for (let y=0; y<surfaces.length; y++) for (let x=0; x<surfaces[y].length; x++) {
      const tile = surfaces[y][x];
      if (tile === "spawn" || tile in ITEMS) zones[tile] = {x: (x+.5)*cell, y: (y+.5)*cell};
    }
    const pass = (x,y) => Boolean(legend[surfaces[Math.floor(y/cell)]?.[Math.floor(x/cell)]]);
    return { zones, pass };
  }

  function create(map, seed = 0x3889a12) {
    const {x,y} = map.zones.spawn;
    return {
      map, seed, p: {x,y,vx:0,vy:0,a:0}, time:0, hp:100, energy:100, credits:120,
      upgrades:[0,0], paint:0, done:{}, run:"live", cooldown:[0,0,0,0],
      effects:[], events:[], enemies:[], marks:[], notice:null, score:0, inv:0,
      burst:0, lunge:0, drift:false, active:null, garage:false
    };
  }

  function random(s) {
    s.seed = (Math.imul(s.seed,1664525)+1013904223) >>> 0;
    return s.seed / 4294967296;
  }

  function announce(s, text) { s.notice = {text,end:s.time+3}; }
  function effect(s,id,x,y) {
    s.effects.push({id,x,y,age:0,r:random(s)*TAU});
    s.events.push(id);
  }
  function enemy(s, kind, x, y, hp, offset) {
    s.enemies.push({kind,x,y,vx:0,vy:0,hp,maxHp:hp,a:Math.PI,offset,frozen:0,next:0,flash:0});
  }
  function complete(s, kind) {
    s.done[kind] = true;
    s.credits += kind === "sprint" ? 80 : 110;
    s.score += kind === "sprint" ? 330 : kind === "convoy" ? 370 : 400;
    s.energy = 100;
    s.hp = Math.min(100+s.upgrades[1]*25,s.hp+22);
    s.active = null;
    s.enemies = [];
    announce(s, ITEMS[kind].name + " CLAIMED");
    if (Object.keys(s.done).length === 3) {
      s.run = "won";
      s.score += Math.round(s.hp * 2 + Math.max(0, 270-s.time));
    }
  }
  function nearby(s) {
    if (s.active) return null;
    return Object.keys(ITEMS).find(id => !s.done[id] && near(s.p,s.map.zones[id],36));
  }

  function interact(s) {
    if (s.garage) { s.garage = false; return; }
    const kind = nearby(s);
    if (!kind) return;
    if (kind === "garage") { s.garage = true; s.p.vx = s.p.vy = 0; return; }
    const zone = s.map.zones[kind];
    s.active = { kind, time:kind==="sprint"?19:kind==="convoy"?48:55, gate:0, hold:0 };
    if (kind === "convoy") {
      enemy(s,"interceptor",zone.x+54,zone.y-17,65,.3);
      enemy(s,"bruiser",zone.x+51,zone.y+17,95,2);
    } else if (kind === "enforcer") {
      enemy(s,"enforcer",zone.x-62,zone.y,115,0);
      enemy(s,"interceptor",zone.x+88,zone.y-15,65,2.3);
    }
    announce(s, {sprint:"HIT THE CHECKPOINTS",convoy:"BREAK THE CONVOY",enforcer:"HOLD THE RING · 10 SECONDS"}[kind]);
  }

  function buy(s, id) {
    if (!s.garage) return false;
    if (id === 2) { s.paint = (s.paint+1)%3; return true; }
    const level = s.upgrades[id], price = 70 + level*50;
    if (level >= 2 || s.credits < price) return false;
    s.upgrades[id]++;
    s.credits -= price;
    if (id === 1) s.hp += 25;
    return true;
  }

  function push(s,obj,dt,r=7) {
    const { pass } = s.map;
    const fits = (x,y) => pass(x-r,y-r)&&pass(x+r,y-r)&&pass(x-r,y+r)&&pass(x+r,y+r);
    let impact = 0;
    if (fits(obj.x+obj.vx*dt,obj.y)) obj.x += obj.vx*dt;
    else { impact = Math.abs(obj.vx); obj.vx *= -.28; }
    if (fits(obj.x,obj.y+obj.vy*dt)) obj.y += obj.vy*dt;
    else { impact = Math.max(impact,Math.abs(obj.vy)); obj.vy *= -.28; }
    return impact;
  }
  function hit(s, amount) {
    if (s.inv > 0) return;
    s.hp = Math.max(0,s.hp-amount);
    s.inv = .57;
    effect(s,"ram",s.p.x,s.p.y);
    if (s.hp === 0) s.run = "lost";
  }
  function hurt(s,e,amount) {
    if (e.hp <= 0) return;
    e.hp -= amount;
    e.flash = .18;
    if (e.hp <= 0) {
      s.score += 75;
      s.credits += 25;
      s.energy = Math.min(100,s.energy+25);
      effect(s,"ram",e.x,e.y);
    }
  }

  function activeStep(s,dt) {
    const a = s.active;
    if (!a) return;
    a.time -= dt;
    if (a.time <= 0) {
      if (a.kind === "enforcer") s.run = "lost";
      else {
        s.active = null;
        s.enemies = [];
        announce(s, "CONTRACT FAILED · TRY AGAIN");
      }
      return;
    }
    if (a.kind === "sprint") {
      const [x,y] = ROUTE[a.gate];
      if (near(s.p,{x,y},32)) {
        a.gate++;
        effect(s,"boost",x,y);
        if (a.gate===ROUTE.length) complete(s,"sprint");
      }
    } else if (a.kind === "convoy") {
      if (s.enemies.length===0) complete(s,"convoy");
    } else if (near(s.p,s.map.zones.enforcer,65)) {
      a.hold += dt;
      if (a.hold>=10) complete(s,"enforcer");
    }
  }

  function step(s,input,dt) {
    dt = clamp(dt,0,1/30);
    if (s.run !== "live") return;
    if (input.action) interact(s);
    if (s.garage) return;
    s.time += dt;
    const p = s.p;
    const speed = Math.hypot(p.vx,p.vy);
    const drive = Math.hypot(input.x,input.y);
    s.inv = Math.max(0,s.inv-dt);
    s.burst = Math.max(0,s.burst-dt);
    s.lunge = Math.max(0,s.lunge-dt);
    s.drift = !!input.drift && speed>35;
    s.energy = Math.min(100,s.energy+dt*(s.drift?30:12));
    s.effects = s.effects.filter(v => (v.age+=dt)<.64);
    s.marks = s.marks.filter(v => (v.age+=dt)<2.6);
    for (let i=0;i<ABILITIES.length;i++) {
      const a = ABILITIES[i];
      s.cooldown[i] = Math.max(0,s.cooldown[i]-dt);
      if (!(i===0?s.drift:input[a.id]) || s.cooldown[i]>0 || s.energy<a.cost) continue;
      s.energy -= a.cost;
      s.cooldown[i] = a.cd;
      effect(s,a.id,p.x,p.y);
      if (i===1) s.burst = .65 + .32*s.upgrades[0];
      if (i===2) s.lunge = .31;
      if (i===3) for (const e of s.enemies) {
        if (near(e,p,110)) { hurt(s,e,49); e.frozen = 1.8; }
      }
    }
    const heading = drive>.15 ? Math.atan2(input.y,input.x) : p.a;
    if (drive > .15) {
      const delta = angleDiff(heading,p.a);
      const turn = dt*(s.drift?13:9);
      p.a += clamp(delta,-turn,turn);
    }
    const cap = s.lunge>0?238:s.burst>0?236+36*s.upgrades[0]:155;
    const target = (drive>.15 || s.burst>0 || s.lunge>0) ? cap : 0;
    const amount = Math.min(1,dt*(s.drift?3.7:target?7:8));
    const motion = s.drift ? p.a : heading;
    p.vx += (Math.cos(motion)*target-p.vx)*amount;
    p.vy += (Math.sin(motion)*target-p.vy)*amount;
    if (s.drift && s.marks.length<112 && (s.marks.length===0 ||
        !near(p,s.marks[s.marks.length-1],5))) s.marks.push({ x:p.x,y:p.y,a:p.a,age:0 });
    const impact = push(s,p,dt);
    if (impact > 80) hit(s, clamp((impact-55)*.16,4,33));
    for (const e of s.enemies) {
      if (e.hp<=0) continue;
      e.frozen = Math.max(0,e.frozen-dt); e.flash = Math.max(0,e.flash-dt);
      const d = dist(e,p), desired = Math.atan2(p.y-e.y,p.x-e.x);
      e.a += clamp(angleDiff(desired + (d>38?.3*Math.sin(s.time*2+e.offset):0),e.a),-dt*5,dt*5);
      const v = e.frozen>0 ? 0 : e.kind==="interceptor"?98:e.kind==="enforcer"?91:73;
      e.vx = Math.cos(e.a)*v; e.vy = Math.sin(e.a)*v;
      push(s,e,dt,6);
      if (d < 23 && e.next < s.time) {
        e.next = s.time+.67;
        if (s.lunge>0) hurt(s,e,90);
        else {
          if (speed>125) hurt(s,e,25);
          if (e.hp>0 && e.frozen===0) hit(s,e.kind==="enforcer"?18:e.kind==="bruiser"?15:11);
        }
      } else if (d < 30 && s.lunge>0 && e.flash===0) {
        hurt(s,e,90);
      }
    }
    s.enemies = s.enemies.filter(e => e.hp>0);
    if (s.run === "live") activeStep(s,dt);
  }

  const api = { ITEMS, ABILITIES, ROUTE, W, H, district, create, step, nearby, buy };
  if (typeof module === "object" && module.exports) module.exports = api;
  else globalThis.Sunset = api;
})();
