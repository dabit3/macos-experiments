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
const ALLOY = new T.MeshStandardMaterial({ color: 0x66748a, roughness: .48, metalness: .57 })
const PAINT = new T.MeshStandardMaterial({ color: 0xafb8b2, roughness: .93 })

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
    const roof = new T.Group()
    roof.position.set(0, h + .1, 0)
    roof.rotation.y = longX ? 0 : Math.PI / 2
    roof.add(boxMesh(1.53, .28, .91, STEEL, -.42, .15, .16),
      boxMesh(1.45, .07, .83, ALLOY, -.42, .30, .16),
      boxMesh(.32, .14, .34, STEEL, .68, .08, -.38),
      boxMesh(.18, 1.48, .18, ALLOY, .68, .74, -.38),
      boxMesh(.73, .09, .12, STEEL, .68, 1.26, -.38),
      boxMesh(.105, .16, .105, AMBER, .68, 1.55, -.38))
    for (let i = 0; i < 5; i++) roof.add(boxMesh(.21, .06, .67, STEEL, -.95 + i * .26, .345, .16))
    group.add(roof)
  } else {
    group.add(boxMesh(w + 0.12, 0.12, d + 0.12, STEEL, 0, h - 0.06, 0))
    const sideX = w > d
    group.add(boxMesh(sideX ? Math.min(w - 0.25, 1.4) : w + 0.16, 0.065,
      sideX ? d + 0.16 : Math.min(d - 0.25, 1.4), id === 'vantage' ? CYAN : AMBER, 0, h - 0.18, 0))
  }
}

function jersey(group, { w, h, d }, concrete) {
  const longX = w >= d, length = longX ? w : d, depth = longX ? d : w
  const profile = new T.Shape()
  profile.moveTo(-depth / 2, 0)
  profile.lineTo(-depth / 2, h * .23)
  profile.lineTo(-depth * .23, h * .60)
  profile.lineTo(-depth * .18, h)
  profile.lineTo(depth * .18, h)
  profile.lineTo(depth * .23, h * .60)
  profile.lineTo(depth / 2, h * .23)
  profile.lineTo(depth / 2, 0)
  profile.closePath()
  const geometry = new T.ExtrudeGeometry(profile, { depth: length, bevelEnabled: false })
  geometry.translate(0, 0, -length / 2)
  const uv = geometry.attributes.uv
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 3, uv.getY(i) / 1.8)
  const mesh = new T.Mesh(geometry, concrete)
  mesh.rotation.y = longX ? Math.PI / 2 : 0
  mesh.castShadow = mesh.receiveShadow = true
  group.add(mesh)
  group.add(boxMesh(longX ? length * .8 : depth * .36, .09, longX ? depth * .36 : length * .8,
    STEEL, 0, h - .1, 0))
  for (const side of [-1, 1]) {
    for (let offset = 1.15 - length / 2; offset < length / 2; offset += 2.5) {
      group.add(boxMesh(longX ? .32 : .045, .09, longX ? .045 : .32, AMBER,
        longX ? offset : side * depth * .217, h * .70, longX ? side * depth * .217 : offset))
    }
  }
}

function crateStack(group, block, material, index) {
  const alongX = block.w >= block.d, run = alongX ? block.w : block.d
  for (let i = 0, count = Math.round(run / 2.5); i < count; i++) {
    const offset = (i - (count - 1) / 2) * run / count
    const stack = new T.Group()
    stack.position.set(alongX ? offset : 0, 0, alongX ? 0 : offset)
    stack.rotation.y = (i % 2 ? .105 : -.14) + (alongX ? 0 : Math.PI / 2)
    const double = (i + index) % 3 !== 0
    const base = block.h * (double ? .61 : 1)
    stack.add(boxMesh(2.16, base, 2.08, material, 0, base / 2, 0),
      boxMesh(2.23, .09, 2.15, STEEL, 0, .075, 0),
      boxMesh(2.21, .065, 2.13, ALLOY, 0, base - .04, 0))
    if (double) {
      const top = boxMesh(1.63, block.h - base, 1.58, material, .14, (base + block.h) / 2, -.08)
      top.rotation.y = .22 * (i % 2 ? -1 : 1)
      stack.add(top)
    }
    for (const side of [-1, 1]) stack.add(boxMesh(.31, .065, .025, CYAN, -.59, base - .15, side * 1.05))
    group.add(stack)
  }
}

