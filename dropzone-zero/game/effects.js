import * as T from 'three'
import { asset, assetJson, material } from './assets.js'

export const SHIELDS = 75
export const WEAPONS = [
  { id: 'rifle', name: 'Assault Rifle', code: 'AR–17', capacity: 30, reserve: 120, delay: 0.13,
    reload: 1.25, damage: 25, range: 62, spread: 0.012, kick: 0.8, color: 0xffbf6c, nozzle: [0.385, 0.45] },
  { id: 'shotgun', name: 'Shotgun', code: 'SG–08', capacity: 7, reserve: 35, delay: 0.66,
    reload: 1.65, damage: 17, pellets: 9, range: 27, spread: 0.108, kick: 1.75, color: 0xff983d, nozzle: [0.4, 0.45] },
  { id: 'railgun', name: 'Railgun', code: 'RG–03', capacity: 4, reserve: 16, delay: 0.94,
    reload: 1.9, damage: 100, range: 90, spread: 0.001, kick: 1.2, color: 0x72ebff, nozzle: [0.31, 0.424] },
]

export async function loadEffects() {
  const meta = await assetJson('processed/enemy_sprites.json')
  const [weapons, enemyEntries, flash] = await Promise.all([
    Promise.all(WEAPONS.map(weapon => material(`weapon_${weapon.id}`, {
      transparent: true, alphaTest: 0.05, depthWrite: false, roughness: 0.56, metalness: 0.18,
    }))),
    Promise.all(Object.entries(meta.archetypes).map(async ([kind, { albedo, normal }]) => [
      kind, await material(`enemy_${kind}_sheet`, {
        albedo, normals: normal, transparent: true, alphaTest: 0.15, side: T.DoubleSide,
      }),
    ])),
    material('vfx_muzzle_sheet', { transparent: true, alphaTest: 0.03, depthWrite: false,
      emissive: 0xffc989, emissiveIntensity: 0.28, roughness: 0.45 }),
  ])
  return { weapons, enemies: Object.fromEntries(enemyEntries), flash, frames: meta.frames }
}

export function setFrame(mesh, frame) {
  if (mesh.userData.frame === frame) return
  const uv = mesh.geometry.attributes.uv
  for (let i = 0; i < uv.count; i++) {
    const x = i % 2 ? 1 - 0.5 / 512 : 0.5 / 512
    uv.setX(i, (frame + x) / 4)
  }
  uv.needsUpdate = true
  mesh.userData.frame = frame
}

export function makeView(effects) {
  const scene = new T.Scene()
  const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.01, 20)
  camera.position.z = 6
  const gun = new T.Mesh(new T.PlaneGeometry(1, 1), effects.weapons[0])
  const flare = new T.Mesh(new T.PlaneGeometry(1, 1), effects.flash)
  flare.position.z = 0.1
  flare.renderOrder = 1
  flare.visible = false
  const hemi = new T.HemisphereLight(0xe2edff, 0x68758a, 2.4)
  const key = new T.DirectionalLight(0xffd6a1, 2.55)
  key.position.set(-1, 2, 3)
  const light = new T.PointLight(0xffa865, 0, 2.3)
  light.position.z = 0.4
  scene.add(gun, flare, hemi, key, light)
  let ratio = 1
  return {
    scene, camera,
    resize(aspect) {
      ratio = aspect
      camera.left = -aspect
      camera.right = aspect
      camera.updateProjectionMatrix()
    },
    update({ index, recoil, flashAge, elapsed, walking, reload, ads, sprint, sway }) {
      gun.material = effects.weapons[index]
      const spec = WEAPONS[index]
      const size = Math.min(2.52, ratio * 2.07) * (1 + ads * .10)
      const bob = walking * Math.sin(elapsed * (13 + sprint * 4)) * (.023 + sprint * .018) * (1 - ads * .8)
      const rest = ratio - size / 2 + .06
      const center = -((spec.nozzle[0] - .5) * size) + .035
      gun.position.set(T.MathUtils.lerp(rest, center, ads) + recoil * .041 + sway * .065 + sprint * .17,
        -1 + size / 2 - .08 + bob + recoil * .043 - reload * .43 - sprint * .22 - ads * .065, 0)
      gun.scale.set(size, size, 1)
      gun.rotation.z = -recoil * .043 + reload * .15 + sway * .035 - sprint * .22
      flare.visible = flashAge < 0.19
      if (flare.visible) {
        flare.position.set(gun.position.x + (spec.nozzle[0] - 0.5) * size,
          gun.position.y + (0.5 - spec.nozzle[1]) * size, 0.1)
        const scale = index === 2 ? 0.67 : index === 1 ? 0.59 : 0.5
        flare.scale.set(scale, scale, 1)
        setFrame(flare, Math.min(3, Math.floor(flashAge / 0.045)))
        light.position.set(flare.position.x, flare.position.y, 0.38)
        light.color.setHex(spec.color)
      }
      light.intensity = Math.max(0, 1 - flashAge / 0.11) * 4
    },
  }
}

