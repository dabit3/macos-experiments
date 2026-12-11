import {GRID, TILE} from './map.js';

export const WIDTH = GRID[0].length * TILE, HEIGHT = GRID.length * TILE;
export const SONG = [0, 2, 1, 0];
export const GLYPHS = ['◇', '○', '△'];
export const distance = (a,b) => Math.hypot(a.x-b.x,a.y-b.y);
const point = (world, key) => world.markers[key][0];
const beat = {sword:.34, bow:.49, hook:.55, ocarina:.2};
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
    hero:{...markers.p[0], hp:5, face:{x:1,y:0}, cd:0, inv:0, guard:false, walk:0},
    enemies:Object.entries(enemies).map(([key,e]) => ({
      ...e, ...markers[key][0], max:e.hp, mode:'idle', timer:0,
      face:{x:-1,y:0}, walk:0, flash:0, key
    })),
    effects:[], arrows:[], particles:[], elapsed:0, kills:0, mode:'play', notice:'', noticeTime:0,
    sounds:[], score:0, rope:null, flags:{}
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

function say(s,message) { s.notice=message; s.noticeTime=2.6; }
function effect(s,type,x,y,life,angle=0) {
  s.effects.push({type,x,y,age:0,life,angle});
  const tint={sword:'#ffcb7e',bow:'#ffe697',hook:'#99ddff',ocarina:'#8cf4dc',hurt:'#ff716f'}[type];
  for(let i=0;i<9;i++) {
    const a=s.rng()*Math.PI*2, speed=35+s.rng()*185;
    s.particles.push({x,y,vx:Math.cos(a)*speed,vy:Math.sin(a)*speed,age:0,life:.25+s.rng()*.34,tint});
  }
}

