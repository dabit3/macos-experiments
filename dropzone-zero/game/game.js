import * as T from 'three'
import { buildArena, buildAtmosphere, buildStorm, coverMesh } from './arena.js'
import { CombatFX, healthBar, makeView, SHIELDS, setFrame, WEAPONS } from './effects.js'
import { damageVitals, groundPathBlocked, moveXZ, outcome, overlaps, route, stormRadius } from './rules.js'

const UP = new T.Vector3(0, 1, 0)
const EYE = 1.7
const MAX_COVER = 2
const COVER_CHARGE = 9
const AI = {
  trooper: { hp: 68, speed: 3.25, range: 26, standoff: 6, color: 0x80cfff, scale: 2.42, damage: 7, accuracy: 0.54 },
  breacher: { hp: 117, speed: 4.35, range: 9, standoff: 3.4, color: 0xff9d4e, scale: 2.53, damage: 18, accuracy: 0.78 },
  sniper: { hp: 70, speed: 2.6, range: 55, standoff: 9.5, color: 0xe298ff, scale: 2.45, damage: 29, accuracy: 0.86 },
}

function bounds(block) {
  return new T.Box3(
    new T.Vector3(block.x - block.w / 2, 0, block.z - block.d / 2),
    new T.Vector3(block.x + block.w / 2, block.h, block.z + block.d / 2),
  )
}

function disposeGroup(group) {
  for (const mesh of group.children) mesh.geometry.dispose()
  group.children[0].material.dispose()
  group.removeFromParent()
}

