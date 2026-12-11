import { BLADE_CHARGE, distance, LANCE, WORM_LANE } from "./game.js";
import { loadImage, loadJSON, SIZE } from "./world.js";

const KINDS = ["hero", "trooper_melee", "trooper_ranged", "trooper_heavy",
  "sandworm", "spice_vein", "thumper", "vfx_combat"];
const SIZES = { hero: 11, trooper_melee: 11, trooper_ranged: 11, trooper_heavy: 12.2,
  sandworm: 26, spice_vein: 12, thumper: 10.5, vfx_combat: 13 };
const ISO = .51;
const TAU = Math.PI * 2;
const LIGHTS = 16;
const TEXT_COLORS = { spice: "#ffdb93", shield: "#a7edff", strike: "#ffae90" };
const sequence = (index) => ((index * .61803398875) % 1 + 1) % 1;
const COLORS = {
  shield: [.32, .74, 1], strike: [1, .17, .23], pulse: [1, .56, .22],
  harvest: [1, .45, .63], breach: [1, .47, .19], spice: [.96, .30, .65],
  dust: [.90, .68, .45], lance: [1, .46, .24],
};

const textureVertex = `#version 300 es
layout(location=0) in vec2 aScreen;
layout(location=1) in vec2 aUV;
layout(location=2) in vec2 aWorld;
uniform vec2 uViewport;
out vec2 vUV;
out vec2 vWorld;
void main() {
  vUV = aUV;
  vWorld = aWorld;
  gl_Position = vec4(aScreen.x / uViewport.x * 2.0 - 1.0, 1.0 - aScreen.y / uViewport.y * 2.0, 0.0, 1.0);
}`;

const textureFragment = `#version 300 es
precision highp float;
in vec2 vUV;
in vec2 vWorld;
uniform sampler2D uAlbedo;
uniform sampler2D uNormal;
uniform vec4 uLightPos[${LIGHTS}];
uniform vec4 uLightColor[${LIGHTS}];
uniform int uLights;
uniform bool uSprite;
uniform bool uFlip;
uniform bool uEnergy;
uniform float uOpacity;
out vec4 frag;
void main() {
  vec4 albedo = texture(uAlbedo, vUV);
  if (albedo.a < 0.072) discard;
  vec3 normal = texture(uNormal, vUV).rgb * 2.0 - 1.0;
  if (uFlip) normal.x *= -1.0;
  normal = normalize(mix(vec3(0.0, 0.0, 1.0), normal, 0.78));
  vec3 sun = normalize(vec3(-0.59, 0.53, 0.82));
  vec3 irradiance = vec3(0.64, 0.52, 0.43) + vec3(0.66, 0.57, 0.46) * max(dot(sun, normal), 0.0);
  vec3 glow = vec3(0.0);
  for (int i = 0; i < ${LIGHTS}; i++) {
    if (i >= uLights) break;
    vec4 light = uLightPos[i];
    vec2 d = light.xy - vWorld;
    float falloff = max(1.0 - length(d) / light.w, 0.0);
    if (falloff == 0.0) continue;
    vec3 ray = uSprite ? vec3((d.x - d.y) * 0.71, -(d.x + d.y) * 0.58, light.z)
                       : vec3(d.x, -d.y, light.z);
    float energy = falloff * falloff * uLightColor[i].a;
    vec3 lit = uLightColor[i].rgb * energy;
    irradiance += lit * (0.20 + 0.80 * max(dot(normalize(ray), normal), 0.0));
    glow += lit * 0.08;
  }
  vec3 lit = albedo.rgb * irradiance + glow;
  vec3 shaded = uEnergy ? mix(albedo.rgb, min(lit, vec3(1.0)), 0.20) : lit;
  frag = vec4(shaded, albedo.a * uOpacity);
}`;

const colorVertex = `#version 300 es
layout(location=0) in vec2 aScreen;
layout(location=1) in vec4 aColor;
uniform vec2 uViewport;
out vec4 vColor;
void main() {
  vColor = aColor;
  gl_Position = vec4(aScreen.x / uViewport.x * 2.0 - 1.0, 1.0 - aScreen.y / uViewport.y * 2.0, 0.0, 1.0);
}`;

