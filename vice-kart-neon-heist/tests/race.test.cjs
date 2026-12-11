const assert = require("node:assert/strict");
const test = require("node:test");
require("../assets/processed/track.js");
require("../race.js");

const { Race, track, gatePositions, gateHalfWidth, nearest, onRoute, circuit, boostPads, surfaceAt } = globalThis.Vice;
const idle = { go: false, back: false, turn: 0, drift: false };
const dt = 1 / 90;

function green(seed) {
  const race = new Race();
  race.reset(seed);
  race.countdown = 0;
  return race;
}

test("ordered, forward checkpoint crossings produce three laps and a ranked result", () => {
  const race = green();
  const visit = (gate, wrongWay = false, approach = .25, lateral = 0) => {
    const point = gatePositions[gate];
    const angle = point.angle + (wrongWay ? Math.PI : 0);
    const x = point.x - approach * Math.cos(angle) - lateral * Math.sin(point.angle);
    const y = point.y - approach * Math.sin(angle) + lateral * Math.cos(point.angle);
    Object.assign(race.player, { x, y, speed: 45, move: angle, angle });
    race.update(dt, idle);
  };
  visit(2);
  visit(1, true);
  visit(1, false, .25, gateHalfWidth + 5);
  assert.equal(race.gate, 1);
  for (let lap = 1; lap <= 3; lap++) {
    assert.equal(race.lap, lap);
    for (const gate of [1, 2, 3, 4]) visit(gate);
    visit(0, false, 40);
    assert.equal(race.mode, "race");
    assert.equal(race.lap, lap);
    visit(0);
  }
  assert.equal(race.mode, "results");
  assert.ok(race.events.some(e => e.kind === "finalLap"));
  assert.equal(race.position, 1);
  assert.deepEqual(race.standings.map(r => r.position), [1,2,3,4,5,6,7,8]);
  assert.equal(race.standings[0].name, "You");
  assert.ok(race.standings.slice(1).every((row,i,others)=>row.estimated &&
    row.time>race.finishTime && (!i || row.time>=others[i-1].time)));
});

test("a slow forward crossing counts, but crossing the same gate backward does not", () => {
  const race = green();
  const gate = gatePositions[1];
  const cross = direction => {
    const angle = gate.angle + (direction < 0 ? Math.PI : 0);
    const x = gate.x - .04 * Math.cos(angle);
    const y = gate.y - .04 * Math.sin(angle);
    Object.assign(race.player, { x, y, speed: 8, angle, move: angle });
    race.update(dt, idle);
  };
  cross(-1);
  assert.equal(race.gate, 1);
  cross(1);
  assert.equal(race.gate, 2);
});

test("each item is consumed and triggers its effect", () => {
  const race = green();
  race.heat = 86;
  race.police.push(race.policeCar(race.near.s - 40, 0));
  for (let i = 0; i < 5; i++) {
    race.item = i;
    race.use();
    assert.equal(race.item, -1);
  }
  assert.ok(race.boost > 0);
  assert.ok(race.police[0].stun > 0);
  assert.equal(race.slicks.length, 1);
  assert.equal(race.heat, 53);
  assert.ok(race.jam > 0);
  assert.equal(race.drops.length, 1);
  race.use();
  assert.equal(race.effects.length, 5);
});

test("circuit centerline samples correspond to drivable plan pixels", () => {
  for (let s = 0; s < circuit; s += 13) {
    const { x, y } = onRoute(s);
    assert.ok(nearest(x, y).distance < .001);
    const gx = Math.floor(x / track.stride);
    const gy = Math.floor(y / track.stride);
    assert.ok(+track.mask[gy * track.width / track.stride + gx] >= 4);
  }
});

test("countdown locks the grid and a correctly timed launch grants boost", () => {
  for (const early of [false, true]) {
    const race = new Race();
    race.reset(832);
    const grid = {...race.player};
    while (race.countdown > 1) race.update(dt,{...idle,go:early});
    assert.deepEqual(race.player,grid);
    assert.equal(race.t,0);
    while (race.countdown > 0) race.update(dt,{...idle,go:true});
    assert.equal(race.boost > 0,!early);
  }
});

test("grid slots are drivable and leave clearance for the visual kart envelopes", () => {
  const race = new Race();
  const grid = [race.player,...race.rivals];
  for (const [i,car] of grid.entries()) {
    assert.ok(surfaceAt(car.x,car.y)>=4);
    for (const other of grid.slice(i+1)) {
      assert.ok(Math.hypot(other.x-car.x,other.y-car.y)>(i===0 ? 34 : 26)+26);
    }
  }
});

test("item boxes roll a seeded loadout and a boost pad grants speed", () => {
  const race = green(832);
  Object.assign(race.player, race.boxes[0]);
  race.update(dt,idle);
  assert.ok(race.roll > 0);
  assert.equal(race.item,-1);
  assert.ok(race.boxes[0].ready > race.t);
  while (race.roll > 0) race.update(dt,idle);
  assert.ok(race.item >= 0);
  Object.assign(race.player,boostPads[0]);
  race.update(dt,idle);
  assert.ok(race.boost > 0);
  assert.ok(race.events.some(e => e.kind === "pad"));
});

test("six complete transverse crate rows fit on the physical roadway", () => {
  const race = green(832);
  assert.equal(race.boxes.length,18);
  for (let i=0;i<race.boxes.length;i+=3) {
    const [left,center,right]=race.boxes.slice(i,i+3);
    assert.ok(Math.abs((left.x+right.x)/2-center.x)<.001);
    assert.ok(Math.abs((left.y+right.y)/2-center.y)<.001);
    for (const box of [left,center,right]) for (const dx of [-17,0,17]) for (const dy of [-17,0,17]) {
      assert.ok(surfaceAt(box.x+dx,box.y+dy)>=4);
    }
  }
});

test("a sustained drift charges all three tiers; releasing triggers mini-turbo", () => {
  const race = green();
  let highest = 0;
  for (let i=0; i<155; i++) {
    const road = onRoute(370);
    Object.assign(race.player,road,{speed:208,move:road.angle});
    race.update(dt,{...idle,go:true,turn:.85,drift:true});
    highest = Math.max(highest,race.tier);
  }
  assert.equal(highest,3);
  assert.deepEqual(race.events.filter(e => e.kind === "charge").map(e => e.id),[1,2,3]);
  race.update(dt,{...idle,go:true});
  assert.ok(race.boost > 1);
  assert.equal(race.driftSide,0);
});

test("trailing rivals catch up and police interfere on the course", () => {
  const race = green(832);
  const car = race.rivals[0];
  race.progress = car.progress + 800;
  car.speed = car.pace;
  race.updateRivals(dt);
  assert.ok(car.speed > car.pace);
  const police = race.policeCar(330,0);
  race.police.push(police);
  Object.assign(race.player,police,{speed:300});
  race.updateRivals(dt);
  assert.ok(race.player.speed < 300);
  assert.ok(race.events.some(e => e.kind === "policeHit"));
  race.lap = 3;
  race.updateRivals(dt);
  assert.equal(race.police.length,2);
});
