import assert from "node:assert/strict";
import test from "node:test";
import { BLADE_CHARGE, Game, LIMIT, QUOTA, WORM_LANE, distance } from "../src/game.js";
import { decodePlan } from "../src/world.js";

function fixture(options = {}) {
  const sounds = [];
  const game = new Game({
    playerSpawn: { x: 30, y: 30 },
    enemySpawns: [{ x: 90, y: 90 }, { x: 8, y: 80 }, { x: 68, y: 69 }, { x: 97, y: 10 }],
    nodes: [], pads: [],
    surface: () => "walkable_sand",
    passable: () => true,
    ...options,
  }, { play: (name) => sounds.push(name) });
  game.reset();
  return { game, sounds };
}

function step(game, seconds) {
  for (let t = 0; t < seconds - .0001; t += .05) game.update(Math.min(.05, seconds - t));
}

test("semantic pixels determine terrain, connected marker centroids, and invalid plans", () => {
  const surfaces = ["walkable_sand", "deep_open_sand", "rock_outcrop", "monolith_wall",
    "spice_vein", "thumper_pad", "player_spawn", "enemy_spawn"];
  const legend = Object.fromEntries(surfaces.map((type, id) => [type, [id, id + 20, id + 100]]));
  const row = [0, 1, 2, 3, 4, 4, 5, 6, 7];
  const data = new Uint8Array(row.flatMap((id) => [...legend[surfaces[id]], 255]));
  const world = decodePlan(data, row.length, 1, legend);
  assert.equal(world.surface(16, 50), "deep_open_sand");
  assert.equal(world.surface(-1, 50), "outside");
  assert.equal(world.passable(28, 50), false);
  assert.equal(world.passable(40, 50), false);
  assert.equal(world.passable(88, 50), true);
  assert.equal(world.nodes.length, 1);
  assert.deepEqual(world.nodes[0], { x: 500 / 9, y: 50 });
  assert.throws(() => decodePlan(data.slice(4), row.length, 1, legend), /dimensions/);
  data[0] = 99;
  assert.throws(() => decodePlan(data, row.length, 1, legend), /Unmapped/);
});

test("tap deflects, and a deliberate strike pierces a shield", () => {
  const { game, sounds } = fixture();
  const [trooper] = game.enemies;
  game.enemies = [trooper];
  Object.assign(trooper, { x: 34, y: 30, recovery: 4, stagger: 4 });
  game.press("blade", trooper);
  game.release("blade");
  step(game, .1);
  assert.equal(trooper.hp, trooper.stats.hp);
  assert.deepEqual(sounds, ["shield_bash"]);
  assert.equal(game.effects[0].type, "shield");
  step(game, .25);
  game.press("blade", trooper);
  step(game, .4);
  game.release("blade");
  step(game, .2);
  assert.equal(game.kills, 1);
  assert.equal(game.enemies.length, 0);
  assert.equal(sounds.at(-1), "slow_blade");
});

test("bash staggers foes and reflects darts; dash grants invulnerability", () => {
  const { game } = fixture();
  const [trooper] = game.enemies;
  game.enemies = [trooper];
  Object.assign(trooper, { x: 35, y: 30, windup: .1 });
  game.darts.push({ x: 33, y: 30, dir: { x: -1, y: 0 }, life: 1.25, friendly: false });
  game.press("bash");
  assert.equal(trooper.windup, 0);
  assert.ok(trooper.stagger > 0);
  step(game, .05);
  assert.equal(game.darts[0].friendly, true);
  assert.equal(game.darts[0].dir.x, 1);
  const start = { ...game.player };
  game.setMove(1, 0);
  game.press("dash");
  game.damage(130, "Ignored while dashing", true);
  step(game, .2);
  assert.equal(game.player.hp, 100);
  assert.ok(distance(start, game.player) > 8);
});

test("a heavy lance hits only in its locked forward warning cone", () => {
  for (const [x, y, hit] of [[34, 31, true], [26, 30, false], [33, 33, false]]) {
    const { game } = fixture();
    const heavy = game.enemies.find(({ kind }) => kind === "trooper_heavy");
    game.enemies = [heavy];
    Object.assign(heavy, { x: 30, y: 30, recovery: 0 });
    Object.assign(game.player, { x: 34, y: 30 });
    step(game, .05);
    assert.ok(heavy.windup > 0);
    Object.assign(game.player, { x, y });
    step(game, 1.1);
    assert.equal(game.player.hp < 100, hit, `player location ${x},${y}`);
  }
});

test("impact hitstop is 45 ms and applies only to a stagger or charged kill", () => {
  for (const [ability, hp, charged, paused] of [
    ["bash", 0, false, false], ["bash", 48, false, true],
    ["blade", 1, false, false], ["blade", 100, true, false], ["blade", 48, true, true],
  ]) {
    const { game } = fixture();
    const [enemy] = game.enemies;
    game.enemies = [enemy];
    Object.assign(enemy, { x: 34, y: 30, hp, vulnerable: 1, recovery: 10 });
    game.press(ability, enemy);
    if (ability === "blade") {
      if (charged) game.time = BLADE_CHARGE;
      game.release("blade");
      game.resolveBlade();
      assert.ok(game.effects.some((effect) => effect.text === (charged ? "-54" : "-18")));
    }
    assert.equal(game.hitstop, paused ? .045 : 0);
    const before = game.time;
    game.update(.04);
    assert.ok(Math.abs(game.time - before - (paused ? 0 : .04)) < 1e-8);
    game.update(.01);
    assert.ok(Math.abs(game.time - before - (paused ? .005 : .05)) < 1e-8);
    assert.equal(game.hitstop, 0);
  }
});

