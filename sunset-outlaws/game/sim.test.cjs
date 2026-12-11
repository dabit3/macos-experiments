const { test } = require("node:test");
const assert = require("node:assert/strict");
const { district, create, step, buy, nearby, ROUTE } = require("./sim.js");
require("./assets/map.js");
const map = district(globalThis.MAP);
const tick = (s, input={}, seconds=1/60) => {
  const frames=Math.round(seconds*60);
  for(let i=0;i<frames;i++) step(s,{x:0,y:0,...input},1/60);
};
const put=(s,p)=>Object.assign(s.p,p,{vx:0,vy:0});

test("the semantic map supplies route, blocked curbs, and all contract markers",()=>{
  assert.equal(map.pass(-1,0),false);
  assert.equal(map.pass(30,558),false);
  assert.equal(map.pass(225,218),false);
  for(const [x,y] of ROUTE) assert.equal(map.pass(x,y),true);
  for(const position of Object.values(map.zones)) assert.equal(map.pass(position.x,position.y),true);
  assert.deepEqual(Object.keys(map.zones).sort(),["convoy","enforcer","garage","spawn","sprint"]);
});
test("driving, drifting, nitro, ramming, and the pulse consume the expected resources",()=>{
  const s=create(map);
  tick(s,{x:1},.5);
  assert.ok(s.p.x>map.zones.spawn.x+35);
  tick(s,{x:1,drift:true,boost:true,ram:true,pulse:true});
  assert.deepEqual(s.events,["drift","boost","ram","pulse"]);
  assert.equal(s.energy,40);
  assert.ok(s.burst>0&&s.lunge>0);
  tick(s,{x:1,drift:true});
  assert.ok(s.energy>40);
});
test("garage upgrades and vanity selection cost only the advertised amounts",()=>{
  const s=create(map);
  tick(s,{x:-1},.55);
  tick(s,{},.3);
  assert.ok(Math.abs(s.p.y-map.zones.spawn.y)<1);
  assert.equal(nearby(s),"garage");
  assert.equal(buy(s,1),false);
  tick(s,{action:true});
  assert.equal(s.garage,true);
  assert.equal(buy(s,1),true);
  assert.equal(buy(s,0),false);
  assert.equal(buy(s,2),true);
  assert.equal(s.credits,50);
  assert.equal(s.hp,125);
  assert.equal(s.paint,1);
});
test("the three contracts pay out and completing all three wins",()=>{
  const s=create(map);
  put(s,map.zones.sprint); tick(s,{action:true});
  for(const [x,y] of ROUTE){put(s,{x,y});tick(s);}
  assert.equal(s.done.sprint,true);
  put(s,map.zones.convoy);tick(s,{action:true});
  for(const enemy of s.enemies){enemy.x=s.p.x+18; enemy.y=s.p.y;}
  tick(s,{pulse:true,ram:true},.2);
  assert.equal(s.done.convoy,true);
  put(s,map.zones.enforcer);tick(s,{action:true});
  tick(s,{pulse:true},10.2);
  assert.equal(s.done.enforcer,true);
  assert.equal(s.run,"won");
  assert.ok(s.score>=1100);
});
test("contract failure can retry; abandoning turf can lose and reset is clean",()=>{
  const s=create(map);
  put(s,map.zones.sprint);tick(s,{action:true});
  tick(s,{},20);
  assert.equal(s.active,null);
  assert.equal(s.run,"live");
  put(s,map.zones.enforcer);tick(s,{action:true});
  put(s,map.zones.spawn);tick(s,{},56);
  assert.equal(s.run,"lost");
  const reset=create(map);
  assert.equal(reset.run,"live");
  assert.equal(reset.score,0);
  assert.deepEqual(reset.done,{});
});
