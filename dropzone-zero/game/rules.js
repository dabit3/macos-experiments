const keyOf = (x, z, side) => z * side + x

export function parseCells(pixels, width, height, legend) {
  const side = legend.cellsPerSide
  const meters = legend.metersPerCell
  if (width !== legend.imagePixels || height !== width || width % side || !(meters > 0) ||
      !Number.isInteger(side) || side < 1 || pixels.length !== width * height * 4) {
    throw new Error('Invalid semantic plan dimensions')
  }
  const palette = new Map(Object.entries(legend.surfaces).map(([id, info]) => [parseInt(info.color.slice(1), 16), { ...info, id }]))
  const cells = []
  const spawns = []
  for (let row = 0; row < side; row++) {
    for (let col = 0; col < side; col++) {
      const offset = 4 * (Math.floor((row + 0.5) * height / side) * width + Math.floor((col + 0.5) * width / side))
      const color = (pixels[offset] << 16) | (pixels[offset + 1] << 8) | pixels[offset + 2]
      const surface = palette.get(color)
      if (!surface || pixels[offset + 3] !== 255) throw new Error(`Unknown map color at ${col},${row}`)
      const cell = { ...surface, col, row, x: (col + 0.5 - side / 2) * meters, z: (row + 0.5 - side / 2) * meters }
      cells.push(cell)
      if (cell.actor) spawns.push(cell)
    }
  }
  if (spawns.filter(cell => cell.actor === 'player').length !== 1) throw new Error('Map needs exactly one player spawn')
  return { cells, spawns, side, meters, size: side * meters }
}

export function mergeObstacles(plan) {
  const { cells, side, meters } = plan
  const used = new Set()
  const obstacles = []
  for (const cell of cells) {
    const { col, row, id } = cell
    if (cell.kind !== 'obstacle' || used.has(keyOf(col, row, side))) continue
    const matches = (x, z) => x < side && z < side &&
      cells[keyOf(x, z, side)].id === id && !used.has(keyOf(x, z, side))
    let w = 1, d = 1
    while (matches(col + w, row)) w++
    while (Array.from({ length: w }, (_, dx) => matches(col + dx, row + d)).every(Boolean)) d++
    for (let dz = 0; dz < d; dz++) for (let dx = 0; dx < w; dx++) used.add(keyOf(col + dx, row + dz, side))
    obstacles.push({ ...cell, x: cell.x + (w - 1) * meters / 2, z: cell.z + (d - 1) * meters / 2,
      w: w * meters, d: d * meters, h: cell.heightMeters })
  }
  for (const cell of plan.spawns) {
    if (cell.elevationMeters) obstacles.push({ ...cell, id: 'vantage', w: meters, d: meters,
      h: cell.elevationMeters, material: cell.supportMaterial })
  }
  return obstacles
}

export function overlaps(x, z, radius, box) {
  const dx = Math.max(0, Math.abs(x - box.x) - box.w / 2)
  const dz = Math.max(0, Math.abs(z - box.z) - box.d / 2)
  return dx * dx + dz * dz < radius * radius
}

export const ENEMY_CLEARANCE = 2.8

function stopAtClearance(start, delta, center, offset) {
  if (Math.abs(offset) >= ENEMY_CLEARANCE || delta === 0) return delta
  const limit = Math.sqrt(ENEMY_CLEARANCE ** 2 - offset ** 2) + 0.00001
  const side = Math.sign(start - center)
  if (side * delta >= 0 || side === 0) return delta
  return side * Math.max(-Math.abs(delta), Math.min(0, limit - Math.abs(start - center)))
}

export function moveXZ(actor, dx, dz, obstacles, feet = 0, keepAway = []) {
  const hit = (x, z) => obstacles.some(box => feet < box.h - 0.001 && overlaps(x, z, actor.radius, box))
  for (const other of keepAway) dx = stopAtClearance(actor.x, dx, other.x, actor.z - other.z)
  if (!hit(actor.x + dx, actor.z)) actor.x += dx
  for (const other of keepAway) dz = stopAtClearance(actor.z, dz, other.z, actor.x - other.x)
  if (!hit(actor.x, actor.z + dz)) actor.z += dz
}

export function groundPathBlocked(from, goal, obstacles) {
  const dx = goal.x - from.x, dz = goal.z - from.z
  return obstacles.some(box => {
    if (from.y >= box.h - 0.001) return false
    const halfW = box.w / 2 + from.radius, halfD = box.d / 2 + from.radius
    const x = from.x - box.x, z = from.z - box.z
    if ((!dx && Math.abs(x) >= halfW) || (!dz && Math.abs(z) >= halfD)) return false
    const tx1 = dx ? (-halfW - x) / dx : -Infinity, tx2 = dx ? (halfW - x) / dx : Infinity
    const tz1 = dz ? (-halfD - z) / dz : -Infinity, tz2 = dz ? (halfD - z) / dz : Infinity
    return Math.max(0, Math.min(tx1, tx2), Math.min(tz1, tz2)) <
      Math.min(1, Math.max(tx1, tx2), Math.max(tz1, tz2))
  })
}

export function route(plan, from, goal, blockers) {
  const { side, meters, cells, size } = plan
  const cellIndex = ({ x, z }) => {
    const col = Math.floor((x + size / 2) / meters), row = Math.floor((z + size / 2) / meters)
    return col >= 0 && row >= 0 && col < side && row < side ? keyOf(col, row, side) : -1
  }
  const start = cellIndex(from), end = cellIndex(goal)
  if (start === end || start < 0 || end < 0) return null
  const queue = [start], prev = new Map([[start, -1]])
  for (let i = 0; i < queue.length; i++) {
    const { col, row } = cells[queue[i]]
    for (const [dx, dz] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
      if (col + dx < 0 || col + dx >= side || row + dz < 0 || row + dz >= side) continue
      const next = keyOf(col + dx, row + dz, side), cell = cells[next]
      if (prev.has(next) || cell.kind === 'hazard' || cell.kind === 'obstacle' || cell.elevationMeters ||
          blockers.some(box => overlaps(cell.x, cell.z, 0.55, box))) continue
      prev.set(next, queue[i])
      if (next === end) {
        let step = end
        while (prev.get(step) !== start) step = prev.get(step)
        return cells[step]
      }
      queue.push(next)
    }
  }
  return null
}

export const STORM_HOLD = 18
export const STORM_SHRINK = 100
export const stormRadius = time => 46 - 39 * Math.min(1, Math.max(0, (time - STORM_HOLD) / STORM_SHRINK))

export function damageVitals(vitals, damage, bypassShield = false) {
  const absorbed = bypassShield ? 0 : Math.min(vitals.shield, damage)
  vitals.shield -= absorbed
  vitals.health = Math.max(0, vitals.health - damage + absorbed)
}

export const outcome = (health, remaining) => health <= 0 ? 'defeat' : remaining === 0 ? 'victory' : null

export const compassOffset = (bearing, heading) => ((bearing - heading + 180) % 360 + 360) % 360 - 180

export function crosshairGap(walking, recoil, flashAge, ads, sprint) {
  return Math.max(3, (6 + walking * 8 + recoil * 4 + Math.max(0, 1 - flashAge / .15) * 6 + sprint * 5) * (1 - ads * .55))
}