function padDecals(scene) {
  const material = new T.ShaderMaterial({
    transparent: true, depthWrite: false, blending: T.AdditiveBlending, uniforms: { time: { value: 0 } },
    vertexShader: `varying vec2 v;
      void main() { v = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
    fragmentShader: `uniform float time; varying vec2 v;
      void main() {
        float r = length(v), a = atan(v.y, v.x);
        float outer = 1. - smoothstep(.025, .075, abs(r - 6.0));
        float inner = (1. - smoothstep(.02, .068, abs(r - 5.64))) * smoothstep(.39,.47,cos(a * 24.));
        float sweep = pow(.5 + .5 * cos(a * 2. - time * 1.8), 12.);
        float glow = exp(-abs(r - 6.) * 11.) * .25;
        gl_FragColor = vec4(mix(vec3(.05,.6,.92),vec3(.47,.94,1.),sweep), outer * (.45 + sweep * .4) + .5 * inner + glow);
        #include <colorspace_fragment>
      }`,
  })
  const ring = new T.Mesh(new T.PlaneGeometry(13, 13), material)
  ring.rotation.x = -Math.PI / 2
  ring.position.y = .026
  scene.add(ring)
  for (let i = 0; i < 4; i++) {
    const a = Math.PI * i / 2
    const markings = new T.Group()
    markings.position.set(Math.cos(a) * 7.2, .021, Math.sin(a) * 7.2)
    markings.rotation.y = -a
    for (let n = 0; n < 3; n++) for (const side of [-1, 1]) {
      const stripe = boxMesh(.135, .016, 1.37, n === 0 ? AMBER : PAINT, n * .49, 0, side * .56)
      stripe.rotation.y = side * .58
      stripe.castShadow = false
      markings.add(stripe)
    }
    scene.add(markings)
  }
  return material.uniforms.time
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
  scene.fog = new T.FogExp2(0x414459, 0.0135)
  scene.add(new T.HemisphereLight(0xb8d3ff, 0x514262, 1.27))
  const key = new T.DirectionalLight(0xffc6a3, 2.75)
  key.position.set(-45, 34, -58)
  key.castShadow = true
  key.shadow.mapSize.set(2048, 2048)
  Object.assign(key.shadow.camera, { left: -54, right: 54, top: 45, bottom: -45, far: 145 })
  key.shadow.normalBias = .045
  key.shadow.radius = 2
  scene.add(key)
  const rim = new T.DirectionalLight(0x80baff, 1.12)
  rim.position.set(19, 9, 22)
  scene.add(rim)

  const ground = new T.Mesh(new T.PlaneGeometry(plan.size, plan.size), floor)
  ground.rotation.x = -Math.PI / 2
  ground.receiveShadow = true
  scene.add(ground)
  return mergeObstacles(plan).map((block, i) => {
    const group = new T.Group()
    group.position.set(block.x, 0, block.z)
    if (block.id === 'barricade') {
      if (i % 2 === 0) crateStack(group, block, crate, i)
      else jersey(group, block, mats.wall_concrete)
    } else {
      group.add(boxMesh(block.w, block.h, block.d, mats[block.material], 0, block.h / 2, 0, block.id === 'container' ? 7 : 4.5))
      detailBlock(group, block)
    }
    scene.add(group)
    return block
  })
}

export function buildAtmosphere(scene, { plan }) {
  const padTime = padDecals(scene)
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
    const light = new T.PointLight(warm ? 0xffaa5d : 0x63d8ff, 220, 34, 1.75)
    light.position.set(x - sx * 2.1, 8.55, z - sz * 2.1)
    beacons.push(light)
    scene.add(light)
    const lamp = new T.Group()
    lamp.position.copy(light.position)
    lamp.lookAt(x - sx * 11, .05, z - sz * 11)
    lamp.add(boxMesh(.24, .23, 1.45, STEEL, 0, -.24, -.49),
      boxMesh(1.38, .48, .48, STEEL, 0, 0, -.16),
      boxMesh(1.19, .29, .08, lens, 0, 0, .12))
    scene.add(lamp)
    const shaft = new T.Mesh(new T.CylinderGeometry(.28, 4.05, 14.4, 32, 1, true), new T.ShaderMaterial({
      transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending,
      uniforms: { beamColor: { value: light.color } },
      vertexShader: `varying vec2 v; varying vec3 n; varying vec3 eye;
        void main() {
          v = uv; n = normalize(normalMatrix * normal);
          vec4 p = modelViewMatrix * vec4(position, 1.); eye = -p.xyz; gl_Position = projectionMatrix * p;
        }`,
      fragmentShader: `uniform vec3 beamColor; varying vec2 v; varying vec3 n; varying vec3 eye;
        void main() {
          float depth = smoothstep(0., .24, v.y) * (1. - .4*v.y);
          float volume = smoothstep(.04,.92,abs(dot(normalize(eye),normalize(n))));
          gl_FragColor = vec4(beamColor, depth * volume * .115);
          #include <colorspace_fragment>
        }`,
    }))
    shaft.position.z = 7.35
    shaft.rotation.x = -Math.PI / 2
    lamp.add(shaft)
  }
  const glow = new T.PointLight(0x62caff, 39, 15, 1.5)
  glow.position.set(0, 1.4, 0)
  scene.add(glow)
  const spawn = plan.spawns.find(cell => cell.actor === 'player')
  const sides = [-1, 1]
  for (const side of sides) {
    const beaconX = spawn.x + side * 3.6, beaconZ = spawn.z - 4.1
    const beacon = new T.PointLight(side < 0 ? 0x3ebfff : 0xff8f36, 31, 11, 1.8)
    beacon.position.set(beaconX, 1.16, beaconZ)
    scene.add(beacon)
    for (const [i, distance] of [3.1, 5.2, 6.0].entries()) {
      const x = spawn.x + side * distance, z = spawn.z - 4.3 + i * 1.9
      const post = new T.Group()
      post.position.set(x, 0, z)
      post.add(boxMesh(.44, .08, .44, STEEL, 0, .04, 0),
        boxMesh(.195, .72, .195, ALLOY, 0, .38, 0),
        boxMesh(.204, .11, .204, STEEL, 0, .49, 0),
        boxMesh(.216, .09, .216, i % 2 ? CYAN : AMBER, 0, .68, 0),
        boxMesh(.216, .065, .216, STEEL, 0, .76, 0))
      scene.add(post)
    }
  }
  const chips = new T.InstancedMesh(new T.DodecahedronGeometry(1, 0), ALLOY, 72)
  const piece = new T.Object3D()
  const random = i => ((Math.sin(i * 12.9898 + 6.73) * 43758.5453) % 1 + 1) % 1
  const edges = plan.cells.filter(cell => cell.id === 'courtyard' && Math.abs(cell.x) > 10 && Math.abs(cell.z) > 5)
  for (let i = 0; i < chips.count; i++) {
    const cell = edges[Math.floor(random(i) * edges.length)]
    piece.position.set(cell.x + random(i + 73) - .5, .045, cell.z + random(i + 147) - .5)
    piece.scale.set(.08 + random(i + 216) * .17, .034 + random(i + 243) * .044, .09 + random(i + 288) * .15)
    piece.rotation.y = random(i + 324) * Math.PI * 2
    piece.updateMatrix()
    chips.setMatrixAt(i, piece.matrix)
  }
  chips.castShadow = chips.receiveShadow = true
  scene.add(chips)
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
    padTime.value = time
    uniforms.time.value = time
    beacons.forEach((beacon, i) => { beacon.intensity = 206 + 36 * Math.sin(time * 1.92 + i * .82) ** 2 })
  }
}

export function buildStorm(scene) {
  const uniforms = { time: { value: 0 }, layer: { value: 1 } }
  const skin = new T.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending,
    vertexShader: `varying vec2 v;
      void main() { v = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
    fragmentShader: `uniform float time; uniform float layer; varying vec2 v;
      float hash(float n) { return fract(sin(n * 127.1 + 17.13) * 43758.5453); }
      void main() {
        float az = v.x * 6.2831853;
        float curtain = pow(.5 + .5*sin(az*59. + sin(v.y*22. - time*2.)*1.7 + time), 10.);
        float flow = sin(az*17. - v.y*41. + time*3.7 + sin(az*7. + v.y*13.)*1.1);
        float band = pow(.5 + .5*flow, 9.);
        float cells = v.x * 121.;
        float seed = hash(floor(cells));
        float stroke = fract(cells) - .5 + sin(v.y*101. + seed*29.)*.11 + sin(v.y*39. + seed*17.)*.14;
        float arc = (1. - smoothstep(.01,.09,abs(stroke))) * pow(.5 + .5*sin(time*(2.7+seed*3.)+seed*63.), 24.);
        arc *= smoothstep(seed*.3, .38+seed*.14, v.y) * (1. - smoothstep(.57+seed*.13,.9,v.y));
        float base = exp(-v.y*15.);
        vec3 col = mix(vec3(.37,.025,.74), vec3(.025,.74,1.), clamp(band*layer + .17*curtain, 0., 1.));
        col = mix(col, vec3(.58,.94,1.), arc*layer);
        float opacity = (.035 + base*.31 + curtain*.115 + band*.16*layer + arc*.6*layer) * (.33+.67*layer);
        gl_FragColor = vec4(col, opacity * (1. - smoothstep(.58,1.,v.y)));
        #include <colorspace_fragment>
      }`,
  })
  const geometry = new T.CylinderGeometry(1, 1, 21, 160, 1, true)
  const surface = new T.Mesh(geometry, skin)
  const halo = new T.Mesh(geometry, skin.clone())
  halo.material.uniforms.layer.value = .25
  surface.position.y = halo.position.y = 10.49
  const rings = [[.15, 0xca91ff, .96], [.48, 0x7d27ff, .47], [.85, 0x2ecaff, .19]].map(([width, color, opacity]) => {
    const ring = new T.Mesh(new T.RingGeometry(1 - width / 2, 1 + width / 2, 160), new T.MeshBasicMaterial({
      color, opacity, transparent: true, depthWrite: false, blending: T.AdditiveBlending,
    }))
    ring.rotation.x = -Math.PI / 2
    ring.position.y = .052
    ring.material.onBeforeCompile = shader => {
      shader.uniforms.inverseRadius = ring.userData.inverseRadius
      shader.vertexShader = 'uniform float inverseRadius;\n' + shader.vertexShader
      shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `
        #include <begin_vertex>
        float r = length(position.xy);
        transformed.xy *= (1. + (r - 1.) * inverseRadius) / r;
      `)
    }
    ring.userData.inverseRadius = { value: 1 }
    return ring
  })
  scene.add(surface, halo, ...rings)
  return (radius, time) => {
    surface.scale.set(radius, 1, radius)
    halo.scale.set(radius + .42, 1, radius + .42)
    for (const ring of rings) {
      ring.scale.set(radius, radius, 1)
      ring.userData.inverseRadius.value = 1 / radius
    }
    uniforms.time.value = time
    halo.material.uniforms.time.value = time - .61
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
