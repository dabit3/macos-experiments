import * as T from 'three'
import { asset, assetJson, material } from './assets.js'
import { mergeObstacles, parseCells } from './rules.js'

export async function loadArena() {
  const pixels = new Image()
  pixels.src = asset('plan/map_plan.png')
  const [legend, floor, wall, metal, cover, crate, horizon] = await Promise.all([
    assetJson('plan/surface_legend.json'), material('arena_floor'),
    material('wall_concrete'), material('container_metal', { metalness: 0.3 }),
    material('cover_holo', { metalness: 0.45, roughness: 0.38 }),
    material('crate_supply', { metalness: 0.25, roughness: 0.66 }),
    new T.TextureLoader().loadAsync(asset('processed/sky_horizon.png')), pixels.decode(),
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
  horizon.colorSpace = T.SRGBColorSpace
  horizon.wrapS = T.RepeatWrapping
  return { plan, floor, mats, crate, horizon }
}

const emissive = (color, intensity = 0.45) => new T.MeshStandardMaterial({
  color, emissive: color, emissiveIntensity: intensity, roughness: 0.55,
})
const STEEL = new T.MeshStandardMaterial({ color: 0x252f42, roughness: 0.75, metalness: 0.42 })
const AMBER = emissive(0xff9e42, 1.15)
const CYAN = emissive(0x51d5ef, 1.35)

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
    group.add(boxMesh(w - .22, .12, d - .2, STEEL, 0, h + .045, 0))
    const longX = w > d
    for (const sign of [-1, 1]) {
      group.add(boxMesh(w + 0.12, 0.11, d + 0.12, STEEL, 0, sign > 0 ? h - 0.1 : 0.12, 0))
      group.add(boxMesh(0.14, h, 0.14, STEEL, sign * (w / 2 - 0.04), h / 2, -d / 2))
      group.add(boxMesh(0.14, h, 0.14, STEEL, sign * (w / 2 - 0.04), h / 2, d / 2))
      group.add(boxMesh(longX ? w - .25 : .065, .07, longX ? .065 : d - .25,
        sign > 0 ? CYAN : AMBER, longX ? 0 : sign * w / 2, h - .19, longX ? sign * d / 2 : 0))
    }
  } else {
    group.add(boxMesh(w + 0.12, 0.12, d + 0.12, STEEL, 0, h - 0.06, 0))
    const sideX = w > d
    group.add(boxMesh(sideX ? Math.min(w - 0.25, 1.4) : w + 0.16, 0.065,
      sideX ? d + 0.16 : Math.min(d - 0.25, 1.4), id === 'vantage' ? CYAN : AMBER, 0, h - 0.18, 0))
  }
}

