const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { Mission, project, unproject, distance, pose } = require("./mission.js");

const world = { window: {} };
vm.runInNewContext(fs.readFileSync(require.resolve("../assets/processed/sector.js"), "utf8"), world);
const sector = world.window.SECTOR;
const run = (mission, seconds, controls) => {
  for (let i = 0; i < Math.ceil(seconds * 60); i++) {
    mission.update(1 / 60, typeof controls === "function" ? controls() : controls);
  }
};
const advanceToAmbush = m => {
  for (const clue of m.evidence) {
    Object.assign(m.player, { x: clue.x, y: clue.y });
    m.activate("scanner");
    if (m.phase === "investigate") run(m, 2.2);
  }
};

test("the map projects cleanly and blocking surfaces stop movement and bolts", () => {
  const m = new Mission(sector);
  assert.deepEqual(unproject(...project(73, 23)), { x: 73, y: 23 });
  assert(m.solid(65, 24));
  assert(!m.solid(65, 15));
  assert(!m.clearPath({ x: 65, y: 15 }, { x: 65, y: 34 }));
  assert(m.clearPath({ x: 60, y: 15 }, { x: 60, y: 34 }));
  const actor = { x: 65, y: 19 };
  m.move(actor, 0, 2);
  assert.equal(actor.y, 19);
  assert(!m.boltStep({ x: 65, y: 19, vx: 0, vy: 12, age: 0, ttl: 5 }, .3));
});

test("movement, EMP dash, and bolts cannot cut through a kiosk corner", () => {
  const m = new Mission(sector);
  const from = { x: 60.4, y: 19.6 }, to = { x: 60.7, y: 19.45 };
  assert(!m.solid(from.x, from.y));
  assert(!m.solid(to.x, to.y));
  assert(!m.clearPath(from, to));
  const a = { x: 60, y: 20 }, b = { x: 61, y: 19 };
  assert(!m.clearPath(a, b));
  assert(!m.clearPath(b, a));
  const actor = { ...from };
  m.move(actor, .3, -.15);
  assert.equal(actor.x, from.x);
  assert(Math.abs(actor.y - to.y) < 1e-9);
  Object.assign(m.player, from, { facing: [2 / Math.sqrt(5), -1 / Math.sqrt(5)] });
  m.activate("dash");
  m.update(Math.hypot(.3, .15) / 69);
  assert.equal(m.player.x, from.x);
  assert(Math.abs(m.player.y - to.y) < 1e-9);
  const bolt = { ...from, vx: 18, vy: -9, age: 0, ttl: 1 };
  assert(!m.boltStep(bolt, 1 / 60));
});

test("scanner requires proximity and cooldown; three fragments spawn all three enemy types", () => {
  const m = new Mission(sector);
  m.activate("scanner");
  assert.equal(m.found, 0);
  const first = m.evidence[0];
  Object.assign(m.player, { x: first.x, y: first.y });
  m.activate("scanner");
  assert.equal(m.found, 0);
  run(m, 2.2);
  advanceToAmbush(m);
  assert.equal(m.found, 3);
  assert.equal(m.phase, "ambush");
  assert.deepEqual(new Set(m.enemies.map(e => e.type)), new Set(["stalker", "gunner", "warden"]));
});

test("the noodle arcade blocks travel and all field objectives are on the connected street", () => {
  const m = new Mission(sector);
  assert(m.solid(36, 41));
  const accessible = [m.exit, ...m.evidence, ...m.sector.markers.hostile.map(([x, y]) => ({x, y}))];
  for (const point of accessible) {
    assert(!m.solid(point.x, point.y));
    assert(m.route(m.player, point));
  }
});

test("a gunner behind a kiosk routes around it rather than firing into it", () => {
  const m = new Mission(sector);
  Object.assign(m.player, { x: 30, y: 47 });
  m.ambush();
  const gunner = m.enemies.find(e => e.type === "gunner");
  Object.assign(gunner, { x: 30, y: 64, stun: 0, attack: 0 });
  m.enemies = [gunner];
  run(m, 1 / 60);
  assert.equal(m.bolts.length, 0);
  run(m, 4);
  assert(m.clearPath(m.player, gunner));
  assert(m.player.health < 100);
});

test("blaster and EMP can clear the ambush; winning requires reaching extraction", () => {
  const m = new Mission(sector);
  advanceToAmbush(m);
  const p = m.player;
  Object.assign(p, { x: 73, y: 66 });
  const origin = { x: p.x, y: p.y };
  const close = m.enemies[0];
  Object.assign(close, { x: p.x + 5, y: p.y, stun: 100 });
  m.activate("dash");
  assert.equal(close.health, 1);
  assert(close.stun > 1);
  run(m, .3);
  assert(distance(p, origin) > 9);
  for (const enemy of [...m.enemies]) {
    m.enemies.forEach(e => { e.stun = 600; });
    Object.assign(p, origin);
    Object.assign(enemy, { x: p.x + 4, y: p.y + 3 });
    run(m, (enemy.health + 1) * .26, { acts: ["blaster"], aim: enemy });
  }
  assert.equal(m.down, 6);
  assert.equal(m.phase, "extract");
  Object.assign(p, m.exit);
  run(m, 1 / 60);
  assert.equal(m.phase, "won");
});

