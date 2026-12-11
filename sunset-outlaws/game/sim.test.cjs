const test = require("node:test");
const assert = require("node:assert/strict");
const R = require("./race.js");
const active = (seed) => {
  const s = R.create(0, seed);
  s.phase = "race";
  return s;
};
const go = (s, seconds, input={go:true}) => {
  const events = [];
  for (let t=0;t<seconds;t+=.02) {
    R.step(s,input,.02);events.push(...s.events.filter(e=>e.id===0));
  }
  return events;
};

test("eight selectable karts are seeded and hold position through the capped countdown", () => {
  const s=R.create(6), grid=s.cars.map(c=>c.s);
  assert.equal(s.player.skin,6);
  assert.equal(new Set(s.cars.map(c=>c.skin)).size,8);
  R.step(s,{go:true},12);
  assert.equal(s.time,.05);
  assert.deepEqual(s.cars.map(c=>c.s),grid);
  assert.equal(go(s,3.02).some(e=>e.type==="go"),true);
  assert.equal(s.phase,"race");
});

test("a held hop-and-drift charges through blue, orange, purple and releases a turbo", () => {
  const s=active();
  Object.assign(s.player,{speed:29,lane:-3,s:45});
  const events=go(s,2.1,{go:true,steer:.47,drift:true});
  assert.deepEqual(events.filter(e=>e.type==="spark").map(e=>e.value),[1,2,3]);
  assert.equal(events[0].type,"hop");
  R.step(s,{go:true},.02);
  assert.equal(s.player.charge,0);
  assert.ok(s.player.boost>1.6);
  assert.equal(s.player.boostLevel,3);
  assert.equal(s.events.find(e=>e.type==="turbo"&&e.id===0).value,3);
});

test("pickup rolls deterministic items, rejects early fire, and launches shells", () => {
  function pickup() {
    const s=active(308), box=R.BOXES[0];
    Object.assign(s.player,{s:box.s-1,lane:box.lane,speed:31});
    R.step(s,{go:true},.02);
    assert.ok(s.player.roll>0&&s.pickups[0]>0);
    R.step(s,{go:true,use:true},.02);
    assert.ok(s.player.item!==null);
    return s;
  }
  const a=pickup(),b=pickup();
  assert.equal(a.player.item,b.player.item);
  a.player.item=1;
  go(a,1.1);
  const player=a.player, rival=a.cars[1];
  Object.assign(rival,{s:player.s+6,lane:player.lane,shield:0,speed:14});
  go(a,.22,{go:true,use:true});
  assert.equal(player.item,null);
  assert.ok(rival.spin>0);
});

test("the star blocks hits, oil is dropped behind, and soda boosts", () => {
  const s=active(), p=s.player;
  Object.assign(p,{item:4,s:70,lane:0,speed:27});
  R.step(s,{go:true,use:true},.02);
  assert.ok(p.shield>5);
  s.shots.push({owner:1,item:0,s:p.s-2,lane:p.lane,speed:57,life:2});
  go(s,.12);
  assert.equal(p.spin,0);
  p.item=3;
  R.step(s,{go:true,use:true},.02);
  assert.ok(s.shots.some(q=>q.item===3&&q.s<p.s));
  go(s,.04);
  p.item=2;
  R.step(s,{go:true,use:true},.02);
  assert.ok(p.boost>1.5);
});

test("coins, pads, and ramp tricks award their corresponding race advantages", () => {
  const s=active(),p=s.player,coin=R.COINS[0],pad=R.PADS[0],ramp=R.RAMPS[0];
  Object.assign(p,{s:coin.s-1,lane:coin.lane,speed:29,money:9});
  R.step(s,{go:true},.02);
  assert.equal(p.money,10);
  Object.assign(p,{s:pad.s-1,lane:pad.lane});
  R.step(s,{go:true},.02);
  assert.ok(p.boost>1);
  Object.assign(p,{s:ramp.s-1,lane:ramp.lane,boost:0});
  R.step(s,{go:true},.02);
  assert.ok(p.air>.8);
  R.step(s,{go:true,drift:true},.02);
  assert.equal(p.trick,true);
  go(s,.9);
  assert.ok(p.boost>.7);
});

test("three ordered lap splits finish the race and preserve eight unique positions", () => {
  const s=R.create();
  go(s,3.01);
  assert.ok(s.cars.some(c=>c.id!==0&&c.s>s.player.s));
  for(let i=0;i<7000&&s.player.finish===null;i++) R.step(s,{go:true},.02);
  assert.ok(s.player.finish!==null);
  assert.equal(s.player.lap,3);
  assert.equal(s.player.lapTimes.length,3);
  assert.ok(Math.abs(s.player.finish-s.player.lapTimes.reduce((a,b)=>a+b,0))<.001);
  assert.deepEqual(s.cars.map(c=>c.place).sort((a,b)=>a-b),[1,2,3,4,5,6,7,8]);
  assert.equal(R.create().player.finish,null);
});

test("results wait for every racer to physically cross the finish line", () => {
  const s=R.create(4);
  go(s,3.01);
  s.player.s=R.LAPS*R.LENGTH-.1;
  s.player.speed=28;
  s.player.lap=R.LAPS;
  R.step(s,{go:true},.02);
  assert.equal(s.phase,"finish");
  assert.ok(s.cars.slice(1).every(c=>c.finish===null));
  for(let i=0;i<5000&&s.phase!=="complete";i++)R.step(s,{},.02);
  assert.equal(s.phase,"complete");
  const ordered=s.cars.slice().sort((a,b)=>a.place-b.place);
  assert.ok(ordered.every((c,i)=>Number.isFinite(c.finish)&&c.s>=R.LAPS*R.LENGTH&&(!i||c.finish>ordered[i-1].finish)));
  assert.ok(ordered.every(c=>Math.abs(c.finish-c.lapTimes.reduce((total,split)=>total+split,0))<.001));
});

test("each split includes the entire driven lap, including the final lap", () => {
  const s=R.create(), p=s.player, crossings=[0];
  go(s,3.01);
  for(let i=0;i<7000&&p.finish===null;i++){
    const before=p.s, time=s.clock, line=R.LENGTH*crossings.length;
    R.step(s,{go:true},.02);
    if(before<line&&p.s>=line)crossings.push(time+.02*(line-before)/(p.s-before));
  }
  assert.equal(crossings.length,4);
  p.lapTimes.forEach((split,i)=>{
    assert.ok(split>R.LENGTH/47);
    assert.ok(Math.abs(split-(crossings[i+1]-crossings[i]))<1e-9);
  });
  assert.equal(p.lapTimes.length,3);
});

test("a Star hits a lapped rival at the physically overlapping course position", () => {
  const s=R.create();
  s.phase="race";
  const [player,rival]=s.cars;
  player.s=R.LENGTH+65; rival.s=65; player.lane=rival.lane=0; player.shield=3;
  R.step(s,{go:true},.02);
  assert.ok(rival.spin>0);
});

test("tapping drift again mid-hop does not restart airtime", () => {
  const s=R.create(),p=s.player;
  s.phase="race";p.speed=22;
  R.step(s,{go:true,drift:true},.02);
  R.step(s,{go:true},.02);
  const remaining=p.air;
  R.step(s,{go:true,drift:true},.02);
  assert.ok(p.air<remaining);
  assert.ok(!s.events.some(e=>e.id===0&&e.type==="hop"));
});