const colorFragment = `#version 300 es
precision mediump float;
in vec4 vColor;
out vec4 frag;
void main() { frag = vColor; }
`;

function program(gl, vertexCode, fragmentCode) {
  const shaders = [[gl.VERTEX_SHADER, vertexCode], [gl.FRAGMENT_SHADER, fragmentCode]].map(([type, code]) => {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, code);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
    return shader;
  });
  const result = gl.createProgram();
  for (const shader of shaders) gl.attachShader(result, shader);
  gl.linkProgram(result);
  for (const shader of shaders) gl.deleteShader(shader);
  if (!gl.getProgramParameter(result, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(result));
  return result;
}

function geometry(gl, widths) {
  const vao = gl.createVertexArray(), buffer = gl.createBuffer();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  let offset = 0;
  for (const [index, width] of widths.entries()) {
    gl.enableVertexAttribArray(index);
    gl.vertexAttribPointer(index, width, gl.FLOAT, false, 24, offset * 4);
    offset += width;
  }
  return { vao, buffer };
}

function makeTexture(gl, image, mipmaps) {
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mipmaps ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
  if (mipmaps) gl.generateMipmap(gl.TEXTURE_2D);
  return texture;
}

export class Renderer {
  constructor(canvas, captions) {
    this.canvas = canvas;
    this.captions = captions.getContext("2d");
    this.gl = canvas.getContext("webgl2", { alpha: false, antialias: false, powerPreference: "high-performance" });
    if (!this.gl) throw new Error("WebGL2 is unavailable. Enable graphics acceleration and try again.");
    const gl = this.gl;
    this.textureProgram = program(gl, textureVertex, textureFragment);
    this.colorProgram = program(gl, colorVertex, colorFragment);
    this.uniforms = Object.fromEntries(["uViewport", "uAlbedo", "uNormal", "uLightPos[0]",
      "uLightColor[0]", "uLights", "uSprite", "uFlip", "uEnergy", "uOpacity"].map((name) =>
      [name, gl.getUniformLocation(this.textureProgram, name)]));
    this.colorViewport = gl.getUniformLocation(this.colorProgram, "uViewport");
    this.textured = geometry(gl, [2, 2, 2]);
    this.colored = geometry(gl, [2, 4]);
    this.camera = { x: SIZE / 2, y: SIZE / 2 };
    this.width = 1;
    this.height = 1;
    this.zoom = 1;
    this.cx = 0;
    this.cy = 0;
    this.shapes = [];
    this.sprites = new Map();
    this.positions = new Float32Array(LIGHTS * 4);
    this.colors = new Float32Array(LIGHTS * 4);
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.clearColor(.136, .085, .069, 1);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.useProgram(this.textureProgram);
    gl.uniform1i(this.uniforms.uAlbedo, 0);
    gl.uniform1i(this.uniforms.uNormal, 1);
  }

  async load() {
    const gl = this.gl;
    await Promise.all([Promise.all([loadImage("processed/map_albedo.png"), loadImage("normals/map_normal.png")])
      .then(([map, normal]) => {
        this.map = { image: makeTexture(gl, map, true), normal: makeTexture(gl, normal, true) };
      }), ...KINDS.map(async (kind) => {
      const [atlas, plan, normal] = await Promise.all([loadImage(`processed/${kind}_atlas.png`),
        loadJSON(`processed/${kind}_atlas.json`), loadImage(`normals/${kind}_normal.png`)]);
      this.sprites.set(kind, { image: makeTexture(gl, atlas, false), normal: makeTexture(gl, normal, false), plan });
    })]);
  }

  focus(point) {
    Object.assign(this.camera, this.cameraTarget(point));
  }

  cameraTarget(point) {
    const axis = point.x - point.y;
    const bias = (axis - Math.max(-30, Math.min(30, axis))) * .26;
    return { x: point.x - bias, y: point.y + bias };
  }