export function healthBar() {
  const bar = new T.Group()
  const track = new T.Mesh(new T.PlaneGeometry(1.12, .078), new T.MeshBasicMaterial({ color: 0x14203c, side: T.DoubleSide, depthWrite: false }))
  const fill = new T.Mesh(new T.PlaneGeometry(1.06, .041), new T.MeshBasicMaterial({ color: 0xff785b, side: T.DoubleSide, depthWrite: false }))
  fill.position.z = .012
  bar.add(track, fill)
  bar.visible = false
  return bar
}

export class CombatFX {
  constructor(scene) {
    this.scene = scene
    this.beams = []
    this.particles = []
    const cap = 340
    const geometry = new T.BufferGeometry()
    this.positions = new T.BufferAttribute(new Float32Array(cap * 3), 3).setUsage(T.DynamicDrawUsage)
    this.colors = new T.BufferAttribute(new Float32Array(cap * 3), 3).setUsage(T.DynamicDrawUsage)
    geometry.setAttribute('position', this.positions)
    geometry.setAttribute('sparkColor', this.colors)
    geometry.setDrawRange(0, 0)
    this.cloud = new T.Points(geometry, new T.ShaderMaterial({
      transparent: true, depthWrite: false, blending: T.AdditiveBlending,
      vertexShader: `attribute vec3 sparkColor; varying vec3 tint;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = clamp(136. / max(1., -mv.z), 2., 12.);
          tint = sparkColor;
        }`,
      fragmentShader: `varying vec3 tint;
        void main() {
          float s = 1. - smoothstep(.05, .49, length(gl_PointCoord - .5));
          gl_FragColor = vec4(tint, s);
        }`,
    }))
    this.cloud.frustumCulled = false
    scene.add(this.cloud)
  }

  burst(point, color, count, speed, lifetime, axis = null) {
    for (let i = 0; i < count && this.particles.length < this.positions.count; i++) {
      const velocity = new T.Vector3(Math.random() - .5, Math.random() - .3, Math.random() - .5).multiplyScalar(speed)
      if (axis) velocity.addScaledVector(axis, speed * .28)
      const life = lifetime * (.45 + Math.random() * .55)
      this.particles.push({ point: point.clone(), velocity, tint: new T.Color(color[i % color.length]), life, max: life })
    }
  }

  bolt(start, end, weapon) {
    const axis = end.clone().sub(start), len = axis.length(), rail = weapon.id === 'railgun'
    if (len < .03) return
    const beam = new T.Group()
    beam.position.copy(start).lerp(end, .5)
    beam.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), axis.normalize())
    const cylinder = (width, color, opacity) => {
      const body = new T.Mesh(new T.CylinderGeometry(width, width, len, 6, 1, true), new T.MeshBasicMaterial({
        color, opacity, transparent: true, side: T.DoubleSide, depthWrite: false, blending: T.AdditiveBlending, toneMapped: false,
      }))
      body.userData.opacity = opacity
      beam.add(body)
    }
    cylinder(rail ? .093 : weapon.id === 'rifle' ? .028 : .019, rail ? 0xe9ffff : weapon.color, .88)
    if (rail) {
      cylinder(.23, 0x35dbff, .29)
      for (const fraction of [.1, .22, .39, .56, .72, .87]) {
        const wave = new T.Mesh(new T.RingGeometry(.22, .31, 28), new T.MeshBasicMaterial({
          color: 0x72edff, transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending,
        }))
        wave.rotation.x = -Math.PI / 2
        wave.position.y = (fraction - .5) * len
        wave.userData.opacity = .75
        wave.userData.ring = true
        beam.add(wave)
      }
    }
    this.scene.add(beam)
    const lifetime = rail ? .53 : weapon.id === 'rifle' ? .14 : .105
    this.beams.push({ beam, life: lifetime, max: lifetime })
  }

  remove(beam) {
    beam.removeFromParent()
    for (const mesh of beam.children) {
      mesh.geometry.dispose()
      mesh.material.dispose()
    }
  }

  reset() {
    for (const { beam } of this.beams) this.remove(beam)
    this.beams.length = this.particles.length = 0
    this.cloud.geometry.setDrawRange(0, 0)
  }

  update(dt) {
    this.beams = this.beams.filter(entry => {
      entry.life -= dt
      if (entry.life <= 0) { this.remove(entry.beam); return false }
      const f = entry.life / entry.max
      for (const mesh of entry.beam.children) {
        mesh.material.opacity = mesh.userData.opacity * f
        if (mesh.userData.ring) mesh.scale.setScalar(1 + (1 - f) * 3)
      }
      return true
    })
    this.particles = this.particles.filter(p => p.life > dt)
    this.particles.forEach((p, i) => {
      p.life -= dt
      p.velocity.y -= dt * 6
      p.point.addScaledVector(p.velocity, dt)
      const f = Math.min(1, p.life / p.max * 1.75)
      this.positions.setXYZ(i, p.point.x, p.point.y, p.point.z)
      this.colors.setXYZ(i, p.tint.r * f, p.tint.g * f, p.tint.b * f)
    })
    this.positions.needsUpdate = this.colors.needsUpdate = true
    this.cloud.geometry.setDrawRange(0, this.particles.length)
  }
}

