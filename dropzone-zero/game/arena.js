import * as T from 'three'
import { asset, assetJson, material } from './assets.js'
import { mergeObstacles, parseCells } from './rules.js'

export async function loadArena() {
  const pixels = new Image()
  pixels.src = asset('plan/map_plan.png')
  const [legend, floor, wall, metal, cover] = await Promise.all([
    assetJson('plan/surface_legend.json'), material('arena_floor'),
    material('wall_concrete'), material('container_metal', { metalness: 0.3 }),
    material('cover_holo', { metalness: 0.45, roughness: 0.38 }), pixels.decode(),
  ])
  const canvas = document.createElement('canvas')
  canvas.width = pixels.naturalWidth
  canvas.height = pixels.naturalHeight
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  ctx.drawImage(pixels, 0, 0)
  const plan = parseCells(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height, legend)
  const mats = { wall_concrete: wall, container_metal: metal, cover_holo: cover }
  for (const { map, normalMap } of Object.values(mats)) {
    for (const tex of [map, normalMap]) {
      tex.wrapS = tex.wrapT = T.RepeatWrapping
      tex.needsUpdate = true
    }
  }
  return { plan, floor, mats }
}

const emissive = (color, intensity = 0.45) => new T.MeshStandardMaterial({
  color, emissive: color, emissiveIntensity: intensity, roughness: 0.55,
})
const STEEL = new T.MeshStandardMaterial({ color: 0x252f42, roughness: 0.75, metalness: 0.42 })
const AMBER = emissive(0xff9e42, 0.55)
const CYAN = emissive(0x51d5ef, 0.8)

function boxMesh(w, h, d, mat, x = 0, y = 0, z = 0, tile = 0) {
  const geo = new T.BoxGeometry(w, h, d)
  if (tile) {
    const uv = geo.attributes.uv
    const faces = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]]
    for (let i = 0; i < uv.count; i++) {
      const [u, v] = faces[Math.floor(i / 4)]
      uv.setXY(i, uv.getX(i) * u / tile, uv.getY(i) * v / tile)
    }
  }
  const mesh = new T.Mesh(geo, mat)
  mesh.position.set(x, y, z)
  mesh.receiveShadow = true
  mesh.castShadow = true
  return mesh
}

function detailBlock(group, block) {
  const { w, d, h, id } = block
  if (id === 'perimeter') {
    group.add(boxMesh(w + 0.18, 0.34, d + 0.18, STEEL, 0, h - 0.08, 0))
    const longX = w > d
    const count = Math.floor((longX ? w : d) / 9)
    for (let i = 0; i < count; i++) {
      const offset = (i + 0.5) * (longX ? w : d) / count - (longX ? w : d) / 2
      group.add(boxMesh(longX ? 1.1 : w + 0.05, 0.08, longX ? d + 0.05 : 1.1, AMBER,
        longX ? offset : 0, h - 0.48, longX ? 0 : offset))
    }
  } else if (id === 'container') {
    for (const sign of [-1, 1]) {
      group.add(boxMesh(w + 0.12, 0.11, d + 0.12, STEEL, 0, sign > 0 ? h - 0.1 : 0.12, 0))
      group.add(boxMesh(0.14, h, 0.14, STEEL, sign * (w / 2 - 0.04), h / 2, -d / 2))
      group.add(boxMesh(0.14, h, 0.14, STEEL, sign * (w / 2 - 0.04), h / 2, d / 2))
    }
  } else {
    group.add(boxMesh(w + 0.12, 0.12, d + 0.12, STEEL, 0, h - 0.06, 0))
    const sideX = w > d
    group.add(boxMesh(sideX ? Math.min(w - 0.25, 1.4) : w + 0.16, 0.065,
      sideX ? d + 0.16 : Math.min(d - 0.25, 1.4), id === 'vantage' ? CYAN : AMBER, 0, h - 0.18, 0))
  }
}

