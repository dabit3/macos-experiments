import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {createArena, WEAPONS} from './arena.mjs';

const plan = JSON.parse(readFileSync(new URL('../assets/plan/arena.json',import.meta.url)));
const pass = (game, seconds, input) => {
  for (let i=0;i<Math.ceil(seconds/.025);i++) game.update(.025,input);
};

test('insertion opens with a scout and a ward in the immediate district',()=>{
  const {player,enemies}=createArena(plan).state;
  for (const kind of ['scout','ward'])
    assert(enemies.some(e=>e.kind===kind&&e.z<player.z&&Math.hypot(e.x-player.x,e.z-player.z)<=15));
});

test('painted wrecks obstruct movement but leave a standing shot over their hull',()=>{
  const game=createArena(plan), wreck=plan.setpieces.find(p=>p.kind==='wreck');
  const x=(wreck.x+.5)*plan.cellSize,z=(wreck.z+.5)*plan.cellSize;
  assert(game.blocked(x,z,.54));
  assert(!game.blocked(x,z+2,.54));
  assert.equal(game.wallDistance(x,z+2,0,-1,3),3);
});
function range(blocked = false, kind = 'bounty') {
  const walls = Array.from({length:9},(_,z)=>Array.from({length:9},(_,x)=>
    Number(x===0||x===8||z===0||z===8||blocked&&x===4&&z===4)));
  const game=createArena({seed:2099,cellSize:4,walls,spawns:[
    {kind:'player',x:4,z:6},{kind,x:4,z:2}
  ]});
  game.state.player.yaw=0;
  return game;
}

test('scattergun pellets stop at cover even when the center ray clears it',()=>{
  const game=createArena({...plan,setpieces:[{kind:'gate',x:3,z:14,turn:0}],
    spawns:[{kind:'player',x:3,z:16},{kind:'ward',x:3,z:13}]});
  const {player,enemies}=game.state;
  player.weapon=1;
  player.x=19.1;
  player.z=74;
  player.yaw=0;
  const ward=enemies[0];
  ward.x=20.65;
  ward.z=66;
  game.action('fire');
  assert.equal(ward.hp,ward.spec.hp);

  player.cooldown=0;
  ward.x=19.1;
  game.action('fire');
  assert(ward.hp<ward.spec.hp);
});

test('every authored encounter can be reached from the insertion cell',()=>{
  const spawn=plan.spawns.find(e=>e.kind==='player');
  const seen=new Set([spawn.z*100+spawn.x]);
  const queue=[[spawn.x,spawn.z]];
  for (let i=0;i<queue.length;i++){
    const [x,z]=queue[i];
    for (const [a,b] of [[x,z+1],[x+1,z],[x,z-1],[x-1,z]]) {
      if(plan.walls[b]?.[a]!==0||seen.has(b*100+a))continue;
      seen.add(b*100+a);queue.push([a,b]);
    }
  }
  for (const e of plan.spawns) assert(seen.has(e.z*100+e.x),e.kind);
});

test('semantic wall stops both walking and a direct revolver shot',()=>{
  const game=range(true,'scout');
  const e=game.state.enemies[0];
  const hp=e.hp;
  game.action('fire');
  assert.equal(e.hp,hp);
  pass(game,.94,{forward:1,sprint:true});
  assert(game.state.player.z>=20.54);
  assert(game.state.player.z<21.1);
});

test('authored gateposts block movement, shots and enemy sight without closing the gate',()=>{
  const game=createArena({...plan,setpieces:[{kind:'gate',x:3,z:14,turn:0}],
    spawns:[{kind:'player',x:3,z:16},{kind:'ward',x:3,z:13}]});
  const {player,enemies,events}=game.state;
  const ward=enemies[0];
  ward.spec={...ward.spec,speed:0};
  player.x=ward.x=19.9;
  player.yaw=0;
  game.action('fire');
  assert.equal(ward.hp,ward.spec.hp);
  const impact=events.find(e=>e.type==='fire');
  assert.equal(impact.impact,'wall-z');
  assert.equal(impact.z,73.085);
  ward.attack=0;
  pass(game,1.4,{forward:1,sprint:true});
  assert(player.z>=73.625 && player.z<73.9,player.z);
  assert(!events.some(e=>e.type==='enemyFire'));

  player.x=ward.x=17.5;
  game.action('fire');
  assert(ward.hp<ward.spec.hp);
  pass(game,.55,{forward:1,sprint:true});
  assert(player.z<72.5,player.z);
  assert(events.some(e=>e.type==='enemyFire'));
});

