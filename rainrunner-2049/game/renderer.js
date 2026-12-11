(() => {
  const { project, unproject, clamp, distance, pose } = Rainrunner;
  const vertex = `#version 300 es
    layout(location=0) in vec2 corner;
    uniform vec4 rect;
    uniform vec4 frame;
    uniform vec3 camera;
    uniform vec2 viewport;
    out vec2 uv;
    out vec2 world;
    void main(){
      world=rect.xy+corner*rect.zw;
      uv=frame.xy+corner*frame.zw;
      vec2 pixel=world*camera.z+camera.xy;
      gl_Position=vec4(pixel/viewport*vec2(2.,-2.)+vec2(-1.,1.),0.,1.);
    }`;
  const fragment = `#version 300 es
    precision highp float;
    uniform sampler2D paint;
    uniform sampler2D normals;
    uniform vec4 lights[8];
    uniform vec3 colors[8];
    uniform int lightCount;
    uniform float emission;
    uniform bool terrain;
    uniform float clock;
    uniform vec3 shock;
    in vec2 uv;
    in vec2 world;
    out vec4 outputColor;
    void main(){
      vec2 coords=uv;
      if(terrain){
        vec2 d=(world-shock.xy)*vec2(1.,2.);
        float r=length(d), band=r-shock.z*135.;
        if(shock.z<1. && abs(band)<21.){
          float wave=sin(band*.29)*(1.-abs(band)/21.)*(1.-shock.z);
          coords+=d/max(r,1.)*wave*.009;
        }
        coords=1.-abs(mod(coords,2.)-1.);
      }
      vec4 a=texture(paint,coords);
      if(a.a<.035) discard;
      vec3 n=normalize(texture(normals,coords).rgb*2.-1.+vec3(0.,0.,.0001));
      vec3 diffuse=terrain?vec3(.88,.89,.94):vec3(.73,.81,.87);
      vec3 glow=vec3(0.);
      vec3 shafts=vec3(0.);
      for(int i=0;i<lightCount;i++){
        vec2 d=lights[i].xy-world;
        float edge=1.-length(d)/lights[i].z;
        if(edge<=0.) continue;
        float strength=edge*edge*lights[i].w;
        float lambert=max(dot(n,normalize(vec3(d.x,-d.y,46.))),.12);
        diffuse+=colors[i]*lambert*strength;
        float specular=lambert*lambert*lambert;
        glow+=colors[i]*specular*specular*strength;
        if(terrain && i<3){
          vec2 ray=vec2(d.x-d.y*.21,d.y);
          float cone=1.-smoothstep(5.,32.+abs(ray.y)*.15,abs(ray.x));
          float depth=smoothstep(14.,95.,-ray.y)*(1.-smoothstep(85.,210.,-ray.y));
          float drizzle=.67+.33*sin(floor(world.x*.36)+floor(world.y*.18)+clock*8.);
          shafts+=colors[i]*cone*depth*drizzle*.09;
        }
      }
      vec3 c=a.rgb*(diffuse+emission)+glow*.14;
      if(terrain){
        vec2 px=1./vec2(textureSize(paint,0));
        float wet=(1.-smoothstep(.035,.19,abs(n.x)+abs(n.y)))*smoothstep(.07,.25,a.b);
        float ripple=sin(world.y*.29+clock*7.+sin(world.x*.15))*wet;
        vec3 reflection=texture(paint,coords+px*vec2(ripple*4.,-5.)).rgb;
        c=mix(c,reflection*diffuse,wet*.15)+shafts;
        vec2 o=px*vec2(5.,4.);
        vec3 neighbors=texture(paint,coords+o).rgb+texture(paint,coords-o).rgb+
          texture(paint,coords+vec2(o.x,-o.y)).rgb+texture(paint,coords+vec2(-o.x,o.y)).rgb;
        c+=max(neighbors*.25-.42,0.)*.27;
        c=mix(vec3(dot(c,vec3(.22,.67,.11))),c,1.19);
      }
      outputColor=vec4(c,a.a);
    }`;

  function program(gl) {
    const result = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
      gl.attachShader(result, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(result);
    if (!gl.getProgramParameter(result, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(result));
    return result;
  }

  const loadImage = url => new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(Error("Could not load " + url));
    image.src = url;
  });
  const loadOfflineTextures = () => new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "assets/processed/offline-textures.js";
    script.onload = resolve;
    script.onerror = () => reject(Error("The offline textures are missing. Download the whole game folder."));
    document.head.append(script);
  });
  const neon = [
    { x: 28, y: 58, reach: 310, rgb: [.08, .78, 1] },
    { x: 45, y: 49, reach: 340, rgb: [1, .52, .09] },
    { x: 56, y: 24, reach: 285, rgb: [.95, .09, .62] },
    { x: 88, y: 86, reach: 335, rgb: [.08, .91, .75] }
  ];
  const body = { detective: [47, 47], stalker: [48, 58], gunner: [55, 59], warden: [81, 72] };
  const rainy = Array.from({ length: 180 }, (_, i) => ({ x: (i * .618034) % 1, y: (i * .414214) % 1,
    speed: 425 + i % 7 * 40, length: 8 + i % 13, layer: i % 3 }));

  class Renderer {
    constructor(canvas, overlay) {
      this.canvas = canvas;
      this.overlay = overlay;
      this.ctx = overlay.getContext("2d");
      this.gl = canvas.getContext("webgl2", { alpha: false, antialias: false });
      if (!this.gl) throw Error("WebGL 2 is not available in this browser.");
      const gl = this.gl;
      const info = gl.getExtension("WEBGL_debug_renderer_info");
      const driver = info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : "";
      this.software = /swiftshader|llvmpipe|software rasterizer/i.test(driver);
      const shader = program(gl);
      gl.useProgram(shader);
      this.uniforms = Object.fromEntries(["rect", "frame", "camera", "viewport", "lights[0]", "colors[0]", "lightCount", "emission", "paint", "normals", "terrain", "clock", "shock"]
        .map(name => [name, gl.getUniformLocation(shader, name)]));
      const buffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 0, 1, 1, 0, 1, 1]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.uniform1i(this.uniforms.paint, 0);
      gl.uniform1i(this.uniforms.normals, 1);
      gl.enable(gl.BLEND);
      gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.clearColor(.034, .065, .087, 1);
      this.sheets = {};
      this.camera = { x: 0, y: 0, zoom: 1 };
    }

    async load() {
      const ids = ["market", "detective", "stalker", "gunner", "warden", "blaster", "scanner", "dash", "patch",
        "bolt", "impact", "splash", "death"];
      if (location.protocol === "file:" && !window.OFFLINE_TEXTURES) await loadOfflineTextures();
      await Promise.all(ids.map(async id => {
        const sources = await Promise.all(["processed", "normals"].map(dir => {
          const file = `${dir}/${id}.webp`;
          return loadImage(window.OFFLINE_TEXTURES?.[file] || `assets/${file}`);
        }));
        this.sheets[id] = { textures: sources.map((image, i) => this.texture(image, i === 0)),
          width: sources[0].width, height: sources[0].height };
      }));
    }

    texture(image, pixelated) {
      const gl = this.gl;
      const texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, texture);
      const filter = pixelated ? gl.NEAREST : gl.LINEAR;
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
      return texture;
    }

    resize() {
      const width = this.overlay.clientWidth, height = this.overlay.clientHeight;
      const dpr = Math.min(1.5, devicePixelRatio || 1);
      if (this.width !== width || this.height !== height || this.dpr !== dpr) {
        this.width = width;
        this.height = height;
        this.dpr = dpr;
        const lightingDpr = this.software ? Math.min(dpr, Math.max(.42, 520 / width)) : dpr;
        this.canvas.width = Math.round(width * lightingDpr);
        this.canvas.height = Math.round(height * lightingDpr);
        this.overlay.width = width * dpr;
        this.overlay.height = height * dpr;
        this.gl.viewport(0, 0, this.canvas.width, this.canvas.height);
        this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
    }

    follow(player, snap, shake, time) {
      const w = this.width, h = this.height, c = this.camera;
      const z = clamp(h / 370, w < 600 ? 1.25 : 1.42, w < 600 ? 1.62 : 2.45);
      const [px, py] = project(player.x, player.y);
      const [fx, fy] = player.facing;
      const lead = (player.moving ? 28 : 6) * z;
      const x = w * .5 - px * z - (fx - fy) * lead;
      const y = h * .58 - py * z - (fx + fy) * lead * .55;
      const blend = snap ? 1 : 1 - Math.exp(-10 * clamp(time - (c.time ?? time), 0, .1));
      c.x += (x - c.x) * blend;
      c.y += (y - c.y) * blend;
      c.time = time;
      c.zoom = z;
      c.shakeX = Math.round(Math.sin(time * 111) * shake);
      c.shakeY = Math.round(Math.cos(time * 96) * shake * .55);
    }

    screen(x, y, offset = 0) {
      const c = this.camera;
      const [u, v] = project(x, y);
      return [u * c.zoom + c.x + c.shakeX, (v - offset) * c.zoom + c.y + c.shakeY];
    }

    aim(x, y) {
      const c = this.camera;
      return unproject((x - c.x - c.shakeX) / c.zoom, (y - c.y - c.shakeY) / c.zoom);
    }

    actorAt(actor, x, y) {
      const [sx, sy] = this.screen(actor.x, actor.y);
      const [w, h] = body[actor.type];
      const z = this.camera.zoom;
      return Math.abs(sx - x) < w * .32 * z && y > sy - h * .67 * z && y < sy + 10;
    }

    draw(id, x, y, w, h, emission = 0, cell = 0, row = 0, cols = 1, rows = 1) {
      const sheet = this.sheets[id];
      const ix = .65 / sheet.width, iy = .65 / sheet.height;
      this.quad(sheet, [x, y, w, h], [cell / cols + ix, row / rows + iy, 1 / cols - ix * 2, 1 / rows - iy * 2], emission);
    }

    drawMarket() {
      const sheet = this.sheets.market, { x, y, zoom, shakeX, shakeY } = this.camera;
      const bounds = [-(x + shakeX) / zoom, -(y + shakeY) / zoom, this.width / zoom, this.height / zoom];
      const uv = bounds.map((value, i) => value / (i % 2 ? sheet.height : sheet.width));
      this.gl.uniform1i(this.uniforms.terrain, this.software ? 0 : 1);
      this.quad(sheet, bounds, uv, 0);
      this.gl.uniform1i(this.uniforms.terrain, 0);
    }

    quad(sheet, rect, frame, emission) {
      const gl = this.gl, u = this.uniforms;
      gl.uniform4fv(u.rect, rect);
      gl.uniform4fv(u.frame, frame);
      gl.uniform1f(u.emission, emission);
      for (let i = 0; i < 2; i++) {
        gl.activeTexture(gl.TEXTURE0 + i);
        gl.bindTexture(gl.TEXTURE_2D, sheet.textures[i]);
      }
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }

    lighting(mission, time) {
      const p = mission.player;
      const emitters = neon.map(({ x, y, reach, rgb }, i) => [x, y, reach, 1.25 + .13 * Math.sin(time * 3 + i * 1.6), rgb]);
      emitters.push([p.x, p.y, 136, .85, [.2, .64, .89]]);
      for (const e of mission.effects.filter(e => e.id !== "splash").slice(-3)) {
        const rgb = e.color.match(/[0-9a-f]{2}/gi).map(hex => parseInt(hex, 16) / 255);
        emitters.push([e.x, e.y, e.id === "scanner" ? 160 : 86, .85 * (1 - e.age / e.ttl), rgb]);
      }
      const locations = new Float32Array(32), colors = new Float32Array(24);
      for (const [i, [x, y, reach, strength, rgb]] of emitters.entries()) {
        locations.set([...project(x, y), reach, strength], i * 4);
        colors.set(rgb, i * 3);
      }
      this.gl.uniform4fv(this.uniforms["lights[0]"], locations);
      this.gl.uniform3fv(this.uniforms["colors[0]"], colors);
      this.gl.uniform1i(this.uniforms.lightCount, emitters.length);
    }

    render(m, time, snap, touch, elapsed = 0) {
      this.resize();
      this.follow(m.player, snap, m.shake || 0, time);
      const { gl, ctx, width: w, height: h, camera: c } = this;
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform2f(this.uniforms.viewport, w, h);
      gl.uniform1f(this.uniforms.clock, time);
      const shock = m.effects.find(e => e.id === "dash");
      gl.uniform3f(this.uniforms.shock, ...(shock ? [...project(shock.x, shock.y), shock.age / shock.ttl] : [0, 0, 1]));
      gl.uniform3f(this.uniforms.camera, c.x + c.shakeX, c.y + c.shakeY, c.zoom);
      this.lighting(m, time);
      this.drawMarket();
      const actors = [{ ...m.player, type: "detective" }, ...m.enemies, ...m.fallen]
        .sort((a, b) => (a.x + a.y) - (b.x + b.y));
      for (const a of actors) {
        const [x, y] = project(a.x, a.y);
        const [aw, ah] = body[a.type];
        const col = pose(a, m.time + (a.gone ? elapsed * .36 : 0));
        const kick = col === 13 && a.facing ? (a.facing[0] - a.facing[1]) * 1.2 : 0;
        if (a.dashing) for (let i = 3; i > 0; i--) {
          const [u, v] = project(a.x - a.dashDirection[0] * i * 1.5, a.y - a.dashDirection[1] * i * 1.5);
          this.draw(a.type, u - aw * .45, v - ah + 4, aw * .9, ah, -.34 + (3 - i) * .14,
            col, a.direction, ...ATLASES.character);
        }
        this.draw(a.type, x - aw * .5 - kick, y - ah + 4, aw, ah,
          a.flash > 0 ? .35 : a.type === "detective" ? .34 : .24, col, a.direction, ...ATLASES.character);
      }
      for (const e of m.effects) {
        if (!this.sheets[e.id] || ["scanner", "dash", "impact", "death"].includes(e.id)) continue;
        const [x, y] = project(e.x, e.y);
        const frame = Math.min(3, Math.floor(4 * e.age / e.ttl));
        const size = { blaster: 33, patch: 42, splash: 18 }[e.id];
        this.draw(e.id, x - size / 2, y - size * .64 - (e.id === "blaster" ? 28 : 0), size, size,
          .32, frame % 2, Math.floor(frame / 2), ...ATLASES.gadget);
      }
      ctx.clearRect(0, 0, w, h);
      this.markers(m, time, touch);
      this.atmosphere(time);
    }

    ellipse(x, y, radius, color, alpha = 1) {
      const ctx = this.ctx;
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = color;
      ctx.beginPath();
      ctx.ellipse(x, y, radius, radius * .42, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    markers(m, time, touch) {
      const ctx = this.ctx, z = this.camera.zoom, player = m.player;
      ctx.lineWidth = 1.4;
      for (const clue of m.evidence) {
        if (clue.logged) continue;
        const [x, y] = this.screen(clue.x, clue.y);
        const radius = 14 + 5 * Math.sin(time * 2 + clue.index);
        this.ellipse(x, y, radius * z, "#ffc365", .85);
        const sy = y - (19 + 3 * Math.sin(time * 4)) * z;
        ctx.strokeStyle = "#ffc365";
        ctx.beginPath();
        ctx.moveTo(x, y - 3);
        ctx.lineTo(x, sy);
        ctx.stroke();
        ctx.save();
        ctx.translate(x, sy);
        ctx.rotate(Math.PI / 4);
        ctx.fillStyle = "#ffd37e";
        ctx.fillRect(-3, -3, 6, 6);
        ctx.restore();
        if (distance(player, clue) < 13) {
          const label = touch ? "TAP SCAN" : "[Q] SCAN", scale = this.width < 600 ? 1 : 2;
          const ww = RainPixel.width(label, scale), left = Math.round(x + 8), top = Math.round(sy - 7 * scale / 2 - 4);
          ctx.fillStyle = "#101a25";
          ctx.fillRect(left, top, ww + 10, 7 * scale + 8);
          RainPixel.draw(ctx, label, left + 5, top + 4, scale, "#ffe2aa");
        }
      }
      if (m.phase === "extract") {
        const [x, y] = this.screen(m.exit.x, m.exit.y);
        for (let i = 0; i < 3; i++) this.ellipse(x, y, (18 + i * 9 + Math.sin(time * 5) * 3) * z, "#75ffc7", 1 - i * .2);
        ctx.fillStyle = "#9fffd8";
        RainPixel.draw(ctx, "EXTRACTION", x + 13, y - 20, 1, "#9fffd8");
      }
      if (!player.gone) this.ellipse(...this.screen(player.x, player.y), 13 * z, player.immune > 0 ? "#eeeaff" : "#83e9f2", .75);
      for (const e of m.enemies) {
        if (e.telegraph) {
          const [u, v] = this.screen(e.x, e.y);
          this.ellipse(u, v, 20 * z, e.spec.color, .85);
          RainPixel.draw(ctx, "!", u - 5, v - body[e.type][1] * .85 * z - 23, 2, e.spec.color);
        }
        const [x, y] = this.screen(e.x, e.y, body[e.type][1] * .85);
        for (let i = 0; i < e.spec.health; i++) {
          const u = Math.round(x - e.spec.health * 3.5 + i * 7), v = Math.round(y - 8);
          ctx.fillStyle = "#101823";
          ctx.fillRect(u, v, 7, 6);
          ctx.fillStyle = i < e.health ? e.spec.color : "#394553";
          ctx.fillRect(u + 1, v + 1, 5, 3);
        }
      }
      for (const bolt of m.bolts) {
        const lift = 21;
        const [x, y] = this.screen(bolt.x, bolt.y, lift);
        const [tx, ty] = this.screen(bolt.x - bolt.vx * (bolt.friendly ? .025 : .065), bolt.y - bolt.vy * (bolt.friendly ? .025 : .065), lift);
        const span = Math.hypot(x - tx, y - ty) || 1, ux = (x - tx) / span, uy = (y - ty) / span;
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.lineTo(x, y);
        ctx.strokeStyle = bolt.color + "4d";
        ctx.lineWidth = bolt.friendly ? 10 : 9;
        ctx.stroke();
        ctx.fillStyle = bolt.color;
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.lineTo(x - uy * 3, y + ux * 3);
        ctx.lineTo(x + ux * 6, y + uy * 6);
        ctx.lineTo(x + uy * 3, y - ux * 3);
        ctx.fill();
        ctx.fillStyle = "#fff7dd";
        ctx.fillRect(Math.round(x) - 2, Math.round(y) - 1, 4, 3);
      }
      for (const e of m.effects) {
        const t = e.age / e.ttl;
        if (e.id === "scanner" || e.id === "dash") {
          const [x, y] = this.screen(e.x, e.y);
          const r = 6 + 135 * t, fade = 1 - t;
          ctx.lineWidth = (e.id === "dash" ? 10 : 6) * fade;
          this.ellipse(x, y, r * z, e.color, fade * .26);
          ctx.lineWidth = 2;
          this.ellipse(x, y, r * z, e.id === "dash" ? "#e3cafe" : "#9dfff4", fade);
          this.ellipse(x, y, r * z * .82, e.color, fade * .55);
        }
        if (e.id === "impact" || e.id === "death") {
          const [x, y] = this.screen(e.x, e.y, 24);
          ctx.globalAlpha = 1 - t;
          for (let i = 0; i < (e.id === "impact" ? 10 : 16); i++) {
            const angle = i * 2.4 + e.x, travel = (15 + i * 2.3) * t * z;
            const u = x + Math.cos(angle) * travel, v = y + Math.sin(angle) * travel * .75 + t * t * z * 9;
            ctx.fillStyle = i % 3 === 0 ? "#ffe5ad" : e.color;
            ctx.fillRect(Math.round(u), Math.round(v), i % 3 + 2, i % 2 + 2);
          }
          ctx.globalAlpha = 1;
        }
      }
    }

    atmosphere(time) {
      const { ctx, width: w, height: h } = this;
      ctx.lineWidth = 1;
      for (let layer = 0; layer < 3; layer++) {
        ctx.strokeStyle = [ "#8dd0ee28", "#9fd5e743", "#bfe8fa62" ][layer];
        ctx.beginPath();
        for (const p of rainy) {
          if (p.layer !== layer) continue;
          const x = ((p.x * (w + 30) + time * (p.speed * .23)) % (w + 30)) - 15;
          const y = ((p.y * (h + 30) + time * p.speed) % (h + 30)) - 15;
          ctx.moveTo(x, y);
          ctx.lineTo(x - p.length * .23, y - p.length);
        }
        ctx.stroke();
      }
      const haze = ctx.createLinearGradient(0, 0, w, h);
      haze.addColorStop(0, "#b87a3c25");
      haze.addColorStop(.48, "#64accb00");
      haze.addColorStop(1, "#6cbded10");
      ctx.fillStyle = haze;
      ctx.fillRect(0, 0, w, h);
      const vignette = ctx.createRadialGradient(w / 2, h / 2, h * .31, w / 2, h / 2, Math.hypot(w, h) * .57);
      vignette.addColorStop(0, "#03080d00");
      vignette.addColorStop(1, "#05090ed5");
      ctx.fillStyle = vignette;
      ctx.fillRect(0, 0, w, h);
    }
  }

  window.RainRenderer = Renderer;
})();