function hit(s,e,dmg) {
  if (e.hp<=0) return;
  if (e.key==='k' && e.mode!=='recover') {
    effect(s,'hurt',e.x,e.y-29,.22);
    say(s,'Wait for the Warden to strike, then attack its exposed core.');
    return;
  }
  e.hp=Math.max(0,e.hp-dmg); e.flash=.22;
  effect(s,'hurt',e.x,e.y-20,.21);
  if(e.hp) return;
  s.kills++;
  if(e.key==='s') { s.cleared=true; say(s,'The eastern gate opens.'); }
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

export function act(s,action) {
  if(s.mode!=='play') return;
  const p=s.hero, shrine=point(s,'o'), anchor=point(s,'a');
  if(action.startsWith('note')) {
    if(!s.tune) return;
    const n=Number(action.slice(4));
    s.sounds.push(['ocarina',[.84,1,1.26][n]]);
    effect(s,'ocarina',shrine.x,shrine.y-12,.56);
    if(n!==SONG[s.note]) { s.note=0; say(s,'The melody slipped. Start again with ◇.'); return; }
    if(++s.note===SONG.length) {
      s.phase=s.phase==='day'?'twilight':'day'; s.tune=false; s.note=0;
      say(s,s.phase==='twilight'?'Twilight reveals the grapple ring across the chasm.':'The temple returns to daylight.');
    }
    return;
  }
  if(s.rope || p.cd>0 || !beat[action]) return;
  p.cd=beat[action];
  s.flags[action]=true;
  const angle=Math.atan2(p.face.y,p.face.x);
  if(action==='sword') {
    p.swing=.34;
    effect(s,'sword',p.x+p.face.x*42,p.y+p.face.y*42-18,.37,angle);
    s.enemies.filter(e=>e.hp>0 && distance(p,e)<(e.key==='k'?125:92) &&
      dot(vector(p,e),p.face)>-.40).forEach(e=>hit(s,e,1));
  }
  if(action==='bow') fire(s);
  if(action==='hook') {
    const dest=p.x<900?anchor:{x:855,y:anchor.y};
    if(s.phase!=='twilight' || distance(p,dest)>325) {
      say(s,'The Hookshot needs a nearby twilight grapple ring.');
    } else {
      s.rope={from:{x:p.x,y:p.y},dest,age:0};
      effect(s,'hook',p.x,p.y-18,.55);
    }
  }
  if(action==='ocarina') {
    if(distance(p,shrine)>113) say(s,'Play the ocarina beside the central shrine.');
    else if(!s.shrine) say(s,'Strike the crimson seal to wake the shrine.');
    else {
      s.tune=!s.tune; s.note=0; effect(s,'ocarina',shrine.x,shrine.y-12,.52);
    }
  }
  if(action!=='hook' || s.rope) s.sounds.push([action,1+(s.rng()-.5)*.09]);
}

function attackHero(s,e) {
  const p=s.hero;
  if(p.inv>0 || s.rope || distance(p,e)>e.reach+14) return;
  if(p.guard) {
    effect(s,'sword',p.x,p.y-24,.28);
    s.sounds.push(['sword',.67]); s.flags.shield=true;
    say(s,'Blocked!');
    return;
  }
  p.hp--; p.inv=.82; s.tune=false;
  effect(s,'hurt',p.x,p.y-22,.35);
  s.sounds.push(['hook',.61]);
  if(p.hp===0) s.mode='loss';
}

export function step(s,dt,input) {
  if(s.mode!=='play') return;
  dt=Math.max(0,Math.min(dt,.04));
  s.elapsed+=dt; s.noticeTime-=dt;
  const p=s.hero;
  p.cd=Math.max(0,p.cd-dt); p.inv=Math.max(0,p.inv-dt);
  p.swing=Math.max(0,(p.swing??0)-dt);
  p.guard=input.guard;
  if(s.rope) {
    const r=s.rope; r.age+=dt;
    const f=Math.min(1,r.age/.39), tween=1-(1-f)**2;
    p.x=r.from.x+(r.dest.x-r.from.x)*tween; p.y=r.from.y+(r.dest.y-r.from.y)*tween;
    if(f===1) { effect(s,'hook',p.x,p.y-20,.4); s.rope=null; }
  } else if(input.x || input.y) {
    const mag=Math.hypot(input.x,input.y);
    p.face={x:input.x/mag,y:input.y/mag};
    const speed=p.guard?89:225;
    const before={x:p.x,y:p.y};
    slide(s,p,p.face.x*speed*dt,p.face.y*speed*dt,13);
    if(s.enemies.some(e=>e.hp>0 && distance(e,p)<(e.key==='k'?46:27) && distance(e,p)<distance(e,before)))
      Object.assign(p,before);
    p.walk+=dt;
    if(s.tune && distance(p,point(s,'o'))>120) s.tune=false;
  } else p.walk=0;

  for(const e of s.enemies) {
    if(e.hp<=0) continue;
    e.flash=Math.max(0,e.flash-dt);
    e.timer-=dt;
    const d=distance(e,p), sameRoom=e.key==='k'?p.x>990:e.key==='w'?p.x>540:p.x<540;
    e.walk=0;
    if(e.mode==='windup') {
      if(e.timer<=0) {
        e.mode='recover'; e.timer=e.recover;
        effect(s,e.key==='k'?'ocarina':'hurt',e.x,e.y,.36);
        attackHero(s,e);
      }
    } else if(e.mode!=='recover' || e.timer<=0) {
      e.mode='idle';
      if(sameRoom && !s.rope && d<e.aggro) {
        e.face=vector(e,p);
        if(d<=e.reach) { e.mode='windup'; e.timer=e.wind; }
        else {
          slide(s,e,e.face.x*e.speed*dt,e.face.y*e.speed*dt,e.key==='k'?26:12);
          e.walk=s.elapsed;
        }
      }
    }
  }
  const sw=point(s,'b');
  for(const a of s.arrows) {
    a.life-=dt; a.x+=a.vx*dt; a.y+=a.vy*dt;
    if(solid(s,a.x,a.y)) { a.life=0; continue; }
    if(!s.shrine && distance(a,sw)<28) {
      s.shrine=true; a.life=0; effect(s,'ocarina',sw.x,sw.y-14,.58);
      say(s,'The shrine wakes. Use the ocarina on its dais.');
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

export function objective(s) {
  if(s.hero.x>990) return ['III · Inner sanctum','Defeat the Stone Warden','Hold Shield through the slam, then strike its open core.'];
  if(s.phase==='twilight') return ['II · Twilight gallery','Grapple across the chasm','Approach the rift and use Hookshot on the cyan ring.'];
  if(s.shrine) return ['II · Twilight gallery','Play the shrine melody','Use Ocarina beside the dais, then follow the four glyphs.'];
  if(s.cleared) return ['II · Twilight gallery','Shoot the crimson seal','Enter the gallery, face the red seal and use the Bow.'];
  return ['I · Mosslight courtyard','Defeat the moss sentry','Face the sentry to swing. Hold Shield to block its strikes.'];
}