  resize() {
    const { canvas, gl } = this;
    this.width = canvas.clientWidth;
    this.height = canvas.clientHeight;
    const dpr = Math.min(1.5, window.devicePixelRatio || 1,
      1280 / Math.max(1, this.width), 720 / Math.max(1, this.height));
    const width = Math.max(1, Math.round(this.width * dpr));
    const height = Math.max(1, Math.round(this.height * dpr));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
      gl.viewport(0, 0, width, height);
    }
    const text = this.captions.canvas;
    if (text.width !== width || text.height !== height) {
      text.width = width;
      text.height = height;
    }
    const narrow = this.width < 650;
    this.zoom = narrow ? Math.max(4.7, Math.min(this.width / 75, this.height / 67))
      : Math.max(5.7, Math.min(11.7, this.width / 115, this.height / 69));
  }

  project(p) {
    const dx = p.x - this.camera.x, dy = p.y - this.camera.y;
    return { x: this.cx + (dx - dy) * this.zoom, y: this.cy + (dx + dy) * ISO * this.zoom };
  }

  unproject(x, y) {
    const a = (x - this.cx) / this.zoom, b = (y - this.cy) / (this.zoom * ISO);
    return { x: this.camera.x + (a + b) * .5, y: this.camera.y + (b - a) * .5 };
  }

  screenToWorld(x, y) {
    const bounds = this.canvas.getBoundingClientRect();
    return this.unproject(x - bounds.left, y - bounds.top);
  }

  mesh(which, vertices) {
    const gl = this.gl;
    gl.bindVertexArray(which.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, which.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(vertices), gl.STREAM_DRAW);
    gl.drawArrays(gl.TRIANGLES, 0, vertices.length / 6);
  }

  lightList(game, time) {
    const lights = [];
    const add = (p, color, radius, power) => lights.push({ p, color, radius, power });
    for (const effect of [...game.effects].reverse()) {
      if (!["shield", "strike", "pulse", "harvest", "breach"].includes(effect.type)) continue;
      const fade = 1 - effect.age / effect.life;
      const radius = effect.type === "breach" ? 25 : effect.type === "pulse" ? 17 : 12;
      add(effect, COLORS[effect.type], radius, (effect.type === "harvest" ? .9 : 2.4) * fade);
    }
    if (game.thumper) add(game.thumper, COLORS.pulse, 13, .45 + .25 * Math.sin(time * 9));
    if (game.bladeAt !== null) add(game.player, COLORS.strike, 8, Math.min(1.3, (game.time - game.bladeAt) * 4));
    for (const node of game.nodes) if (node.remaining) {
      add(node, COLORS.spice, 13, .43 + .19 * Math.sin(time * 3 + node.x));
    }
    return lights.slice(0, LIGHTS);
  }

  prepTexture(lights) {
    const gl = this.gl, u = this.uniforms;
    gl.useProgram(this.textureProgram);
    gl.uniform2f(u.uViewport, this.width, this.height);
    for (const [i, { p, color, radius, power }] of lights.entries()) {
      this.positions.set([p.x, p.y, 4, radius], i * 4);
      this.colors.set([...color, power], i * 4);
    }
    gl.uniform4fv(u["uLightPos[0]"], this.positions);
    gl.uniform4fv(u["uLightColor[0]"], this.colors);
    gl.uniform1i(u.uLights, lights.length);
  }

  texturedQuad(images, screen, coords, uv, opacity, sprite, flip, energy = false) {
    const gl = this.gl, u = this.uniforms;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, images.image);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, images.normal);
    gl.uniform1i(u.uSprite, +sprite);
    gl.uniform1i(u.uFlip, +flip);
    gl.uniform1i(u.uEnergy, +energy);
    gl.uniform1f(u.uOpacity, opacity);
    const vertices = [];
    for (const i of [0, 1, 2, 2, 1, 3]) {
      vertices.push(screen[i].x, screen[i].y, ...uv[i], coords[i].x, coords[i].y);
    }
    this.mesh(this.textured, vertices);
  }

  drawMap() {
    const points = [{ x: 0, y: 0 }, { x: SIZE, y: 0 }, { x: 0, y: SIZE }, { x: SIZE, y: SIZE }];
    this.texturedQuad(this.map, points.map((p) => this.project(p)), points,
      [[0, 0], [1, 0], [0, 1], [1, 1]], 1, false, false);
  }

  drawSprite(entity, index, { opacity = 1, scale = 1, flip = false } = {}) {
    const frames = this.sprites.get(entity.kind);
    const plan = frames.plan, frame = plan.frames[index];
    const p = this.project(entity);
    const width = SIZES[entity.kind] * this.zoom * scale;
    const height = width * frame.height / frame.width;
    const anchor = frame.pivot[1] - (entity.kind === "spice_vein" ? .34 : 0);
    const x = p.x - width * frame.pivot[0], y = p.y - height * anchor;
    if (x + width < 0 || x > this.width || y + height < 0 || y > this.height) return;
    const screen = [{ x, y }, { x: x + width, y }, { x, y: y + height }, { x: x + width, y: y + height }];
    let x0 = (frame.x + .5) / plan.width, x1 = (frame.x + frame.width - .5) / plan.width;
    const y0 = (frame.y + .5) / plan.height, y1 = (frame.y + frame.height - .5) / plan.height;
    if (flip) [x0, x1] = [x1, x0];
    const lightPoints = screen.map((q) => this.unproject(q.x, p.y + (q.y - p.y) * .24));
    this.texturedQuad(frames, screen, lightPoints, [[x0, y0], [x1, y0], [x0, y1], [x1, y1]],
      opacity, true, flip, entity.kind === "vfx_combat");
  }

  triangle(a, b, c, color, ea = 1, eb = ea, ec = ea) {
    this.shapes.push(a.x, a.y, ...color, ea, b.x, b.y, ...color, eb, c.x, c.y, ...color, ec);
  }

  disk(p, radius, color, alpha, border = 0) {
    const pt = (angle, r) => this.project({
      x: p.x + Math.cos(angle) * r, y: p.y + Math.sin(angle) * r,
    });
    const center = this.project(p);
    for (let i = 0; i < 32; i++) {
      const theta = i * TAU / 32, next = (i + 1) * TAU / 32;
      const a = pt(theta, radius), b = pt(next, radius);
      if (border) {
        const c = pt(theta, Math.max(0, radius - border)), d = pt(next, Math.max(0, radius - border));
        this.triangle(a, b, c, color, alpha);
        this.triangle(c, b, d, color, alpha);
      } else this.triangle(center, a, b, color, alpha, 0, 0);
    }
  }

  line(a, b, width, color, alpha) {
    const dx = b.x - a.x, dy = b.y - a.y, length = Math.hypot(dx, dy);
    if (length <= .001) return;
    const x = dy * width * .5 / length, y = -dx * width * .5 / length;
    const p = { x: a.x + x, y: a.y + y }, q = { x: a.x - x, y: a.y - y };
    const r = { x: b.x + x, y: b.y + y }, s = { x: b.x - x, y: b.y - y };
    this.triangle(p, q, r, color, alpha);
    this.triangle(r, q, s, color, alpha);
  }

  flush() {
    if (!this.shapes.length) return;
    this.gl.useProgram(this.colorProgram);
    this.gl.uniform2f(this.colorViewport, this.width, this.height);
    this.mesh(this.colored, this.shapes);
    this.shapes.length = 0;
  }

  paintGround(game, time) {
    for (const pad of game.world.pads) this.disk(pad, 2.2, COLORS.pulse, .32, .12);
    this.disk(game.player, 2.05, [.15, .75, 1], .83, .19);
    if (game.bladeAt !== null) {
      const progress = Math.min(1, (game.time - game.bladeAt) / BLADE_CHARGE);
      this.disk(game.player, 3.15, COLORS.strike, .27, .22);
      this.arc(game.player, 3.15, -Math.PI / 2, progress * TAU, [1, .51, .31], 3.5, .95);
      if (progress === 1) this.disk(game.player, 3.48, [1, .39, .22], .45, .09);
    }
    for (const node of game.nodes) {
      if (!node.remaining) continue;
      const active = node === game.harvesting;
      const pulse = .56 + .44 * Math.sin(time * 4 + node.y);
      this.disk(node, 3.7 + pulse * .4, COLORS.harvest, active ? .84 : .26 + pulse * .16, active ? .19 : .13);
    }
    for (const effect of game.effects) {
      const a = effect.age / effect.life, alpha = (1 - a) * .8;
      if (effect.type === "pulse") {
        this.disk(effect, .8 + a * 12, COLORS.pulse, alpha, .25);
      } else if (effect.type === "dust") {
        this.disk(effect, 1.4 + a * 4.5, COLORS.dust, alpha * .66);
      } else if (effect.type === "harvest") {
        this.disk(effect, .6 + a * 5.3, COLORS.harvest, alpha, .17);
      } else if (effect.type === "lance") {
        const center = this.project(effect);
        const heading = Math.atan2(effect.dir.y, effect.dir.x);
        const edge = (i) => {
          const angle = heading + (i / 8 * 2 - 1) * LANCE.halfAngle;
          return this.project({ x: effect.x + Math.cos(angle) * LANCE.reach,
            y: effect.y + Math.sin(angle) * LANCE.reach });
        };
        const alpha = .38 + a * .43;
        this.line(center, edge(0), 2, COLORS.lance, alpha);
        for (let i = 0; i < 8; i++) {
          const start = edge(i), end = edge(i + 1);
          this.triangle(center, start, end, COLORS.lance, alpha * .36);
          this.line(start, end, 2, COLORS.lance, alpha);
        }
        this.line(center, edge(8), 2, COLORS.lance, alpha);
      }
    }
    const worm = game.worm;
    if (worm) {
      const red = worm.diverted ? [1, .61, .27] : [1, .24, .19];
      const t = worm.age;
      for (let i = 0; i < 3; i++) {
        const r = 2 + ((t * 2.9 + i * 1.9) % 5.8);
        this.disk(worm, r, red, worm.breached ? .33 : .71, .23);
      }
      const corner = (length, width) => this.project({
        x: worm.x + worm.dir.x * length - worm.dir.y * width,
        y: worm.y + worm.dir.y * length + worm.dir.x * width,
      });
      const { halfLength: length, halfWidth: width } = WORM_LANE;
      const corners = [corner(-length, -width), corner(length, -width),
        corner(length, width), corner(-length, width)];
      const [a, b, c, d] = corners;
      const alpha = worm.breached ? .28 : .14;
      this.triangle(a, b, c, red, alpha);
      this.triangle(a, c, d, red, alpha);
      corners.forEach((start, i) => this.line(start, corners[(i + 1) % 4], 2, red, .72));
    }
  }

  arc(center, radius, start, length, color, width, alpha, lift = 0) {
    const point = (fraction) => {
      const angle = start + length * fraction;
      const p = this.project({ x: center.x + Math.cos(angle) * radius,
        y: center.y + Math.sin(angle) * radius });
      p.y -= lift * this.zoom;
      return p;
    };
    let previous = point(0);
    const steps = Math.max(1, Math.ceil(Math.abs(length) * 5));
    for (let i = 1; i <= steps; i++) {
      const p = point(i / steps);
      this.line(previous, p, width, color, alpha);
      previous = p;
    }
  }

  paintParticles(game, now) {
    for (let i = 1; i <= 55; i++) {
      const x = ((sequence(i) * this.width + now * (11 + i % 9)) % this.width);
      const y = ((sequence(i * 31) * this.height + now * 5) % this.height);
      const alpha = .10 + .27 * Math.sin(now + i) ** 2;
      this.line({ x, y }, { x: x + 2 + i % 3, y: y + .8 }, i % 5 ? 1.1 : 2, [1, .81, .49], alpha);
    }
    for (const node of game.nodes) {
      if (!node.remaining) continue;
      const p = this.project(node);
      if (p.x < -50 || p.x > this.width + 50 || p.y < -50 || p.y > this.height + 75) continue;
      for (let i = 0; i < 8; i++) {
        const a = (now * (.49 + .03 * i) + node.x + sequence(i)) % 1;
        const x = p.x + (sequence(i * 13 + 1) - .5) * 45 + a * 6;
        const y = p.y - this.zoom * (1 + 5.2 * a);
        this.line({ x, y }, { x: x + 1, y: y - 2.5 }, 2.2,
          i % 3 ? [1, .54, .29] : [1, .51, .82], Math.sin(a * Math.PI) * .84);
      }
    }
    for (const effect of game.effects) {
      const { type, age } = effect;
      if (type !== "shield" && type !== "strike" && type !== "breach") continue;
      const progress = age / effect.life;
      if (type === "strike") {
        const theta = Math.atan2(effect.dir.y, effect.dir.x) - 1.34;
        const tint = COLORS.strike, sweep = 2.65 * Math.min(1, .23 + progress * 3);
        const radius = (effect.slow ? 4.9 : 3.6) + progress * 2;
        this.arc(effect, radius, theta, sweep, tint, effect.slow ? 10 : 5, (1 - progress) * .36, 3);
        this.arc(effect, radius, theta, sweep, [1, .69, .49], effect.slow ? 3 : 2, 1 - progress, 3);
      }
      const count = type === "breach" ? 37 : type === "shield" ? 20 : 9;
      for (let i = 1; i <= count; i++) {
        const theta = sequence(i + effect.x) * TAU;
        const speed = .5 + sequence(i * 11) * 1.35;
        const radius = (.8 + progress * (type === "breach" ? 14 : 7)) * speed;
        const dx = Math.cos(theta), dy = Math.sin(theta);
        const p = this.project({ x: effect.x + dx * radius, y: effect.y + dy * radius });
        const arc = type === "breach" ? 4 * progress * (1 - progress) * speed : 0;
        p.y -= (2 + arc * 8) * this.zoom;
        const tip = { x: p.x + (dx - dy) * (type === "breach" ? 3 : 6),
          y: p.y + (dx + dy - arc) * 3 };
        this.line(p, tip, type === "breach" ? 2 + i % 4 : 1.8,
          type === "shield" && i % 4 === 0 ? [.73, .93, 1] : COLORS[type], (1 - progress) * .9);
      }
    }
  }

  paintCallouts(effects) {
    const ctx = this.captions;
    ctx.setTransform(ctx.canvas.width / this.width, 0, 0, ctx.canvas.height / this.height, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);
    ctx.textAlign = "center";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#1a0e10";
    ctx.lineWidth = 3.5;
    for (const effect of effects) {
      if (effect.type !== "callout") continue;
      const p = this.project(effect), progress = effect.age / effect.life;
      const y = p.y - effect.lift * this.zoom - 29 * Math.sin(progress * Math.PI / 2);
      ctx.font = effect.text.startsWith("-") ? "900 21px system-ui" : "800 14px system-ui";
      ctx.globalAlpha = Math.min(1, (1 - progress) * 3);
      ctx.fillStyle = TEXT_COLORS[effect.tone];
      ctx.strokeText(effect.text, p.x, y);
      ctx.fillText(effect.text, p.x, y);
    }
    ctx.globalAlpha = 1;
  }

  renderActors(game, now, lights) {
    const actors = [];
    const p = game.player;
    actors.push([p, p.action ? Math.min(7, 4 + Math.floor((.49 - p.action) * 9))
      : p.motion ? Math.floor(p.motion * 9) % 4 : 1,
    { flip: p.dir.x < p.dir.y, opacity: p.invulnerable && Math.floor(now * 27) % 2 ? .65 : 1 }]);
    for (const enemy of game.enemies) {
      const index = enemy.windup ? 4 : enemy.action ? Math.min(7, 5 + Math.floor((.44 - enemy.action) * 7))
        : enemy.motion ? Math.floor(enemy.motion * 8) % 4 : 1;
      actors.push([enemy, index, { flip: enemy.dir.x < enemy.dir.y }]);
    }
    for (const node of game.nodes) {
      actors.push([node, node.remaining === 0 ? 3 : node.remaining <= 10 ? 2 : Math.floor(now * 3 + node.x) % 2,
        { scale: node.remaining ? 1 : 1.18 }]);
    }
    if (game.thumper) actors.push([game.thumper, Math.floor(now * 5) % 4, {}]);
    if (game.worm && game.worm.breached) {
      const a = (game.worm.age - 2.05) / 1.43;
      const q = Math.min(1, a);
      const offset = -9 + 18 * q;
      const worm = { ...game.worm, x: game.worm.x + game.worm.dir.x * offset,
        y: game.worm.y + game.worm.dir.y * offset };
      actors.push([worm, Math.min(3, Math.floor(a * 4)), {}]);
    }
    for (const [actor] of actors) {
      if (actor.kind !== "spice_vein") this.disk(actor, actor.kind === "sandworm" ? 7 : 2.65, [.08, .042, .035], .63);
    }
    for (const effect of game.effects) {
      const a = effect.age / effect.life;
      const kind = { ...effect, kind: "vfx_combat" };
      if (effect.type === "shield") actors.push([kind, a > .44 ? 1 : 0, { opacity: 1 - a * .67 }]);
      if (effect.type === "strike") actors.push([kind, a > .42 ? 3 : 2,
        { opacity: 1 - a * .62, flip: effect.dir.x < effect.dir.y }]);
    }
    actors.sort(([a], [b]) => (a.x + a.y) - (b.x + b.y));
    this.flush();
    this.prepTexture(lights);
    for (const actor of actors) this.drawSprite(...actor);
    for (const dart of game.darts) {
      const tail = { x: dart.x - dart.dir.x * 2, y: dart.y - dart.dir.y * 2 };
      const color = dart.friendly ? COLORS.shield : [1, .72, .42];
      this.line(this.project(tail), this.project(dart), 6, color, .29);
      this.line(this.project(tail), this.project(dart), 2, color, .93);
    }
    for (const enemy of game.enemies) {
      if (enemy.hp === enemy.stats.hp && !enemy.windup && !enemy.stagger) continue;
      const pos = this.project(enemy);
      const y = pos.y - SIZES[enemy.kind] * this.zoom * .76;
      this.line({ x: pos.x - 12, y }, { x: pos.x + 12, y }, 4, [.12, .07, .06], .91);
      this.line({ x: pos.x - 12, y }, { x: pos.x - 12 + 24 * enemy.hp / enemy.stats.hp, y }, 2.5,
        enemy.windup ? [1, .57, .26] : enemy.stagger ? COLORS.shield : [.96, .42, .26], 1);
    }
    this.paintParticles(game, now);
    this.flush();
  }

  draw(game, dt, now) {
    if (game.phase === "title") return;
    if (game.phase !== "playing" && this.lastPhase === game.phase && this.canvas.clientWidth === this.width
      && this.canvas.clientHeight === this.height) return;
    this.lastPhase = game.phase;
    this.resize();
    const p = this.cameraTarget(game.player);
    const follow = 1 - Math.exp(-dt * 7);
    this.camera.x += (p.x - this.camera.x) * follow;
    this.camera.y += (p.y - this.camera.y) * follow;
    const shake = game.shake;
    this.cx = this.width * .5 + Math.sin(now * 76) * shake;
    this.cy = this.height * .55 + Math.cos(now * 61) * shake * .7;
    this.gl.clear(this.gl.COLOR_BUFFER_BIT);
    const lights = this.lightList(game, now);
    this.prepTexture(lights);
    this.drawMap();
    this.paintGround(game, now);
    this.renderActors(game, now, lights);
    this.paintCallouts(game.effects);
  }
}
