import { deepEqual, equal, ok, throws } from 'node:assert/strict'
import { test } from 'node:test'
import { compassOffset, crosshairGap, damageVitals, ENEMY_CLEARANCE, groundPathBlocked, mergeObstacles, moveXZ, outcome, overlaps, parseCells, route, stormRadius } from './rules.js'

const legend = {
  cellsPerSide: 3, metersPerCell: 2, imagePixels: 3,
  surfaces: {
    ground: { color: '#626262', kind: 'floor' },
    wall: { color: '#000000', kind: 'obstacle', heightMeters: 3 },
    player: { color: '#111111', kind: 'spawn', actor: 'player' },
    sniper: { color: '#222222', kind: 'spawn', actor: 'sniper', elevationMeters: 1.1, supportMaterial: 'wall' },
  },
}
const pixels = new Uint8ClampedArray([0, 0, 98, 17, 98, 98, 34, 98, 98].flatMap(v => [v, v, v, 255]))

test('semantic plan centers cells, merges obstacles, and preserves spawn elevations', () => {
  const map = parseCells(pixels, 3, 3, legend)
  deepEqual(map.spawns.map(({ actor, x, z }) => [actor, x, z]), [['player', -2, 0], ['sniper', -2, 2]])
  deepEqual(mergeObstacles(map).map(({ id, w, h, d }) => [id, w, h, d]), [['wall', 4, 3, 2], ['vantage', 2, 1.1, 2]])
})

test('semantic plan rejects dimensions, unknown and transparent colors, and missing spawn', () => {
  throws(() => parseCells(pixels, 2, 3, legend), /dimensions/)
  for (const rgb of [[77, 77, 77, 255], [0, 0, 0, 0], [98, 98, 98, 255]]) {
    const changed = pixels.slice()
    changed.set(rgb, 12)
    throws(() => parseCells(changed, 3, 3, legend), /color|player spawn/)
  }
})

test('wall collisions allow sliding and jumping above low cover', () => {
  const actor = { x: -1.5, z: 0, radius: 0.43 }
  const wall = { x: 0, z: 0, w: 1, d: 4, h: 1 }
  ok(overlaps(-0.8, 0, actor.radius, wall))
  moveXZ(actor, 1, 0.2, [wall])
  deepEqual(actor, { x: -1.5, z: 0.2, radius: 0.43 })
  moveXZ(actor, 1, 0, [wall], 1.1)
  equal(actor.x, -0.5)
  moveXZ(actor, 1, 0, [])
  equal(actor.x, 0.5)
})

test('arena routes around obstacles and avoids a deployed barrier', () => {
  const plan = parseCells(pixels, 3, 3, legend)
  equal(route(plan, { x: -2, z: 0 }, { x: 2, z: 0 }, []).x, 0)
  equal(route(plan, { x: -2, z: 0 }, { x: 2, z: 0 }, [{ x: 0, z: 0, w: 1, d: 1 }]), null)
  equal(route(plan, { x: -2, z: 0 }, { x: -2, z: 0 }, []), null)
})

test('ground pursuit needs a detour when a low barricade blocks a clear firing lane', () => {
  const openLane = pixels.slice()
  openLane.set([98, 98, 98, 255], 24)
  const plan = parseCells(openLane, 3, 3, legend)
  const enemy = { x: -2, y: 0, z: 0, radius: 0.49 }
  const player = { x: 2, z: 0 }
  const barricade = { x: 0, z: 0, w: 1, d: 1, h: 1.1 }
  equal(groundPathBlocked(enemy, player, [barricade]), true)
  const next = route(plan, enemy, player, [barricade])
  deepEqual([next.x, next.z], [-2, 2])
  equal(groundPathBlocked(enemy, player, []), false)
  equal(groundPathBlocked({ ...enemy, y: 1.2 }, player, [barricade]), false)
  equal(groundPathBlocked({ ...enemy, z: 0.8 }, { ...player, z: 0.8 }, [barricade]), true)
  equal(groundPathBlocked({ ...enemy, z: 1 }, { ...player, z: 1 }, [barricade]), false)
  equal(groundPathBlocked(enemy, { x: -1, z: 0 }, [barricade]), false)
})

test('Breacher and player cannot cross the camera-safe gap even while sprinting into each other', () => {
  const player = { x: 0, z: 0, radius: 0.42 }
  const breacher = { x: 10, z: 1.25, radius: 0.49 }
  const separation = () => Math.hypot(player.x - breacher.x, player.z - breacher.z)
  moveXZ(breacher, -30, 0, [], 0, [player])
  ok(separation() >= ENEMY_CLEARANCE && separation() < ENEMY_CLEARANCE + 0.01)
  for (let step = 0; step < 30; step++) {
    moveXZ(player, 0.8, 0.2, [], 2, [breacher])
    moveXZ(breacher, -0.6, -0.3, [], 0, [player])
    ok(separation() >= ENEMY_CLEARANCE)
  }
  const before = separation()
  moveXZ(breacher, 1, 0, [], 0, [player])
  ok(separation() > before)
  const wall = { x: breacher.x + 1, z: breacher.z, w: 1, d: 2, h: 2 }
  const at = breacher.x
  moveXZ(breacher, 1, 0, [wall], 0, [player])
  equal(breacher.x, at)
})

test('storm waits, closes, and stops; outcomes respect shield bypass and zero hostiles', () => {
  equal(stormRadius(0), 46)
  equal(stormRadius(18), 46)
  equal(stormRadius(68), 26.5)
  equal(stormRadius(200), 7)
  const vitals = { health: 100, shield: 75 }
  damageVitals(vitals, 15)
  deepEqual(vitals, { health: 100, shield: 60 })
  damageVitals(vitals, 7, true)
  deepEqual(vitals, { health: 93, shield: 60 })
  equal(outcome(vitals.health, 1), null)
  equal(outcome(vitals.health, 0), 'victory')
  damageVitals(vitals, 200)
  equal(outcome(vitals.health, 0), 'defeat')
})

test('combat HUD wraps compass bearings and expands and tightens the reticle', () => {
  equal(compassOffset(0, 0), 0)
  equal(compassOffset(2, 359), 3)
  equal(compassOffset(359, 722), -3)
  equal(compassOffset(180, 0), -180)
  const neutral = crosshairGap(0, 0, 1, 0, 0)
  equal(neutral, 6)
  ok(crosshairGap(1, 1, 0, 0, 1) > neutral)
  equal(crosshairGap(0, 0, 1, 1, 0), 3)
  ok(crosshairGap(1, 1, 0, 1, 0) < crosshairGap(1, 1, 0, 0, 0))
})
