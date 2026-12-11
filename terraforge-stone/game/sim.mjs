export const DAY = 70;
export const NIGHT = 48;
export const recipes = [
  {id:'mine', title:'Pickaxe', desc:'Mine / strike', icon:'pick', cost:{}},
  {id:'torch', title:'Torch', desc:'2 Timber', icon:'flame', cost:{timber:2}},
  {id:'wall', title:'Stone wall', desc:'3 Granite', icon:'wall', cost:{granite:3}},
  {id:'turret', title:'Bolt turret', desc:'2 Timber · 2 Granite · 2 Iron', icon:'turret', cost:{timber:2, granite:2, iron:2}},
];
const types = [
  {id:'skitter', hp:2, speed:2.45, harm:5, attack:.65, score:70},
  {id:'stalker', hp:4, speed:1.8, harm:8, attack:.95, score:110},
  {id:'golem', hp:9, speed:1.15, harm:16, attack:1.4, score:220},
];
export const distance = (a,b) => Math.hypot(a.x-b.x,a.y-b.y);
const key = (x,y) => x+','+y;
const dirs = [[1,0],[0,1],[-1,0],[0,-1]];
const supplies = {forest:['timber',3,2],granite:['granite',3,2],iron:['iron',2,3]};

export function create(blueprint, notify = () => {}, time = {day:DAY, night:NIGHT}) {
  const world = blueprint.map((row,y)=>row.map(([kind,z],x)=>{
    const resource = supplies[kind];
    return {x,y,kind,z,hits:resource?.[2] ?? 0};
  }));
  const camp = world.flat().find(t=>t.kind==='camp');
  const nests = world.flat().filter(t=>t.kind==='nest');
  return {world,camp,nests,fire:100,player:{x:camp.x-.9,y:camp.y+.1,hp:100,fx:1,fy:0,walk:0,swing:0},
    bag:{timber:2,granite:2,iron:1}, stock:{torch:0,wall:0,turret:0}, builds:new Map(),
    enemies:[], fallen:[], sparks:[], bolts:[], notify, time, elapsed:0, stage:'day', score:0, kills:0, mined:0,
    spawnAt:2, wave:0, ready:false, cooldown:0, cart:0, impact:0, freeze:0, warning:null};
}
export const tileAt = (s,x,y) => s.world[Math.floor(y+.5)]?.[Math.floor(x+.5)];
export const buildAt = (s,x,y) => s.builds.get(key(x,y));
const open = (s,x,y) => {
  const tile=tileAt(s,x,y);
  return tile && !tile.z && tile.kind!=='water' && !tile.hits && !['wall','turret'].includes(buildAt(s,tile.x,tile.y)?.id);
};
const move = (s,a,dx,dy) => {
  const fits = (x,y) => [[.22,0],[-.22,0],[0,.22],[0,-.22]].every(([u,v])=>open(s,x+u,y+v));
  if (fits(a.x+dx,a.y)) a.x+=dx;
  if (fits(a.x,a.y+dy)) a.y+=dy;
};
const say = (s,text) => s.notify('message',text);
export function canCraft(s,slot) {
  return slot>0 && Object.entries(recipes[slot].cost).every(([name,n])=>s.bag[name]>=n);
}
export function craft(s,slot) {
  if (!['day','night'].includes(s.stage) || !slot) return;
  const r=recipes[slot];
  if (!canCraft(s,slot)) return say(s,'Need '+r.desc.toLowerCase()+'.');
  for(const [name,n] of Object.entries(r.cost)) s.bag[name]-=n;
  s.stock[r.id]++;
  s.notify('sound',r.id);
  say(s,r.title+' crafted. Use it on clear ground.');
}
function fx(s,id,p) {
  s.sparks.push({id,x:p.x,y:p.y,t:0}); s.notify('sound',id);
  if(id==='mine'){s.impact=.2;s.freeze=.035;}
}
function hurt(s,e,n) {
  e.hp-=n;
  e.flash=.22;
  if(e.hp<=0) {
    s.score+=e.type.score; s.kills++;
    s.fallen.push({x:e.x,y:e.y,type:e.type,facing:e.facing,death:0});
  }
}
export function target(s,slot,point) {
  const p=s.player;
  if (slot!==0 && point!==undefined) return point ? tileAt(s,point.x,point.y) : undefined;
  if (point && distance(p,point)<2.25) return tileAt(s,point.x,point.y);
  if (slot===0) {
    const inReach = s.world.flat().filter(t=>t.hits && distance(p,t)<1.95);
    inReach.sort((a,b)=>distance(p,a)-distance(p,b));
    if(inReach.length) return inReach[0];
  }
  return tileAt(s,p.x+p.fx*1.05,p.y+p.fy*1.05);
}
export function use(s,slot,point) {
  if (s.cooldown>0 || !['day','night'].includes(s.stage)) return;
  const p=s.player, t=target(s,slot,point), r=recipes[slot];
  if (slot===0) {
    s.cooldown=.27; p.swing=.27;
    const enemy=s.enemies.find(e=>e.hp>0 && distance(e,p)<1.55);
    if (enemy) {
      const dx=enemy.x-p.x, dy=enemy.y-p.y, d=Math.hypot(dx,dy)||1;
      p.fx=dx/d; p.fy=dy/d;
      hurt(s,enemy,2); fx(s,'mine',enemy);
      move(s,enemy,dx/d*.32,dy/d*.32); enemy.step=null;
      return;
    }
    if (!t?.hits || distance(t,p)>2.25) return say(s,'Move closer to a tree or ore deposit.');
    const dx=t.x-p.x, dy=t.y-p.y, d=Math.hypot(dx,dy)||1;
    p.fx=dx/d; p.fy=dy/d; fx(s,'mine',t);
    if (--t.hits===0) {
      const [resource,n]=supplies[t.kind];
      s.bag[resource]+=n; s.mined++; s.score+=35;
      say(s,'+'+n+' '+resource+' gathered');
    }
    return;
  }
  if (point!==undefined && (!t || distance(t,p)>2.25)) return say(s,'Too far away to place here.');
  if (!s.stock[r.id]) return say(s,'Craft a '+r.title.toLowerCase()+' first.');
  if (!t || distance(t,p)>2.25 || distance(t,p)<.78 || !open(s,t.x,t.y) ||
      ['camp','nest'].includes(t.kind) || buildAt(s,t.x,t.y) || s.enemies.some(e=>distance(e,t)<.7)) {
    return say(s,'Choose a clear tile just ahead of you.');
  }
  s.stock[r.id]--; s.cooldown=.24;
  s.builds.set(key(t.x,t.y),{...t,id:r.id,hp:r.id==='wall'?75:r.id==='turret'?48:24,shot:0});
  s.score+=15; fx(s,r.id,t); s.notify('placed',{item:r,tile:t});
}