function sky(scene) {
  const mesh = new T.Mesh(new T.SphereGeometry(145, 36, 20), new T.ShaderMaterial({
    side: T.BackSide, depthWrite: false,
    vertexShader: `varying vec3 direction;
      void main() { direction = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
    fragmentShader: `varying vec3 direction;
      void main() {
        vec3 d = normalize(direction);
        float h = max(d.y, 0.);
        vec3 c = mix(vec3(.32,.16,.34),vec3(.018,.028,.082),smoothstep(0.,.68,h));
        float glow = pow(max(0.,dot(d,normalize(vec3(-.64,.09,-.76)))), 14.);
        c += vec3(.40,.20,.14) * glow * exp(-5.*h);
        float veils = sin(24.*d.y + sin(d.x*10.)*1.1 + sin(d.z*7.)*.6)
          * sin(35.*d.y + sin(d.x*13. + d.z*5.));
        c += vec3(.14,.10,.24) * smoothstep(.23,.84,veils) * exp(-4.*h);
        float moon = smoothstep(.9983,.9992,dot(d, normalize(vec3(.54,.21,-.82))));
        c += vec3(.40,.66,.92) * moon;
        gl_FragColor = vec4(c, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }))
  mesh.renderOrder = -100
  scene.add(mesh)
}

export function buildArena(scene, { plan, floor, mats }) {
  sky(scene)
  scene.fog = new T.FogExp2(0x3b3458, 0.0155)
  scene.add(new T.HemisphereLight(0xc7d9ff, 0x5a4357, 2.2))
  const key = new T.DirectionalLight(0xffcbad, 2.4)
  key.position.set(-26, 34, -34)
  key.castShadow = true
  key.shadow.mapSize.set(1024, 1024)
  Object.assign(key.shadow.camera, { left: -46, right: 46, top: 46, bottom: -46, far: 110 })
  key.shadow.normalBias = 0.06
  scene.add(key)
  const rim = new T.DirectionalLight(0x87bfff, 1.4)
  rim.position.set(19, 9, 22)
  scene.add(rim)

  const ground = new T.Mesh(new T.PlaneGeometry(plan.size, plan.size), floor)
  ground.rotation.x = -Math.PI / 2
  ground.receiveShadow = true
  scene.add(ground)
  const obstacles = mergeObstacles(plan).map(block => {
    const group = new T.Group()
    group.position.set(block.x, 0, block.z)
    group.add(boxMesh(block.w, block.h, block.d, mats[block.material], 0, block.h / 2, 0, block.id === 'container' ? 7 : 4.5))
    detailBlock(group, block)
    scene.add(group)
    return block
  })
  const marker = new T.Mesh(new T.RingGeometry(5.96, 6.04, 48, 1, 0, Math.PI * 2), new T.MeshBasicMaterial({
    color: 0x9ee7ea, transparent: true, opacity: 0.58, depthWrite: false,
  }))
  marker.rotation.x = -Math.PI / 2
  marker.position.y = 0.026
  scene.add(marker)
  for (let i = 0; i < 30; i++) {
    const angle = i * 2 * Math.PI / 30
    const radius = 58 + (i * 11 % 19)
    const h = 7 + (i * 17 % 19)
    const x = Math.cos(angle) * radius, z = Math.sin(angle) * radius
    scene.add(boxMesh(3.5 + i % 4, h, 4.5, STEEL, x, h / 2 - 5, z))
    if (i % 3 === 0) scene.add(boxMesh(0.6, 0.15, 0.6, AMBER, x, h - 4.9, z))
  }
  return obstacles
}

export function buildStorm(scene) {
  const uniforms = { time: { value: 0 } }
  const surface = new T.Mesh(new T.CylinderGeometry(1, 1, 18, 104, 1, true), new T.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending,
    vertexShader: `varying vec2 v;
      void main() { v = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
    fragmentShader: `uniform float time; varying vec2 v;
      void main() {
        float curtain = pow(.5 + .5 * sin(v.x*340. + sin(v.y*14. - time*1.7)*2.2 + time), 6.);
        float wave = pow(.5 + .5 * sin(v.y*28. - time*2.5 + cos(v.x*64.)*.5), 10.);
        float base = exp(-v.y * 11.) * .6;
        vec3 col = mix(vec3(.43,.12,.94), vec3(.18,.74,1.), wave);
        gl_FragColor = vec4(col, (base + .06 + .16*curtain + .17*wave) * (1. - smoothstep(.61,1.,v.y)));
        #include <colorspace_fragment>
      }`,
  }))
  surface.position.y = 8.99
  const ring = new T.Mesh(new T.RingGeometry(0.994, 1.003, 104), new T.MeshBasicMaterial({
    color: 0xbf81ff, transparent: true, opacity: 0.85, depthWrite: false,
  }))
  ring.rotation.x = -Math.PI / 2
  ring.position.y = 0.12
  scene.add(surface, ring)
  return (radius, time) => {
    surface.scale.set(radius, 1, radius)
    ring.scale.set(radius, radius, 1)
    uniforms.time.value = time
  }
}

export function coverMesh(block, material) {
  const group = new T.Group()
  const { w, h, d, x, z } = block
  group.position.set(x, 0, z)
  const panel = boxMesh(w, h, d, material.clone(), 0, h / 2, 0, 2.1)
  panel.material.emissive.setHex(0x0e799a)
  panel.material.emissiveIntensity = 0.24
  group.add(panel, boxMesh(w + 0.12, 0.065, d + 0.12, CYAN, 0, h + 0.03, 0))
  group.add(boxMesh(w + 0.18, 0.12, d + 0.18, STEEL, 0, 0.07, 0))
  return group
}