export class Sound {
  constructor() {
    this.buffers = new Map()
    this.names = ['rifle', 'shotgun', 'railgun', 'cover', 'hit']
    this.files = this.names.map(async name => {
      try {
        const response = await fetch(asset(`audio/sfx_${name}.wav`))
        return response.ok ? await response.arrayBuffer() : null
      } catch {
        return null
      }
    })
  }

  async unlock() {
    const Audio = globalThis.AudioContext ?? globalThis.webkitAudioContext
    if (!Audio) return
    try {
      this.context ??= new Audio()
      await this.context.resume()
      this.startWind()
      this.decoding ??= Promise.all(this.files.map(async (request, index) => {
        const file = await request
        if (file) this.buffers.set(this.names[index], await this.context.decodeAudioData(file))
      }))
      await this.decoding
    } catch {
      // Audio failure must not block the round.
    }
  }

  startWind() {
    if (this.wind || this.context.state !== 'running') return
    const { context } = this
    const noise = context.createBuffer(1, context.sampleRate * 3, context.sampleRate)
    const channel = noise.getChannelData(0)
    let sample = 0
    for (let i = 0; i < channel.length; i++) {
      sample = (sample + (Math.random() * 2 - 1) * .042) / 1.043
      channel[i] = sample * Math.sin(Math.PI * i / channel.length)
    }
    const source = context.createBufferSource(), filter = context.createBiquadFilter()
    source.buffer = noise
    source.loop = true
    filter.type = 'lowpass'
    filter.frequency.value = 280
    this.wind = context.createGain()
    this.wind.gain.value = this.windLevel ?? 0
    source.connect(filter).connect(this.wind).connect(context.destination)
    source.start()
  }

  ambience(intensity) {
    this.windLevel = intensity
    if (this.wind) this.wind.gain.setTargetAtTime(intensity, this.context.currentTime, .25)
  }

  cue(name) {
    if (this.context?.state !== 'running') return
    const { context } = this, now = context.currentTime
    const notes = name === 'kill' ? [620, 940, 1320] : name === 'reload' ? [210, 165] : name === 'start' ? [330, 550] : [740]
    notes.forEach((hz, i) => {
      const oscillator = context.createOscillator(), gain = context.createGain()
      const start = now + i * (name === 'kill' ? .045 : .026), end = start + (name === 'kill' ? .125 : .056)
      oscillator.type = name === 'reload' ? 'triangle' : 'sine'
      oscillator.frequency.setValueAtTime(hz, start)
      oscillator.frequency.exponentialRampToValueAtTime(hz * (name === 'reload' ? .43 : .92), end)
      gain.gain.setValueAtTime(.001, start)
      gain.gain.linearRampToValueAtTime(name === 'hover' ? .032 : .074, start + .005)
      gain.gain.exponentialRampToValueAtTime(.001, end)
      oscillator.connect(gain).connect(context.destination)
      oscillator.start(start)
      oscillator.stop(end + .006)
    })
  }

  play(name, volume = 1) {
    const buffer = this.buffers.get(name)
    if (!buffer || this.context.state !== 'running') return
    const source = this.context.createBufferSource()
    const gain = this.context.createGain()
    source.buffer = buffer
    source.playbackRate.value = 0.94 + Math.random() * 0.12
    gain.gain.value = volume
    source.connect(gain).connect(this.context.destination)
    source.start()
  }
}
