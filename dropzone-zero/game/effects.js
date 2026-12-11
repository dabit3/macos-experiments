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
    update({ index, recoil, flashAge, elapsed, walking, reload }) {
      gun.material = effects.weapons[index]
      const size = Math.min(2.52, ratio * 2.07)
      const bob = walking * Math.sin(elapsed * 13) * 0.024
      gun.position.set(ratio - size / 2 + 0.06 + recoil * 0.042, -1 + size / 2 - 0.08 + bob + recoil * 0.043 - reload * 0.43, 0)
      gun.scale.set(size, size, 1)
      gun.rotation.z = -recoil * 0.043 + reload * 0.15
      const spec = WEAPONS[index]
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
      this.decoding ??= Promise.all(this.files.map(async (request, index) => {
        const file = await request
        if (file) this.buffers.set(this.names[index], await this.context.decodeAudioData(file))
      }))
      await this.decoding
    } catch {
      // Audio failure must not block the round.
    }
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
