(() => {
  "use strict";
  const { track, onRoute, nearest, circuit, gatePositions, gateHalfWidth, boostPads, abilities, turboColors } = Vice;
  const assets = "assets/";
  const images = {
    coast: "processed/sunset-coast.webp", land: "normals/sunset-coast.webp",
    plan: "plan/map_plan.png", karts: "processed/sunset-karts.webp", kartNormals: "normals/sunset-karts.webp",
    icons: "processed/sunset-gear.webp", fx: "processed/sunset-fx.webp", fxNormals: "normals/sunset-fx.webp",
    street: "processed/sunset-street.webp", streetNormals: "normals/sunset-street.webp"
  };
  const squash = .83;
  const TAU = Math.PI*2;
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const angleDelta = (a, b) => Math.atan2(Math.sin(b-a), Math.cos(b-a));
  const streetSizes = [164, 127, 103, 133, 105, 65];
  const street = Array.from({length: 30}, (_, i) => {
    const s = circuit * (i + .31) / 30;
    const side = i % 2 ? -1 : 1;
    const kind = [0,2,1,5,2,0,4,1,0,3,2,5,1,4,0][i % 15];
    return {...onRoute(s, side * (113 + (i * 13 % 29))), kind, size: streetSizes[kind]};
  }).filter(prop => nearest(prop.x,prop.y).distance > gateHalfWidth + 19);
  const vertex = `#version 300 es
  precision highp float;
  uniform vec2 camera, viewport, right, down;
  uniform vec4 rect;
  uniform int mode;
  out vec2 local;
  out vec2 world;
  void main() {
    local = vec2(float(gl_VertexID & 1), float((gl_VertexID >> 1) & 1));
    if (mode == 0) {
      vec2 p = (local - .5) * viewport;
      world = camera + right*p.x + down*p.y;
      gl_Position = vec4(local.x*2.-1., 1.-local.y*2., 0., 1.);
    } else {
      vec2 p = (local - .5) * rect.zw;
      world = rect.xy + right*p.x + down*p.y;
      vec2 q = world - camera;
      if (mode == 4) {
        q -= down*rect.w*.46;
        world = rect.xy + right*p.x*.28;
      }
      vec2 screen = vec2(dot(q,right), dot(q,down)) / viewport;
      gl_Position = vec4(screen.x*2., -screen.y*2., 0., 1.);
    }
  }`;
  const fragment = `#version 300 es
  precision highp float;
  precision highp int;
  in vec2 local;
  in vec2 world;
  out vec4 outColor;
  uniform sampler2D albedo, normals, plan;
  uniform vec2 worldSize, right, down;
  uniform vec4 atlas;
  uniform int mode, count;
  uniform float alpha, dusk;
  uniform vec4 lightPos[9], lightColor[9];
  uniform vec2 lightDir[9];
  void main() {
    if (mode == 3) {
      float shadow = 1.-smoothstep(.25,.5,length(local-.5));
      outColor = vec4(.034,.018,.071,shadow*alpha);
      return;
    }
    vec2 uv = mode == 0 ? world/worldSize : atlas.xy + local*atlas.zw;
    vec4 texel = texture(albedo, uv);
    if (mode != 0 && texel.a < .02) discard;
    if (mode == 2) {
      outColor = vec4(texel.rgb*1.15,texel.a*alpha);
      return;
    }
    vec3 color = texel.rgb;
    vec3 n = texture(normals, uv).xyz*2.-1.;
    float wet = 0.;
    if (mode == 0) {
      vec3 zone = texture(plan, uv).rgb;
      wet = float(distance(zone,vec3(74.,65.,88.)/255.) < .06 ||
                  distance(zone,vec3(238.,206.,146.)/255.) < .06 ||
                  distance(zone,vec3(56.,180.,175.)/255.) < .06);
      float grit = fract(dot(floor(world*1.32),vec2(.7549,.5698)));
      color = mix(color, vec3(.112,.112,.151)+color*.56+grit*.022,wet*.72);
      n = mix(n,vec3((grit-.5)*.18,0.,1.),wet*.73);
    } else {
      n.xy = right*n.x + down*n.y;
    }
    n = normalize(vec3(n.xy,max(.43,n.z)));
    float sun = max(.15,dot(n,normalize(vec3(-.62,-.45,.82))));
    vec3 ambient = mix(vec3(1.07,.83,.78),vec3(.38,.47,.78),dusk);
    vec3 lit = color*(ambient+sun*mix(vec3(.23,.14,.065),vec3(.045,.067,.12),dusk));
    if (mode == 0) {
      float coast = smoothstep(.22,.95,uv.x);
      lit += color*mix(vec3(.24,.09,.021),vec3(.025,.11,.22),dusk)*coast;
    }
    for (int i=0; i<9; i++) {
      if (i>=count) break;
      vec2 delta = lightPos[i].xy-world;
      float dist = length(delta);
      if (dist>=lightPos[i].z) continue;
      float beam = lightPos[i].w > 0. ?
        smoothstep(lightPos[i].w,.96,dot(-delta/max(.01,dist),lightDir[i])) : 1.;
      vec3 incoming = normalize(vec3(delta,60.));
      float fade = 1.-dist/lightPos[i].z;
      float lambert = max(0.,dot(n,incoming));
      float sheen = pow(max(0.,dot(n,normalize(incoming+vec3(0.,0.,1.)))),11.);
      lit += lightColor[i].rgb*fade*fade*beam*lightColor[i].a*
             (color*(lambert+.12)*.72+.038+sheen*(.038+.24*wet))*(mode == 0 ? 1. : .46);
      if (wet > 0.) {
        vec2 streak = vec2(dot(delta,right),dot(delta,down));
        float ripple = 3.8*sin(world.y*.73+world.x*.23)+2.1*sin(world.x*1.3);
        float reflected = exp(-abs(streak.x+ripple)*.085) *
                          exp(-abs(streak.y)*.018) * smoothstep(-15.,29.,-streak.y);
        lit += lightColor[i].rgb * reflected * wet * beam * lightColor[i].a * (.1+dusk*.24);
      }
    }
    outColor = vec4(lit,texel.a*alpha);
  }`;
  const postVertex = `#version 300 es
  out vec2 uv;
  void main() {
    uv = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1));
    gl_Position = vec4(uv*2.-1.,0.,1.);
  }`;
  const bloomFragment = `#version 300 es
  precision highp float;
  in vec2 uv;
  out vec4 outColor;
  uniform sampler2D scene;
  uniform vec2 stepUV;
  vec3 bright(vec2 point) {
    vec3 c = texture(scene,point).rgb;
    float peak = max(c.r,max(c.g,c.b));
    return c * smoothstep(.70,1.38,peak);
  }
  void main() {
    vec3 c = bright(uv)*.28;
    c += (bright(uv+stepUV)+bright(uv-stepUV))*.18;
    c += (bright(uv+vec2(stepUV.x,-stepUV.y))+bright(uv+vec2(-stepUV.x,stepUV.y)))*.18;
    outColor = vec4(c,1.);
  }`;
  const compositeFragment = `#version 300 es
  precision highp float;
  in vec2 uv;
  out vec4 outColor;
  uniform sampler2D scene, bloom;
  uniform vec2 stepUV;
  uniform float flare;
  void main() {
    vec3 c = texture(scene,uv).rgb;
    vec3 glow = texture(bloom,uv).rgb*.28;
    for (int i=0;i<6;i++) {
      float a = float(i)*1.0472;
      glow += texture(bloom,uv+vec2(cos(a),sin(a))*stepUV).rgb*.12;
    }
    c += glow*.22 + vec3(.37,.65,1.)*flare;
    float peak = max(c.r,max(c.g,c.b));
    float excess = max(0.,peak-.78);
    c *= (min(peak,.78)+excess/(1.+excess*4.55))/max(peak,.0001);
    float edge = smoothstep(.23,.73,length((uv-.5)*vec2(1.,.85)));
    c *= 1.-.14*edge;
    outColor = vec4(c,1.);
  }`;

  function compile(gl, vert, frag) {
    const program = gl.createProgram();
    for (const [kind, code] of [[gl.VERTEX_SHADER,vert],[gl.FRAGMENT_SHADER,frag]]) {
      const shader = gl.createShader(kind);
      gl.shaderSource(shader,code);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader,gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
      gl.attachShader(program,shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
    return program;
  }

  const rails = [-gateHalfWidth, 0, gateHalfWidth].map(offset => {
    const line = new Path2D();
    track.route.forEach(([x,y],i) => {
      const a = track.route[(i+track.route.length-1)%track.route.length];
      const b = track.route[(i+1)%track.route.length];
      const length = Math.hypot(b[0]-a[0],b[1]-a[1]);
      line[i ? "lineTo" : "moveTo"](x-(b[1]-a[1])*offset/length,y+(b[0]-a[0])*offset/length);
    });
    line.closePath();
    return line;
  });

  class Renderer {
    static camera(w,h,player,angle = player.angle, lead = 128) {
      const rx = -Math.sin(angle), ry = Math.cos(angle), dx = -ry, dy = rx;
      const minZoom = Math.max((Math.abs(rx)*w+Math.abs(dx)*h/squash)/track.width,
        (Math.abs(ry)*w+Math.abs(dy)*h/squash)/track.height);
      const zoom = Math.max(minZoom, Math.min(w/(w<h ? 332 : 795),h/450,1.72));
      const width = w/zoom, height = h/(zoom*squash);
      const ex = (Math.abs(rx)*width+Math.abs(dx)*height)/2;
      const ey = (Math.abs(ry)*width+Math.abs(dy)*height)/2;
      return { x:clamp(player.x-dx*lead,ex,track.width-ex), y:clamp(player.y-dy*lead,ey,track.height-ey),
        width,height,zoom,rx,ry,dx,dy };
    }
    constructor(surface,ink) {
      this.surface = surface;
      this.ink = ink;
      this.ctx = ink.getContext("2d");
      const gl = this.gl = surface.getContext("webgl2",{alpha:false,antialias:false});
      if (!gl) throw Error("Graphics acceleration is required to race.");
      const info = gl.getExtension("WEBGL_debug_renderer_info");
      this.software = info && /swiftshader|llvmpipe|software/i.test(gl.getParameter(info.UNMASKED_RENDERER_WEBGL));
      const program = this.program = compile(gl,vertex,fragment);
      this.hdr = !this.software && !!gl.getExtension("EXT_color_buffer_float");
      if (this.hdr) {
        this.bloom = this.postProgram(bloomFragment,["scene","stepUV"]);
        this.composite = this.postProgram(compositeFragment,["scene","bloom","stepUV","flare"]);
        this.scene = this.target();
        this.glow = this.target();
      }
      gl.useProgram(program);
      this.u = Object.fromEntries(("camera viewport worldSize right down rect mode atlas count alpha " +
        "albedo normals plan lightPos lightColor lightDir dusk").split(" ").map(key=>[key,gl.getUniformLocation(program,key)]));
      gl.uniform2f(this.u.worldSize,track.width,track.height);
      gl.uniform1i(this.u.albedo,0);
      gl.uniform1i(this.u.normals,1);
      gl.uniform1i(this.u.plan,2);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
      this.texture = {};
      this.ready = Promise.all(Object.entries(images).map(([key,path]) => new Promise((resolve,reject) => {
        const image = new Image();
        image.onload = () => {
          const tex = gl.createTexture();
          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(gl.TEXTURE_2D,tex);
          gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,image);
          for (const parameter of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER]) {
            gl.texParameteri(gl.TEXTURE_2D,parameter,key === "plan" ? gl.NEAREST : gl.LINEAR);
          }
          gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
          gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
          this.texture[key] = tex;
          resolve();
        };
        image.onerror = () => reject(Error("Could not load " + path));
        image.src = assets+path;
      }))).then(() => this.bind(2,"plan"));
      this.reset();
    }
    postProgram(source,names) {
      const gl = this.gl;
      const program = compile(gl,postVertex,source);
      return {program,...Object.fromEntries(names.map(name=>[name,gl.getUniformLocation(program,name)]))};
    }
    target() {
      const gl = this.gl;
      const texture = gl.createTexture(), fb = gl.createFramebuffer();
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D,texture);
      for (const filter of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D,filter,gl.LINEAR);
      for (const axis of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D,axis,gl.CLAMP_TO_EDGE);
      gl.bindFramebuffer(gl.FRAMEBUFFER,fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,texture,0);
      gl.bindFramebuffer(gl.FRAMEBUFFER,null);
      return {texture,fb,width:0,height:0};
    }
    resizeTarget(target,width,height) {
      if (target.width===width && target.height===height) return true;
      const gl = this.gl;
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D,target.texture);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA16F,width,height,0,gl.RGBA,gl.HALF_FLOAT,null);
      gl.bindFramebuffer(gl.FRAMEBUFFER,target.fb);
      const complete = gl.checkFramebufferStatus(gl.FRAMEBUFFER)===gl.FRAMEBUFFER_COMPLETE;
      target.width=width; target.height=height;
      return complete;
    }
    finishFrame(w,h,flare) {
      const {gl,bloom,composite,scene,glow} = this;
      gl.disable(gl.BLEND);
      gl.bindFramebuffer(gl.FRAMEBUFFER,glow.fb);
      gl.viewport(0,0,glow.width,glow.height);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D,scene.texture);
      gl.useProgram(bloom.program);
      gl.uniform1i(bloom.scene,0);
      gl.uniform2f(bloom.stepUV,2/w,2/h);
      gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
      gl.bindFramebuffer(gl.FRAMEBUFFER,null);
      gl.viewport(0,0,w,h);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D,glow.texture);
      gl.useProgram(composite.program);
      gl.uniform1i(composite.scene,0);
      gl.uniform1i(composite.bloom,1);
      gl.uniform2f(composite.stepUV,2/glow.width,2/glow.height);
      gl.uniform1f(composite.flare,flare);
      gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
      gl.enable(gl.BLEND);
    }
    reset() {
      this.angle = null;
      this.particles = [];
      this.skids = [];
      this.lastMarks = null;
      this.emit = 0;
    }
    bind(unit,key) {
      const gl = this.gl;
      gl.activeTexture(gl.TEXTURE0+unit);
      gl.bindTexture(gl.TEXTURE_2D,this.texture[key]);
    }
    quad(x,y,w,h,opacity,column=0,row=0,columns=1,rows=1) {
      const {gl,u} = this;
      gl.uniform4f(u.rect,x,y,w,h/squash);
      gl.uniform4f(u.atlas,column/columns,row/rows,1/columns,1/rows);
      gl.uniform1f(u.alpha,opacity);
      gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
    }
    lighting(race, props, dusk) {
      const pos=[], color=[], dir=[];
      const add = (x,y,r,rgb,a,cone=0,theta=0) => {
        if (pos.length >= 36) return;
        pos.push(x,y,r,cone); color.push(...rgb,a);
        dir.push(Math.cos(theta),Math.sin(theta));
      };
      const {player:p,t} = race;
      const heading = p.angle, x = Math.cos(heading), y = Math.sin(heading);
      add(p.x+x*22,p.y+y*22,255,[.55,.92,1],1+race.lap*.49,.65,heading);
      if (race.boost > 0 || race.tier) add(p.x-x*26,p.y-y*26,98,[.2,.83,1],race.boost>0 ? 2.4 : 1.3);
      for (const car of race.police) {
        if (car.stun > 0 || race.jam > 0) continue;
        add(car.x,car.y,143,Math.sin(t*22+car.lane)>0 ? [.12,.35,1] : [1,.055,.2],2.5);
      }
      const fx = race.effects.at(-1);
      if (fx) add(fx.x,fx.y,155,fx.kind===3 ? [1,.55,.19] : [.2,.62,1],(1-t+fx.start)*3.4);
      const lamps = props.filter(prop => prop.kind===2 || prop.kind===4).sort((a,b)=>
        Math.hypot(a.x-p.x,a.y-p.y)-Math.hypot(b.x-p.x,b.y-p.y));
      for (const lamp of lamps.slice(0,3)) {
        add(lamp.x,lamp.y,165,lamp.kind===2 ? [1,.56,.21] : [.13,1,.84],.35+dusk*2.4);
      }
      this.gl.uniform1i(this.u.count,dir.length/2);
      this.gl.uniform4fv(this.u.lightPos,pos);
      this.gl.uniform4fv(this.u.lightColor,color);
      this.gl.uniform2fv(this.u.lightDir,dir);
    }
    render(race,dt) {
      const {gl,u,ctx,surface,ink} = this;
      const w = surface.clientWidth, h = surface.clientHeight;
      if (!w || !h) return;
      const dpr = Math.min(devicePixelRatio,1.5,1920/w,1200/h);
      const res = this.software ? Math.min(dpr,610/Math.max(w,h)) : dpr;
      const pw = Math.round(w*res), ph = Math.round(h*res);
      if (surface.width !== pw || surface.height !== ph) {
        surface.width = pw; surface.height = ph;
      }
      if (this.hdr) this.hdr = this.resizeTarget(this.scene,pw,ph) &&
        this.resizeTarget(this.glow,Math.max(1,pw>>2),Math.max(1,ph>>2));
      gl.bindFramebuffer(gl.FRAMEBUFFER,this.hdr ? this.scene.fb : null);
      gl.viewport(0,0,pw,ph);
      gl.useProgram(this.program);
      const iw=Math.round(w*dpr), ih=Math.round(h*dpr);
      if (ink.width !== iw || ink.height !== ih) { ink.width=iw; ink.height=ih; }
      const p = race.player;
      const heading = onRoute(race.near.s+65).angle;
      if (this.angle === null) this.angle = heading;
      this.angle += angleDelta(this.angle,heading)*(1-Math.exp(-dt*3.8));
      const lead = 111+Math.max(0,p.speed)*.18;
      const kick = race.shake*24;
      const eye = { x:p.x+Math.sin(race.t*97)*kick, y:p.y+Math.cos(race.t*67)*kick };
      const v = Renderer.camera(w,h,eye,this.angle,lead);
      const depth = c => c.x*v.dx+c.y*v.dy;
      const visible = (c,margin = 84) => Math.abs((c.x-v.x)*v.rx+(c.y-v.y)*v.ry)<v.width/2+margin &&
                           Math.abs((c.x-v.x)*v.dx+(c.y-v.y)*v.dy)<v.height/2+margin;
      const props = street.filter(prop => visible(prop,prop.size/squash));
      const dusk = clamp((race.lap-1)*.29+race.t*.005,0,.92);
      this.lighting(race,props,dusk);
      gl.uniform2f(u.camera,v.x,v.y);
      gl.uniform2f(u.right,v.rx,v.ry);
      gl.uniform2f(u.down,v.dx,v.dy);
      gl.uniform2f(u.viewport,v.width,v.height);
      gl.uniform1f(u.dusk,dusk);
      this.bind(0,"coast"); this.bind(1,"land");
      gl.uniform1i(u.mode,0); gl.uniform1f(u.alpha,1);
      gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
      const cars = [...race.rivals,...race.police,p].filter(car => visible(car));
      gl.uniform1i(u.mode,3);
      for (const prop of props) {
        this.quad(prop.x+prop.size*.19,prop.y+prop.size*.14,prop.size*.8,prop.size*.34,.61-dusk*.25);
        this.quad(prop.x,prop.y,prop.size*.40,prop.size*.20,.51);
      }
      for (const car of cars) this.quad(car.x+8,car.y+7,80,48,.66);
      gl.uniform1i(u.mode,2); this.bind(0,"icons");
      for (const box of race.boxes) if (box.ready <= race.t && visible(box)) {
        this.quad(box.x,box.y+Math.sin(race.t*8+box.x)*5,58,58,.96,2,1,3,2);
      }
      for (const drop of race.drops) if (visible(drop)) this.quad(drop.x,drop.y,56,56,1,1,1,3,2);
      let spriteMode = 0;
      for (const sprite of [...cars,...props].sort((a,b)=>depth(a)-depth(b))) {
        const mode = sprite.kind === undefined ? 1 : 4;
        if (spriteMode !== mode) {
          spriteMode = mode;
          gl.uniform1i(u.mode,mode);
          this.bind(0,mode===4 ? "street" : "karts");
          this.bind(1,mode===4 ? "streetNormals" : "kartNormals");
        }
        if (mode === 4) {
          this.quad(sprite.x,sprite.y,sprite.size,sprite.size,1,sprite.kind%3,Math.floor(sprite.kind/3),3,2);
          continue;
        }
        const a = sprite.angle;
        const facing = Math.atan2(Math.cos(a)*v.dx+Math.sin(a)*v.dy,Math.cos(a)*v.rx+Math.sin(a)*v.ry);
        const frame = (Math.round(facing/(Math.PI/4))+8)%8;
        const size = sprite===p ? 90 : 82;
        this.quad(sprite.x,sprite.y,size,size,1,frame%4,2*sprite.skin+(frame>>2),4,10);
      }
      gl.uniform1i(u.mode,1); this.bind(0,"fx"); this.bind(1,"fxNormals");
      for (const fx of race.effects) if (visible(fx)) {
        const age = race.t-fx.start;
        this.quad(fx.x,fx.y,104+age*140,104+age*140,1-age*.72,Math.min(3,Math.floor(age*4)),fx.kind,4,5);
      }
      if (this.hdr) this.finishFrame(pw,ph,Math.pow(race.shake/.36,5)*.11);
      ctx.setTransform(dpr,0,0,dpr,0,0);
      ctx.clearRect(0,0,w,h);
      ctx.translate(w/2,h/2);
      ctx.scale(v.zoom,v.zoom*squash);
      ctx.transform(v.rx,v.dx,v.ry,v.dy,0,0);
      ctx.translate(-v.x,-v.y);
      this.markings(ctx,race,visible);
      this.juice(ctx,race,dt,visible);
      if (race.boost>0) this.speedLines(ctx,w,h,dpr,race.t);
    }
    markings(ctx,race,visible) {
      const t = race.t;
      ctx.strokeStyle = "#facc8d50"; ctx.lineWidth = 1.8;
      ctx.stroke(rails[0]); ctx.stroke(rails[2]);
      ctx.strokeStyle = "#fff4d15a"; ctx.lineWidth = 1.8; ctx.setLineDash([16,26]);
      ctx.stroke(rails[1]); ctx.setLineDash([]);
      const finish = gatePositions[0];
      if (visible(finish)) {
        ctx.save(); ctx.translate(finish.x,finish.y); ctx.rotate(finish.angle);
        const tile = gateHalfWidth/7;
        for (let col=0;col<2;col++) for (let row=0;row<14;row++) {
          ctx.fillStyle = (col+row)%2 ? "#fff4debf" : "#192133cf";
          ctx.fillRect((col-1)*tile,(row-7)*tile,tile,tile);
        }
        ctx.restore();
      }
      for (const pad of boostPads) if (visible(pad)) {
        ctx.save(); ctx.translate(pad.x,pad.y); ctx.rotate(pad.angle);
        ctx.fillStyle="#08314bd8"; ctx.fillRect(-29,-25,58,50);
        ctx.strokeStyle="#6affed"; ctx.lineWidth=2.2; ctx.strokeRect(-29,-25,58,50);
        for (let i=0;i<3;i++) {
          const x=-26+i*17;
          ctx.globalAlpha = .5 + .5*Math.sin(t*11-i*.9)**2;
          ctx.beginPath(); ctx.moveTo(x,-18); ctx.lineTo(x+14,0); ctx.lineTo(x,18);
          ctx.strokeStyle="#68fff2"; ctx.lineWidth=6; ctx.stroke();
        }
        ctx.restore();
      }
      for (const slick of race.slicks) if (visible(slick)) {
        ctx.beginPath(); ctx.ellipse(slick.x,slick.y,28,19,.3,0,TAU);
        ctx.fillStyle="#1c122bd8"; ctx.strokeStyle="#e18ef59c"; ctx.fill(); ctx.stroke();
      }
      for (const fx of race.effects) if (visible(fx)) {
        const age = race.t-fx.start;
        ctx.save(); ctx.globalAlpha=(1-age)*.88; ctx.strokeStyle=abilities[fx.kind].color;
        ctx.lineWidth=3.4; ctx.beginPath();
        ctx.arc(fx.x,fx.y,26+age*(fx.kind===1?240:119),0,TAU); ctx.stroke(); ctx.restore();
      }
    }
    juice(ctx,race,dt,visible) {
      const p = race.player, a = p.angle;
      const tires = [-1,1].map(side => ({x:p.x-Math.cos(a)*26-Math.sin(a)*side*14,
        y:p.y-Math.sin(a)*26+Math.cos(a)*side*14}));
      this.emit -= dt;
      if ((race.driftSide || race.boost>0) && this.emit<=0) {
        this.emit = .032;
        const tint = race.boost>0 ? "#84f6ff" : turboColors[race.tier];
        for (const point of tires) {
          const spread = (Math.random()-.5)*89;
          this.particles.push({ ...point, vx:-Math.cos(a)*84+spread, vy:-Math.sin(a)*84+spread,
            age:0, life:.35+Math.random()*.43, tint });
        }
        if (race.driftSide && this.lastMarks) this.skids.push([this.lastMarks,tires,race.t]);
        this.lastMarks = race.driftSide ? tires : null;
      } else if (!race.driftSide) this.lastMarks = null;
      this.skids = this.skids.filter(([, , start]) => race.t-start<3);
      for (const [a,b,t] of this.skids) if (visible(a[0])) {
        ctx.strokeStyle="#0d102b"; ctx.lineWidth=3.4; ctx.globalAlpha=(1-(race.t-t)/3)*.46;
        for (let i=0;i<2;i++) {
          ctx.beginPath(); ctx.moveTo(a[i].x,a[i].y); ctx.lineTo(b[i].x,b[i].y); ctx.stroke();
        }
      }
      this.particles = this.particles.filter(f=>f.age<f.life);
      for (const f of this.particles) {
        f.age+=dt; f.x+=f.vx*dt; f.y+=f.vy*dt;
        ctx.globalAlpha=(1-f.age/f.life)*.52; ctx.fillStyle=f.tint; ctx.beginPath();
        ctx.arc(f.x,f.y,2+f.age*19,0,TAU); ctx.fill();
        ctx.globalAlpha=(1-f.age/f.life)*.94; ctx.strokeStyle=f.tint; ctx.lineWidth=2;
        ctx.beginPath(); ctx.moveTo(f.x,f.y); ctx.lineTo(f.x-f.vx*.11,f.y-f.vy*.11); ctx.stroke();
      }
      ctx.globalAlpha=1;
    }
    speedLines(ctx,w,h,dpr,t) {
      ctx.setTransform(dpr,0,0,dpr,0,0);
      ctx.lineWidth=1.4;
      for (let i=0;i<17;i++) {
        const a=i*2.399; const u=(i*.143+t*2.25)%1; const r=.63+u*.42;
        ctx.strokeStyle=`rgba(175,247,255,${Math.sin(u*Math.PI)*.19})`;
        ctx.beginPath(); ctx.moveTo(w/2+Math.cos(a)*w*r*.48,h*.53+Math.sin(a)*h*r*.52);
        ctx.lineTo(w/2+Math.cos(a)*w*(r+.1)*.48,h*.53+Math.sin(a)*h*(r+.1)*.52); ctx.stroke();
      }
    }
  }
  globalThis.ViceRenderer = Renderer;
})();