function routes(s,t) {
  const queue=t?[t]:[], cost=new Map(t?[[key(t.x,t.y),0]]:[]);
  for (let cursor=0;cursor<queue.length;cursor++) {
    const a=queue[cursor], base=cost.get(key(a.x,a.y));
    for(const [dx,dy] of dirs) {
      const b=tileAt(s,a.x+dx,a.y+dy);
      if (!b || b.z || b.kind==='water') continue;
      const built=buildAt(s,b.x,b.y);
      const price=base+(built?.id==='wall'?14:built?.id==='turret'?6:b.hits?8:1);
      const k=key(b.x,b.y);
      if (price<(cost.get(k)??Infinity)) {cost.set(k,price); queue.push(b);}
    }
  }
  return cost;
}
function siege(s,dt) {
  const p=s.player;
  s.warning=s.wave<17&&s.spawnAt-s.elapsed<1.25?s.nests[s.wave%s.nests.length]:null;
  if (s.elapsed>=s.spawnAt && s.wave<17) {
    const n=s.wave++, nest=s.nests[n%s.nests.length];
    const type=types[n%5===2?2:n%3===0?1:0];
    s.enemies.push({x:nest.x,y:nest.y,type,hp:type.hp,attack:0,strike:0,walk:0,flash:0});
    s.spawnAt+=n%4===3?4.4:Math.max(1.35,2.9-n*.12);
  }
  const torches=[...s.builds.values()].filter(b=>b.id==='torch');
  s.cart-=dt;
  if (s.cart<=0) {
    s.cart=.22;
    s.campRoute=routes(s,s.camp);
    s.playerRoute=routes(s,tileAt(s,p.x,p.y));
  }
  for(const b of s.builds.values()) {
    if (b.id!=='turret') continue;
    b.shot-=dt;
    if(b.shot>0) continue;
    const e=s.enemies.filter(e=>e.hp>0 && distance(e,b)<5.6).sort((a,c)=>distance(a,b)-distance(c,b))[0];
    if (!e) continue;
    b.shot=1.15; hurt(s,e,2);
    s.bolts.push({a:b,b:{x:e.x,y:e.y},t:0}); fx(s,'turret',e);
  }
  for (const e of s.enemies) {
    if (e.hp<=0) continue;
    e.attack-=dt; e.flash=Math.max(0,e.flash-dt);
    e.strike=Math.max(0,e.strike-dt);
    const chase=distance(e,p)<3.2;
    const goal=chase?p:s.camp;
    if(distance(e,goal)<.88) {
      if(e.attack<=0) {
        e.attack=e.type.attack;
        e.strike=.38;
        e.facing=(goal.x-e.x)-(goal.y-e.y);
        if(chase) {p.hp=Math.max(0,p.hp-e.type.harm);s.impact=.26;s.notify('hurt');}
        else {s.fire=Math.max(0,s.fire-e.type.harm);s.notify('ember-hit');}
      }
      continue;
    }
    const t=tileAt(s,e.x,e.y), route=chase?s.playerRoute:s.campRoute;
    const here=route.get(key(t.x,t.y))??Infinity;
    const centerDist=distance(e,t);
    const next=dirs.map(([dx,dy])=>tileAt(s,t.x+dx,t.y+dy)).filter(Boolean)
      .map(q=>[q,route.get(key(q.x,q.y))??Infinity]).sort((a,b)=>a[1]-b[1])[0];
    if(!e.step || distance(e,e.step)<.11 || (centerDist<.15 && e.step===t)) {
      e.step=next?.[1]<here?next[0]:goal;
    }
    const b=buildAt(s,e.step.x,e.step.y);
    const obstacle=b?.id!=='torch'?b:null;
    if ((obstacle || e.step.hits) && distance(e,e.step)<1.02) {
      if(e.attack<=0) {
        e.attack=e.type.attack;
        e.strike=.38;
        if(obstacle) {
          obstacle.hp-=e.type.harm;
          if(obstacle.hp<=0) s.builds.delete(key(obstacle.x,obstacle.y));
        } else e.step.hits=Math.max(0,e.step.hits-1);
      }
      continue;
    }
    const d=distance(e,e.step);
    if(d>0) {
      const lit=torches.some(torch=>distance(e,torch)<2.15);
      const step=Math.min(d,e.type.speed*dt*(lit?.66:1));
      e.facing=(e.step.x-e.x)-(e.step.y-e.y);
      e.x+=(e.step.x-e.x)*step/d; e.y+=(e.step.y-e.y)*step/d;
      e.walk+=step*1.85;
    }
  }
  s.enemies=s.enemies.filter(e=>e.hp>0);
}

