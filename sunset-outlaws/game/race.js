(() => {
  "use strict";
  const TAU = Math.PI * 2, WIDTH = 10, LAPS = 3, COUNTDOWN = 3;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const mod = (x, n) => ((x % n) + n) % n;
  const mix = (a, b, t) => a + (b - a) * t;
  const anchors = [[0,0],[4,71],[-8,125],[14,177],[-10,226],[-62,251],[-114,240],
    [-155,217],[-180,165],[-154,115],[-174,67],[-142,27],[-94,3],[-40,-9]];
  const points = [];
  for (let i = 0; i < anchors.length; i++) {
    const at = k => anchors[mod(i+k, anchors.length)];
    for (let j = 0; j < 28; j++) {
      const t = j / 28;
      const [x,z] = [0,1].map(k => {
        const [a,b,c,d] = [-1,0,1,2].map(n => at(n)[k]);
        return .5 * (2*b+(-a+c)*t+(2*a-5*b+4*c-d)*t*t+(-a+3*b-3*c+d)*t*t*t);
      });
      points.push({ x, z, s: 0 });
    }
  }
  points.push({...points[0]});
  points.forEach((p,i) => { if (i) p.s = points[i-1].s + Math.hypot(p.x-points[i-1].x,p.z-points[i-1].z); });
  const LENGTH = points.at(-1).s;
  function sample(distance, lateral = 0) {
    const s = mod(distance, LENGTH);
    let lo = 0, hi = points.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (points[mid].s <= s) lo = mid;
      else hi = mid;
    }
    const a = points[lo], b = points[hi], t = (s-a.s)/(b.s-a.s);
    const heading = Math.atan2(b.x-a.x,b.z-a.z);
    const fraction = s / LENGTH;
    const arch = (center, radius, height) => {
      const d = Math.abs(fraction-center)/radius;
      return d < 1 ? height * (.5 + .5*Math.cos(Math.PI*d)) : 0;
    };
    return { x: mix(a.x,b.x,t)-Math.cos(heading)*lateral, z: mix(a.z,b.z,t)+Math.sin(heading)*lateral,
      y: arch(.4,.11,8)+arch(.65,.06,2), heading };
  }
  const CREW = [
    {name:"Mako", color:"#ff6a38"}, {name:"Blue Hour",color:"#27c8ee"}, {name:"Limewire",color:"#bce64e"},
    {name:"Pink Slip",color:"#ff5f98"}, {name:"Sidewinder",color:"#a98afd"}, {name:"Sunburn",color:"#ffcc4e"},
    {name:"Ghost",color:"#dae8f9"}, {name:"High Tide",color:"#45deb0"}
  ];
  const ITEMS = [
    {id:"green",label:"GREEN SHELL",art:0}, {id:"red",label:"RED SHELL",art:1},
    {id:"nitro",label:"JET SODA",art:2}, {id:"slick",label:"OIL SLICK",art:3}, {id:"star",label:"SUN STAR",art:4}
  ];
  const THRESHOLDS = [.45, 1.12, 1.85];
  const PADS = [{s:.10*LENGTH,lane:-4},{s:.45*LENGTH,lane:3.7},{s:.77*LENGTH,lane:-3.8}];
  const RAMPS = [{s:.187*LENGTH,lane:4},{s:.59*LENGTH,lane:-4}];
  const BOXES = [.034,.217,.451,.673,.866].flatMap(f => [-6,-2,2,6].map(lane => ({s:f*LENGTH,lane})));
  const COINS = [.075,.14,.277,.355,.527,.69,.789,.915].flatMap((f,i) => [0,3.1,6.2].map(d => ({s:f*LENGTH+d,lane:i%2 ? -3.9 : 3.9})));
  function tier(charge) { return THRESHOLDS.reduce((n,t) => n+(charge>=t),0); }
  function random(s) {
    s.seed = (Math.imul(s.seed,1664525)+1013904223)>>>0;
    return s.seed/4294967296;
  }
  function create(pick = 0, seed = 8347) {
    const order = Array.from({length:8},(_,i) => (i+pick)%8);
    const cars = order.map((skin,id) => ({
      id, skin, s: -2-(Math.floor((id+4)%8/2))*4.8, lane: ((id+4)%2 ? -1 : 1)*2.45,
      speed:0, slide:0, steer:0, drift:0, charge:0, air:0, airMax:0, trick:false,
      boost:0, boostLevel:1, shield:0, spin:0, invuln:0, held:false, useHeld:false, item:null, roll:0, money:0,
      pad:-1, ramp:-1, finish:null, lapTimes:[], lap:1, place:1
    }));
    const state = { cars, player:cars[0], time:0, clock:0, phase:"countdown", seed,
      pickups:BOXES.map(() => 0), coins:COINS.map(() => 0), shots:[], events:[], finishers:[] };
    rank(state);
    return state;
  }
  function emit(s, type, car, value=0) { s.events.push({type,id:car.id,value}); }
  function rank(s) {
    const done = s.finishers;
    s.cars.slice().sort((a,b) => a.finish !== null && b.finish !== null ? a.finish-b.finish || done.indexOf(a.id)-done.indexOf(b.id) :
      a.finish !== null ? -1 : b.finish !== null ? 1 : b.s-a.s || a.id-b.id).forEach((c,i) => { c.place=i+1; });
  }
  function turbo(c, seconds, level) {
    if (seconds >= c.boost) { c.boost=seconds; c.boostLevel=level; }
  }
  function launch(s,c) {
    const item = c.item;
    if (item === null || c.roll > 0 || c.finish !== null) return;
    c.item=null;
    emit(s,"use",c,item);
    if (item===2) { turbo(c,1.65,1); return; }
    if (item===4) { c.shield=5.5; turbo(c,1.25,2); return; }
    s.shots.push({owner:c.id,item,s:c.s+(item===3 ? -4 : 3.5),lane:c.lane,
      life:item===3 ? 18 : 4.7,speed:item===3 ? 0 : Math.max(c.speed+15,53)});
  }
  function hit(s,c) {
    if (c.shield>0 || c.invuln>0 || c.finish!==null) return false;
    c.money=Math.max(0,c.money-2); c.speed*=.4; c.spin=.77; c.boost=0; c.invuln=1.55;
    emit(s,"hit",c);
    return true;
  }
  function shots(s,dt) {
    for (const q of s.shots) {
      q.life-=dt;
      if (q.item === 1) {
        let closest=110,target;
        for (const c of s.cars) {
          const d=mod(c.s-q.s,LENGTH);
          if (c.id!==q.owner && c.finish===null && d<closest) { closest=d; target=c; }
        }
        if (target) q.lane+=clamp(target.lane-q.lane,-13*dt,13*dt);
      }
      const stride=q.speed*dt;
      for (const c of s.cars) {
        if (c.id === q.owner && q.life > (q.item===3 ? 16.5 : 3.9)) continue;
        const ds=mod(c.s-q.s+LENGTH/2,LENGTH)-LENGTH/2;
        if (ds > -1.55 && ds < stride + 1.55 && Math.abs(c.lane-q.lane)<1.35 && c.air<.17 && hit(s,c)) {
          q.life=0; break;
        }
      }
      q.s+=stride;
    }
    s.shots=s.shots.filter(q=>q.life>0);
  }
  function cross(prev, next, target, margin) {
    const d=mod(target-prev+LENGTH/2,LENGTH)-LENGTH/2;
    return d>=-margin && d<=next-prev+margin;
  }
  function drive(s,c,input,dt) {
    for (const name of ["boost","shield","spin","invuln","roll","air"]) c[name]=Math.max(0,c[name]-dt);
    if (c.air===0 && c.trick) { turbo(c,.9,2); c.trick=false; emit(s,"turbo",c,2); }
    const prev=c.s, drive=c.finish===null;
    const go=drive && !!input.go, brake=drive && !!input.brake, steer=drive ? clamp(input.steer||0,-1,1):0;
    const drift=drive && !!input.drift;
    if (drift && !c.held && c.speed>11 && c.spin===0) {
      if (c.air>.12 && c.airMax>.35) { c.trick=true; emit(s,"trick",c); }
      else if (c.air===0) { c.air=c.airMax=.31; c.drift=0; emit(s,"hop",c); }
    }
    if (drift && c.speed>13 && Math.abs(steer)>.14 && !c.drift && !c.spin) c.drift=Math.sign(steer);
    if (!drift || c.spin || c.speed<10) {
      const level=tier(c.charge);
      if (!drift && c.drift && level && c.spin===0) {
        turbo(c,[0,.62,1.13,1.72][level],level); emit(s,"turbo",c,level);
      }
      c.drift=0; c.charge=0;
    } else if (c.drift && Math.abs(c.lane)<WIDTH) {
      const old=tier(c.charge);
      c.charge+=dt*(.85+Math.abs(steer)*.29);
      if (old!==tier(c.charge)) emit(s,"spark",c,tier(c.charge));
    }
    c.held=drift;
    if (drive && input.use && !c.useHeld) launch(s,c);
    c.useHeld=!!input.use;
    const gravel=Math.abs(c.lane)>WIDTH-.35 && !c.shield;
    const cap = c.boost ? 47 : gravel ? 19 : c.spin ? 14 : (input.pace || 34) + c.money*.18;
    const wish = brake ? 0 : go||c.boost ? cap : Math.min(c.finish!==null ? 19 : 8,c.speed);
    const acceleration = c.boost ? 43 : brake ? 33 : gravel ? 30 : go ? 19 : 12;
    c.speed+=clamp(wish-c.speed,-acceleration*dt,acceleration*dt);
    const turn=sample(c.s+7).heading-sample(c.s).heading;
    const lateral = (c.spin ? 0 : c.drift ? steer*5.4+c.drift*2.15 : steer*7.6) * clamp(c.speed/21,0,1)
      - Math.sin(turn)*c.speed*(c.drift?.25:.10);
    c.slide=mix(c.slide,lateral,Math.min(1,dt*(c.drift ? 5 : 9)));
    c.steer=mix(c.steer,steer,Math.min(1,dt*9));
    c.lane=clamp(c.lane+c.slide*dt,-WIDTH-1.25,WIDTH+1.25);
    if (!drive) c.lane=mix(c.lane,2,dt*1.2);
    c.s+=c.speed*dt;
    if (!drive) return;
    const lap=Math.min(LAPS,Math.floor(Math.max(0,c.s)/LENGTH)+1);
    if (lap>c.lap || c.s>=LAPS*LENGTH) {
      const line=LENGTH*(c.s>=LAPS*LENGTH?LAPS:lap-1);
      const crossed=s.clock-dt*(1-clamp((line-prev)/(c.s-prev||1),0,1));
      c.lapTimes.push(crossed-c.lapTimes.reduce((a,b)=>a+b,0));
      if (c.s>=LAPS*LENGTH) { c.finish=crossed; s.finishers.push(c.id); emit(s,"finish",c); return; }
      c.lap=lap; emit(s,"lap",c,lap);
    }
    PADS.forEach((p,i)=>{
      const key=i+(lap-1)*PADS.length;
      if (c.pad!==key && cross(prev,c.s,p.s,2) && Math.abs(c.lane-p.lane)<2.1) {
        c.pad=key; turbo(c,1.08,2); emit(s,"turbo",c,2);
      }
    });
    RAMPS.forEach((p,i)=>{
      const key=i+(lap-1)*RAMPS.length;
      if (c.ramp!==key && cross(prev,c.s,p.s,1.3) && Math.abs(c.lane-p.lane)<1.8) {
        c.ramp=key; c.air=c.airMax=.88; emit(s,"jump",c);
      }
    });
    if (c.item===null) for (let i=0;i<BOXES.length;i++) {
      const p=BOXES[i];
      if (s.pickups[i]===0 && cross(prev,c.s,p.s,1.5) && Math.abs(c.lane-p.lane)<1.8) {
        s.pickups[i]=2.35; c.roll=1.03;
        const table=c.place>=5 ? [0,1,1,2,2,4,4,3] : [0,0,1,2,2,3,3,4];
        c.item=table[Math.floor(random(s)*table.length)]; emit(s,"item",c); break;
      }
    }
    for (let i=0;i<COINS.length;i++) {
      const p=COINS[i];
      if (s.coins[i]===0 && cross(prev,c.s,p.s,1.2) && Math.abs(c.lane-p.lane)<1.4) {
        s.coins[i]=3.3; c.money=Math.min(10,c.money+1); emit(s,"coin",c);
      }
    }
  }
  function ai(s,c) {
    const lane = Math.sin(c.s*.031+c.id*1.7)*2.8 + Math.sin(c.id*2.4)*2.7;
    const curve = Math.sin(sample(c.s+13).heading-sample(c.s).heading);
    const delta=Math.min(s.player.s,LAPS*LENGTH)-c.s;
    return {go:true,steer:clamp((lane-c.lane)*.66+curve*.85,-1,1),
      drift:false,pace:29.2+c.id*.43+clamp(delta*.037,-5,5)-Math.abs(curve)*3,
      use:c.roll===0 && c.item!==null && s.clock%4 < .12};
  }
  function step(s,input={},elapsed=1/60) {
    const dt=clamp(elapsed,0,.05);
    s.events.length=0;
    if(s.phase==="complete")return;
    s.time+=dt;
    if (s.phase==="countdown") {
      const now=Math.max(0,Math.ceil(COUNTDOWN-s.time));
      const before=Math.ceil(COUNTDOWN-s.time+dt);
      if (!now) { s.phase="race"; emit(s,"go",s.player); }
      else if (now<before) emit(s,"count",s.player,now);
      return;
    }
    s.clock+=dt;
    for (const list of [s.pickups,s.coins]) for (let i=0;i<list.length;i++) list[i]=Math.max(0,list[i]-dt);
    for (const c of s.cars) drive(s,c,c.id ? ai(s,c) : input,dt);
    for (let i=0;i<s.cars.length;i++) for (let j=i+1;j<s.cars.length;j++) {
      const a=s.cars[i],b=s.cars[j];
      if (a.finish!==null || b.finish!==null || a.air>.12 || b.air>.12) continue;
      if (Math.abs(mod(a.s-b.s+LENGTH/2,LENGTH)-LENGTH/2)<2.2 && Math.abs(a.lane-b.lane)<1.42) {
        if (a.shield>0) hit(s,b);
        if (b.shield>0) hit(s,a);
        const side=a.lane > b.lane ? 1 : -1;
        a.lane=clamp(a.lane+side*dt*2.8,-11.25,11.25);
        b.lane=clamp(b.lane-side*dt*2.8,-11.25,11.25);
      }
    }
    shots(s,dt);
    rank(s);
    if (s.player.finish!==null) s.phase=s.finishers.length===s.cars.length?"complete":"finish";
  }
  const api={TAU,WIDTH,LAPS,COUNTDOWN,LENGTH,CREW,ITEMS,BOXES,COINS,PADS,RAMPS,sample,create,step,tier,mod,clamp};
  if (typeof module==="object" && module.exports) module.exports=api;
  else globalThis.SunsetRace=api;
})();