export class Game {
  constructor(canvas, arena, effects, sound, ui) {
    this.canvas = canvas
    this.arena = arena
    this.effects = effects
    this.sound = sound
    this.ui = ui
    this.scene = new T.Scene()
    this.camera = new T.PerspectiveCamera(67, 1, 0.055, 205)
    this.camera.rotation.order = 'YXZ'
    this.renderer = new T.WebGLRenderer({ canvas, antialias: true })
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.65))
    this.renderer.toneMapping = T.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.05
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = T.PCFShadowMap
    this.renderer.shadowMap.needsUpdate = true
    this.renderer.autoClear = false
    this.terrain = buildArena(this.scene, arena).map(block => ({ ...block, box: bounds(block) }))
    this.storm = buildStorm(this.scene)
    this.atmosphere = buildAtmosphere(this.scene, arena)
    this.combat = new CombatFX(this.scene)
    this.view = makeView(effects)
    this.light = new T.PointLight(0xffcb77, 0, 13)
    this.scene.add(this.light)
    this.keys = new Set()
    this.covers = []
    this.enemies = []
    this.beams = []
    this.lobbyTime = 0
    this.reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches
    this.phase = 'ready'
    this.reset()
    this.controls()
    this.resize()
    addEventListener('resize', () => this.resize())
    let last = performance.now()
    const loop = now => {
      let dt = Math.min(0.25, (now - last) / 1000)
      last = now
      if (this.phase === 'live') {
        while (dt > 0.0001 && this.phase === 'live') {
          const step = Math.min(0.05, dt)
          this.tick(step)
          dt -= step
        }
        this.draw()
      } else if (this.phase === 'ready') {
        this.lobbyTime += dt
        this.lobbyPose()
        this.draw()
      } else if (this.needsDraw) this.draw()
      requestAnimationFrame(loop)
    }
    requestAnimationFrame(loop)
  }

  reset() {
    for (const e of this.enemies) {
      e.mesh.removeFromParent()
      e.mesh.geometry.dispose()
      this.removeBeam(e.laser)
      e.bar.removeFromParent()
      for (const mesh of e.bar.children) {
        mesh.geometry.dispose()
        mesh.material.dispose()
      }
    }
    for (const b of this.beams) this.removeBeam(b.line)
    if (this.covers.length) this.renderer.shadowMap.needsUpdate = true
    for (const c of this.covers) disposeGroup(c.mesh)
    this.covers = []
    this.beams = []
    this.combat.reset()
    const spawn = this.arena.plan.spawns.find(cell => cell.actor === 'player')
    this.player = { x: spawn.x, z: spawn.z, y: 0, vy: 0, grounded: true, radius: 0.42,
      health: 100, shield: SHIELDS, yaw: 0, pitch: 0, walking: 0 }
    this.enemies = this.arena.plan.spawns.filter(cell => cell.actor !== 'player').map((cell, i) => {
      const kind = cell.actor, ai = AI[kind]
      const mesh = new T.Mesh(new T.PlaneGeometry(ai.scale, ai.scale), this.effects.enemies[kind])
      mesh.position.set(cell.x, (cell.elevationMeters ?? 0) + ai.scale * 0.44, cell.z)
      mesh.receiveShadow = true
      setFrame(mesh, this.effects.frames.idle)
      const laser = kind === 'sniper' ? this.line(0xef7dff) : null
      if (laser) laser.visible = false
      const bar = healthBar()
      this.scene.add(mesh, bar)
      return { kind, ai, x: cell.x, z: cell.z, y: cell.elevationMeters ?? 0, radius: 0.49, hp: ai.hp,
        mesh, laser, bar, cooldown: 6.8 + i * 0.35, mobilizeAt: 1.6 + i * 0.26, stagger: 0, firing: 0,
        charge: 0, burst: 0, sign: i % 2 ? -1 : 1, repath: 0,
        vx: 0, vz: 0, impulseX: 0, impulseZ: 0, gait: i * 1.97, walking: 0 }
    })
    this.loadout = WEAPONS.map(w => ({ ammo: w.capacity, reserve: w.reserve }))
    this.index = 0
    this.time = 0
    this.radius = stormRadius(0)
    this.stormTick = 0
    this.cooldown = 0
    this.reload = 0
    this.recoil = 0
    this.flashAge = 10
    this.hitAge = 10
    this.killAge = 10
    this.damageAge = 10
    this.damageBearing = null
    this.ads = this.sway = this.sprinting = 0
    this.aimHeld = this.aimToggle = false
    this.charges = MAX_COVER
    this.recharge = COVER_CHARGE
    this.coverRecharge = COVER_CHARGE
    this.shots = 0
    this.hits = 0
    this.deployments = 0
    this.hudClock = 0
    this.mouseDown = false
    this.keys.clear()
    this.camera.fov = 67
    this.camera.updateProjectionMatrix()
    this.cameraPose()
  }

  start() {
    if (this.phase === 'live') return
    this.reset()
    this.phase = 'live'
    this.ui.live()
    this.updateHud()
    this.sound.unlock().then(() => this.sound.cue('start'))
    this.sound.ambience(.11)
    this.lockPointer()
  }

  lockPointer() {
    if (document.pointerLockElement === this.canvas) return
    try {
      const pending = this.canvas.requestPointerLock?.()
      pending?.catch(() => {})
    } catch {
      // Arrow keys and F remain available without pointer lock.
    }
  }

  controls() {
    const prevent = new Set(['Space', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Enter'])
    addEventListener('keydown', event => {
      if (this.phase !== 'live') return
      if (prevent.has(event.code)) event.preventDefault()
      this.keys.add(event.code)
      if (event.repeat) return
      this.sound.unlock()
      if (event.code === 'Digit1') this.select(0)
      if (event.code === 'Digit2') this.select(1)
      if (event.code === 'Digit3') this.select(2)
      if (event.code === 'KeyR') this.beginReload()
      if (event.code === 'KeyQ' || event.code === 'KeyE') this.deployCover()
      if (event.code === 'KeyV' || event.code === 'KeyC') this.aimToggle = !this.aimToggle
    })
    addEventListener('keyup', event => this.keys.delete(event.code))
    addEventListener('blur', () => {
      this.keys.clear()
      this.mouseDown = false
      this.aimHeld = false
    })
    this.canvas.addEventListener('contextmenu', event => event.preventDefault())
    this.canvas.addEventListener('mousedown', event => {
      if (this.phase !== 'live') return
      this.sound.unlock()
      if (event.button === 2) {
        this.aimHeld = true
        this.lockPointer()
      }
      if (event.button === 0) {
        this.mouseDown = true
        this.fire()
        this.lockPointer()
      }
    })
    addEventListener('mouseup', event => {
      if (event.button === 0) this.mouseDown = false
      if (event.button === 2) this.aimHeld = false
    })
    document.addEventListener('pointerlockchange', () => {
      if (document.pointerLockElement === this.canvas) return
      this.mouseDown = this.aimHeld = false
    })
    document.addEventListener('mousemove', event => {
      if (this.phase !== 'live' || document.pointerLockElement !== this.canvas) return
      const sensitivity = .00235 * (1 - this.ads * .43)
      this.player.yaw -= event.movementX * sensitivity
      this.player.pitch = T.MathUtils.clamp(this.player.pitch - event.movementY * sensitivity, -1.25, 1.25)
      this.sway = T.MathUtils.clamp(this.sway - event.movementX * .035, -1, 1)
    })
  }

  resize() {
    const { clientWidth: width, clientHeight: height } = this.canvas
    this.camera.aspect = width / Math.max(1, height)
    this.camera.updateProjectionMatrix()
    this.view.resize(this.camera.aspect)
    this.renderer.setSize(width, height, false)
    this.needsDraw = true
  }

  cameraPose() {
    const p = this.player
    this.camera.position.set(p.x, p.y + EYE + Math.sin(this.time * 13) * p.walking * 0.028, p.z)
    this.camera.rotation.set(p.pitch + this.recoil * 0.012, p.yaw, 0)
    this.camera.updateMatrixWorld()
  }

  lobbyPose() {
    const angle = .43 + (this.reducedMotion ? 0 : this.lobbyTime * .037)
    this.camera.position.set(39 * Math.sin(angle), 14.6 + Math.cos(angle * 2) * 1.7, 39 * Math.cos(angle))
    this.camera.lookAt(-2, 7.4, -7)
    for (const e of this.enemies) e.mesh.rotation.y = Math.atan2(this.camera.position.x - e.x, this.camera.position.z - e.z)
  }

  movePlayer(dt, blockers) {
    const p = this.player, key = code => this.keys.has(code)
    const turn = Number(key('ArrowLeft')) - Number(key('ArrowRight'))
    const sensitivity = 1 - this.ads * .43
    p.yaw += turn * 1.95 * dt * sensitivity
    p.pitch = T.MathUtils.clamp(p.pitch + (Number(key('ArrowUp')) - Number(key('ArrowDown'))) * 1.55 * dt * sensitivity, -1.25, 1.25)
    this.sway = T.MathUtils.lerp(this.sway, turn * .67, 1 - Math.exp(-8 * dt))
    const forward = Number(key('KeyW')) - Number(key('KeyS'))
    const lateral = Number(key('KeyD')) - Number(key('KeyA'))
    const norm = Math.hypot(forward, lateral) || 1
    const sprint = forward > 0 && (key('ShiftLeft') || key('ShiftRight'))
    const aiming = (this.aimHeld || this.aimToggle) && !sprint && this.reload <= 0
    this.ads = T.MathUtils.lerp(this.ads, Number(aiming), 1 - Math.exp(-13 * dt))
    this.sprinting = T.MathUtils.lerp(this.sprinting, Number(sprint), 1 - Math.exp(-10 * dt))
    const fov = 67 - this.ads * (this.index === 2 ? 23 : 17) + this.sprinting * 4
    if (Math.abs(this.camera.fov - fov) > .015) {
      this.camera.fov = fov
      this.camera.updateProjectionMatrix()
    }
    const speed = (sprint ? 10.6 : 7.1 - this.ads * 2.75) * dt
    const sin = Math.sin(p.yaw), cos = Math.cos(p.yaw)
    const x = p.x, z = p.z
    moveXZ(p, (-forward * sin + lateral * cos) / norm * speed,
      (-forward * cos - lateral * sin) / norm * speed, blockers, p.y, this.enemies.filter(enemy => enemy.hp > 0))
    p.walking = T.MathUtils.lerp(p.walking, Math.min(1, Math.hypot(x - p.x, z - p.z) / (speed || 1)), 1 - Math.exp(-13 * dt))
    if (p.grounded && key('Space')) {
      p.vy = 6.8
      p.grounded = false
      this.keys.delete('Space')
    }
    const oldY = p.y
    p.vy -= 19.5 * dt
    p.y += p.vy * dt
    let floor = 0
    for (const box of blockers) {
      if (oldY >= box.h - 0.002 && overlaps(p.x, p.z, p.radius, box)) floor = Math.max(floor, box.h)
    }
    p.grounded = p.y <= floor
    if (p.grounded) {
      p.y = floor
      p.vy = 0
    }
    this.cameraPose()
  }

  select(index) {
    if (this.index === index) return
    this.index = index
    this.reload = 0
    this.cooldown = Math.max(0.15, Math.min(this.cooldown, 0.28))
    this.updateHud()
  }

  beginReload() {
    const w = WEAPONS[this.index], load = this.loadout[this.index]
    if (this.reload > 0 || load.ammo === w.capacity) return
    if (!load.reserve) {
      this.ui.notice('NO RESERVE AMMO')
      return
    }
    this.reload = w.reload
    this.sound.cue('reload')
    this.updateHud()
  }

  trace(origin, dir, maximum, targets = false) {
    const ray = new T.Ray(origin, dir)
    const point = new T.Vector3()
    let distance = maximum, target = null
    const check = (box, actor) => {
      if (!ray.intersectBox(box, point)) return
      const d = point.distanceTo(origin)
      if (d < distance) {
        distance = d
        target = actor
      }
    }
    for (const block of [...this.terrain, ...this.covers]) check(block.box, block)
    if (targets) {
      for (const enemy of this.enemies) {
        if (enemy.hp <= 0) continue
        const { x, y, z } = enemy
        check(new T.Box3(new T.Vector3(x - 0.57, y + 0.055, z - 0.48),
          new T.Vector3(x + 0.57, y + 2.05, z + 0.48)), enemy)
      }
    }
    if (dir.y < -0.0001) {
      const ground = -origin.y / dir.y
      if (ground >= 0 && ground < distance) {
        distance = ground
        target = null
      }
    }
    return { point: ray.at(distance, new T.Vector3()), target, impact: distance < maximum }
  }

  fire() {
    if (this.cooldown > 0 || this.reload > 0) return
    const w = WEAPONS[this.index], load = this.loadout[this.index]
    if (load.ammo === 0) {
      this.beginReload()
      this.cooldown = 0.2
      return
    }
    load.ammo--
    this.shots++
    this.cooldown = w.delay
    this.recoil = Math.min(2.4, this.recoil + w.kick)
    this.flashAge = 0
    this.sound.play(w.id, 0.82)
    const origin = this.camera.position.clone()
    const direction = this.camera.getWorldDirection(new T.Vector3())
    const right = direction.clone().cross(UP).normalize()
    const vertical = right.clone().cross(direction)
    const muzzle = origin.clone().addScaledVector(direction, 0.73).addScaledVector(right, .27 * (1 - this.ads))
      .addScaledVector(UP, -.19 + this.ads * .06)
    this.light.position.copy(muzzle)
    this.light.color.setHex(w.color)
    const hits = new Map()
    const spread = w.spread * (1 - this.ads * .66) * (1 + this.sprinting * .55)
    for (let i = 0; i < (w.pellets ?? 1); i++) {
      const dir = direction.clone().addScaledVector(right, (Math.random() * 2 - 1) * spread)
        .addScaledVector(vertical, (Math.random() * 2 - 1) * spread).normalize()
      const { point, target, impact } = this.trace(origin, dir, w.range, true)
      if (i < 6) this.combat.bolt(muzzle, point, w)
      if (target?.ai) {
        const dist = origin.distanceTo(point)
        const damage = this.index === 1 ? w.damage * (1 - dist / (w.range * 1.3)) : w.damage
        this.hurtEnemy(target, damage, dir, (w.id === 'railgun' ? 7.8 : w.id === 'shotgun' ? 10 : 2.2) * damage / w.damage / (w.pellets ?? 1))
        hits.set(target, (hits.get(target) ?? 0) + damage)
      } else if (target?.mesh && target.maxHp) this.hurtCover(target, w.damage * 0.7)
      if (impact) this.combat.burst(point.clone().addScaledVector(dir, -.12),
        this.index === 2 ? [0x63f5ff, 0xe1f8ff] : [0xffbd63, 0xff8041], w.pellets ? 4 : 14, 5, .33, dir.clone().negate())
    }
    if (hits.size > 0) {
      this.hits++
      this.hitAge = 0
      this.sound.play('hit', 0.63)
      for (const [enemy, damage] of hits) {
        const knocked = enemy.hp <= 0, point = new T.Vector3(enemy.x, enemy.y + 2.2, enemy.z)
        this.ui.pop(point, knocked ? 'ELIMINATED' : `-${Math.round(damage)}`, knocked)
        if (!knocked) continue
        this.killAge = 0
        this.ui.kill(enemy.kind, w.name)
        this.sound.cue('kill')
      }
    }
    this.updateHud()
  }

  deployCover() {
    if (this.charges === 0) {
      this.ui.notice('COVER RECHARGING')
      return
    }
    const p = this.player, forwardX = -Math.sin(p.yaw), forwardZ = -Math.cos(p.yaw)
    const acrossX = Math.abs(forwardZ) >= Math.abs(forwardX)
    const block = { x: p.x + forwardX * 2.85, z: p.z + forwardZ * 2.85, h: 1.95,
      w: acrossX ? 3.5 : 0.38, d: acrossX ? 0.38 : 3.5, hp: 100, maxHp: 100 }
    const intersects = [...this.terrain, ...this.covers].some(b => Math.abs(b.x - block.x) < (b.w + block.w) / 2 + 0.08 &&
      Math.abs(b.z - block.z) < (b.d + block.d) / 2 + 0.08)
    if (intersects || overlaps(p.x, p.z, p.radius, block) ||
        this.enemies.some(e => e.hp > 0 && overlaps(e.x, e.z, e.radius, block))) {
      this.ui.notice('DEPLOYMENT BLOCKED')
      return
    }
    block.box = bounds(block)
    block.mesh = coverMesh(block, this.arena.mats.cover_holo)
    this.scene.add(block.mesh)
    this.renderer.shadowMap.needsUpdate = true
    if (this.charges === MAX_COVER) this.recharge = COVER_CHARGE
    this.covers.push(block)
    this.charges--
    this.deployments++
    this.sound.play('cover', 0.84)
    this.ui.notice('TACTICAL COVER ONLINE')
    this.updateHud()
  }

  hurtCover(block, damage) {
    block.hp -= damage
    if (block.hp <= 0) {
      disposeGroup(block.mesh)
      this.renderer.shadowMap.needsUpdate = true
      this.covers = this.covers.filter(candidate => candidate !== block)
      this.ui.notice('TACTICAL COVER DESTROYED')
    } else {
      const mat = block.mesh.children[0].material
      mat.emissiveIntensity = 0.08 + block.hp / block.maxHp * 0.2
    }
  }

  hurtEnemy(enemy, damage, dir = null, impulse = 0) {
    enemy.hp -= damage
    if (enemy.hp <= 0) {
      enemy.mesh.visible = false
      enemy.bar.visible = false
      if (enemy.laser) enemy.laser.visible = false
      this.combat.burst(enemy.mesh.position, [0x67e9ff, 0xffab50, 0xeaf6ff], 52, 7.5, .75)
    } else if (dir) {
      enemy.stagger = Math.max(enemy.stagger, impulse > 4 ? .29 : .21)
      enemy.impulseX = T.MathUtils.clamp(enemy.impulseX + dir.x * impulse, -10, 10)
      enemy.impulseZ = T.MathUtils.clamp(enemy.impulseZ + dir.z * impulse, -10, 10)
    }
  }

  hurtPlayer(damage, storm = false, origin = null) {
    damageVitals(this.player, damage, storm)
    this.damageAge = 0
    this.damageBearing = origin ? Math.atan2(origin.x - this.player.x, this.player.z - origin.z) : null
  }

  line(color) {
    const geometry = new T.BufferGeometry()
    geometry.setAttribute('position', new T.BufferAttribute(new Float32Array(6), 3))
    const line = new T.Line(geometry, new T.LineBasicMaterial({ color, transparent: true, depthWrite: false,
      blending: T.AdditiveBlending }))
    line.frustumCulled = false
    this.scene.add(line)
    return line
  }

  placeLine(line, start, end) {
    const position = line.geometry.attributes.position
    position.setXYZ(0, start.x, start.y, start.z)
    position.setXYZ(1, end.x, end.y, end.z)
    position.needsUpdate = true
  }

  tracer(start, end, color, life) {
    const line = this.line(color)
    this.placeLine(line, start, end)
    this.beams.push({ line, life, max: life })
  }

  removeBeam(line) {
    if (!line) return
    line.removeFromParent()
    line.geometry.dispose()
    line.material.dispose()
  }

  updateEnemy(enemy, dt, blockers) {
    if (enemy.hp <= 0) return
    const { ai, mesh, kind } = enemy, p = this.player
    enemy.cooldown -= dt
    enemy.stagger -= dt
    enemy.firing -= dt
    enemy.repath -= dt
    const dx = p.x - enemy.x, dz = p.z - enemy.z
    const range = Math.max(0.01, Math.hypot(dx, dz))
    const origin = new T.Vector3(enemy.x, enemy.y + 1.38, enemy.z)
    const target = new T.Vector3(p.x, p.y + 1.28, p.z)
    const dir = target.clone().sub(origin).normalize()
    const test = this.trace(origin, dir, origin.distanceTo(target))
    const clear = !test.target
    const wallTarget = test.target?.maxHp && range <= ai.range + 3
    const stormChase = Math.hypot(enemy.x, enemy.z) > this.radius - 1.2
    const canShoot = (clear && range <= ai.range) || wallTarget
    let goalX = 0, goalZ = 0
    const tooClose = range < ai.standoff + .16
    const strafe = Math.sin(this.time * (kind === 'breacher' ? 2.35 : 1.62) + mesh.id) * enemy.sign
    if (enemy.stagger <= 0 && (tooClose || (enemy.charge <= 0 && this.time >= enemy.mobilizeAt))) {
      if (tooClose) {
        const retreat = 1 + Math.max(0, ai.standoff - range)
        goalX = (-dx * retreat - dz * strafe * .8) / range
        goalZ = (-dz * retreat + dx * strafe * .8) / range
      } else if (kind !== 'sniper' || stormChase) {
        const groundBlocked = clear && !stormChase && groundPathBlocked(enemy, p, blockers)
        if (stormChase || !clear || range > (kind === 'breacher' ? ai.standoff + .85 : 16) || (kind === 'breacher' && groundBlocked)) {
          const destination = stormChase ? { x: 0, z: 0 } : p
          if (enemy.repath <= 0) {
            enemy.next = clear && !stormChase && !groundBlocked ? null : route(this.arena.plan, enemy, destination, this.covers)
            enemy.repath = 0.42
          }
          if (enemy.next && Math.hypot(enemy.next.x - enemy.x, enemy.next.z - enemy.z) < 0.38) enemy.repath = 0
          goalX = (enemy.next?.x ?? destination.x) - enemy.x
          goalZ = (enemy.next?.z ?? destination.z) - enemy.z
          const magnitude = Math.max(.01, Math.hypot(goalX, goalZ))
          goalX /= magnitude
          goalZ /= magnitude
        } else {
          const orbit = .44 + Math.abs(strafe) * .43
          const radial = T.MathUtils.clamp((range - (kind === 'breacher' ? 3.95 : 11)) * .22, -.45, .48)
          goalX = (-dz * Math.sign(strafe) * orbit + dx * radial) / range
          goalZ = (dx * Math.sign(strafe) * orbit + dz * radial) / range
        }
      }
    }
    const blend = 1 - Math.exp(-(tooClose ? 19 : 11) * dt)
    const pace = ai.speed * (enemy.firing > 0 && !tooClose ? .6 : 1)
    enemy.vx = T.MathUtils.lerp(enemy.vx, goalX * pace, blend)
    enemy.vz = T.MathUtils.lerp(enemy.vz, goalZ * pace, blend)
    const beforeX = enemy.x, beforeZ = enemy.z
    moveXZ(enemy, (enemy.vx + enemy.impulseX) * dt, (enemy.vz + enemy.impulseZ) * dt, blockers, enemy.y, [p])
    const decay = Math.exp(-9 * dt)
    enemy.impulseX *= decay
    enemy.impulseZ *= decay
    const traveled = Math.hypot(beforeX - enemy.x, beforeZ - enemy.z)
    enemy.gait += traveled * (kind === 'breacher' ? 5.3 : 6.6)
    enemy.walking = T.MathUtils.lerp(enemy.walking, T.MathUtils.clamp(traveled / (dt * ai.speed), 0, 1), blend)
    if (enemy.y > 0 && !this.terrain.some(b => b.id === 'vantage' && overlaps(enemy.x, enemy.z, 0.15, b))) {
      enemy.y = Math.max(0, enemy.y - dt * 3.8)
    }
    if (kind === 'sniper') {
      if (enemy.charge > 0) {
        enemy.charge -= dt
        this.placeLine(enemy.laser, origin, test.point)
        enemy.laser.material.opacity = 0.36 + 0.35 * (1 - enemy.charge / 0.92)
        if (enemy.charge <= 0) {
          enemy.laser.visible = false
          if (canShoot) this.enemyShot(enemy, origin, test)
          enemy.cooldown = 3.45
        }
      } else if (canShoot && enemy.cooldown <= 0) {
        enemy.charge = 0.92
        enemy.laser.visible = true
        this.placeLine(enemy.laser, origin, test.point)
      }
    } else if (canShoot && enemy.cooldown <= 0 && enemy.stagger <= 0) {
      this.enemyShot(enemy, origin, test)
      if (kind === 'trooper' && enemy.burst < 2) {
        enemy.burst++
        enemy.cooldown = 0.19
      } else {
        enemy.burst = 0
        enemy.cooldown = 1.65 + Math.random() * 0.66
      }
    }
    const frame = enemy.stagger > 0 ? 'stagger' : enemy.firing > 0 || enemy.charge > 0 ? 'fire' :
      enemy.walking > .13 && Math.cos(enemy.gait) > -.63 ? 'advance' : 'idle'
    setFrame(mesh, this.effects.frames[frame])
    const stride = Math.sin(enemy.gait), side = Math.cos(enemy.gait)
    const kick = Math.max(0, enemy.firing) / .22
    const flinch = Math.max(0, enemy.stagger) / .29
    mesh.position.set(enemy.x, enemy.y + ai.scale * .44 + enemy.walking * (.048 - Math.abs(side) * .075), enemy.z)
    mesh.rotation.y = Math.atan2(p.x - enemy.x, p.z - enemy.z)
    mesh.rotation.z = stride * enemy.walking * .105 + kick * .056 - flinch * .115 * enemy.sign
    mesh.scale.set(1 + Math.abs(side) * enemy.walking * .025, 1 + stride * enemy.walking * .035 - flinch * .025, 1)
    enemy.bar.visible = enemy.hp < ai.hp
    if (enemy.bar.visible) {
      enemy.bar.position.set(enemy.x, enemy.y + ai.scale + .12, enemy.z)
      enemy.bar.quaternion.copy(this.camera.quaternion)
      const fill = enemy.bar.children[1], fraction = enemy.hp / ai.hp
      fill.scale.x = fraction
      fill.position.x = (fraction - 1) * .53
    }
  }

  enemyShot(enemy, origin, test) {
    const { ai, kind } = enemy
    enemy.firing = 0.22
    if (test.target?.maxHp) this.hurtCover(test.target, ai.damage)
    if (!test.target && Math.random() < ai.accuracy) {
      this.hurtPlayer(ai.damage, false, origin)
    } else if (!test.target) {
      test.point.x += Math.random() < 0.5 ? -0.9 : 0.9
    }
    this.tracer(origin, test.point, ai.color, kind === 'sniper' ? 0.26 : 0.135)
    this.sound.play(kind === 'trooper' ? 'rifle' : kind === 'breacher' ? 'shotgun' : 'railgun',
      T.MathUtils.clamp(0.55 - origin.distanceTo(this.camera.position) / 100, 0.08, 0.48))
  }

  tick(dt) {
    this.time += dt
    this.cooldown -= dt
    this.flashAge += dt
    this.hitAge += dt
    this.killAge += dt
    this.damageAge += dt
    this.recoil *= Math.exp(-12 * dt)
    const blockers = [...this.terrain, ...this.covers]
    this.movePlayer(dt, blockers)
    if (this.reload > 0) {
      this.reload -= dt
      if (this.reload <= 0) {
        const load = this.loadout[this.index]
        const transfer = Math.min(load.reserve, WEAPONS[this.index].capacity - load.ammo)
        load.ammo += transfer
        load.reserve -= transfer
        this.sound.cue('reload')
      }
    }
    if (this.mouseDown || this.keys.has('KeyF') || this.keys.has('Enter')) this.fire()
    if (this.charges < MAX_COVER) {
      this.recharge -= dt
      if (this.recharge <= 0) {
        this.charges++
        this.recharge = COVER_CHARGE
      }
    }
    this.radius = stormRadius(this.time)
    this.stormTick += dt
    if (this.stormTick >= 0.75) {
      this.stormTick -= 0.75
      if (Math.hypot(this.player.x, this.player.z) > this.radius) this.hurtPlayer(7, true)
      for (const enemy of this.enemies) {
        if (enemy.hp > 0 && Math.hypot(enemy.x, enemy.z) > this.radius) this.hurtEnemy(enemy, 9)
      }
    }
    for (const enemy of this.enemies) this.updateEnemy(enemy, dt, blockers)
    this.combat.update(dt)
    this.beams = this.beams.filter(beam => {
      beam.life -= dt
      if (beam.life <= 0) {
        this.removeBeam(beam.line)
        return false
      }
      beam.line.material.opacity = Math.min(1, beam.life / beam.max * 1.6)
      return true
    })
    this.hudClock -= dt
    if (this.hudClock <= 0) {
      this.updateHud()
      const exposure = Math.hypot(this.player.x, this.player.z) - this.radius
      this.sound.ambience(.09 + T.MathUtils.smoothstep(exposure, -8, 4) * .23)
      this.hudClock = 0.06
    }
    const remaining = this.enemies.filter(e => e.hp > 0).length
    const result = outcome(this.player.health, remaining)
    if (result) {
      this.phase = result
      this.mouseDown = false
      this.keys.clear()
      this.sound.ambience(.04)
      if (document.pointerLockElement === this.canvas) document.exitPointerLock()
      this.updateHud()
      this.ui.result(result, { time: this.time, hits: this.hits, shots: this.shots,
        eliminated: this.enemies.length - remaining, deployments: this.deployments })
    }
  }

  updateHud() {
    this.ui.update(this)
  }

  draw() {
    this.needsDraw = false
    const elapsed = this.phase === 'ready' ? this.lobbyTime : this.time
    this.atmosphere(elapsed)
    this.storm(this.radius, elapsed)
    this.light.intensity = Math.max(0, 1 - this.flashAge / 0.115) * 58
    this.renderer.clear()
    this.renderer.render(this.scene, this.camera)
    if (this.phase === 'live') {
      this.view.update({ index: this.index, recoil: this.recoil, flashAge: this.flashAge, elapsed,
        walking: this.player.walking, reload: this.reload > 0 ? Math.sin(Math.PI * this.reload / WEAPONS[this.index].reload) : 0,
        ads: this.ads, sprint: this.sprinting, sway: this.sway })
      this.renderer.clearDepth()
      this.renderer.render(this.view.scene, this.view.camera)
      this.ui.frame(this)
    }
  }
}