function sky(scene, panorama) {
  const mesh = new T.Mesh(new T.SphereGeometry(135, 56, 24), new T.ShaderMaterial({
    side: T.BackSide, depthWrite: false, uniforms: { panorama: { value: panorama } },
    vertexShader: `varying vec3 direction;
      void main() { direction = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
    fragmentShader: `varying vec3 direction; uniform sampler2D panorama;
      void main() {
        vec3 d = normalize(direction);
        float u = .39 + atan(d.x, -d.z) / 6.2831853;
        float h = asin(clamp(d.y, -1., 1.));
        vec3 c = texture2D(panorama, vec2(u, clamp(.46 + h * 1.04, .01, .99))).rgb;
        c = mix(c, vec3(.013,.019,.044), smoothstep(.33,.78,h));
        c = mix(c, vec3(.041,.046,.074), smoothstep(.04,.30,-h));
        gl_FragColor = vec4(c, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }))
  mesh.renderOrder = -100
  scene.add(mesh)
}

export function buildArena(scene, { plan, floor, mats, crate, horizon }) {
  sky(scene, horizon)
  scene.fog = new T.FogExp2(0x424155, 0.0125)
  scene.add(new T.HemisphereLight(0xb8d3ff, 0x564152, 1.72))
  const key = new T.DirectionalLight(0xffbc84, 2.9)
  key.position.set(-31, 26, -37)
  key.castShadow = true
  key.shadow.mapSize.set(1024, 1024)
  Object.assign(key.shadow.camera, { left: -46, right: 46, top: 46, bottom: -46, far: 110 })
  key.shadow.normalBias = 0.06
  scene.add(key)
  const rim = new T.DirectionalLight(0x80c1ff, 1.28)
  rim.position.set(19, 9, 22)
  scene.add(rim)

  const ground = new T.Mesh(new T.PlaneGeometry(plan.size, plan.size), floor)
  ground.rotation.x = -Math.PI / 2
  ground.receiveShadow = true
  scene.add(ground)
  const obstacles = mergeObstacles(plan).map((block, i) => {
    const group = new T.Group()
    group.position.set(block.x, 0, block.z)
    if (block.id === 'barricade' && i % 2 === 0) {
      const count = Math.max(1, Math.round(Math.max(block.w, block.d) / plan.meters))
      const alongX = block.w >= block.d
      for (let n = 0; n < count; n++) {
        const offset = (n - (count - 1) / 2) * plan.meters
        group.add(boxMesh(alongX ? block.w / count : block.w, block.h, alongX ? block.d : block.d / count,
          crate, alongX ? offset : 0, block.h / 2, alongX ? 0 : offset))
      }
    } else group.add(boxMesh(block.w, block.h, block.d, mats[block.material], 0, block.h / 2, 0, block.id === 'container' ? 7 : 4.5))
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
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4
    const strip = boxMesh(1.55, .036, .09, i % 2 ? CYAN : AMBER, Math.cos(a) * 6.45, .025, Math.sin(a) * 6.45)
    strip.rotation.y = -a + Math.PI / 2
    scene.add(strip)
  }
  return obstacles
}

export function buildAtmosphere(scene, { plan }) {
  const beacons = []
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]]
  for (const [i, [sx, sz]] of corners.entries()) {
    const perimeter = plan.cells.filter(cell => cell.id === 'perimeter' && sx * cell.x > 0 && sz * cell.z > 0)
    const anchor = perimeter.reduce((best, cell) => !best || sx * cell.x + sz * cell.z > sx * best.x + sz * best.z ? cell : best, null)
    if (!anchor) continue
    const { x, z } = anchor
    const warm = i % 2 === 0, lens = warm ? AMBER : CYAN
    scene.add(boxMesh(1.8, 7.7, 1.8, STEEL, x, 3.85, z))
    scene.add(boxMesh(2.7, .5, 2.7, STEEL, x, 7.5, z))
    scene.add(boxMesh(2.25, .43, 2.25, lens, x, 7.94, z))
    scene.add(boxMesh(2.65, .21, 2.65, STEEL, x, 8.27, z))
    const light = new T.PointLight(warm ? 0xff9e49 : 0x53d7ff, 175, 32, 1.65)
    light.position.set(x - sx * 2.35, 7.8, z - sz * 2.35)
    beacons.push(light)
    scene.add(light)
  }
  const glow = new T.PointLight(0x62caff, 39, 15, 1.5)
  glow.position.set(0, 1.4, 0)
  scene.add(glow)
  const positions = new Float32Array(330 * 3), seeds = new Float32Array(330)
  for (let i = 0; i < seeds.length; i++) {
    positions.set([(Math.random() - .5) * 96, Math.random() * 24, (Math.random() - .5) * 96], i * 3)
    seeds[i] = Math.random()
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.BufferAttribute(positions, 3))
  geometry.setAttribute('seed', new T.BufferAttribute(seeds, 1))
  const uniforms = { time: { value: 0 } }
  const embers = new T.Points(geometry, new T.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, blending: T.AdditiveBlending,
    vertexShader: `uniform float time; attribute float seed; varying float glint; varying float tint;
      void main() {
        vec3 p = position;
        p.x = mod(p.x + time * (1.1 + seed) + 48., 96.) - 48.;
        p.y += sin(time * 1.3 + 30. * seed) * .7;
        p.z += sin(time * .38 + 49. * seed) * 1.9;
        vec4 mv = modelViewMatrix * vec4(p, 1.);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp(75. * (1. + seed) / max(1., -mv.z), 1., 5.0);
        glint = (.26 + .48 * pow(.5 + .5 * sin(seed * 90. + time * 4.), 2.)) * clamp(1.2 + mv.z / 105., 0., 1.);
        tint = seed;
      }`,
    fragmentShader: `varying float glint; varying float tint;
      void main() {
        float falloff = 1. - smoothstep(.08, .5, length(gl_PointCoord - .5));
        gl_FragColor = vec4(mix(vec3(.39,.82,1.), vec3(1.,.53,.23), step(.66,tint)), falloff * glint);
      }`,
  }))
  embers.frustumCulled = false
  scene.add(embers)
  return time => {
    uniforms.time.value = time
    beacons.forEach((beacon, i) => { beacon.intensity = 155 + 55 * Math.sin(time * 1.92 + i * .82) ** 2 })
  }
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
