import { clamp, abilities } from './mission.js';
import { vertex, fragment, screenVertex, screenFragment, dustVertex, dustFragment } from './shaders.js';

const white = [1, 1, 1, 1];
const full = [0, 0, 1, 1];
const tau = Math.PI * 2;

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Missing art: ' + url));
    image.src = url;
  });
}

function programFor(gl, vert, frag) {
  const program = gl.createProgram();
  gl.bindAttribLocation(program, 0, 'aCorner');
  for (const [type, source] of [[gl.VERTEX_SHADER, vert], [gl.FRAGMENT_SHADER, frag]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
  return program;
}

function uniforms(gl, program, names) {
  return Object.fromEntries(names.map(name => [name, gl.getUniformLocation(program, name)]));
}

export class ArenaView {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = this.gl = canvas.getContext('webgl2', {alpha: false, antialias: false, depth: false});
    if (!gl) throw new Error('WebGL 2 is not available in this browser.');
    const program = this.program = programFor(gl, vertex, fragment);
    gl.useProgram(program);
    const quad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    const position = gl.getAttribLocation(program, 'aCorner');
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
    const names = ['uRect', 'uView', 'uUV', 'uTint', 'uRot', 'uMode', 'uAlbedo', 'uNormal', 'uLight[0]', 'uColor[0]', 'uAdvanced'];
    this.uniform = uniforms(gl, program, names);
    gl.uniform1i(this.uniform.uAlbedo, 0);
    gl.uniform1i(this.uniform.uNormal, 1);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.clearColor(.045, .05, .075, 1);
    this.view = {x: 0, y: 0, width: 1, height: 1};
    this.camera = {x: 0, y: 0};
    this.quality = 1;
    this.sample = [];
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const device = info && gl.getParameter(info.UNMASKED_RENDERER_WEBGL);
    this.hdr = Boolean(device && !/swiftshader|llvmpipe|software/i.test(device)
      && gl.getExtension('EXT_color_buffer_float'));
    if (this.hdr) this.preparePost();
  }

  preparePost() {
    const gl = this.gl;
    this.screen = programFor(gl, screenVertex, screenFragment);
    this.post = uniforms(gl, this.screen, ['uScene', 'uPixel', 'uLamp', 'uPlasma', 'uTime', 'uWard', 'uTier']);
    this.dust = programFor(gl, dustVertex, dustFragment);
    this.dustUniform = uniforms(gl, this.dust, ['uView', 'uTime']);
    this.scene = gl.createTexture();
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.scene);
    for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, p, gl.LINEAR);
    for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, p, gl.CLAMP_TO_EDGE);
    this.sceneBuffer = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.sceneBuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.scene, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  resizePost(width, height) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.scene);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, width, height, 0, gl.RGBA, gl.HALF_FLOAT, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.sceneBuffer);
    this.hdr = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.sceneSize = [width, height];
  }

  finishPost(m) {
    const gl = this.gl, v = this.view, p = this.post;
    if (this.quality > .63) {
      gl.useProgram(this.dust);
      gl.uniform4f(this.dustUniform.uView, v.x, v.y, v.width, v.height);
      gl.uniform1f(this.dustUniform.uTime, m.elapsed);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.quality > .8 ? 1600 : 560);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.disable(gl.BLEND);
    gl.useProgram(this.screen);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.scene);
    gl.uniform1i(p.uScene, 2);
    gl.uniform2f(p.uPixel, 1 / this.canvas.width, 1 / this.canvas.height);
    const lamp = m.stage >= 2 ? m.medbay : m.gates[1];
    gl.uniform2f(p.uLamp, (lamp.x - v.x) / v.width, 1 - (lamp.y - v.y) / v.height);
    let rail;
    for (let i = m.fx.length - 1; i >= 0; i--) {
      if (m.fx[i].index !== 1) continue;
      rail = m.fx[i];
      break;
    }
    if (rail) gl.uniform4f(p.uPlasma, (rail.x - v.x) / v.width, 1 - (rail.y - v.y) / v.height, rail.ttl / rail.life, 0);
    else gl.uniform4f(p.uPlasma, 0, 0, 0, 0);
    gl.uniform1f(p.uWard, clamp((m.hero.x - 880) / 310, 0, 1));
    gl.uniform1f(p.uTime, m.elapsed);
    gl.uniform1f(p.uTier, this.quality);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.enable(gl.BLEND);
    gl.useProgram(this.program);
  }

  async load(assets, atlas) {
    this.atlas = atlas;
    this.textures = {};
    await Promise.all(['arena', 'actors', 'combat', 'effects'].map(async name => {
      const images = await Promise.all([loadImage(assets[name]), loadImage(assets[name + 'Normal'])]);
      this.textures[name] = images.map(image => this.texture(image));
    }));
  }

  texture(image) {
    const gl = this.gl, tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tex;
  }

  frame(mission, snap = false, frameTime = 0) {
    const gl = this.gl, c = this.canvas;
    if (frameTime >= .2) {
      this.quality = Math.max(.5, this.quality * .75);
      this.sample.length = 0;
    } else if (frameTime > 0) {
      this.sample.push(frameTime);
      if (this.sample.length >= 8) {
        this.sample.sort((a, b) => a - b);
        const median = this.sample[4];
        if (median > .039) this.quality = Math.max(.5, this.quality * .82);
        else if (median < .018) this.quality = Math.min(1, this.quality + .05);
        this.sample.length = 0;
      }
    }
    const dpr = Math.min(1, window.devicePixelRatio || 1) * this.quality;
    const width = Math.max(1, Math.round(c.clientWidth * dpr)), height = Math.max(1, Math.round(c.clientHeight * dpr));
    if (c.width !== width || c.height !== height) {
      c.width = width;
      c.height = height;
      gl.viewport(0, 0, width, height);
    }
    if (this.hdr && (this.sceneSize?.[0] !== width || this.sceneSize?.[1] !== height)) this.resizePost(width, height);
    const scale = Math.max(c.clientHeight / mission.height, Math.min(c.clientWidth / 640, c.clientHeight / 610));
    const v = this.view, hero = mission.hero;
    v.width = c.clientWidth / scale;
    v.height = c.clientHeight / scale;
    const anchor = v.width < 850 ? .43 : .39;
    const targetX = clamp(hero.x - v.width * anchor, 0, Math.max(0, mission.width - v.width));
    const targetY = clamp(hero.y - v.height * .52, Math.min(0, (mission.height - v.height) * .5), Math.max(0, mission.height - v.height));
    const camera = this.camera, shake = mission.shake * 27;
    camera.x = snap ? targetX : camera.x + (targetX - camera.x) * .18;
    camera.y = snap ? targetY : camera.y + (targetY - camera.y) * .18;
    v.x = camera.x + Math.sin(mission.elapsed * 115) * shake;
    v.y = camera.y + Math.sin(mission.elapsed * 143) * shake;
    gl.uniform4f(this.uniform.uView, v.x, v.y, v.width, v.height);
    return v;
  }

  bind(name) {
    const gl = this.gl;
    if (this.bound === name) return;
    for (const [index, texture] of this.textures[name].entries()) {
      gl.activeTexture(gl.TEXTURE0 + index);
      gl.bindTexture(gl.TEXTURE_2D, texture);
    }
    this.bound = name;
  }

  quad(x, y, width, height, tint, mode = 0, angle = 0, uv = full) {
    const gl = this.gl, u = this.uniform;
    const v = this.view, radius = Math.max(width, height);
    if (x + radius < v.x || y + radius < v.y || x - radius > v.x + v.width || y - radius > v.y + v.height) return;
    gl.uniform4f(u.uRect, x, y, width, height);
    gl.uniform4fv(u.uTint, tint);
    gl.uniform4fv(u.uUV, uv);
    gl.uniform2f(u.uRot, Math.cos(angle), Math.sin(angle));
    gl.uniform1f(u.uMode, mode);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  line(a, b, width, color) {
    this.quad((a.x + b.x) * .5, (a.y + b.y) * .5, Math.hypot(a.x - b.x, a.y - b.y), width,
      color, 4, Math.atan2(b.y - a.y, b.x - a.x));
  }

  sprite(sheet, row, col, x, y, size, angle = 0, tint = white) {
    this.bind(sheet);
    const actor = sheet === 'actors';
    const combat = sheet === 'combat';
    const cols = combat ? 12 : actor ? 8 : this.atlas.columns;
    const rows = combat ? 24 : actor ? 32 : this.atlas.columns;
    const inset = .65 / (actor || combat ? 128 : this.atlas.cell);
    this.quad(x, y, size, size, tint, 0, angle,
      [(col + inset) / cols, (row + inset) / rows, (col + 1 - inset) / cols, (row + 1 - inset) / rows]);
  }

  lights(mission) {
    const hero = mission.hero, time = mission.elapsed, gate = mission.gates[1], med = mission.medbay;
    const pulse = .50 + Math.sin(time * 5.5) * .23;
    const list = [
      {x: hero.x, y: hero.y, radius: 205, color: [.1, .72, 1], power: .65},
      {x: gate.x, y: gate.y, radius: 260, color: mission.stage ? [.08, .85, .58] : [1, .05, .21], power: pulse * 1.8},
      {x: med.x, y: med.y, radius: 295, color: [.2, 1, .64], power: mission.stage === 3 ? 1.9 : .65},
      ...mission.flashes.slice(-4).map(light => ({...light, power: light.ttl / light.life * 1.6})),
      ...mission.shots.slice(-2).map(shot => ({...shot, radius: 100, power: .78}))
    ].slice(0, 8);
    const lights = new Float32Array(32), colors = new Float32Array(24);
    list.forEach((l, i) => {
      lights.set([l.x, l.y, l.radius, l.power], i * 4);
      colors.set(l.color, i * 3);
    });
    this.gl.uniform4fv(this.uniform['uLight[0]'], lights);
    this.gl.uniform3fv(this.uniform['uColor[0]'], colors);
  }

  draw(m, reticle) {
    const gl = this.gl, t = m.elapsed, hero = m.hero;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.hdr ? this.sceneBuffer : null);
    gl.uniform1f(this.uniform.uAdvanced, this.hdr && this.quality > .63 ? 1 : 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    this.lights(m);
    this.bind('arena');
    this.quad(m.width / 2, m.height / 2, m.width, m.height, white);
    const gateColor = m.stage ? [.18, 1, .66] : [1, .19, .34];
    for (const gate of m.gates) {
      this.quad(gate.x, gate.y, m.stage ? 15 : m.tile - 4, m.tile - (m.stage ? 13 : 4), [...gateColor, m.stage ? .29 : .26], 4);
      this.quad(gate.x, gate.y, 7, m.tile - 6, [...gateColor, .65 + Math.sin(t * 5) * .2], 4);
    }
    const medColor = m.stage === 3 ? [.25, 1, .6] : [.67, .91, 1];
    this.quad(m.medbay.x, m.medbay.y, 95 + Math.sin(t * 3) * 10, 95 + Math.sin(t * 3) * 10, [...medColor, m.stage === 3 ? .8 : .26], 2);
    this.quad(m.medbay.x, m.medbay.y, 18, 4, [...medColor, .8], 4);
    this.quad(m.medbay.x, m.medbay.y, 4, 18, [...medColor, .8], 4);
    for (const cache of m.caches) {
      if (cache.used) continue;
      this.quad(cache.x, cache.y, 30, 30, [.25, .95, .72, .55], 2);
      this.quad(cache.x, cache.y, 13, 4, [.75, 1, .82, 1], 4);
      this.quad(cache.x, cache.y, 4, 13, [.75, 1, .82, 1], 4);
    }
    const active = m.active(), v = this.view;
    const onScreen = e => e.x > v.x - 70 && e.x < v.x + v.width + 70
      && e.y > v.y - 70 && e.y < v.y + v.height + 90;
    for (const e of active) {
      if (!e.warning) continue;
      const {charge, x, y} = e.warning, color = e.control ? [.72, .36, 1] : [1, .36, .18];
      const angle = Math.atan2(y - e.y, x - e.x), span = e.type === 'warden' ? .11 : 0;
      const range = Math.hypot(x - e.x, y - e.y);
      for (const spread of span ? [-span, 0, span] : [0]) {
        const a = angle + spread;
        this.line(e, {x: e.x + Math.cos(a) * range, y: e.y + Math.sin(a) * range}, 1 + charge, [...color, .15 + charge * .4]);
      }
    }
    for (const e of [hero, ...active, ...m.enemies.filter(e => !e.hp)].filter(onScreen).sort((a, b) => a.y - b.y)) {
      const player = e === hero, width = player ? 114 : [0, 82, 88, 116][e.row];
      const row = player ? 0 : this.atlas.actors.indexOf(e.type);
      const color = player ? [.41, .94, 1] : e.control ? [.72, .36, 1] : [1, .23, .24];
      this.quad(e.x, e.y + 3, width * .62, width * .27, [.018, .01, .03, .88], 3);
      if (this.hdr && this.quality > .8) {
        const side = m.stage < 2 ? 1 : -1;
        this.quad(e.x + side * width * .13, e.y + width * .07, width * .88, width * .29, [.012, .018, .03, .52], 3, side * .34);
      }
      if (e.hp) this.quad(e.x, e.y, width * .49, width * .39, [...color, .53], 2);
      const heading = e.poseFacing ?? e.facing;
      const gait = e.moving && !e.hit && !e.attack && !e.warning && e.hp;
      const directions = gait ? 8 : 4, arc = tau / directions;
      const sector = Math.round(heading / arc);
      const facing = (sector % directions + directions) % directions;
      let animation = row * 8, frame = facing;
      let sheet = 'actors', action = -1, progress = 0;
      let lean = (heading - sector * arc) * .25;
      let lift = 0, kick = 0;
      if (!e.hp) {
        action = 2;
        progress = clamp(e.death / .42, 0, 1);
        lean *= 1 - progress;
      } else if (e.hit) {
        action = 1;
        progress = 1 - e.hit / .18;
      } else if (e.attack) {
        action = 0;
        progress = 1 - e.attack / e.attackDuration;
        kick = player && e.attackKind === 0 ? 9 * Math.sin(progress * Math.PI) : -4 * (1 - progress) ** 3;
      } else if (e.warning || !e.moving) {
        animation += e.warning ? 5 : 4;
        frame = facing * 2 + (e.warning ? 0 : Math.floor(t * 2) % 2);
        kick = e.warning ? -e.warning.charge * 3 : 0;
      } else {
        animation += Math.floor(e.phase) % 4;
        lift = Math.sin(e.phase * Math.PI) * (e.type === 'scout' ? 2.8 : 1.2);
      }
      if (action >= 0) {
        sheet = 'combat';
        animation = (row * 3 + action) * 2 + Math.floor(facing / 2);
        frame = (facing % 2) * 6 + Math.min(5, Math.floor(progress * 6));
      }
      if (e.type === 'scout' && e.hp) lift += 4 + Math.sin(t * 8 + row) * 2.5;
      this.sprite(sheet, animation, frame, e.x + Math.cos(heading) * kick,
        e.y - width * .22 - lift + Math.sin(heading) * kick * .55,
        width, lean, e.hit ? [1.45, .9, .8, 1] : player ? [1.25, 1.19, 1.12, 1] : white);
      if (!player && e.hp) {
        const health = e.hp / e.maxHp;
        this.quad(e.x, e.y - width * .59, 31, 4, [.06, .04, .08, .83], 4);
        this.quad(e.x - 15 * (1 - health), e.y - width * .59, health * 30, 2, [...color, 1], 4);
      }
    }
    if (hero.shield) {
      const alpha = Math.min(1, hero.shield * 2);
      this.quad(hero.x, hero.y, 137, 137, [.12, 1, .61, .13 * alpha], 1);
      this.quad(hero.x, hero.y, 143, 143, [.48, 1, .79, .68 * alpha], 2);
      this.quad(hero.x, hero.y, 160, 160, [.18, .91, .62, .24 * alpha], 2);
    }
    for (const s of m.shots) {
      this.quad(s.x, s.y, 55, 46, [...s.color, .8], 3);
      this.quad(s.x, s.y, 22, 4, [...s.color, 1], 4, s.angle);
      this.quad(s.x, s.y, 12, 1.6, [1, .91, .9, 1], 4, s.angle);
    }
    for (const f of m.fx) {
      const alpha = f.ttl / f.life, color = abilities[f.index].color;
      const row = this.atlas.effects.indexOf(['punch', 'rail', 'shield', 'hack'][f.index]);
      this.sprite('effects', row, Math.min(3, Math.floor((1 - alpha) * 4)), f.x, f.y,
        f.size, f.index < 2 ? f.angle : 0, [1.24, 1.22, 1.22, Math.min(1, alpha * 2.4)]);
      if (f.index === 1) {
        this.line(f.origin, f.end, 13 * alpha, [...color, .55 * alpha]);
        this.line(f.origin, f.end, 4 * alpha, [.9, 1, 1, .96 * alpha]);
      } else if (f.index === 3) {
        this.quad(f.x, f.y, 100 + 210 * (1 - alpha), 100 + 210 * (1 - alpha), [...color, .7 * alpha], 2);
        if (f.end) this.line(f.origin, f.end, 5, [...color, alpha]);
      } else if (f.index === 0) {
        const direction = f.angle, extent = .84;
        for (let i = 0; i < 8; i++) {
          const a = direction + (i / 7 * 2 - 1) * extent, radius = 57 + (1 - alpha) * 52;
          this.quad(f.origin.x + Math.cos(a) * radius, f.origin.y + Math.sin(a) * radius,
            35, 7, [...color, alpha], 1, a + tau / 4);
        }
      }
    }
    for (const p of m.particles) {
      this.quad(p.x, p.y, p.size * 2.6, p.size, [...p.color, Math.min(1, p.ttl * 3)], 1, Math.atan2(p.dy, p.dx));
    }
    if (reticle) {
      this.quad(reticle.x, reticle.y, 24, 24, [.93, .98, 1, .75], 2);
      this.quad(reticle.x, reticle.y, 3, 3, [1, 1, 1, .76], 1);
    }
    if (m.heat) {
      this.quad(v.x + v.width / 2, v.y + v.height / 2, v.width, v.height, [.8, .025, .025, m.heat * .39], 4);
    }
    if (this.hdr) this.finishPost(m);
  }
}
