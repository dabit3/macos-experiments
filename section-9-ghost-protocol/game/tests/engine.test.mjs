import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Engine } from '../src/engine.js';

const level = JSON.parse(readFileSync(new URL('../../assets/plan/level_data.json', import.meta.url)));
const frame = 1 / 60;
const quietLevel = { ...level, enemies: [], turrets: [] };
const advance = (game, frames, input) => {
  for (let n = 0; n < frames; n++) game.tick(frame, input);
};
const until = (game, condition, input, limit = 180) => {
  for (let n = 0; n < limit && !condition(); n++) game.tick(frame, input);
  assert.ok(condition(), JSON.stringify(game.hero));
};

test('run animation follows distance and emits both contact steps without sliding in place', () => {
  const sounds = [];
  const game = new Engine(quietLevel, { sound: (name) => sounds.push(name) });
  game.start();
  const h = game.hero;
  const seen = new Set();
  const contacts = [];
  for (let i = 0; i < 35; i++) {
    const count = sounds.length;
    game.tick(frame, { right: true });
    assert.equal(h.atlas, 'hero_run');
    seen.add(h.frame);
    if (sounds.length !== count) {
      assert.equal(game.footfalls.at(-1).kind, 'step');
      contacts.push(h.frame);
    }
  }
  assert.deepEqual([...seen], [0, 1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(contacts, [0, 4, 0]);
  game.tick(frame, { left: true });
  assert.equal(game.footfalls.at(-1).kind, 'skid');
  advance(game, 60);
  assert.equal(h.atlas, 'hero_idle');
  assert.equal(game.footfalls.length, 0);
});

test('coyote time and jump buffering accept near misses but reject expired input', () => {
  const open = { ...quietLevel, platforms: [{ x: 0, y: 400, width: 300, height: 8 },
    { x: 320, y: 460, width: 300, height: 8 }], blockers: [], vaultableWalls: [],
  spawn: { x: 296, y: 400 } };
  const game = new Engine(open);
  game.start();
  const h = game.hero;
  until(game, () => !h.grounded, { right: true });
  advance(game, 2, { right: true });
  game.tick(frame, { jump: true });
  assert.equal(h.frame, 0);
  assert.ok(h.vy < 0);
  until(game, () => h.frame === 1);
  h.x = 450;
  h.y = 433;
  h.vy = 180;
  game.tick(frame, { jump: true });
  assert.equal(h.frame, 3);
  until(game, () => h.grounded);
  assert.ok(game.footfalls.some(({ kind }) => kind === 'land'));
  game.tick(frame);
  assert.ok(h.vy < 0);
  h.y = 130;
  h.vy = 0;
  game.tick(frame, { jump: true });
  until(game, () => h.grounded);
  advance(game, 3);
  assert.ok(h.grounded);
});

test('security charges before firing, cloak cancels a charge, and a front parry returns the shot', () => {
  const custom = { ...quietLevel, blockers: [], vaultableWalls: [],
    enemies: [{ kind: 'guard', x: level.spawn.x + 230, y: level.spawn.y }] };
  const game = new Engine(custom);
  game.start();
  const guard = game.units[0];
  until(game, () => guard.charge);
  assert.equal(game.projectiles.length, 0);
  game.tick(frame, { cloak: true });
  assert.equal(guard.charge, null);
  advance(game, 18);
  assert.equal(game.projectiles.length, 0);
  game.tick(frame, { cloak: true });
  until(game, () => game.projectiles.length > 0);
  assert.equal(game.hero.hp, 100);
  until(game, () => game.projectiles[0].x - game.hero.x < 112);
  game.tick(frame, { katana: true });
  assert.equal(game.deflections, 1);
  assert.equal(game.hitStop, 0.045);
  assert.ok(game.projectiles[0].reflected && game.projectiles[0].vx > 0);
  until(game, () => guard.hp < 60);
  assert.equal(game.hero.hp, 100);

  game.start();
  game.tick(frame, { left: true });
  until(game, () => game.projectiles.length > 0);
  until(game, () => game.projectiles[0].x - game.hero.x < 112);
  game.tick(frame, { katana: true });
  assert.equal(game.deflections, 0);
  until(game, () => game.hero.hp < 100);
});

test('level geometry supports the two vaults and upper-tier route to extraction', () => {
  const sounds = [];
  const game = new Engine(quietLevel, { sound: (name) => sounds.push(name) });
  game.start();
  const h = game.hero;
  const sprint = (target) => until(game, () => h.x >= target, { right: true });
  const jumpAcross = (landingY) => {
    game.tick(frame, { right: true, jump: true });
    until(game, () => h.grounded && h.y === landingY, { right: true }, 75);
  };
  const vault = (landingY) => {
    game.tick(frame, { jump: true });
    assert.ok(h.vault);
    until(game, () => !h.vault);
    assert.equal(h.y, landingY);
  };
  sprint(734);
  vault(635);
  jumpAcross(635);
  sprint(1386);
  vault(415);
  jumpAcross(415);
  sprint(2055);
  jumpAcross(415);
  sprint(2759);
  jumpAcross(415);
  sprint(3654);
  assert.equal(game.sector().name, 'Extraction Core');
  assert.ok(game.canExtract());
  game.tick(frame, { hack: true });
  assert.equal(game.mode, 'victory');
  assert.ok(sounds.includes('sfx_vault'));
});

test('cloak burns charge, bladework breaks it, and SMG damages a visible guard', () => {
  const game = new Engine(level);
  game.start();
  game.tick(frame, { cloak: true });
  assert.ok(game.hero.cloak && game.hero.energy < 93);
  assert.equal(game.effects.at(-1).name, 'vfx_cloak');
  game.hero.x = 385;
  const guard = game.units.find(({ kind }) => kind === 'guard');
  game.tick(frame, { smg: true });
  assert.ok(!game.hero.cloak && guard.hp < 60);
  assert.equal(game.effects.at(-1).name, 'vfx_muzzle');
  game.hero.x = guard.x - 50;
  game.tick(frame, { katana: true });
  assert.equal(game.effects.at(-1).name, 'vfx_slash');
  assert.equal(guard.hp, 0);
  assert.equal(game.stats.takedowns, 1);
});

test('a katana kill triggers hit-stop, sparks and a directional lunge trail', () => {
  const game = new Engine(level);
  game.start();
  const guard = game.units.find(({ kind }) => kind === 'guard');
  game.hero.x = guard.x - 55;
  game.tick(frame, { katana: true });
  assert.equal(guard.hp, 0);
  assert.equal(guard.hitAt, game.time);
  assert.equal(game.hitStop, 0.045);
  assert.equal(game.sparks.length, 1);
  assert.equal(game.kick.x, 1);
  const start = game.hero.x;
  advance(game, 4, {});
  assert.ok(game.hero.x > start + 30);
  assert.equal(game.ghosts[0].x, start);
  advance(game, 24, {});
  assert.equal(game.ghosts.length + game.sparks.length, 0);
  game.start();
  assert.equal(game.hitStop, 0);
  assert.equal(game.kick, null);
});

test('an empty katana lunge stops at a wall without kill feedback', () => {
  const game = new Engine(quietLevel);
  game.start();
  const wall = level.vaultableWalls[0];
  game.hero.x = wall.x - 26;
  game.tick(frame, { katana: true });
  advance(game, 6, {});
  assert.equal(game.hero.x, wall.x - 18);
  assert.equal(game.hitStop, 0);
  assert.equal(game.sparks.length, 0);
  assert.equal(game.stats.takedowns, 0);
});

test('SMG hits a point-blank guard without moving the muzzle flash', () => {
  const game = new Engine(level);
  game.start();
  const guard = game.units.find(({ kind }) => kind === 'guard');
  game.hero.x = guard.x - 12;
  game.tick(frame, { smg: true });
  assert.equal(guard.hp, 38);
  assert.equal(game.traces[0].x, game.hero.x);
  assert.equal(game.effects[0].x, game.hero.x + 28);
});

test('SMG can aim behind the player while moving into a blocker', () => {
  const blocker = level.blockers[0];
  const guardX = blocker.x - 90;
  const game = new Engine({
    ...quietLevel,
    enemies: [{ kind: 'guard', x: guardX, y: level.spawn.y,
      patrol: { x: guardX - 30, width: 60 } }],
  });
  game.start();
  game.hero.x = blocker.x - 18;
  game.tick(frame, { right: true, smg: true, aimX: guardX, aimY: level.spawn.y - 47 });
  assert.equal(game.hero.x, blocker.x - 18);
  assert.equal(game.units[0].hp, 38);
});

test('breach only affects in-range security and requires charge', () => {
  const notices = [];
  const game = new Engine(level, { notify: (text) => notices.push(text) });
  game.start();
  game.tick(frame, { hack: true });
  assert.match(notices.at(-1), /No hackable/);
  game.hero.x = 480;
  game.hero.energy = 10;
  game.tick(frame, { hack: true });
  assert.match(notices.at(-1), /28 charge/);
  game.hero.energy = 100;
  game.tick(frame, { hack: true });
  const unit = game.units.find(({ id }) => id === game.hero.hackTarget);
  assert.ok(unit.kind === 'drone' || unit.kind === 'turret');
  assert.ok(unit.hackedUntil > game.time);
  assert.equal(game.hero.energy, 72);
  assert.equal(game.stats.hacks, 1);
  assert.equal(game.effects.at(-1).name, 'vfx_hack');
});

test('cover and cloak suppress detection, exposure engages security and HP can reach zero', () => {
  const game = new Engine(level);
  game.start();
  game.hero.x = 400;
  advance(game, 90);
  assert.equal(game.hero.cover, true);
  assert.equal(game.alert, 'GHOST');
  game.tick(frame, { cloak: true });
  game.hero.x = 540;
  advance(game, 60);
  assert.equal(game.alert, 'GHOST');
  assert.equal(game.hero.hp, 100);
  game.hero.hp = 1;
  game.tick(frame, { cloak: true });
  until(game, () => game.mode === 'lost', undefined, 90);
  assert.equal(game.hero.hp, 0);
  assert.ok(game.stats.alerts > 0);
});

test('falling into the district flood ends the run; redeployment resets state', () => {
  const game = new Engine(quietLevel);
  game.start();
  game.tick(frame, { drop: true });
  advance(game, 30);
  assert.equal(game.mode, 'lost');
  assert.equal(game.hero.hp, 0);
  game.start();
  assert.equal(game.mode, 'playing');
  assert.deepEqual([game.hero.x, game.hero.y, game.hero.hp], [level.spawn.x, level.spawn.y, 100]);
});