test("solid terrain blocks melee strikes, including lance sweeps", () => {
  const surfaces = ["walkable_sand", "deep_open_sand", "rock_outcrop", "monolith_wall",
    "spice_vein", "thumper_pad", "player_spawn", "enemy_spawn"];
  const legend = Object.fromEntries(surfaces.map((type, id) => [type, [id, id + 20, id + 100]]));
  const size = 200;
  for (const barrier of ["walkable_sand", "rock_outcrop", "monolith_wall"]) {
    const pixels = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const type = y === 0 && x < 4 ? surfaces[x + 4] : x === 63 ? barrier : "walkable_sand";
        pixels.set([...legend[type], 255], (y * size + x) * 4);
      }
    }
    const { passable } = decodePlan(pixels, size, size, legend);
    for (const kind of ["trooper_melee", "trooper_heavy"]) {
      const { game } = fixture({ passable });
      const enemy = game.enemies.find((trooper) => trooper.kind === kind);
      game.enemies = [enemy];
      Object.assign(enemy, { x: 33, y: 30, dir: { x: -1, y: 0 }, windup: .01 });
      step(game, .05);
      assert.equal(game.player.hp < 100, barrier === "walkable_sand", `${kind} through ${barrier}`);
    }
  }
});

test("melee troopers maneuver around cover before starting an attack", () => {
  const passable = (x, y, radius = .7) =>
    x + radius < 31 || x - radius > 31.5 || y + radius < 29.5;
  for (const kind of ["trooper_melee", "trooper_heavy"]) {
    const { game } = fixture({ passable });
    const enemy = game.enemies.find((trooper) => trooper.kind === kind);
    game.enemies = [enemy];
    Object.assign(enemy, { x: 32.5, y: 30, recovery: 0 });

    step(game, .05);
    assert.equal(enemy.windup, 0, kind);
    assert.ok(enemy.y < 30, kind);

    for (let i = 0; i < 40 && !enemy.windup; i++) step(game, .05);
    assert.ok(enemy.windup > 0, kind);
    assert.equal(game.clearMeleePath(enemy, game.player, distance(enemy, game.player)), true, kind);
  }
});

test("Wormsign grows on deep sand; a nearby pad lures the worm through enemies", () => {
  const { game, sounds } = fixture({ surface: () => "deep_open_sand", pads: [{ x: 33, y: 30 }] });
  game.setMove(1, 0);
  step(game, .17);
  game.setMove(0, 0);
  assert.ok(game.vibration > 2);
  game.press("thumper");
  assert.equal(game.thumper.x, 33);
  assert.equal(sounds.at(-1), "thumper_pulse");
  game.vibration = 100;
  const [target] = game.enemies;
  game.enemies = [target];
  Object.assign(target, { x: 34, y: 30, stagger: 12 });
  step(game, .1);
  assert.equal(game.worm.diverted, true);
  Object.assign(game.player, { x: 19, y: 43 });
  step(game, 3);
  assert.equal(game.diversions, 1);
  assert.equal(game.kills, 1);
  assert.equal(game.player.hp, 100);
});

test("the worm only kills inside the rendered warning lane", () => {
  const { halfLength, halfWidth } = WORM_LANE;
  for (const [dx, dy, expected] of [
    [halfLength - .1, halfWidth - .1, "defeat"],
    [halfLength + .1, 0, "playing"],
    [-halfLength - .1, 0, "playing"],
    [18.1, 0, "playing"],
    [0, halfWidth + .1, "playing"],
  ]) {
    const { game } = fixture();
    game.enemies.length = 0;
    game.player.dir = { x: 1, y: 0 };
    game.wakeWorm();
    game.player.x += dx;
    game.player.y += dy;
    step(game, 3.5);
    assert.equal(game.phase, expected, `player offset ${dx},${dy}`);
  }
});

test("auto harvest wins; time and an undiverted worm can end the siege", () => {
  const { game, sounds } = fixture({ nodes: [{ x: 30, y: 30 }] });
  game.enemies.length = 0;
  game.spice = QUOTA - 3;
  step(game, .4);
  assert.equal(game.phase, "victory");
  assert.equal(game.spice, QUOTA);
  assert.equal(sounds.at(-1), "spice_harvest");
  game.reset();
  game.update(30);
  assert.equal(game.time, .05);
  game.time = LIMIT - .01;
  game.update(.05);
  assert.equal(game.phase, "defeat");
  assert.match(game.reason, /extraction/);
  game.reset();
  game.vibration = 100;
  game.enemies.length = 0;
  step(game, 2.7);
  assert.equal(game.phase, "defeat");
  assert.match(game.reason, /Shai-Hulud/);
});
