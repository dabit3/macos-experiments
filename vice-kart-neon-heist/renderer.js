(() => {
  "use strict";
  const { track, gatePositions, gateHalfWidth, abilities } = Vice;
  const files = {
    coast: "assets/processed/coast.webp", landNormal: "assets/normals/coast.webp",
    plan: "assets/plan/map_plan.png", cars: "assets/processed/vehicles.webp",
    carNormal: "assets/normals/vehicles.webp", effects: "assets/processed/effects.webp",
    effectNormal: "assets/normals/effects.webp"
  };
  const vertex = `#version 300 es
  precision highp float;
  uniform vec2 camera, viewport, worldSize;
  uniform vec4 rect;
  uniform vec2 direction;
  uniform int mode;
  out vec2 local;
  out vec2 world;
  void main() {
    local = vec2(float(gl_VertexID & 1), float((gl_VertexID >> 1) & 1));
    if (mode == 0) {
      world = camera + (local - .5) * viewport;
      gl_Position = vec4(local.x * 2. - 1., 1. - local.y * 2., 0., 1.);
    } else {
      vec2 p = (local - .5) * rect.zw;
      world = rect.xy + vec2(p.x * direction.x - p.y * direction.y,
                             p.x * direction.y + p.y * direction.x);
      vec2 screen = (world - camera) / viewport;
      gl_Position = vec4(screen.x * 2., -screen.y * 2., 0., 1.);
    }
  }`;
  const fragment = `#version 300 es
  precision highp float;
  precision highp int;
  in vec2 local;
  in vec2 world;
  out vec4 outColor;
  uniform sampler2D albedo, normals, plan;
  uniform vec2 worldSize, direction;
  uniform vec4 atlas;
  uniform int mode, count;
  uniform float alpha;
  uniform vec4 lightPos[8], lightColor[8];
  uniform vec2 lightDir[8];
  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }
  void main() {
    vec2 uv = mode == 0 ? world / worldSize : atlas.xy + local * atlas.zw;
    vec4 texel = texture(albedo, uv);
    if (mode != 0 && texel.a < .02) discard;
    vec3 color = texel.rgb;
    vec3 n = texture(normals, uv).xyz * 2. - 1.;
    float wet = 0.;
    if (mode == 0) {
      vec3 zone = texture(plan, uv).rgb;
      wet = float(distance(zone, vec3(74., 65., 88.)/255.) < .06 ||
                  distance(zone, vec3(238.,206.,146.)/255.) < .06 ||
                  distance(zone, vec3(56.,180.,175.)/255.) < .06);
      float grit = hash(floor(world * vec2(1.3, 1.8)));
      float streak = sin(world.x * .17 + sin(world.y * .028) * 1.7) * .5 + .5;
      color = mix(color, vec3(.058,.073,.104) + color * .22 + grit * .033 +
                  vec3(.025,.014,.038)*streak, wet);
      n = mix(n, vec3((grit-.5)*.19, (streak-.5)*.24, 1.), wet * .68);
    } else {
      n.xy = vec2(n.x * direction.x - n.y * direction.y,
                  n.x * direction.y + n.y * direction.x);
    }
    n = normalize(vec3(n.xy, max(.35,n.z)));
    vec3 lit = color * (mode == 0 ? vec3(.79,.83,.99) : vec3(.97,1.01,1.08));
    for (int i = 0; i < 8; i++) {
      if (i >= count) break;
      vec2 delta = lightPos[i].xy - world;
      float dist = length(delta);
      if (dist >= lightPos[i].z) continue;
      float beam = lightPos[i].w > 0.
        ? smoothstep(lightPos[i].w, .95, dot(-delta / max(.001,dist), lightDir[i])) : 1.;
      vec3 incoming = normalize(vec3(delta, 42.));
      float fade = pow(1. - dist / lightPos[i].z, 1.8) * beam * lightColor[i].a;
      float lambert = max(dot(n, incoming), .0);
      float sheen = pow(max(dot(n, normalize(incoming + vec3(0,0,1))), 0.), 15.);
      lit += lightColor[i].rgb * fade * (color * (lambert + .14) * 1.14 + .035 +
                    sheen * (.07 + .30 * wet)) * (mode == 0 ? 1. : .48);
    }
    outColor = vec4(lit, texel.a * alpha);
  }`;

  const laneLines = [-57, 0, 57].map(offset => {
    const path = new Path2D();
    track.route.forEach(([x, y], i) => {
      const a = track.route[(i + track.route.length-1) % track.route.length];
      const b = track.route[(i + 1) % track.route.length];
      const length = Math.hypot(b[0]-a[0], b[1]-a[1]);
      path[i ? "lineTo" : "moveTo"](x - (b[1]-a[1])*offset/length, y + (b[0]-a[0])*offset/length);
    });
    path.closePath();
    return path;
  });

  class Renderer {
    static camera(w, h, player) {
      const zoom = Math.max(Math.min(w / 560, h / 520, 1.85), w / track.width, h / track.height);
      const width = w / zoom, height = h / zoom;
      const lead = Math.min(94, player.speed * .32);
      const clampCenter = (center, span, size) => Math.max(span / 2, Math.min(size - span / 2, center));
      const x = clampCenter(player.x + Math.cos(player.angle) * lead, width, track.width);
      const y = clampCenter(player.y + Math.sin(player.angle) * lead, height, track.height);
      return { x, y, width, height, zoom };
    }

    constructor(surface, ink) {
      this.surface = surface;
      this.ink = ink;
      this.ctx = ink.getContext("2d");
      const gl = this.gl = surface.getContext("webgl2", { alpha: false, antialias: false });
      if (!gl) throw Error("WebGL2 is unavailable. Enable browser graphics acceleration and reload.");
      const renderer = gl.getExtension("WEBGL_debug_renderer_info");
      this.software = renderer && /swiftshader|llvmpipe|software/i.test(
        gl.getParameter(renderer.UNMASKED_RENDERER_WEBGL));
      const program = gl.createProgram();
      for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
        const shader = gl.createShader(type);
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
        gl.attachShader(program, shader);
        gl.deleteShader(shader);
      }
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
      gl.useProgram(program);
      this.u = Object.fromEntries("camera viewport worldSize rect direction mode atlas count alpha albedo normals plan lightPos lightColor lightDir"
        .split(" ").map(name => [name, gl.getUniformLocation(program, name)]));
      gl.uniform2f(this.u.worldSize, track.width, track.height);
      gl.uniform1i(this.u.albedo, 0);
      gl.uniform1i(this.u.normals, 1);
      gl.uniform1i(this.u.plan, 2);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      this.textures = {};
      this.ready = Promise.all(Object.entries(files).map(([key, path]) => new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => {
          const texture = gl.createTexture();
          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(gl.TEXTURE_2D, texture);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, key === "plan" ? gl.NEAREST : gl.LINEAR);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, key === "plan" ? gl.NEAREST : gl.LINEAR);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
          this.textures[key] = texture;
          resolve();
        };
        image.onerror = () => reject(Error("Could not load " + path));
        image.src = path;
      })));
      this.ready.then(() => this.bind(2, "plan"), () => {});
    }
    bind(unit, key) {
      const gl = this.gl;
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, this.textures[key]);
    }
    sprite(x, y, size, angle, column, row, rows, opacity) {
      const { gl, u } = this;
      gl.uniform4f(u.rect, x, y, size, size);
      gl.uniform2f(u.direction, Math.cos(angle), Math.sin(angle));
      gl.uniform4f(u.atlas, column / 4, row / rows, .25, 1 / rows);
      gl.uniform1f(u.alpha, opacity);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    lights(race) {
      const p = race.player, a = p.angle, t = race.t;
      const positions = [], colors = [], dirs = [];
      function add(x, y, range, rgb, power, cone = 0, angle = 0) {
        if (positions.length >= 32) return;
        positions.push(x, y, range, cone);
        colors.push(...rgb, power);
        dirs.push(Math.cos(angle), Math.sin(angle));
      }
      add(p.x + Math.cos(a)*18, p.y + Math.sin(a)*18, 225, [.50,.92,1], 2.6, .62, a);
      add(p.x - Math.cos(a)*30, p.y - Math.sin(a)*30, 76, [.16,1,.78], race.boost > 0 ? 2.9 : 1.3);
      for (const car of race.enemies) {
        const tone = car.id === 2 ? [1,.39,.05] : Math.sin(t*14+car.id) > 0 ? [.1,.33,1] : [1,.04,.23];
        add(car.x, car.y, 111, tone, car.stun > 0 ? .55 : 2.6);
      }
      const gate = gatePositions[race.gate];
      add(gate.x, gate.y, 115, [.13,1,.7], 1.1);
      const effect = race.effects.at(-1);
      if (effect) add(effect.x, effect.y, 150, effect.kind === 3 ? [1,.58,.18] : [.15,.54,1],
        (1 - (t - effect.start) / .85) * 3.4);
      this.gl.uniform1i(this.u.count, dirs.length / 2);
      this.gl.uniform4fv(this.u.lightPos, positions);
      this.gl.uniform4fv(this.u.lightColor, colors);
      this.gl.uniform2fv(this.u.lightDir, dirs);
    }
    render(race) {
      const { gl, u, ctx } = this;
      const w = this.surface.clientWidth, h = this.surface.clientHeight;
      if (!w || !h) return;
      const dpr = Math.min(devicePixelRatio, 1.5, 1280 / w, 900 / h);
      const renderScale = this.software ? Math.min(dpr, 600 / Math.max(w, h)) : dpr;
      const pw = Math.round(w * renderScale), ph = Math.round(h * renderScale);
      if (this.surface.width !== pw || this.surface.height !== ph) {
        this.surface.width = pw;
        this.surface.height = ph;
        gl.viewport(0, 0, pw, ph);
      }
      const iw = Math.round(w * dpr), ih = Math.round(h * dpr);
      if (this.ink.width !== iw || this.ink.height !== ih) {
        this.ink.width = iw;
        this.ink.height = ih;
      }
      const p = race.player, camera = Renderer.camera(w, h, p);
      gl.uniform2f(u.viewport, camera.width, camera.height);
      gl.uniform2f(u.camera, camera.x, camera.y);
      this.lights(race);
      this.bind(0, "coast");
      this.bind(1, "landNormal");
      gl.uniform1i(u.mode, 0);
      gl.uniform1f(u.alpha, 1);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.uniform1i(u.mode, 1);
      this.bind(0, "cars");
      this.bind(1, "carNormal");
      for (const car of race.enemies) this.sprite(car.x, car.y, 61, car.angle, car.id+1, 0, 1, 1);
      this.sprite(p.x, p.y, 69, p.angle, 0, 0, 1, race.invul > 0 && Math.sin(race.t*33) > 0 ? .55 : 1);
      this.bind(0, "effects");
      this.bind(1, "effectNormal");
      for (const f of race.effects) {
        const t = (race.t-f.start) / .85;
        this.sprite(f.x, f.y, 68 + t * 140, 0, Math.min(3, Math.floor(t * 4)), f.kind, 4, 1-t*.64);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      ctx.translate(w / 2 - camera.x * camera.zoom, h / 2 - camera.y * camera.zoom);
      ctx.scale(camera.zoom, camera.zoom);
      ctx.lineWidth = 1.1;
      ctx.strokeStyle = "#8af3d540";
      ctx.stroke(laneLines[0]);
      ctx.stroke(laneLines[2]);
      ctx.setLineDash([10, 17]);
      ctx.strokeStyle = "#f5e6c06b";
      ctx.stroke(laneLines[1]);
      ctx.setLineDash([]);
      this.decals(ctx, race);
    }
    decals(ctx, race) {
      const p = race.player, t = race.t;
      ctx.lineWidth = 1.5;
      const gate = gatePositions[race.gate];
      ctx.save();
      ctx.translate(gate.x, gate.y);
      ctx.rotate(gate.angle);
      ctx.strokeStyle = "#9effdf";
      ctx.fillStyle = "#63ffbc22";
      ctx.shadowColor = "#45ffbc";
      ctx.shadowBlur = 11;
      ctx.fillRect(-6, 1 - gateHalfWidth, 12, 2 * (gateHalfWidth - 1));
      ctx.setLineDash([8, 4]);
      ctx.lineDashOffset = -t * 34;
      ctx.strokeRect(-7, -gateHalfWidth, 14, 2 * gateHalfWidth);
      ctx.restore();
      ctx.fillStyle = "#c8ffee";
      ctx.font = "bold 8px monospace";
      ctx.textAlign = "center";
      ctx.fillText(race.gate ? "ESCAPE 0" + race.gate : "LAP GATE", gate.x, gate.y - 69);
      for (const pickup of race.pickups) {
        if (pickup.ready > t) continue;
        const { color, letter } = abilities[pickup.ability];
        ctx.save();
        ctx.translate(pickup.x, pickup.y - Math.sin(t * 4 + pickup.x) * 3);
        ctx.rotate(Math.PI / 4);
        ctx.shadowColor = color;
        ctx.shadowBlur = 12;
        ctx.strokeStyle = color;
        ctx.fillStyle = "#040e25ee";
        ctx.fillRect(-10,-10,20,20);
        ctx.strokeRect(-10,-10,20,20);
        ctx.rotate(-Math.PI / 4);
        ctx.fillStyle = color;
        ctx.font = "bold 12px monospace";
        ctx.fillText(letter, 0, 4);
        ctx.restore();
      }
      for (const slick of race.slicks) {
        ctx.beginPath();
        ctx.ellipse(slick.x, slick.y, 23, 13, .28, 0, Math.PI * 2);
        ctx.fillStyle = "#1c1537bc";
        ctx.strokeStyle = "#d497fb9b";
        ctx.fill();
        ctx.stroke();
      }
      for (const f of race.effects) {
        const elapsed = (t-f.start)/.85;
        ctx.globalAlpha = (1-elapsed)*.8;
        ctx.strokeStyle = abilities[f.kind].color;
        ctx.beginPath();
        ctx.arc(f.x, f.y, 18 + elapsed * (f.kind === 1 ? 124 : 64), 0, Math.PI*2);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      if (race.boost > 0 || race.streak > 0) {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.angle);
        ctx.strokeStyle = race.boost > 0 ? "#72fff3" : "#ffa4da";
        ctx.shadowColor = ctx.strokeStyle;
        ctx.shadowBlur = 9;
        for (let i = 0; i < 7; i++) {
          const a = ((i * .137 + t*3) % 1);
          const y = (i%2 ? -1 : 1) * (5 + i);
          ctx.globalAlpha = 1-a;
          ctx.beginPath();
          ctx.moveTo(-25-a*68, y * (1+a));
          ctx.lineTo(-37-a*82, y * (1+a));
          ctx.stroke();
        }
        ctx.restore();
      }
    }
  }
  globalThis.ViceRenderer = Renderer;
})();
