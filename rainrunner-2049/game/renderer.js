(() => {
  const { project, unproject, clamp, distance } = Rainrunner;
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
    in vec2 uv;
    in vec2 world;
    out vec4 outputColor;
    void main(){
      vec4 a=texture(paint,uv);
      if(a.a<.035) discard;
      vec3 n=normalize(texture(normals,uv).rgb*2.-1.+vec3(0.,0.,.0001));
      vec3 diffuse=vec3(.73,.81,.87);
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
        wet*=smoothstep(-.025,.11,a.b-a.r);
        float ripple=sin(world.y*.29+clock*7.+sin(world.x*.15))*wet;
        vec3 reflection=texture(paint,uv+px*vec2(ripple*3.,-4.)).rgb;
        c=mix(c,reflection*diffuse,wet*.11)+shafts;
        vec2 o=px*vec2(5.,4.);
        vec3 neighbors=texture(paint,uv+o).rgb+texture(paint,uv-o).rgb+
          texture(paint,uv+vec2(o.x,-o.y)).rgb+texture(paint,uv+vec2(-o.x,o.y)).rgb;
        c+=max(neighbors*.25-.42,0.)*.27;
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
    { x: 29, y: 84, text: "NIGHT", tag: "MARKET / 09", color: "#7df5fa", rgb: [.18, .8, .9] },
    { x: 63, y: 24, text: "VOID", tag: "TRANSIT SYS.", color: "#ffbc76", rgb: [1, .48, .14] },
    { x: 89, y: 78, text: "RR-09", tag: "TRANSIT HUB", color: "#79f2e3", rgb: [.12, .85, .67] }
  ];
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
      this.uniforms = Object.fromEntries(["rect", "frame", "camera", "viewport", "lights[0]", "colors[0]", "lightCount", "emission", "paint", "normals", "terrain", "clock"]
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
      const z = clamp(Math.max(w / 1320, h / 810), .78, 1.4);
      const [px, py] = project(player.x, player.y);
      const [fx, fy] = player.facing;
      const lead = player.moving ? 22 : 6;
      const x = w * .5 - px * z - (fx - fy) * lead;
      const framing = .55 + .13 * clamp((player.x + player.y - 139) / 29, 0, 1);
      const y = h * framing - py * z - (fx + fy) * lead * .6;
      c.x += (x - c.x) * (snap ? 1 : .14);
      c.y += (y - c.y) * (snap ? 1 : .14);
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
      const emitters = neon.map(({ x, y, rgb }, i) => [x, y, 220, 1.1 + .19 * Math.sin(time * 3 + i * 1.6), rgb]);
      emitters.push([p.x, p.y, 155, 1, [.2, .64, .89]]);
      for (const e of [...mission.effects].reverse().slice(0, 4)) {
        const rgb = e.color.match(/[0-9a-f]{2}/gi).map(hex => parseInt(hex, 16) / 255);
        emitters.push([e.x, e.y, e.id === "scanner" ? 230 : 115, 1.5 * (1 - e.age / e.ttl), rgb]);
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

    render(m, time, snap) {
      this.resize();
      this.follow(m.player, snap, m.shake || 0, time);
      const { gl, ctx, width: w, height: h, camera: c } = this;
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform2f(this.uniforms.viewport, w, h);
      gl.uniform1f(this.uniforms.clock, time);
      gl.uniform3f(this.uniforms.camera, c.x + c.shakeX, c.y + c.shakeY, c.zoom);
      this.lighting(m, time);
      this.drawMarket();
      const actors = [{ ...m.player, type: "detective" }, ...m.enemies, ...m.fallen]
        .sort((a, b) => (a.x + a.y) - (b.x + b.y));
      for (const a of actors) {
        const [x, y] = project(a.x, a.y);
        const size = a.type === "warden" ? 99 : 78;
        const col = a.gone ? 7 : a.flash > 0 ? 6 : a.telegraph ? 4 : a.action > 0 ? (a.action > .13 ? 5 : 4)
          : a.moving ? 2 + Math.floor(m.time * 10) % 2 : Math.floor(m.time * 2) % 2;
        if (a.dashing) for (let i = 3; i > 0; i--) {
          const [u, v] = project(a.x - a.dashDirection[0] * i * 1.5, a.y - a.dashDirection[1] * i * 1.5);
          this.draw(a.type, u - size * .45, v - size + 4, size * .9, size, -.34 + (3 - i) * .14,
            col, a.direction, ...ATLASES.character);
        }
        this.draw(a.type, x - size * .5, y - size + 4, size, size,
          a.flash > 0 ? .85 : a.type === "detective" ? .32 : .12, col, a.direction, ...ATLASES.character);
      }
      for (const e of m.effects) {
        if (!this.sheets[e.id]) continue;
        const [x, y] = project(e.x, e.y);
        const frame = Math.min(3, Math.floor(4 * e.age / e.ttl));
        const size = { scanner: 94, blaster: 52, dash: 88, patch: 63, splash: 25, impact: 42, death: 81 }[e.id];
        this.draw(e.id, x - size / 2, y - size * .64 - (e.id === "blaster" ? 28 : 0), size, size,
          .65, frame % 2, Math.floor(frame / 2), ...ATLASES.gadget);
      }
      for (const bolt of m.bolts) {
        const [x, y] = project(bolt.x, bolt.y);
        const frame = Math.min(3, Math.floor(4 * bolt.age / bolt.ttl));
        this.draw("bolt", x - 9, y - (bolt.friendly ? 39 : 29), 18, 15, .68,
          frame % 2, Math.floor(frame / 2), ...ATLASES.gadget);
      }
      ctx.clearRect(0, 0, w, h);
      this.markers(m, time);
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

    markers(m, time) {
      const ctx = this.ctx, z = this.camera.zoom, player = m.player;
      ctx.lineWidth = 1.4;
      for (const { x, y, text, tag, color } of neon) {
        const [sx, sy] = this.screen(x, y, 50);
        const frame = 84 * z;
        ctx.save();
        ctx.translate(sx, sy);
        ctx.transform(1, -.14, .12, 1, 0, 0);
        ctx.globalAlpha = .76 + .17 * Math.sin(time * 2 + x);
        ctx.fillStyle = "#0a242cf0";
        ctx.strokeStyle = color;
        ctx.shadowBlur = 13;
        ctx.shadowColor = color;
        ctx.fillRect(-3, -26 * z, frame, 32 * z);
        ctx.strokeRect(-3, -26 * z, frame, 32 * z);
        ctx.fillStyle = color;
        RainPixel.draw(ctx, text, 4, -19 * z, 2, color);
        RainPixel.draw(ctx, tag, 4, -2 * z, 1, color);
        ctx.restore();
      }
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
        ctx.shadowColor = ctx.fillStyle = "#ffd37e";
        ctx.shadowBlur = 10;
        ctx.fillRect(-3, -3, 6, 6);
        ctx.restore();
        if (distance(player, clue) < 16) {
          ctx.fillStyle = "#ffe2aa";
          RainPixel.draw(ctx, "BASELINE / 0" + (clue.index + 1), x + 9, sy - 4, 1, "#ffe2aa");
        }
      }
      if (m.phase === "extract") {
        const [x, y] = this.screen(m.exit.x, m.exit.y);
        for (let i = 0; i < 3; i++) this.ellipse(x, y, (18 + i * 9 + Math.sin(time * 5) * 3) * z, "#75ffc7", 1 - i * .2);
        ctx.fillStyle = "#9fffd8";
        RainPixel.draw(ctx, "EXTRACTION", x + 13, y - 20, 1, "#9fffd8");
      }
      this.ellipse(...this.screen(player.x, player.y), 13 * z, player.immune > 0 ? "#eeeaff" : "#83e9f2", .75);
      for (const e of m.enemies) {
        if (e.telegraph) {
          const [u, v] = this.screen(e.x, e.y);
          this.ellipse(u, v, 20 * z, e.spec.color, .85);
          RainPixel.draw(ctx, "!", u - 5, v - 78 * z, 2, e.spec.color);
        }
        const [x, y] = this.screen(e.x, e.y, e.type === "warden" ? 96 : 75);
        ctx.fillStyle = "#161c26";
        ctx.fillRect(x - 11, y, 22, 3);
        ctx.fillStyle = e.stun > .4 ? "#b8d9ff" : e.spec.color;
        ctx.fillRect(x - 11, y, 22 * e.health / e.spec.health, 3);
      }
      for (const bolt of m.bolts) {
        const lift = bolt.friendly ? 31 : 21;
        const [x, y] = this.screen(bolt.x, bolt.y, lift);
        const [tx, ty] = this.screen(bolt.x - bolt.vx * .036, bolt.y - bolt.vy * .036, lift);
        ctx.save();
        ctx.shadowBlur = 14;
        ctx.strokeStyle = ctx.shadowColor = bolt.color;
        ctx.lineWidth = bolt.friendly ? 3.2 : 2.5;
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.lineTo(x, y);
        ctx.stroke();
        ctx.restore();
      }
      for (const e of m.effects) {
        if (e.id === "splash" || e.id === "death") continue;
        const t = e.age / e.ttl;
        const [x, y] = this.screen(e.x, e.y, e.id === "impact" ? 30 : 0);
        const r = (e.id === "scanner" ? 133 : e.id === "dash" ? 68 : 26) * t + 4;
        this.ellipse(x, y, r * z, e.color, (1 - t) * .92);
        if (e.id === "scanner" || e.id === "dash") this.ellipse(x, y, r * z * .75, e.color, (1 - t) * .46);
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
