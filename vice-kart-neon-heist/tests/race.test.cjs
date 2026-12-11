const assert = require("node:assert/strict");
const test = require("node:test");
require("../assets/processed/track.js");
require("../race.js");

const { Race, track, gatePositions, gateHalfWidth, nearest, onRoute, circuit } = globalThis.Vice;
const idle = { go: false, back: false, turn: 0, drift: false };
const dt = 1 / 90;

test("ordered, forward checkpoint crossings produce two laps and a win", () => {
  const race = new Race();
  race.reset();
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
  for (let lap = 1; lap <= 2; lap++) {
    assert.equal(race.lap, lap);
    for (const gate of [1, 2, 3, 4]) visit(gate);
    visit(0, false, 40);
    assert.equal(race.mode, "race");
    assert.equal(race.lap, lap);
    visit(0);
  }
  assert.equal(race.mode, "win");
});

test("a slow forward crossing counts, but crossing the same gate backward does not", () => {
  const race = new Race();
  race.reset();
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

test("charges trigger an actual boost, stun, oil trap and heat drop", () => {
  const race = new Race();
  race.reset();
  race.heat = 86;
  race.enemies.push(race.enemy(0, race.near.s - 40, 0));
  for (let i = 0; i < 4; i++) race.fire(i);
  assert.deepEqual(race.inventory, [0, 0, 0, 0]);
  assert.ok(race.boost > 0);
  assert.ok(race.enemies[0].stun > 0);
  assert.equal(race.slicks.length, 1);
  assert.equal(race.heat, 41);
  assert.ok(race.jam > 0);
  race.fire(0);
  assert.equal(race.effects.length, 4);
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

test("timer and hull depletion both end the race", () => {
  for (const [field, reason] of [["remaining", "TIME EXPIRED"], ["hull", "INTERCEPTED"]]) {
    const race = new Race();
    race.reset();
    race[field] = 0;
    race.update(dt, idle);
    assert.equal(race.mode, "lose");
    assert.equal(race.bust, reason);
  }
});
