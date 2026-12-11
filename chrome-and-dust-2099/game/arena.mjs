export const WEAPONS = [
  {name:'HEAVY REVOLVER', size:6, damage:48, delay:.33, reload:1.03, range:75, spread:.018},
  {name:'SCATTERGUN', size:4, damage:93, delay:.64, reload:1.32, range:34, spread:.068}
];
export const KINDS = {
  scout: {hp:48, speed:3.8, range:15, damage:7, frame:0, height:2.65},
  raider:{hp:84, speed:2.7, range:20, damage:11, frame:1, height:2.85},
  ward:  {hp:116,speed:1.75,range:23, damage:14, frame:2, height:3.05},
  bounty:{hp:195,speed:3.1, range:26, damage:16, frame:3, height:3.4}
};
export const EYE = 1.74;
const RADIUS = .54;
const ENEMY_RADIUS = .61;
const SCATTER_PATTERN = [[0,0],[-1,0],[1,0],[-.52,.55],[.52,.55],[-.52,-.55],[.52,-.55]];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function seeded(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

export function direction(yaw, pitch = 0) {
  return {x: Math.sin(yaw) * Math.cos(pitch), y: Math.sin(pitch), z: -Math.cos(yaw) * Math.cos(pitch)};
}

export function gatePosts(prop,size) {
  const cx=(prop.x+.5)*size, cz=(prop.z+.5)*size;
  return [-1,1].map(side=>{
    const offset=side*size*.48;
    return {x:cx+(prop.turn?0:offset),z:cz+(prop.turn?offset:0),
      width:prop.turn?1.17:.43,depth:prop.turn?.43:1.17,height:5.12};
  });
}

export function wreckHull(prop,size) {
  return {x:(prop.x+.5)*size,z:(prop.z+.5)*size,width:3.85,depth:1.8,height:1.26};
}

export function createArena(plan) {
  const size = plan.cellSize;
  const {walls} = plan;
  const obstacles=(plan.setpieces??[]).flatMap(prop=>prop.kind==='gate'?gatePosts(prop,size):
    prop.kind==='wreck'?[wreckHull(prop,size)]:[]);
  const rng = seeded(plan.seed);
  const events = [];
  const player = {x:0, z:0, yaw:0, pitch:0, hp:100, weapon:0, ammo:WEAPONS.map(w => w.size),
    plasma:3, thermal:false, energy:100, lockout:false, cooldown:0, reload:0, moving:false,travel:0};
  const enemies = [];
  const bolts = [];
  const grenades = [];
  let field = [], home = -1, lastAttack = 0;
  const state = {phase:'play', player, enemies, bolts, grenades, events, time:0, kills:0, shots:0, hits:0};
  for (const spot of plan.spawns) {
    const x = (spot.x+.5)*size, z = (spot.z+.5)*size;
    if (spot.kind === 'player') Object.assign(player,{x,z,yaw:.09});
    else {
      const spec = KINDS[spot.kind];
      const phase=rng();
      enemies.push({kind:spot.kind, spec, x, z, hp:spec.hp, alert:false,
        attack:.45+phase*1.2, stride:rng(), hurt:0, firing:0, moving:false,yaw:0});
    }
  }
  state.bounty = enemies.find(e => e.kind === 'bounty');
  const emit = (type, data = {}) => events.push({type, ...data});
  const message = text => emit('feed',{text});
  const cell = (x,z) => [Math.floor(x/size),Math.floor(z/size)];
  const wall = (x,z) => walls[z]?.[x] !== 0;
  const blocked = (x,z,r = 0) => {
    for (const dz of [-r,r]) for (const dx of [-r,r])
      if (wall(...cell(x+dx,z+dz))) return true;
    return obstacles.some(post=>Math.abs(x-post.x)<post.width/2+r && Math.abs(z-post.z)<post.depth/2+r);
  };
  function move(entity, dx, dz, radius) {
    if (!blocked(entity.x+dx,entity.z,radius)) entity.x += dx;
    if (!blocked(entity.x,entity.z+dz,radius)) entity.z += dz;
  }
  function trace(x,z,dx,dz,distance,y=EYE,dy=0,radius=0) {
    let [cx,cz] = cell(x,z);
    const sx = Math.sign(dx), sz = Math.sign(dz);
    const nx = Math.abs(size/dx), nz = Math.abs(size/dz);
    let tx = sx ? ((cx+(sx>0))*size-x)/dx : Infinity;
    let tz = sz ? ((cz+(sz>0))*size-z)/dz : Infinity;
    let impact=null;
    while (Math.min(tx,tz) < distance) {
      const t = Math.min(tx,tz);
      const crossX=tx<=tz;
      if (crossX) {cx += sx; tx += nx;}
      else {cz += sz; tz += nz;}
      if (wall(cx,cz)) {
        distance=t;
        impact=crossX?'wall-x':'wall-z';
        break;
      }
    }
    for (const post of obstacles) {
      let enter=0, exit=distance, face=null;
      for (const [axis,origin,delta,min,max] of [
        ['x',x,dx,post.x-post.width/2-radius,post.x+post.width/2+radius],
        ['z',z,dz,post.z-post.depth/2-radius,post.z+post.depth/2+radius],
        ['y',y,dy,0,post.height]
      ]) {
        if (!delta) {
          if (origin<min || origin>max) {exit=-1;break;}
          continue;
        }
        const a=(min-origin)/delta, b=(max-origin)/delta;
        const near=Math.min(a,b);
        if (near>=enter) {enter=near;face='wall-'+axis;}
        exit=Math.min(exit,Math.max(a,b));
        if (enter>exit) break;
      }
      if (enter<=exit && enter<distance) {distance=enter;impact=face;}
    }
    return {distance,impact};
  }
  const wallDistance=(x,z,dx,dz,distance)=>trace(x,z,dx,dz,distance).distance;
  function visible(a,b) {
    const dx = b.x-a.x, dz = b.z-a.z;
    const d = Math.hypot(dx,dz);
    return d < .01 || wallDistance(a.x,a.z,dx/d,dz/d,d) >= d;
  }
  function enemyRoute(x,z,tx,tz) {
    const d=Math.hypot(tx-x,tz-z);
    return d<.01 || trace(x,z,(tx-x)/d,(tz-z)/d,d,0,0,ENEMY_RADIUS).distance>=d;
  }
  const center = i => (i+.5)*size;
  const neighbors = (x,z) => [[x,z-1],[x+1,z],[x,z+1],[x-1,z]];
  const navEdge = (x,z,nx,nz) => !wall(nx,nz) &&
    !blocked(center(nx),center(nz),ENEMY_RADIUS) &&
    enemyRoute(center(x),center(z),center(nx),center(nz));
  function nav() {
    const [px,pz] = cell(player.x,player.z);
    const w = walls[0].length;
    if (home === pz*w+px) return;
    home = pz*w+px;
    field = walls.map(row => row.map(() => Infinity));
    field[pz][px] = 0;
    const queue = [[px,pz]];
    for (let i=0;i<queue.length;i++) {
      const [x,z] = queue[i];
      for (const [nx,nz] of neighbors(x,z)) {
        if (!navEdge(x,z,nx,nz) || field[nz][nx] !== Infinity) continue;
        field[nz][nx] = field[z][x]+1;
        queue.push([nx,nz]);
      }
    }
  }
  function finish(phase) {
    state.phase = phase;
    emit(phase);
  }
  function hit(enemy, damage) {
    if (enemy.hp <= 0) return;
    enemy.hp -= damage;
    enemy.hurt = .16;
    enemy.alert = true;
    emit('hit',{enemy});
    if (enemy.hp > 0) return;
    state.kills++;
    emit('kill',{enemy});
    if (enemy === state.bounty) finish('win');
    else {
      player.hp = Math.min(100, player.hp+8);
      message('HOSTILE DOWN  /  +08 SUIT REPAIR');
    }
  }
  function fire() {
    if (player.cooldown > 0 || player.reload > 0) return;
    const w = WEAPONS[player.weapon];
    if (!player.ammo[player.weapon]) {
      action('reload');
      return;
    }
    player.ammo[player.weapon]--;
    player.cooldown = w.delay;
    state.shots++;
    const scatter=player.weapon===1;
    const pattern=scatter?SCATTER_PATTERN:[[0,0]];
    const damage=new Map();
    let contact;
    for (const [yaw,pitch] of pattern) {
      const ray=direction(player.yaw+yaw*w.spread,player.pitch+pitch*w.spread);
      const ground=ray.y<0?-EYE/ray.y:Infinity;
      const limit=Math.min(w.range,ground);
      const terrain=trace(player.x,player.z,ray.x,ray.z,limit,EYE,ray.y);
      let best=terrain.distance, victim;
      for (const e of enemies) {
        if (e.hp<=0) continue;
        const x=e.x-player.x,z=e.z-player.z;
        const t=(x*ray.x+z*ray.z)/(ray.x**2+ray.z**2);
        if (t<=0 || t>=best) continue;
        const side=Math.hypot(x-t*ray.x,z-t*ray.z);
        const y=EYE+t*ray.y;
        if (side<.64+(scatter?0:t*w.spread) && y>=-.25 && y<=e.spec.height+.25) {
          best=t;
          victim=e;
        }
      }
      const impact=victim?'actor':terrain.impact??(ground<=w.range?'ground':null);
      if (!contact || victim && contact.impact!=='actor')
        contact={weapon:player.weapon,x:player.x+ray.x*best,y:EYE+ray.y*best,z:player.z+ray.z*best,impact};
      if (victim) {
        const scale=scatter?clamp(1.18-best/37,.29,1):1;
        damage.set(victim,(damage.get(victim)??0)+w.damage*scale/pattern.length);
      }
    }
    emit('fire',contact);
    if (damage.size) state.hits++;
    for (const [victim,total] of damage) hit(victim,Math.round(total));
    for (const enemy of enemies)
      if (Math.hypot(enemy.x-player.x,enemy.z-player.z)<25) enemy.alert = true;
  }
  function action(name) {
    if (state.phase !== 'play') return;
    const w = WEAPONS[player.weapon];
    if (name === 'fire') fire();
    if (name === 'reload' && player.ammo[player.weapon] < w.size && !player.reload) {
      player.reload = w.reload;
      message('RELOADING');
      emit('reload');
    }
    if (name === 'swap' || name === 'revolver' || name === 'scattergun') {
      const slot = name==='swap' ? 1-player.weapon : Number(name==='scattergun');
      if (player.weapon === slot) return;
      player.weapon=slot;
      player.reload=0;
      player.cooldown=Math.max(player.cooldown,.18);
      emit('swap');
    }
    if (name === 'visor') {
      if (player.lockout || player.energy < 16 && !player.thermal) {
        message('VISOR RECHARGING');
        return;
      }
      player.thermal = !player.thermal;
      emit('visor',{active:player.thermal});
    }
    if (name === 'grenade' && player.cooldown <= 0) {
      if (!player.plasma) {message('PLASMA RESERVE EMPTY'); return;}
      const dir = direction(player.yaw);
      player.cooldown = .55;
      player.plasma--;
      grenades.push({x:player.x, y:1.42, z:player.z, dx:dir.x*16, dz:dir.z*16, dy:4+player.pitch*5, t:0});
      emit('throw');
    }
  }
  function update(dt, input = {}) {
    if (state.phase !== 'play') return;
    dt = clamp(dt,0,.04);
    state.time += dt;
    const p = player;
    p.cooldown = Math.max(0,p.cooldown-dt);
    if (p.reload > 0 && (p.reload=Math.max(0,p.reload-dt)) === 0) {
      p.ammo[p.weapon] = WEAPONS[p.weapon].size;
      emit('loaded');
    }
    p.energy = clamp(p.energy+(p.thermal?-13:19)*dt,0,100);
    if (p.energy === 0 && p.thermal) {
      p.thermal = false;
      p.lockout = true;
      emit('visor',{active:false});
      message('THERMAL CELL DEPLETED');
    }
    if (p.energy >= 32) p.lockout = false;
    const forward = input.forward || 0, strafe = input.strafe || 0;
    const speed = (input.sprint ? 9.5 : 6.4)*dt/Math.max(1,Math.hypot(forward,strafe));
    const dir = direction(p.yaw);
    const ox=p.x, oz=p.z;
    move(p,(dir.x*forward-dir.z*strafe)*speed,(dir.z*forward+dir.x*strafe)*speed,RADIUS);
    const traveled=Math.hypot(p.x-ox,p.z-oz);
    p.travel+=traveled;
    p.moving = traveled>0;
    p.sprinting = p.moving && Boolean(input.sprint);
    if (input.fire) fire();
    if (state.phase !== 'play') return;
    nav();
    for (let i=grenades.length-1;i>=0;i--) {
      const g=grenades[i];
      g.t+=dt; g.dy-=dt*14;
      const nx=g.x+g.dx*dt,nz=g.z+g.dz*dt;
      if (!blocked(nx,g.z,.17)) g.x=nx; else g.dx*=-.45;
      if (!blocked(g.x,nz,.17)) g.z=nz; else g.dz*=-.45;
      g.y+=g.dy*dt;
      if (g.y<.22) {g.y=.22;g.dy=Math.max(0,-g.dy*.24);g.dx*=.7;g.dz*=.7;}
      if (g.t<.88) continue;
      grenades.splice(i,1);
      emit('blast',{x:g.x,y:g.y+.7,z:g.z});
      for (const e of enemies) {
        const d=Math.hypot(e.x-g.x,e.z-g.z);
        if (d<9 && visible(g,e)) hit(e,Math.round(154*(1-d/14)));
      }
      if (state.phase !== 'play') return;
    }
    for (const e of enemies) {
      if (e.hp <= 0) continue;
      e.hurt = Math.max(0,e.hurt-dt);
      e.firing = Math.max(0,e.firing-dt);
      const dx=p.x-e.x, dz=p.z-e.z, d=Math.hypot(dx,dz);
      const see=d<e.spec.range+8&&visible(e,p);
      if (see || d<7) e.alert=true;
      e.moving=false;
      if (!e.alert) continue;
      e.yaw=Math.atan2(dx,-dz);
      e.attack-=dt;
      if (see && d<e.spec.range && e.attack<=0 && state.time>lastAttack+.33) {
        e.attack=1+1.1*rng()+d/52;
        e.firing=.23;
        lastAttack=state.time;
        const duration=.22+d/36;
        bolts.push({x:e.x,z:e.z,y:e.spec.height*.66,tx:p.x,tz:p.z,ty:EYE,t:0,duration,
          damage:e.spec.damage,radius:1.15});
        emit('enemyFire',{enemy:e});
      }
      if (e.firing || see && d<e.spec.range*.57) continue;
      let vx=dx,vz=dz;
      if (!see || !enemyRoute(e.x,e.z,p.x,p.z)) {
        const [x,z]=cell(e.x,e.z);
        const next=neighbors(x,z).find(([a,b])=>field[b]?.[a]<field[z][x]&&navEdge(x,z,a,b));
        if (!next) continue;
        const cx=(x+.5)*size, cz=(z+.5)*size;
        vx=(next[0]!==x || Math.abs(e.x-cx)<.28 ? (next[0]+.5)*size : cx)-e.x;
        vz=(next[1]!==z || Math.abs(e.z-cz)<.28 ? (next[1]+.5)*size : cz)-e.z;
        if (next[0]!==x && Math.abs(e.z-cz)>.28) vx=0;
        if (next[1]!==z && Math.abs(e.x-cx)>.28) vz=0;
      }
      const length=Math.hypot(vx,vz)||1;
      const ex=e.x,ez=e.z;
      move(e,vx/length*e.spec.speed*dt,vz/length*e.spec.speed*dt,ENEMY_RADIUS);
      const step=Math.hypot(e.x-ex,e.z-ez);
      const gait=dt>0?step/dt:0;
      e.stride+=step/(e.spec.height*clamp(.38+gait*.05,.46,.58));
      e.moving=step>0;
      if(e.moving)e.yaw=Math.atan2(e.x-ex,ez-e.z);
    }
    for (let i=bolts.length-1;i>=0;i--) {
      const b=bolts[i];
      const start=b.t/b.duration;
      const flight=Math.min(dt,b.duration-b.t);
      b.t=Math.min(b.t+dt,b.duration);
      const end=b.t/b.duration, moveFraction=dt>0?flight/dt:0;
      const bx=b.tx-b.x,bz=b.tz-b.z;
      const rx=b.x+bx*start-ox,rz=b.z+bz*start-oz;
      const dx=bx*(end-start)-(p.x-ox)*moveFraction;
      const dz=bz*(end-start)-(p.z-oz)*moveFraction;
      const length=dx*dx+dz*dz;
      const nearest=length?clamp(-(rx*dx+rz*dz)/length,0,1):0;
      const collided=Math.hypot(rx+dx*nearest,rz+dz*nearest)<=b.radius &&
        visible(b,{x:ox+(p.x-ox)*moveFraction*nearest,z:oz+(p.z-oz)*moveFraction*nearest});
      if (collided || b.t===b.duration) bolts.splice(i,1);
      if (!collided) continue;
      p.hp=Math.max(0,p.hp-b.damage);
      emit('damage');
      if (p.hp<=0) {finish('loss'); return;}
    }
  }
  return {state,action,update,wallDistance,blocked};
}