export function tick(s,dt,motion) {
  if (s.stage!=='day' && s.stage!=='night') return;
  dt=Math.min(dt,.04);
  s.impact=Math.max(0,s.impact-dt);
  s.cooldown=Math.max(0,s.cooldown-dt);
  if(s.freeze>0){s.freeze-=dt;return;}
  s.elapsed+=dt;
  const p=s.player;
  p.swing=Math.max(0,p.swing-dt);
  const [x,y]=motion, d=Math.max(1,Math.hypot(x,y));
  if (x||y) {
    const old={x:p.x,y:p.y};
    move(s,p,x/d*3.6*dt,y/d*3.6*dt);
    const unit=Math.hypot(x,y);
    p.fx=x/unit; p.fy=y/unit;
    p.walk+=distance(old,p)*1.9;
  } else p.walk=0;
  if(s.stage==='day' && (s.elapsed>=s.time.day || s.ready)) {
    s.stage='night'; s.elapsed=0;
    say(s,'Nightfall. Protect the ember until dawn!');
    s.notify('night');
  } else if(s.stage==='night') {
    siege(s,dt);
    if(p.hp<=0 || s.fire<=0) {s.stage='lost'; s.notify('end',s);}
    else if(s.elapsed>=s.time.night) {
      s.stage='won'; s.score+=500+Math.round(s.fire)*4; s.notify('end',s);
    }
  }
  for(const e of [...s.sparks,...s.bolts]) e.t+=dt;
  for(const e of s.fallen) e.death+=dt;
  s.fallen=s.fallen.filter(e=>e.death<1.35);
  s.sparks=s.sparks.filter(e=>e.t<.38);
  s.bolts=s.bolts.filter(e=>e.t<.19);
}
