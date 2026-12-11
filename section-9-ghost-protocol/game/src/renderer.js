const CAP = 14;
const unitQuad = new Float32Array([0, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1, 1]);
const asset = (path) => new URL(`../../assets/${path}`, import.meta.url);
const clamps = (n, lo, hi) => Math.min(Math.max(n, lo), hi);

const lightingVertex = `#version 300 es
in vec2 a_position;
uniform vec4 u_camera;
uniform vec4 u_rect;
uniform vec4 u_uv;
uniform float u_flip;
out vec2 v_position;
out vec2 v_uv;
void main() {
  v_position = u_rect.xy + a_position * u_rect.zw;
  vec2 ndc = (v_position - u_camera.xy) / u_camera.zw * 2.0 - 1.0;
  gl_Position = vec4(ndc.x, -ndc.y, 0.0, 1.0);
  v_uv = u_uv.xy + vec2(mix(a_position.x, 1.0 - a_position.x, u_flip), a_position.y) * u_uv.zw;
}`;

const lightingFragment = `#version 300 es
precision highp float;
uniform sampler2D u_color;
uniform sampler2D u_normals;
uniform sampler2D u_skyMask;
uniform vec4 u_lights[${CAP}];
uniform vec3 u_hues[${CAP}];
uniform int u_count;
uniform float u_flip;
uniform float u_cloak;
uniform float u_time;
uniform vec4 u_tint;
uniform int u_layer;
in vec2 v_position;
in vec2 v_uv;
out vec4 out_color;
void main() {
  vec4 albedo = texture(u_color, v_uv);
  if (u_layer == 1) {
    out_color = vec4(albedo.rgb * vec3(0.75, 0.92, 1.00), 1.0);
    return;
  }
  if (u_layer == 2) albedo.a *= 1.0 - texture(u_skyMask, v_uv).r;
  if (albedo.a < 0.008) discard;
  vec3 normal = normalize(texture(u_normals, v_uv).rgb * 2.0 - 1.0);
  normal.x *= 1.0 - 2.0 * u_flip;
  normal.y *= -1.0;
  vec3 illuminated = vec3(0.83, 0.87, 0.91);
  for (int i = 0; i < ${CAP}; i++) {
    if (i >= u_count) break;
    vec4 light = u_lights[i];
    vec2 offset = light.xy - v_position;
    float decay = max(0.0, 1.0 - length(offset) / light.z);
    float diffuse = max(0.0, dot(normal, normalize(vec3(offset, light.z * 0.31))));
    illuminated += u_hues[i] * light.w * decay * decay * (0.20 + 1.25 * diffuse);
  }
  vec3 shaded = (albedo.rgb * illuminated + max(illuminated - 1.0, 0.0) * 0.045) * u_tint.rgb;
  float ripple = smoothstep(0.25, 0.82, abs(sin(v_position.y * 0.23 + u_time * 15.0)));
  shaded = mix(shaded, vec3(0.13, 0.74, 0.94) * (0.43 + ripple * 0.72), u_cloak * 0.65);
  out_color = vec4(shaded, albedo.a * u_tint.a * mix(1.0, 0.23 + ripple * 0.35, u_cloak));
}`;

const inkVertex = `#version 300 es
in vec2 a_position;
in vec4 a_color;
uniform vec4 u_camera;
out vec4 v_color;
void main() {
  vec2 ndc = (a_position - u_camera.xy) / u_camera.zw * 2.0 - 1.0;
  gl_Position = vec4(ndc.x, -ndc.y, 0.0, 1.0);
  v_color = a_color;
}`;

const inkFragment = `#version 300 es
precision mediump float;
in vec4 v_color;
out vec4 out_color;
void main() { out_color = v_color; }`;

const SIGNS = [
  [180, 820, 260, 0.72, [0.26, 0.80, 1]], [465, 595, 255, 0.48, [0.26, 0.82, 1]],
  [960, 285, 340, 0.58, [0.17, 0.86, 1]], [1260, 700, 275, 0.64, [1, 0.23, 0.53]],
  [1860, 336, 356, 0.72, [0.20, 0.79, 1]], [2450, 394, 320, 0.64, [1, 0.17, 0.57]],
  [2740, 750, 290, 0.52, [0.25, 0.80, 1]], [3290, 340, 360, 0.66, [1, 0.19, 0.57]],
  [3670, 390, 280, 0.68, [0.22, 0.89, 1]],
];

