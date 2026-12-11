import {GRID, TILE} from './map.js';

export const WIDTH = GRID[0].length * TILE, HEIGHT = GRID.length * TILE;
export const GROUND_ASPECT = .63;
export const SONG = [0, 2, 1, 0];
export const GLYPHS = ['◇', '○', '△'];
export const TABLETS = [
  {x:170,y:430,voice:'Courtyard stele',line:'Let the axe fall upon your shield. Answer before the moss knight lifts it again.'},
  {x:597,y:447,voice:'Gallery stele',line:'The red seal yields to an arrow. When it opens, sing upon the dais.'},
  {x:833,y:493,voice:'Rift stele',line:'At twilight, the far ring wakes. Cast the Hookshot across the black water.'},
  {x:1106,y:579,voice:'Sanctum stele',line:'The Warden’s heart opens after each assault. At the last bell, watch the stones beneath your feet.'}
];
export const nearbyTablet = s => TABLETS.find(t=>distance(s.hero,t)<82);
export const wardenPhase = e => e.hp>5?1:e.hp>2?2:3;
export const distance = (a,b) => Math.hypot(a.x-b.x,a.y-b.y);
const point = (world, key) => world.markers[key][0];
const beat = {sword:.34, bow:.49, hook:.55, ocarina:.2};
const gait = () => ({vx:0,vy:0,travel:0,pace:0,turn:0});
const enemies = {
  s: {type:'sentry', hp:3, speed:82, reach:65, aggro:340, wind:.62, recover:.58},
  w: {type:'wisp', hp:2, speed:105, reach:56, aggro:210, wind:.55, recover:.64},
  k: {type:'guardian', hp:8, speed:103, reach:118, aggro:550, wind:.82, recover:.73}
};