test('shots report the first surface contact for world effects',()=>{
  const wall=range(true);
  wall.action('fire');
  const blocked=wall.state.events.find(e=>e.type==='fire');
  assert.equal(blocked.impact,'wall-z');
  assert.equal(blocked.z,20);

  const floor=range();
  floor.state.player.pitch=-.7;
  floor.action('fire');
  const grounded=floor.state.events.find(e=>e.type==='fire');
  assert.equal(grounded.impact,'ground');
  assert(Math.abs(grounded.y)<1e-8);
  assert.equal(floor.state.hits,0);

  const target=range();
  target.action('fire');
  assert.equal(target.state.events.find(e=>e.type==='fire').impact,'actor');
});

test('a shot grazing a gatepost can hit the exposed edge of an enemy',()=>{
  const game=createArena({...plan,setpieces:[{kind:'gate',x:3,z:14,turn:0}],
    spawns:[{kind:'player',x:3,z:16},{kind:'ward',x:3,z:13}]});
  const {player,enemies,events}=game.state;
  player.x=19.5;
  player.yaw=0;
  const ward=enemies[0];
  ward.x=19.9;
  game.action('fire');
  assert.equal(events.find(e=>e.type==='fire').impact,'actor');
  assert(ward.hp<ward.spec.hp);
});

test('an alerted enemy routes around a gatepost instead of stalling against it',()=>{
  const walls=Array.from({length:9},(_,z)=>Array.from({length:9},(_,x)=>
    Number(x===0||x===8||z===0||z===8)));
  const game=createArena({seed:2099,cellSize:4,walls,setpieces:[{kind:'gate',x:3,z:4,turn:0}],
    spawns:[{kind:'player',x:6,z:4},{kind:'scout',x:3,z:4}]});
  const scout=game.state.enemies[0];
  scout.alert=true;
  pass(game,4);
  assert(scout.x>16.75,scout.x);
  assert(game.state.events.some(e=>e.type==='enemyFire'));
});

test('gait advances only with ground travel and freezes when movement stops',()=>{
  const game=range(true,'scout');
  const {player,enemies}=game.state;
  const scout=enemies[0];
  scout.alert=true;
  const start=scout.stride;
  pass(game,.3,{forward:1});
  assert(player.travel>0);
  assert(scout.stride>start);
  scout.firing=1;
  const stride=scout.stride, travel=player.travel;
  pass(game,.2);
  assert.equal(scout.stride,stride);
  assert.equal(player.travel,travel);
  pass(game,1.5,{forward:1,sprint:true});
  const blockedTravel=player.travel;
  pass(game,.2,{forward:1,sprint:true});
  assert.equal(player.travel,blockedTravel);
});

test('bounty can be retired by firing and cycles stop on the result',()=>{
  const game=range();
  pass(game,2.1,{fire:true});
  assert.equal(game.state.phase,'win');
  assert.equal(game.state.kills,1);
  assert.equal(game.state.hits,5);
  const time=game.state.time;
  pass(game,1,{forward:1});
  assert.equal(game.state.time,time);
});

test('untreated enemy fire produces a loss and a new arena resets health and reserves',()=>{
  const game=range();
  pass(game,22);
  assert.equal(game.state.phase,'loss');
  assert.equal(game.state.player.hp,0);
  const next=range().state.player;
  assert.equal(next.hp,100);
  assert.equal(next.plasma,3);
});

test('walking into an in-flight enemy bolt takes damage before its original endpoint',()=>{
  const game=range();
  const {player,bolts}=game.state;
  player.x+=1.35;
  const bolt={x:player.x-1.35,z:player.z-2.4,tx:player.x-1.35,tz:player.z+8,
    t:.17,duration:1,damage:14,radius:1.15};
  bolts.push(bolt);
  game.update(.04);
  assert.equal(player.hp,100);
  game.update(.04,{strafe:-1});
  assert.equal(player.hp,86);
  assert(bolt.t<bolt.duration);
  assert.equal(bolts.length,0);
});

test('scattergun reload, plasma fuse and visor depletion are observable game actions',()=>{
  const game=range(true);
  const {player,events}=game.state;
  game.action('scattergun');
  pass(game,.2);
  game.action('fire');
  assert.equal(player.ammo[1],WEAPONS[1].size-1);
  game.action('reload');
  pass(game,1.4);
  assert.equal(player.ammo[1],WEAPONS[1].size);
  game.action('grenade');
  assert.equal(player.plasma,2);
  pass(game,.9);
  assert(events.some(e=>e.type==='blast'));
  game.action('visor');
  assert(player.thermal);
  pass(game,7.8);
  assert(!player.thermal);
  assert(player.lockout);
});