function program(gl, vert, frag) {
  const shaders = [[gl.VERTEX_SHADER, vert], [gl.FRAGMENT_SHADER, frag]].map(([type, source]) => {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
    return shader;
  });
  const id = gl.createProgram();
  for (const shader of shaders) gl.attachShader(id, shader);
  gl.linkProgram(id);
  if (!gl.getProgramParameter(id, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(id));
  for (const shader of shaders) gl.deleteShader(shader);
  return {
    id, position: gl.getAttribLocation(id, 'a_position'), color: gl.getAttribLocation(id, 'a_color'),
    uniforms: Object.fromEntries(['camera', 'rect', 'uv', 'flip', 'color', 'normals', 'lights[0]',
      'hues[0]', 'count', 'cloak', 'time', 'tint', 'layer', 'skyMask'].map((key) => [key, gl.getUniformLocation(id, `u_${key}`)])),
  };
}

export async function jsonAsset(path) {
  const response = await fetch(asset(path));
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
  return response.json();
}

async function imageAsset(path) {
  const image = new Image();
  image.src = asset(path).href;
  await image.decode();
  return image;
}

export class Renderer {
  constructor(canvas, signals) {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: true, depth: false });
    if (!gl) throw new Error('WebGL2 is not available. Try a current browser with graphics acceleration enabled.');
    this.gl = gl;
    this.canvas = canvas;
    this.signals = signals;
    this.marker = signals.getContext('2d');
    this.lighting = program(gl, lightingVertex, lightingFragment);
    this.ink = program(gl, inkVertex, inkFragment);
    this.quad = gl.createVertexArray();
    gl.bindVertexArray(this.quad);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, unitQuad, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(this.lighting.position);
    gl.vertexAttribPointer(this.lighting.position, 2, gl.FLOAT, false, 0, 0);
    this.lines = gl.createVertexArray();
    this.lineData = gl.createBuffer();
    gl.bindVertexArray(this.lines);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.lineData);
    gl.enableVertexAttribArray(this.ink.position);
    gl.vertexAttribPointer(this.ink.position, 2, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(this.ink.color);
    gl.vertexAttribPointer(this.ink.color, 4, gl.FLOAT, false, 24, 8);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    this.camera = [0, 0, 1280, 710];
    this.follow = [0, 0];
    this.initialCamera = true;
    this.atlases = {};
  }

  texture(image) {
    const gl = this.gl;
    const id = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, id);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    return id;
  }

  async load() {
    const atlases = [
      ...['hero_run', 'hero_idle', 'hero_jump', 'hero_attack', 'enforcer', 'drone', 'turret']
        .map((name) => ['sprites', name]),
      ...['vfx_cloak', 'vfx_hack', 'vfx_slash', 'vfx_muzzle'].map((name) => ['vfx', name]),
    ];
    const loadAtlas = async ([folder, name]) => {
      const meta = await jsonAsset(`processed/${folder}/${name}.json`);
      const [image, normal] = await Promise.all([
        imageAsset(`processed/${folder}/${meta.image}`), imageAsset(`normals/${folder}/${meta.normal}`),
      ]);
      this.atlases[name] = { ...meta, albedo: this.texture(image), normals: this.texture(normal) };
    };
    const loadWorld = async () => {
      const [image, normal, mask, skyline] = await Promise.all([
        imageAsset('processed/world_albedo.png'), imageAsset('normals/world_normal.png'),
        imageAsset('processed/world_sky_mask.png'), imageAsset('processed/bg_skyline.png'),
      ]);
      this.world = { albedo: this.texture(image), normals: this.texture(normal) };
      this.skyMask = this.texture(mask);
      this.skyline = { albedo: this.texture(skyline), normals: this.world.normals };
    };
    await Promise.all([loadWorld(), ...atlases.map(loadAtlas)]);
  }

  worldPoint(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const [x, y, w, h] = this.camera;
    return { x: x + (clientX - rect.left) / rect.width * w,
      y: y + (clientY - rect.top) / rect.height * h };
  }

  setCamera(engine, time, dt) {
    const { canvas, gl, camera } = this;
    const ratio = Math.min(devicePixelRatio || 1, 1.7);
    const width = Math.max(1, Math.round(canvas.clientWidth * ratio));
    const height = Math.max(1, Math.round(canvas.clientHeight * ratio));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
      this.signals.width = width;
      this.signals.height = height;
    }
    gl.viewport(0, 0, width, height);
    camera[3] = Math.min(747, Math.max(675, 699 * (height / width) ** 0.07));
    camera[2] = Math.min(engine.level.width, camera[3] * width / height);
    const title = engine.mode === 'title';
    const aimX = clamps(title ? 810 + 64 * Math.sin(time * 0.22) : engine.hero.x - camera[2] * 0.31,
      0, engine.level.width - camera[2]);
    const aimY = clamps(title ? 142 + 21 * Math.cos(time * 0.19) : engine.hero.y - camera[3] * 0.70,
      0, engine.level.height - camera[3]);
    const blend = this.initialCamera ? 1 : 1 - Math.exp(-dt * 9);
    const [fx, fy] = this.follow;
    this.follow = [fx + (aimX - fx) * blend, fy + (aimY - fy) * blend];
    const kick = engine.kick;
    const strength = kick ? kick.strength * Math.max(0, 1 - (engine.time - kick.at) / 0.18) ** 2 : 0;
    camera[0] = this.follow[0] + (kick?.x ?? 0) * strength * Math.cos(time * 83);
    camera[1] = this.follow[1] + (kick?.y ?? 0) * strength * Math.cos(time * 83);
    this.initialCamera = false;
  }

  lightUniforms(engine, time) {
    const dynamic = engine.effects.map((effect) => {
      const progress = (engine.time - effect.start) / effect.duration;
      const slash = effect.name === 'vfx_slash';
      const muzzle = effect.name === 'vfx_muzzle';
      const emp = effect.name === 'vfx_hack';
      return [effect.x + (slash ? (progress - 0.3) * 125 * effect.facing : 0),
        effect.y + (slash ? Math.cos(progress * Math.PI) * -45 : 0),
        effect.radius * (emp ? 0.6 + progress * 0.7 : 1),
        (muzzle ? 5.4 : emp || slash ? 3.35 : 1.8) * (1 - progress) ** (muzzle ? 3 : 1.6), effect.color];
    });
    if (engine.hero.cloak) dynamic.push([engine.hero.x, engine.hero.y - 39, 202,
      0.56 + 0.21 * Math.sin(time * 8), [0.05, 0.73, 1]]);
    for (const trace of engine.traces) dynamic.push([trace.x, trace.y, 190, 0.86, trace.color]);
    for (const spark of engine.sparks.slice(-3)) dynamic.push([spark.x, spark.y, 120,
      2.2 * Math.max(0, 1 - (engine.time - spark.start) / 0.13), spark.color]);
    for (const unit of engine.units) {
      if (unit.hp > 0 && unit.kind === 'turret' && unit.trace > 0.22) {
        dynamic.push([unit.x, unit.y - 35, 165, unit.trace * 0.65, [1, 0.12, 0.52]]);
      }
    }
    const ambient = SIGNS.map(([x, y, r, power, color], i) => [x, y, r,
      power * (0.84 + Math.sin(time * (1.9 + i * 0.07) + i) * 0.18
        + Math.sin(time * 36 + i * 2) * 0.075), color]);
    const lights = [...dynamic.reverse(), ...ambient].filter(([x, , r]) => x >= this.camera[0] - r
      && x <= this.camera[0] + this.camera[2] + r).slice(0, CAP);
    const gl = this.gl;
    const u = this.lighting.uniforms;
    gl.uniform1i(u.count, lights.length);
    if (lights.length) {
      gl.uniform4fv(u['lights[0]'], lights.flatMap((light) => light.slice(0, 4)));
      gl.uniform3fv(u['hues[0]'], lights.flatMap((light) => light[4]));
    }
  }

  drawTexture(texture, rect, uv = [0, 0, 1, 1], facing = 1, tint = [1, 1, 1, 1], cloak = 0, layer = 0) {
    const gl = this.gl;
    const u = this.lighting.uniforms;
    gl.uniform4fv(u.rect, rect);
    gl.uniform4fv(u.uv, uv);
    gl.uniform1f(u.flip, facing < 0 ? 1 : 0);
    gl.uniform4fv(u.tint, tint);
    gl.uniform1f(u.cloak, cloak);
    gl.uniform1i(u.layer, layer);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture.albedo);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, texture.normals);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  drawFrame(atlas, number, x, y, scale, facing, tint, cloak) {
    const { x: sx, y: sy, width, height, pivot } = atlas.frames[number];
    const origin = facing < 0 ? width - pivot.x : pivot.x;
    this.drawTexture(atlas, [x - origin * scale, y - pivot.y * scale, width * scale, height * scale],
      [sx / atlas.width, sy / atlas.height, width / atlas.width, height / atlas.height], facing, tint, cloak);
  }

  drawPeople(engine) {
    for (const unit of engine.units) {
      if (unit.x < this.camera[0] - 150 || unit.x > this.camera[0] + this.camera[2] + 150) continue;
      if (!unit.hp && (unit.kind !== 'guard' || engine.time - unit.deadAt > 1.4)) continue;
      const hacked = unit.hackedUntil > engine.time;
      const firing = engine.time - unit.firedAt < 0.22;
      const name = unit.kind === 'guard' ? 'enforcer' : unit.kind;
      const atlas = this.atlases[name];
      const action = name === 'enforcer' ? (!unit.hp ? 'hit' : firing || unit.trace > 0.35 ? 'fire'
        : Math.floor(engine.time * 6 + unit.id) % 2 ? 'patrol' : 'idle')
        : name === 'drone' ? (unit.trace > 0.26 ? 'scan' : 'hover')
          : hacked ? 'hacked' : firing ? 'fire' : unit.trace > 0.24 ? 'lock' : 'idle';
      const frames = atlas.animations[action];
      const frame = frames[Math.floor(engine.time * 7) % frames.length];
      const size = name === 'enforcer' ? 0.46 : name === 'drone' ? 0.32 : 0.35;
      const hitFlash = engine.time - unit.hitAt < 0.115;
      const tint = hitFlash ? [3.1, 2.7, 2.5, 1] : hacked ? [0.62, 1.12, 1.18, 1]
        : [1, 1, 1, unit.hp ? 1 : clamps((1.4 - (engine.time - unit.deadAt)) * 2, 0, 1)];
      this.drawFrame(atlas, frame, unit.x, unit.y, size, unit.facing, tint, 0);
    }
    const hero = engine.hero;
    if (hero.hp) {
      for (const ghost of engine.ghosts) {
        const fade = 1 - (engine.time - ghost.start) / 0.17;
        this.drawFrame(this.atlases.hero_attack, ghost.frame, ghost.x, ghost.y,
          0.49, ghost.facing, [0.28, 2.0, 2.6, 0.53 * fade], 0);
      }
      const tint = engine.damageFlash > 0 ? [1.28, 0.71, 0.81, 1] : [1.04, 1.06, 1.09, 1];
      this.drawFrame(this.atlases[hero.atlas], hero.frame, hero.x, hero.y, 0.49, hero.facing, tint, Number(hero.cloak));
    }
    for (const effect of engine.effects) {
      const atlas = this.atlases[effect.name];
      const progress = clamps((engine.time - effect.start) / effect.duration, 0, 0.999);
      this.drawFrame(atlas, Math.floor(progress * 4), effect.x, effect.y,
        effect.size, effect.facing, [1.18, 1.18, 1.24, 1 - progress * 0.42], 0);
    }
  }

  drawInk(engine, time) {
    const gl = this.gl;
    const vertices = [];
    const point = (x, y, rgba) => vertices.push(x, y, ...rgba);
    const line = (x, y, ex, ey, width, rgba) => {
      const scale = width * 0.5 / (Math.hypot(ex - x, ey - y) || 1);
      const dx = (ey - y) * scale;
      const dy = (x - ex) * scale;
      for (const [px, py] of [[x + dx, y + dy], [x - dx, y - dy], [ex + dx, ey + dy],
        [x - dx, y - dy], [ex - dx, ey - dy], [ex + dx, ey + dy]]) point(px, py, rgba);
    };
    for (const ray of engine.traces) {
      const alpha = 1 - (engine.time - ray.start) / ray.duration;
      line(ray.x, ray.y, ray.tx, ray.ty, ray.width * 4, [...ray.color, alpha * 0.20]);
      line(ray.x, ray.y, ray.tx, ray.ty, ray.width, [...ray.color, alpha * 0.73]);
      line(ray.x * 0.14 + ray.tx * 0.86, ray.y * 0.14 + ray.ty * 0.86,
        ray.tx, ray.ty, ray.width * 1.1, [1, 0.99, 0.87, alpha]);
    }
    for (const spray of engine.footfalls) {
      const age = engine.time - spray.start;
      const alpha = Math.max(0, 1 - age / 0.24);
      const water = spray.kind === 'step';
      const wall = spray.kind === 'wall';
      const tint = water ? [0.29, 0.86, 1] : wall ? [1, 0.64, 0.31] : [0.53, 0.65, 0.69];
      for (let i = 0; i < (water ? 7 : 10); i++) {
        const vx = (i - (water ? 3 : 5)) * 19 + spray.direction * 46;
        const vy = -(20 + (i * 37 % 70));
        const t = Math.max(0, age - (wall ? 0.035 : 0.025));
        line(spray.x + vx * t, spray.y + vy * t + 220 * t ** 2,
          spray.x + vx * age, spray.y + vy * age + 220 * age ** 2, wall ? 1.6 : 1.3,
          [...tint, alpha * (water || wall ? 0.72 : 0.35)]);
      }
    }
    for (const burst of engine.sparks) {
      const age = engine.time - burst.start;
      const alpha = Math.max(0, 1 - age / 0.27);
      for (let i = 0; i < 12; i++) {
        const angle = i * 2.399 + burst.x * 0.013;
        const vx = Math.cos(angle) * (110 + i * 16) + burst.direction * 125;
        const vy = Math.sin(angle) * (92 + i * 10);
        const start = Math.max(0, age - (0.028 + i % 4 * 0.008));
        line(burst.x + vx * start, burst.y + vy * start + 340 * start ** 2,
          burst.x + vx * age, burst.y + vy * age + 340 * age ** 2, 1 + i % 2,
          [...burst.color, alpha ** 1.3]);
      }
    }
    for (const effect of engine.effects) {
      if (effect.name !== 'vfx_hack') continue;
      const progress = (engine.time - effect.start) / effect.duration;
      const radius = 16 + 165 * progress;
      for (let i = 0; i < 36; i++) {
        const a = i * Math.PI / 18;
        const b = (i + 1) * Math.PI / 18;
        line(effect.x + Math.cos(a) * radius, effect.y + Math.sin(a) * radius * 0.62,
          effect.x + Math.cos(b) * radius, effect.y + Math.sin(b) * radius * 0.62,
          2.5 * (1 - progress), [0.45, 0.78, 1, 0.74 * (1 - progress)]);
      }
    }
    for (const unit of engine.units) {
      if (!unit.charge) continue;
      const { x, y, originY, start, ends } = unit.charge;
      const charge = clamps((engine.time - start) / (ends - start), 0, 1);
      const spread = (1 - charge) * 17;
      for (const offset of [-spread, spread]) {
        line(unit.x, originY, x, y + offset, 1.4, [1, 0.09, 0.29, 0.26 + charge * 0.53]);
      }
      line(unit.x, originY, x, y, 3 + charge * 6, [1, 0.05, 0.24, 0.12 + charge * 0.18]);
    }
    for (const shot of engine.projectiles) {
      const color = shot.reflected ? [0.22, 0.95, 1] : [1, 0.18, 0.37];
      const x = shot.x - shot.vx * 0.026;
      const y = shot.y - shot.vy * 0.026;
      line(x, y, shot.x, shot.y, 8, [...color, 0.35]);
      line(x, y, shot.x, shot.y, 2.8, [...color, 0.96]);
      line(shot.x - shot.vx * 0.010, shot.y - shot.vy * 0.010, shot.x, shot.y, 1.5, [1, 0.94, 0.94, 1]);
    }
    if (engine.mode === 'playing') {
      const extract = engine.level.extraction;
      const markerY = extract.y - 102 + Math.sin(time * 3) * 5;
      line(extract.x - 11, markerY - 8, extract.x, markerY + 3, 2.5, [0.25, 0.99, 1, 0.82]);
      line(extract.x, markerY + 3, extract.x + 11, markerY - 8, 2.5, [0.25, 0.99, 1, 0.82]);
    }
    const [cx, cy, cw, ch] = this.camera;
    for (let i = 0; i < 145; i++) {
      const depth = i % 3;
      const speed = 390 + depth * 180;
      const x = cx + ((i * 91.782 - time * speed * 0.17 - cx * (0.20 + 0.2 * depth)) % cw + cw) % cw;
      const y = cy + ((i * 59.356 + time * speed - cy * 0.30) % ch + ch) % ch;
      line(x, y, x - 2 - depth * 1.7, y + 10 + depth * 10, 0.75 + depth * 0.22,
        [0.40, 0.80, 0.94, 0.11 + depth * 0.055]);
    }
    gl.useProgram(this.ink.id);
    gl.uniform4fv(this.ink.uniforms.camera, this.camera);
    gl.bindVertexArray(this.lines);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.lineData);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(vertices), gl.STREAM_DRAW);
    gl.drawArrays(gl.TRIANGLES, 0, vertices.length / 6);
  }

  drawSignals(engine, time, show) {
    const ctx = this.marker;
    const { width, height } = this.signals;
    ctx.clearRect(0, 0, width, height);
    if (!show) return;
    const [cx, cy, cw, ch] = this.camera;
    const scale = width / cw;
    const screen = (x, y) => [(x - cx) * scale, (y - cy) * height / ch];
    ctx.lineCap = 'round';
    for (const unit of engine.units) {
      if (!unit.hp || unit.trace < 0.08 || unit.hackedUntil > engine.time) continue;
      const [x, y] = screen(unit.x, unit.y - (unit.kind === 'drone' ? 25 : 88));
      if (x < -20 || x > width + 20 || y < -20 || y > height + 20) continue;
      const start = Math.PI * 1.19;
      const span = Math.PI * 0.62;
      ctx.beginPath();
      ctx.arc(x, y, 13 * scale, start, start + span);
      ctx.lineWidth = 3.8 * scale;
      ctx.strokeStyle = '#0b111ceb';
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x, y, 13 * scale, start, start + span * unit.trace);
      ctx.lineWidth = 2 * scale;
      ctx.strokeStyle = unit.trace > 0.88 ? '#ff5b80' : '#ffce7d';
      ctx.stroke();
    }
    const target = engine.canExtract() ? engine.level.extraction
      : engine.hero.energy >= 28 && engine.time >= engine.hero.cooldown.hack ? engine.findHackTarget() : null;
    if (!target) return;
    const [x, y] = screen(target.x, target.y - (target.kind === 'drone' ? 42 : 111) + Math.sin(time * 4) * 3);
    ctx.font = `bold ${Math.max(12, 14 * scale)}px ui-monospace, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#0a1623db';
    ctx.fillRect(x - 16 * scale, y - 10 * scale, 32 * scale, 20 * scale);
    ctx.fillStyle = '#a2fff1';
    ctx.fillText('[E]', x, y);
  }

  frame(engine, time, dt, showSignals) {
    const gl = this.gl;
    this.setCamera(engine, time, dt);
    gl.clearColor(0.02, 0.03, 0.06, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.lighting.id);
    gl.bindVertexArray(this.quad);
    gl.uniform4fv(this.lighting.uniforms.camera, this.camera);
    gl.uniform1i(this.lighting.uniforms.color, 0);
    gl.uniform1i(this.lighting.uniforms.normals, 1);
    gl.uniform1i(this.lighting.uniforms.skyMask, 2);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.skyMask);
    gl.uniform1f(this.lighting.uniforms.time, time);
    this.lightUniforms(engine, time);
    const [x, y, width, height] = this.camera;
    const panoWidth = Math.max(1920, width + (engine.level.width - width) * 0.25 + 18);
    const panoHeight = Math.max(panoWidth * (1080 / 1920), height + 100);
    this.drawTexture(this.skyline, [x, y, width, height],
      [(Math.max(0, x) * 0.25 + 8) / panoWidth, Math.max(0, y) * 0.14 / panoHeight,
        width / panoWidth, height / panoHeight], 1, undefined, 0, 1);
    this.drawTexture(this.world, [0, 0, engine.level.width, engine.level.height], undefined, 1, undefined, 0, 2);
    if (engine.mode !== 'title') this.drawPeople(engine);
    this.drawInk(engine, time);
    this.drawSignals(engine, time, showSignals);
  }
}