export function rng(seed) {
  return () => {
    seed = (1664525 * seed + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

export function makeRun(seed = 0xAE7E1) {
  const markers = {};
  GRID.forEach((row,y) => [...row].forEach((key,x) => {
    if ('#. ~'.includes(key)) return;
    (markers[key] ??= []).push({x:(x+.5)*TILE,y:(y+.5)*TILE});
  }));
  return {
    markers, rng:rng(seed), phase:'day', cleared:false, shrine:false, tune:false, note:0,
    hero:{...markers.p[0], ...gait(), hp:5, face:{x:1,y:0}, cd:0, inv:0, guard:false, recoil:0},
    enemies:Object.entries(enemies).map(([key,e]) => ({
      ...e, ...markers[key][0], ...gait(), max:e.hp, mode:'idle', timer:0,
      face:{x:-1,y:0}, flash:0, death:0, strikes:0, key
    })),
    effects:[], arrows:[], particles:[], elapsed:0, kills:0, mode:'play', notice:'', noticeTime:0,
    sounds:[], score:0, rope:null, flags:{}, voice:'', freeze:0, shake:0, eraBlend:0
  };
}

const dot = (a,b) => a.x*b.x+a.y*b.y;
function vector(a,b) {
  const n = distance(a,b) || 1;
  return {x:(b.x-a.x)/n,y:(b.y-a.y)/n};
}

function solid(s,x,y) {
  const tile = GRID[Math.floor(y/TILE)]?.[Math.floor(x/TILE)];
  return !tile || tile==='#' || tile==='~' || (tile==='G' && !s.cleared);
}

function slide(s,p,dx,dy,r) {
  const clear = (x,y) => [-r,r].every(a => [-r,r].every(b => !solid(s,x+a,y+b)));
  if (clear(p.x+dx,p.y)) p.x+=dx;
  if (clear(p.x,p.y+dy)) p.y+=dy;
}

function faceTo(p,face) {
  if(dot(p.face,face)<.55) p.turn=.17;
  p.face=face;
}

function puff(s,p) {
  const side=Math.floor(p.travel*2)%2?1:-1;
  for(let i=0;i<3;i++) {
    s.particles.push({kind:'dust',x:p.x+p.face.y*side*7,y:p.y+5-p.face.x*side*7,
      vx:-p.face.x*(14+i*7)+p.face.y*side*9,vy:-p.face.y*(14+i*7)-p.face.x*side*9-11,
      age:0,life:.21+i*.067,tint:i%2?'#8e8a6e':'#bab79a'});
  }
}

function moveActor(s,p,dt,target,r,stride,blocked) {
  const easing=1-Math.exp(-dt*(target.x||target.y?19:31));
  p.vx+=(target.x-p.vx)*easing;
  p.vy+=(target.y-p.vy)*easing;
  if(Math.abs(p.vx)+Math.abs(p.vy)<6) p.vx=p.vy=0;
  const before={x:p.x,y:p.y};
  slide(s,p,p.vx*dt,p.vy*dt,r);
  if(blocked?.(before)) Object.assign(p,before);
  const d=distance(p,before);
  if(d<.001 && (p.vx||p.vy)) p.vx=p.vy=0;
  p.pace=d/(dt||1);
  const heel=Math.floor(p.travel*2);
  p.travel+=d/stride;
  if(p.pace>34 && Math.floor(p.travel*2)>heel && p.type!=='wisp') puff(s,p);
}

function say(s,message,voice='Ocarina') { s.notice=message; s.voice=voice; s.noticeTime=4.2; }
function effect(s,type,x,y,life,angle=0) {
  s.effects.push({type,x,y,age:0,life,angle});
  const tint={sword:'#ffcb7e',bow:'#ffe697',hook:'#99ddff',ocarina:'#8cf4dc',hurt:'#ff716f',era:'#87f4ff',surge:'#e4bbff'}[type];
  for(let i=0;i<9;i++) {
    const a=s.rng()*Math.PI*2, speed=35+s.rng()*185;
    s.particles.push({x,y,vx:Math.cos(a)*speed,vy:Math.sin(a)*speed,age:0,life:.25+s.rng()*.34,tint});
  }
}

function hit(s,e,dmg) {
  if (e.hp<=0) return;
  if (e.key==='k' && e.mode!=='recover') {
    effect(s,'hurt',e.x,e.y-29,.22);
    return;
  }
  const phase=wardenPhase(e);
  e.hp=Math.max(0,e.hp-dmg); e.flash=.22;
  const away=vector(s.hero,e);
  e.impulse={x:away.x*(e.key==='k'?34:108),y:away.y*(e.key==='k'?34:108),time:.14};
  s.freeze=e.key==='k'?.068:.045;s.shake=e.key==='k'?.26:.15;
  effect(s,'hurt',e.x,e.y-20,.21);
  if(e.key==='k' && e.hp && wardenPhase(e)!==phase) {
    e.strikes=0;
    e.mode='reset';e.timer=.48;
    effect(s,'surge',e.x,e.y-17,.78);
    s.sounds.push(['hook',.54]);
  }
  if(e.hp) return;
  s.kills++;
  if(e.key==='s') { s.cleared=true; effect(s,'ocarina',point(s,'G').x,point(s,'G').y,.7); }
  if(e.key==='k') {
    s.mode='win';
    s.score=Math.max(100,1600-Math.floor(s.elapsed*6)+s.kills*150+s.hero.hp*125);
  }
}

function fire(s) {
  const p=s.hero, sw=point(s,'b'), candidates=s.enemies.filter(e=>e.hp>0);
  if (!s.shrine && s.cleared && p.x>TILE*6) candidates.push(sw);
  const target=candidates.filter(e=>distance(e,p)<345 && dot(vector(p,e),p.face)>.12)
    .sort((a,b)=>distance(a,p)-distance(b,p))[0];
  const aim=target?vector(p,target):p.face;
  s.arrows.push({x:p.x+aim.x*23,y:p.y+aim.y*23,vx:aim.x*560,vy:aim.y*560,life:.7});
  effect(s,'bow',p.x+aim.x*29,p.y+aim.y*29,.25,Math.atan2(aim.y,aim.x));
}

function swordImpact(s,p) {
  const f=p.swingFace;
  effect(s,'sword',p.x+f.x*42,p.y+f.y*42-18,.29,Math.atan2(f.y,f.x));
  s.enemies.filter(e=>e.hp>0 && distance(p,e)<(e.key==='k'?125:92) &&
    dot(vector(p,e),f)>-.40).forEach(e=>hit(s,e,1));
  s.sounds.push(['sword',1+(s.rng()-.5)*.09]);
}

export function act(s,action) {
  if(s.mode!=='play') return;
  const p=s.hero, shrine=point(s,'o'), anchor=point(s,'a');
  if(action==='read') {
    const tablet=nearbyTablet(s);
    if(tablet) {
      if(s.noticeTime>0 && s.voice===tablet.voice) s.noticeTime=0;
      else say(s,tablet.line,tablet.voice);
    }
    return;
  }
  if(action.startsWith('note')) {
    if(!s.tune) return;
    const n=Number(action.slice(4));
    s.sounds.push(['ocarina',[.84,1,1.26][n]]);
    effect(s,'ocarina',shrine.x,shrine.y-12,.56);
    if(n!==SONG[s.note]) { s.note=0; say(s,'The song falters…'); return; }
    if(++s.note===SONG.length) {
      s.phase=s.phase==='day'?'twilight':'day'; s.tune=false; s.note=0;
      s.noticeTime=0;
      effect(s,'era',shrine.x,shrine.y-12,1.15); s.shake=.32;
      s.sounds.push(['ocarina',s.phase==='twilight'?.57:1.56]);
    }
    return;
  }
  if(s.rope || p.cd>0 || !beat[action]) return;
  p.cd=beat[action];
  s.flags[action]=true;
  if(action==='sword') {
    p.swing=beat.sword;
    p.swingFace=p.face;
  }
  if(action==='bow') fire(s);
  if(action==='hook') {
    const dest=p.x<900?anchor:{x:855,y:anchor.y};
    if(s.phase!=='twilight' || distance(p,dest)>325) {
      say(s,s.phase!=='twilight'?'The iron sleeps in daylight.':'The chain cannot reach from here.');
    } else {
      s.rope={from:{x:p.x,y:p.y},dest,age:0};
      p.vx=p.vy=p.pace=0;
      effect(s,'hook',p.x,p.y-18,.55);
    }
  }
  if(action==='ocarina') {
    if(distance(p,shrine)>113) say(s,'I hear an echo from the shrine.');
    else if(!s.shrine) say(s,'The dais lies silent. A red seal holds its song.');
    else {
      s.tune=!s.tune; s.note=0; effect(s,'ocarina',shrine.x,shrine.y-12,.52);
    }
  }
  if(action!=='sword' && (action!=='hook' || s.rope)) s.sounds.push([action,1+(s.rng()-.5)*.09]);
}

function attackHero(s,e,reach=e.reach,origin=e) {
  const p=s.hero;
  const targeted=origin!==e;
  const impact=targeted?Math.hypot(p.x-origin.x,(p.y-origin.y)/GROUND_ASPECT):distance(p,origin);
  if(p.inv>0 || s.rope || impact>(targeted?reach:reach+14)) return;
  if(p.guard) {
    effect(s,'sword',p.x,p.y-24,.28);
    s.sounds.push(['sword',.67]); s.flags.shield=true;
    s.freeze=.036;s.shake=.12;
    return;
  }
  p.hp--; p.inv=.82; p.recoil=.25; s.tune=false;
  p.swing=0;p.vx=p.vy=p.pace=0;
  const away=vector(origin,p);
  p.impulse={x:away.x*235,y:away.y*235,time:.16};
  s.freeze=.072;s.shake=.27;
  effect(s,'hurt',p.x,p.y-22,.35);
  s.sounds.push(['hook',.61]);
  if(p.hp===0) s.mode='loss';
}

export function step(s,dt,input) {
  if(s.mode!=='play') return;
  dt=Math.max(0,Math.min(dt,.04));
  s.elapsed+=dt; s.noticeTime-=dt;
  s.shake=Math.max(0,s.shake-dt);
  s.eraBlend=Math.min(1,Math.max(0,s.eraBlend+dt*(s.phase==='twilight'?1.55:-1.55)));
  const p=s.hero;
  p.cd=Math.max(0,p.cd-dt);
  p.guard=input.guard;
  if(s.freeze>0) { s.freeze=Math.max(0,s.freeze-dt); return; }
  p.inv=Math.max(0,p.inv-dt);
  p.turn=Math.max(0,p.turn-dt);p.recoil=Math.max(0,p.recoil-dt);
  const swing=p.swing??0;
  p.swing=Math.max(0,swing-dt);
  if(swing>.225 && p.swing<=.225) {
    swordImpact(s,p);
    if(s.freeze) return;
  }
  impulse(s,p,dt,13);
  if(s.rope) {
    const r=s.rope; r.age+=dt;
    const f=Math.min(1,r.age/.39), tween=1-(1-f)**2;
    p.x=r.from.x+(r.dest.x-r.from.x)*tween; p.y=r.from.y+(r.dest.y-r.from.y)*tween;
    if(f===1) { effect(s,'hook',p.x,p.y-20,.4); s.rope=null; }
  } else {
    const mag=Math.hypot(input.x,input.y), scale=Math.min(1,mag);
    const direction=mag?{x:input.x/mag,y:input.y/mag}:{x:0,y:0};
    if(mag && !p.swing && !p.recoil) {
      if(p.pace>125 && dot(p.face,direction)<.25) puff(s,p);
      faceTo(p,direction);
    }
    const speed=p.recoil?0:p.swing?68:p.guard?89:225;
    p.running=!p.guard&&!p.swing&&!p.recoil&&scale>=.79&&p.pace>138;
    moveActor(s,p,dt,{x:direction.x*speed*scale,y:direction.y*speed*scale},13,p.running?111:66,
      before=>s.enemies.some(e=>e.hp>0 && distance(e,p)<(e.key==='k'?46:27) && distance(e,p)<distance(e,before)));
    if(s.tune && distance(p,point(s,'o'))>120) s.tune=false;
  }

  for(const e of s.enemies) {
    if(e.hp<=0) { e.death+=dt; continue; }
    impulse(s,e,dt,e.key==='k'?26:12);
    e.flash=Math.max(0,e.flash-dt);
    e.turn=Math.max(0,e.turn-dt);
    e.timer-=dt;
    const d=distance(e,p), sameRoom=e.key==='k'?p.x>990:e.key==='w'?p.x>540:p.x<540;
    let vx=0,vy=0;
    if(e.mode==='windup') {
      if(e.timer<=0) {
        e.mode='recover'; e.timer=e.recover;
        const origin=e.target??e;
        effect(s,e.key==='k'?'surge':'hurt',origin.x,origin.y+4,.45);
        if(e.key==='k') s.shake=.23;
        attackHero(s,e,e.attackReach,origin);
      }
    } else if(e.mode!=='recover' && e.mode!=='reset' || e.timer<=0) {
      e.mode='idle';
      if(sameRoom && !s.rope && d<e.aggro && !e.flash) {
        faceTo(e,vector(e,p));
        const phase=e.key==='k'?wardenPhase(e):1;
        const remote=phase===3 && e.strikes%2===0;
        if(d<=(remote?275:e.reach)) {
          e.mode='windup';e.strikes++;
          e.target=remote?{x:p.x,y:p.y}:null;
          e.attackReach=remote?68:phase>1?e.reach+18:e.reach;
          e.timer=e.wind*(remote?1.15:phase===1?1:.73);
          e.windSpan=e.timer;
        }
        else {
          vx=e.face.x*e.speed;vy=e.face.y*e.speed;
        }
      }
    }
    moveActor(s,e,dt,{x:vx,y:vy},e.key==='k'?26:12,e.key==='k'?93:68);
  }
  const sw=point(s,'b');
  for(const a of s.arrows) {
    a.life-=dt; a.x+=a.vx*dt; a.y+=a.vy*dt;
    if(solid(s,a.x,a.y)) { a.life=0; continue; }
    if(!s.shrine && distance(a,sw)<28) {
      s.shrine=true; a.life=0; effect(s,'ocarina',sw.x,sw.y-14,.58);
      continue;
    }
    const e=s.enemies.find(e=>e.hp>0 && distance(e,a)<(e.key==='k'?45:28));
    if(e) { hit(s,e,1); a.life=0; }
  }
  s.arrows=s.arrows.filter(a=>a.life>0);
  for(const e of s.effects) e.age+=dt;
  s.effects=s.effects.filter(e=>e.age<e.life);
  for(const v of s.particles) {v.age+=dt;v.x+=v.vx*dt;v.y+=v.vy*dt;}
  s.particles=s.particles.filter(v=>v.age<v.life);
}

function impulse(s,p,dt,r) {
  if(!p.impulse?.time) return;
  const v=p.impulse, t=Math.min(dt,v.time);
  slide(s,p,v.x*t,v.y*t,r);
  v.time-=t;
}

export function areaName(x) {
  return x>=990?'Inner Sanctum':x>=540?'Twilight Gallery':'Mosslight Courtyard';
}
