import test from 'node:test';
import assert from 'node:assert/strict';
import {buildAt, canCraft, craft, create, jump, tick, use} from '../game/sim.mjs';

const map=()=>Array.from({length:9},(_,y)=>Array.from({length:11},(_,x)=>[
  x===0||y===0||x===10||y===8?'ridge':x===5&&y===4?'camp':x===9&&y===4?'nest':
  x===3&&y===4?'forest':x===4&&y===5?'granite':x===4&&y===3?'iron':'grass',
  Number(x===0||y===0||x===10||y===8),
]));
const advance=(s,seconds,motion=[0,0])=>{
  for(let n=0;n<Math.ceil(seconds/.02);n++) tick(s,.02,motion);
};
test('mines timber, granite and iron; recipes consume resources and wait for placement',()=>{
  const s=create(map());
  for(const [x,y,n] of [[3,4,2],[4,5,2],[4,3,3]]) {
    for(let hit=0;hit<n;hit++){use(s,0,{x,y});advance(s,.4);}
  }
  assert.deepEqual(s.bag,{timber:5,granite:5,iron:3});
  const targets=[{x:3,y:4},{x:4,y:5},{x:4,y:3}];
  for(let i=1;i<=3;i++){
    assert.ok(canCraft(s,i));
    craft(s,i);
    use(s,i,s.camp);
    assert.equal(s.builds.size,i-1);
    use(s,i,targets[i-1]);
    advance(s,.3);
  }
  assert.deepEqual(s.bag,{timber:1,granite:0,iron:1});
  assert.equal(buildAt(s,3,4).id,'torch');
  assert.equal(buildAt(s,4,5).id,'wall');
  assert.equal(buildAt(s,4,3).id,'turret');
});
test('movement cannot cross a resource tile, and simulation delta is capped',()=>{
  const s=create(map());
  tick(s,100,[-1,0]);
  assert.equal(s.elapsed,.04);
  advance(s,2,[-1,0]);
  assert.ok(s.player.x>3.7 && s.player.x<4);
});
test('far clicks do not spend a crafted item, but keyboard placement still uses the tile ahead',()=>{
  const messages=[], placements=[];
  const s=create(map(),(event,data)=>{
    if(event==='message') messages.push(data);
    if(event==='placed') placements.push([data.item.id,data.tile.x,data.tile.y]);
  });
  s.player.fx=Math.SQRT1_2;
  s.player.fy=Math.SQRT1_2;
  craft(s,1);
  use(s,1,{x:8,y:4});
  assert.equal(messages.at(-1),'Too far away to place here.');
  assert.equal(s.stock.torch,1);
  assert.equal(s.builds.size,0);
  use(s,1);
  assert.equal(buildAt(s,5,5).id,'torch');
  assert.equal(s.stock.torch,0);
  assert.deepEqual(placements,[['torch',5,5]]);
});
test('night transitions to dawn with a score when the ember survives',()=>{
  const signals=[];
  const s=create(map(),(type)=>signals.push(type),{day:1,night:3});
  advance(s,4.1);
  assert.equal(s.stage,'won');
  assert.equal(s.score,900);
  assert.deepEqual(signals,['message','night','end']);
});
test('a mining impact freezes movement briefly, and the first siege spawn is telegraphed',()=>{
  const s=create(map());
  use(s,0,{x:3,y:4});
  const x=s.player.x;
  tick(s,.02,[1,0]);
  assert.equal(s.player.x,x);
  assert.equal(s.world[4][3].hits,2);
  advance(s,.16,[1,0]);
  assert.ok(s.impact>0);
  advance(s,.1,[1,0]);
  assert.ok(s.player.x>x);
  s.ready=true;
  advance(s,.9);
  assert.equal(s.warning,s.nests[0]);
  assert.equal(s.enemies.length,0);
  advance(s,1.3);
  assert.equal(s.enemies.length,1);
});
test('a long unprotected siege loses, and all three enemy types arrive',()=>{
  const s=create(map(),undefined,{day:1,night:90});
  s.ready=true;
  const seen=new Set();
  for(let i=0;i<3000&&s.stage!=='lost';i++){
    tick(s,.03,[0,0]);
    for(const e of s.enemies) seen.add(e.type.id);
  }
  assert.equal(s.stage,'lost');
  assert.deepEqual([...seen].sort(),['golem','skitter','stalker']);
  assert.ok(s.fire===0||s.player.hp===0);
});
test('enemies signal their attack pose and retain a defeated pose without attacking again',()=>{
  const s=create(map(),undefined,{day:1,night:48});
  for(let i=0;i<350&&!s.enemies[0]?.strike;i++) tick(s,.02,[0,0]);
  assert.ok(s.enemies[0]?.strike>0);
  const enemy=s.enemies[0];
  s.player.x=enemy.x+.6;
  s.player.y=enemy.y;
  use(s,0);
  advance(s,.4);
  use(s,0);
  advance(s,.24);
  assert.equal(s.kills,1);
  assert.equal(s.fallen[0].type.id,enemy.type.id);
  assert.ok(s.fallen[0].death>0);
  assert.ok(!s.enemies.includes(enemy));
  advance(s,1.4);
  assert.equal(s.fallen.length,0);
});
test('gait advances with actual ground travel, sprint accelerates, and vaults respect collision',()=>{
  const s=create(map()), p=s.player;
  tick(s,.02,[1,0],true);
  assert.ok(p.pace>0&&p.pace<5.35);
  advance(s,.2,[1,0]);
  const covered=p.walk;
  assert.ok(covered>0&&s.dust.length>0);
  advance(s,.6);
  const settled=p.walk;
  advance(s,.2);
  assert.equal(p.walk,settled);
  p.x=4;p.y=4;p.fx=-1;p.fy=0;
  jump(s);
  assert.ok(p.vault>0);
  advance(s,.5);
  assert.equal(p.vault,0);
  assert.ok(p.x>3.7,'vault cannot cross a resource tile');
  assert.ok(s.dust.some(d=>d.side===0));
});