test("a blaster hit does not shorten an active EMP stun", () => {
  const m = new Mission(sector);
  Object.assign(m.player, { x: 21, y: 23 });
  m.ambush();
  const warden = m.enemies.find(e => e.type === "warden");
  Object.assign(warden, { x: 24, y: 23 });
  m.enemies = [warden];
  m.activate("dash");
  const stun = warden.stun, health = warden.health;
  assert(stun > 1);
  m.activate("blaster", warden);
  assert(!m.boltStep(m.bolts[0], 1 / 60));
  assert.equal(warden.health, health - 1);
  assert.equal(warden.stun, stun);
});

test("patches are limited, and hostile damage can end the mission", () => {
  const m = new Mission(sector);
  m.hurt(40);
  m.activate("patch");
  assert.equal(m.player.health, 96);
  assert.equal(m.player.patches, 1);
  m.hurt(40);
  assert.equal(m.player.health, 96);
  run(m, 1.1);
  m.hurt(51);
  m.activate("patch");
  assert.equal(m.player.health, 81);
  assert.equal(m.player.patches, 0);
  run(m, 1.1);
  m.hurt(100);
  assert.equal(m.phase, "lost");
  assert.equal(new Mission(sector).player.health, 100);
});

test("a telegraphed gunner shot keeps its original aim", () => {
  const m = new Mission(sector);
  m.ambush();
  const gunner = m.enemies.find(e => e.type === "gunner");
  m.enemies = [gunner];
  Object.assign(gunner, { x: 21, y: 23, stun: 0, attack: 0 });
  Object.assign(m.player, { x: 29, y: 23 });
  m.enemyStep(gunner, 1 / 60);
  assert(gunner.telegraph > 0);
  assert.equal(m.bolts.length, 0);
  m.player.y += 6;
  m.enemyStep(gunner, .4);
  assert.equal(m.bolts.length, 1);
  assert.equal(m.bolts[0].vx, 27);
  assert.equal(m.bolts[0].vy, 0);
});

test("blaster impacts recoil, freeze briefly, and leave a fallen sprite on death", () => {
  const m = new Mission(sector);
  m.ambush();
  const stalker = m.enemies[0];
  Object.assign(m.player, { x: 21, y: 23 });
  Object.assign(stalker, { x: 24, y: 23, health: 1 });
  m.enemies = [stalker];
  m.activate("blaster", stalker);
  assert(!m.boltStep(m.bolts[0], 1 / 60));
  assert(stalker.x > 24);
  assert(m.hitStop > 0);
  assert.equal(m.fallen[0].gone, true);
  assert.equal(m.effects.at(-1).id, "death");
});

test("the results accuracy counts successful blaster shots, not EMP damage or cooldown inputs", () => {
  const m = new Mission(sector);
  m.ambush();
  const target = m.enemies.find(e => e.type === "warden");
  Object.assign(m.player, { x: 21, y: 23 });
  Object.assign(target, { x: 24, y: 23 });
  m.enemies = [target];
  m.activate("dash");
  m.activate("blaster", target);
  m.activate("blaster", target);
  run(m, 1 / 60);
  assert.deepEqual([m.shots, m.hits], [1, 1]);
  run(m, .3);
  m.activate("blaster", { x: 12, y: 23 });
  run(m, 1);
  assert.deepEqual([m.shots, m.hits], [2, 1]);
  const fresh = new Mission(sector);
  assert.deepEqual([fresh.shots, fresh.hits], [0, 0]);
});

test("locomotion ramps up, samples all eight stride poses, and stops cycling at walls", () => {
  const m = new Mission(sector), p = m.player;
  Object.assign(p, { x: 45, y: 45 });
  const origin = { ...p }, frames = new Set();
  m.update(1 / 60, { move: [1, 0] });
  assert(distance(p, origin) < 22 / 60);
  for (let i = 0; i < 60; i++) {
    m.update(1 / 60, { move: [1, 0] });
    const col = pose(p, m.time);
    if (col >= 4 && col < 12) frames.add(col);
  }
  assert.equal(frames.size, 8);
  const moving = { ...p };
  m.update(1 / 60);
  assert(distance(p, moving) > 0);
  run(m, .4);
  assert(!p.moving);
  Object.assign(p, { x: 65, y: 19 });
  const stride = p.stride;
  m.step(p, 0, 2, 1 / 60, "detective");
  assert.equal(p.y, 19);
  assert.equal(p.stride, stride);
  assert(!p.moving);
  assert(pose(p, m.time) < 4);
});
