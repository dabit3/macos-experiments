(() => {
  "use strict";
  const { track, gatePositions, gateHalfWidth, boostPads, abilities, turboColors, onRoute, circuit, surfaceAt } = Vice;
  const assets = "assets/";
  const images = {
    coast: "processed/ocean-drive-oblique.webp", land: "normals/ocean-drive-oblique.webp",
    plan: "plan/map_plan.png",
    icons: "processed/sunset-gear.webp", fx: "processed/sunset-fx.webp", fxNormals: "normals/sunset-fx.webp",
    canopy: "processed/ocean-canopies.png",
    stage: "processed/ocean-awards.webp", stageNormals: "normals/ocean-awards.webp",
    street: "processed/ocean-street-life.webp"
  };
  const squash = 1;
  const TAU = Math.PI*2;
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const angleDelta = (a, b) => Math.atan2(Math.sin(b-a), Math.cos(b-a));
  const canopies = OCEAN_CANOPIES.map(([l,t,r,b])=>({x:(l+r)/2,y:(t+b)/2,w:r-l,h:b-t,anchor:b+65}));
  const roadDetails = Array.from({length:34},(_,i)=>{
    const sid = i%4, s = (i+.48)*circuit/34;
    const p = onRoute(s,(i%3===0 ? -1 : 1)*(sid===3 ? 64 : 26+i%3*12));
    return {...p,sid,w:[25,86,54,38][sid],h:[19,39,39,22][sid],opacity:[.7,.32,.57,.77][sid]};
  }).filter(({x,y,w,h})=>[[-w/2,0],[w/2,0],[0,-h/2],[0,h/2]].every(([dx,dy])=>surfaceAt(x+dx,y+dy)>=4));
  const streetSites = Array.from({length:24},(_,i)=>{
    const p=onRoute((i+.1)*circuit/24,(i%2 ? 1 : -1)*(track.road*.5+17));
    return {...p,i};
  }).filter(({x,y})=>surfaceAt(x,y)===3 || surfaceAt(x,y)===2);
  const trafficLanes = [[405,954,562,949],[1010,962,1190,956],[1421,1294,1571,1268],[401,404,568,398]];
  const lamps = [
    [475,1218,[1,.38,.16]], [665,1256,[1,.58,.24]], [913,1257,[.10,.88,.79]],
    [1364,1238,[1,.27,.48]], [1538,1204,[.19,.70,1]], [638,955,[1,.26,.54]],
    [1235,985,[.12,.86,.82]], [474,435,[1,.33,.49]], [1040,108,[.12,.87,.83]],
    [1540,388,[1,.23,.51]], [1855,908,[.11,.87,.81]], [215,622,[.12,.81,1]]
  ];
  const vertex = `#version 300 es
  precision highp float;
  uniform vec2 camera, viewport, right, down;
  uniform vec4 rect;
  uniform int mode;
  uniform vec2 facing;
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
      vec2 axis = facing;
      world = rect.xy + (mode == 5 || mode == 6 || mode == 9 || mode == 12 || mode == 14 ? axis*p.x+vec2(-axis.y,axis.x)*p.y : right*p.x+down*p.y);
      vec2 q = world - camera;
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
  uniform sampler2D albedo, normals, plan, canopyMask;
  uniform vec2 worldSize, right, down;
  uniform vec4 atlas;
  uniform vec4 motion;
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
    if (mode == 5) {
      float checker = mod(floor(local.x*2.)+floor(local.y*14.),2.);
      outColor = vec4(mix(vec3(.065,.071,.12),vec3(.66,.66,.72),checker),.93);
      return;
    }
    if (mode == 6) {
      vec2 p = abs(local-.5);
      float x = fract(local.x*3.) - abs(local.y-.5)*1.66;
      float chevron = step(.1,x)*(1.-step(.39,x));
      float trim = step(.46,max(p.x,p.y));
      outColor = vec4(mix(vec3(.046,.14,.22),mix(vec3(.23,1.36,1.58),vec3(.085,.55,.73),trim),
                 max(trim,chevron*(1.-step(.38,p.y)))),1.);
      return;
    }
    if (mode == 9) {
      float wave = sin(local.x*27.+motion.x)*.045;
      float r = abs(local.y-.5-wave)/max(.025,.48*pow(local.x,.75));
      float edge = (1.-smoothstep(.42,1.,r))*smoothstep(0.,.44,local.x);
      vec3 flame = mix(vec3(.23,.27,1.55),vec3(.78,1.86,2.5),pow(local.x,1.7)*(1.-r*.35));
      outColor = vec4(flame,edge*alpha);
      return;
    }
    if (mode == 14) {
      vec2 p=abs(local-.5);
      float tires=exp(-abs(p.y-.25)*63.);
      float fade=1.-smoothstep(.36,.5,p.x);
      outColor=vec4(.029,.034,.053,fade*tires*alpha);
      return;
    }
    bool terrain = mode == 0 || mode == 8;
    vec2 uv = terrain ? world/worldSize : atlas.xy + local*atlas.zw;
    vec4 texel = texture(albedo, uv);
    if (mode == 8) {
      texel.a = texture(canopyMask,uv).r;
      if (texel.a < .04) discard;
    }
    if (mode != 0 && texel.a < .02) discard;
    if (mode == 2) {
      outColor = vec4(texel.rgb*1.25,texel.a*alpha);
      return;
    }
    if (mode == 12 || mode == 13) {
      float tone=mode == 12 ? .80-dusk*.28 : .76-dusk*.15;
      outColor=vec4(texel.rgb*tone,texel.a*alpha);
      return;
    }
    vec3 color = texel.rgb;
    vec3 n = texture(normals, uv).xyz*2.-1.;
    float wet = 0., pooling = 0.;
    if (terrain) {
      vec3 zone = texture(plan, uv).rgb;
      wet = float(distance(zone,vec3(74.,65.,88.)/255.) < .044 ||
                  distance(zone,vec3(238.,206.,146.)/255.) < .06 ||
                  distance(zone,vec3(56.,180.,175.)/255.) < .06);
      float grit = fract(52.9829189*fract(dot(floor(world*1.32),vec2(.06711056,.00583715))));
      if (mode == 8) wet = 0.;
      if (wet > 0.) {
        float moisture = sin(world.x*.057+sin(world.y*.094)*1.7)*sin(world.y*.092+world.x*.011);
        pooling = smoothstep(.47,.86,moisture);
        color = color*(.94-.18*pooling)+vec3(.052,.049,.058)*(grit-.35);
        n.xy = n.xy*(.7-.32*pooling)+vec2(grit-.5)*(.21-.16*pooling);
      }
    } else {
      n.xy = right*n.x + down*n.y;
    }
    n = normalize(vec3(n.xy,max(.43,n.z)));
    float sun = max(.15,dot(n,normalize(vec3(-.62,-.45,.82))));
    vec3 ambient = mix(vec3(.72,.74,1.02),vec3(.22,.25,.49),dusk);
    if (terrain) ambient *= mix(.77,1.06,wet);
    else ambient += vec3(.07,.09,.17);
    vec3 lit = color*(ambient+sun*mix(vec3(.27,.14,.14),vec3(.07,.085,.19),dusk));
    if (terrain) {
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
             (color*(lambert+.12)*.72+.038+sheen*(.038+.24*wet))*(terrain ? 1. : .46);
      if (wet > 0.) {
        vec2 streak = vec2(dot(delta,right),dot(delta,down));
        float ripple = 2.3*sin(world.y*.70+world.x*.23)+1.3*sin(world.x*1.3);
        float ridge = abs(streak.x+ripple+n.x*23.);
        float reflected = exp(-ridge*.073-abs(streak.y+n.y*18.)*.014) *
                          smoothstep(-26.,29.,-streak.y) * (.18+.70*pooling+.62*sheen);
        lit += lightColor[i].rgb * reflected * beam * lightColor[i].a * (.10+dusk*.32);
      }
    }
    if (mode == 11) lit += color * smoothstep(.46,.97,max(color.r,max(color.g,color.b)))*1.6;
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
    c *= 1.-.23*edge;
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

  class Renderer {
    static camera(w,h,player,angle = -Math.PI/2, lead = 0, heading = player.angle, ceremony=false) {
      const rx = -Math.sin(angle), ry = Math.cos(angle), dx = -ry, dy = rx;
      const minZoom = Math.max((Math.abs(rx)*w+Math.abs(dx)*h/squash)/track.width,
        (Math.abs(ry)*w+Math.abs(dy)*h/squash)/track.height);
      const speed = clamp((player.speed || 0)/510,0,1);
      const retreat = ceremony ? speed : Math.pow(clamp((speed-.73)/.27,0,1),2);
      const base = ceremony ? Math.min(w/(w<h ? 218 : 520),h/282,3.8) : Math.min(w/(w<h ? 186 : 420),h/234,4.7);
      const zoom = Math.max(minZoom,base*(1-.16*retreat));
      const width = w/zoom, height = h/(zoom*squash);
      const ex = (Math.abs(rx)*width+Math.abs(dx)*height)/2;
      const ey = (Math.abs(ry)*width+Math.abs(dy)*height)/2;
      return { x:clamp(player.x+Math.cos(heading)*lead,ex,track.width-ex),
        y:clamp(player.y+Math.sin(heading)*lead,ey,track.height-ey),
        width,height,zoom,rx,ry,dx,dy };
    }
    constructor(surface,ink) {
      this.surface = surface;
      this.ink = ink;
      this.ctx = ink.getContext("2d");
      const gl = this.gl = surface.getContext("webgl2",{alpha:false,antialias:true,depth:true});
      if (!gl) throw Error("Graphics acceleration is required to race.");
      const info = gl.getExtension("WEBGL_debug_renderer_info");
      this.software = info && /swiftshader|llvmpipe|software/i.test(gl.getParameter(info.UNMASKED_RENDERER_WEBGL));
      const program = this.program = compile(gl,vertex,fragment);
      this.hdr = !this.software && !!gl.getExtension("EXT_color_buffer_float");
      if (this.hdr) {
        this.bloom = this.postProgram(bloomFragment,["scene","stepUV"]);
        this.composite = this.postProgram(compositeFragment,["scene","bloom","stepUV","flare"]);
        const depthSamples=gl.getInternalformatParameter(gl.RENDERBUFFER,gl.DEPTH_COMPONENT16,gl.SAMPLES);
        const colorSamples=gl.getInternalformatParameter(gl.RENDERBUFFER,gl.RGBA16F,gl.SAMPLES);
        this.msaaSamples=[4,2].find(n=>depthSamples.includes(n)&&colorSamples.includes(n)) || 0;
        this.scene = this.target(!this.msaaSamples);
        this.glow = this.target();
        if (this.msaaSamples) {
          const fb=gl.createFramebuffer();
          gl.bindFramebuffer(gl.FRAMEBUFFER,fb);
          const attach=point=>{
            const buffer=gl.createRenderbuffer();
            gl.bindRenderbuffer(gl.RENDERBUFFER,buffer);
            gl.framebufferRenderbuffer(gl.FRAMEBUFFER,point,gl.RENDERBUFFER,buffer);
            return buffer;
          };
          this.msaa={fb,color:attach(gl.COLOR_ATTACHMENT0),depth:attach(gl.DEPTH_ATTACHMENT),width:0,height:0};
          gl.bindFramebuffer(gl.FRAMEBUFFER,null);
        }
      }
      this.meshes=new ViceKartMeshes(gl,compile);
      gl.useProgram(program);
      this.u = Object.fromEntries(("camera viewport worldSize right down rect mode atlas count alpha facing motion " +
        "albedo normals plan canopyMask lightPos lightColor lightDir dusk").split(" ").map(key=>[key,gl.getUniformLocation(program,key)]));
      gl.uniform2f(this.u.worldSize,track.width,track.height);
      gl.uniform1i(this.u.albedo,0);
      gl.uniform1i(this.u.normals,1);
      gl.uniform1i(this.u.plan,2);
      gl.uniform1i(this.u.canopyMask,3);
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
      }))).then(() => { this.bind(2,"plan"); this.bind(3,"canopy"); });
      this.reset();
    }
    postProgram(source,names) {
      const gl = this.gl;
      const program = compile(gl,postVertex,source);
      return {program,...Object.fromEntries(names.map(name=>[name,gl.getUniformLocation(program,name)]))};
    }
    target(withDepth=false) {
      const gl = this.gl;
      const texture = gl.createTexture(), fb = gl.createFramebuffer();
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D,texture);
      for (const filter of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D,filter,gl.LINEAR);
      for (const axis of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D,axis,gl.CLAMP_TO_EDGE);
      gl.bindFramebuffer(gl.FRAMEBUFFER,fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,texture,0);
      const depth=withDepth ? gl.createRenderbuffer() : null;
      if (depth) {
        gl.bindRenderbuffer(gl.RENDERBUFFER,depth);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,depth);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER,null);
      return {texture,fb,depth,width:0,height:0};
    }
    resizeTarget(target,width,height) {
      if (target.width===width && target.height===height) return true;
      const gl = this.gl;
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D,target.texture);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA16F,width,height,0,gl.RGBA,gl.HALF_FLOAT,null);
      gl.bindFramebuffer(gl.FRAMEBUFFER,target.fb);
      if (target.depth) {
        gl.bindRenderbuffer(gl.RENDERBUFFER,target.depth);
        gl.renderbufferStorage(gl.RENDERBUFFER,gl.DEPTH_COMPONENT16,width,height);
      }
      const complete = gl.checkFramebufferStatus(gl.FRAMEBUFFER)===gl.FRAMEBUFFER_COMPLETE;
      target.width=width; target.height=height;
      return complete;
    }
    resizeMultisample(width,height) {
      const {gl,msaa}=this;
      if (!msaa || (msaa.width===width && msaa.height===height)) return true;
      gl.bindFramebuffer(gl.FRAMEBUFFER,msaa.fb);
      for (const [buffer,format] of [[msaa.color,gl.RGBA16F],[msaa.depth,gl.DEPTH_COMPONENT16]]) {
        gl.bindRenderbuffer(gl.RENDERBUFFER,buffer);
        gl.renderbufferStorageMultisample(gl.RENDERBUFFER,this.msaaSamples,format,width,height);
      }
      msaa.width=width; msaa.height=height;
      return gl.checkFramebufferStatus(gl.FRAMEBUFFER)===gl.FRAMEBUFFER_COMPLETE;
    }
    finishFrame(w,h,flare) {
      const {gl,bloom,composite,scene,glow,msaa} = this;
      if (msaa) {
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER,msaa.fb);
        gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,scene.fb);
        gl.blitFramebuffer(0,0,w,h,0,0,w,h,gl.COLOR_BUFFER_BIT,gl.NEAREST);
      }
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
      this.particleSeed = 127;
      this.suspension = new WeakMap();
      this.podiumTime = 0;
      this.awardKarts = null;
    }
    particleRandom() {
      this.particleSeed=(Math.imul(this.particleSeed,1664525)+1013904223)>>>0;
      return this.particleSeed/4294967296;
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
    stamp(p,w,h,mode) {
      const {gl,u}=this;
      gl.uniform1i(u.mode,mode);
      gl.uniform2f(u.facing,Math.cos(p.angle),Math.sin(p.angle));
      this.quad(p.x,p.y,w,h*squash,1);
    }
    vehicle(car,race,dt,size=car===race.player ? 30 : 23) {
      const {gl,u}=this, player=car===race.player;
      const old=this.suspension.get(car) || {angle:car.angle,speed:car.speed,phase:0,roll:0,pitch:0,hit:0,clock:0,drift:0,steer:0};
      const moving=clamp(Math.abs(car.speed)/100,0,1);
      const turn=clamp(angleDelta(old.angle,car.angle)/Math.max(.001,dt)*.44,-1,1)*moving;
      const impact=player ? race.shake>old.hit : car.stun>Math.max(.15,old.hit);
      const acceleration=clamp((car.speed-old.speed)/Math.max(.001,dt)/700,-1,1);
      const drift=player ? race.driftSide : 0;
      const strength=1-Math.exp(-dt*14);
      old.roll+=(clamp(turn+drift*.62,-1,1)-old.roll)*strength;
      old.pitch+=(acceleration-old.pitch)*strength;
      old.drift+=(drift-old.drift)*strength;
      old.steer+=(clamp(turn-drift*.8,-1,1)*.58-old.steer)*strength;
      old.phase=(old.phase+car.speed*dt/(size*.181))%TAU;
      old.clock=impact ? .48 : Math.max(0,old.clock-dt);
      old.hit=player ? race.shake : car.stun;
      old.angle=car.angle; old.speed=car.speed;
      this.suspension.set(car,old);
      const kick=old.clock/.48*Math.sin((.48-old.clock)*22);
      const stun=!player && car.stun>0 ? .19*Math.sin(car.stun*10)*Math.min(1,car.stun*3) : 0;
      const yaw=kick*.22+stun+old.drift*.16;
      if ((player ? race.boost : car.boost)>0) {
        const x=Math.cos(car.angle),y=Math.sin(car.angle);
        const flicker=Math.sin(old.phase*3)*.6+Math.sin(race.t*80)*.4;
        gl.uniform1i(u.mode,9);
        gl.uniform2f(u.facing,x,y);
        gl.uniform4f(u.motion,race.t*57,0,0,0);
        this.quad(car.x-x*size*(1+flicker*.11),car.y-y*size*(1+flicker*.11),size*(.93+flicker*.21),size*.35,.85);
      }
      this.meshes.draw(car,size,yaw,{
        roll:-old.roll*.25,pitch:old.pitch*.11+kick*.09,
        bounce:moving*.029*Math.sin(old.phase*1.6)+Math.abs(kick)*.11,
        steer:old.steer,spin:old.phase
      });
      gl.useProgram(this.program);
    }
    awardStage(v,portrait) {
      const x=v.x-(portrait ? 0 : v.width*.255), y=v.y-v.height*(portrait ? .275 : .02);
      const span=Math.min(v.width*(portrait ? .25 : .131),105);
      return {x,y,span};
    }
    awards(race,v,dt,stage) {
      const {gl,u}=this, {x,y,span}=stage;
      if (!this.awardKarts) this.awardKarts=race.standings.slice(0,3).map(row=>({
        speed:0,skin:row.skin,angle:0,stun:0
      }));
      const tiers=[[-1.04,-.055,1],[0,-.185,0],[1.01,-.025,2]];
      gl.uniform1i(u.mode,3);
      this.quad(x,y+42,span*3.55,span*1.26,.8);
      gl.uniform1i(u.mode,11);
      this.bind(0,"stage"); this.bind(1,"stageNormals");
      this.quad(x,y+12,span*3.48,span*1.03,1);
      for (const [offset,step,rank] of tiers) {
        const cx=x+offset*span, cy=y+12+step*span;
        const car=this.awardKarts[rank];
        gl.uniform1i(u.mode,3);
        this.quad(cx,cy,span*.56,span*.46,.65);
        Object.assign(car,{x:cx,y:cy,angle:Math.atan2(v.dy,v.dx)-.38});
        this.vehicle(car,race,dt,span*.405);
      }
    }
    celebration(ctx,{x,y,span}) {
      const t=this.podiumTime, colors=["#ffba57","#6dffee","#fc7cba","#ece6ff"];
      ctx.save();
      ctx.globalCompositeOperation="screen";
      for (const side of [-1,1]) {
        const bx=x+side*span*1.62, by=y+span*.59;
        const tx=x+side*span*.49+25*Math.sin(t*1.14+side), ty=y-span*1.82;
        const beam=ctx.createLinearGradient(bx,by,tx,ty);
        beam.addColorStop(0,side<0 ? "#86eaff78" : "#ffc39678");
        beam.addColorStop(1,"#cadfff00");
        ctx.fillStyle=beam;
        ctx.beginPath(); ctx.moveTo(bx-3,by); ctx.lineTo(tx-33,ty);
        ctx.lineTo(tx+33,ty); ctx.lineTo(bx+3,by); ctx.closePath(); ctx.fill();
      }
      ctx.restore();
      for (let i=0;i<77;i++) {
        const phase=(t*(.24+(i%6)*.06)+i*.067)%1;
        const dx=Math.sin(i*4.13)*span*1.62+Math.sin(t*2.4+i+phase*7)*16;
        const dy=span*(-1.38+phase*2.35);
        const fold=Math.cos(phase*18+i);
        const length=i%8===0 ? 18 : 6+i%4;
        ctx.save(); ctx.translate(x+dx,y+dy); ctx.rotate(i*1.7+phase*4);
        ctx.fillStyle=colors[i%4];
        ctx.globalAlpha=Math.min(1,phase*5,(1-phase)*5)*(.55+.37*Math.abs(fold));
        ctx.beginPath();
        ctx.moveTo(-length*.5,-fold*1.4);
        ctx.quadraticCurveTo(0,-fold*4,length*.5,1.6);
        ctx.lineTo(length*.5,3.8);
        ctx.quadraticCurveTo(0,-fold*4+2.7,-length*.5,fold*1.4);
        ctx.closePath(); ctx.fill(); ctx.restore();
      }
    }
    streetActors(t) {
      const people=streetSites.map(({x,y,angle,i})=>{
        const phase=t*.18+i*1.7, step=Math.sin(phase)*18;
        return {x:x+Math.cos(angle)*step,y:y+Math.sin(angle)*step,sid:i%3===0 ? 7 : 4+i%2,
          w:i%3===0 ? 25 : 22,h:i%3===0 ? 37 : 28,actor:true,bob:i%3===0 ? 0 : Math.abs(Math.sin(t*7+i))*1.3};
      });
      return people.concat(trafficLanes.map(([ax,ay,bx,by],i)=>{
        const t01=(t*.14+i*.31)%1;
        return {x:ax+(bx-ax)*t01,y:ay+(by-ay)*t01,sid:6,w:52,h:34,actor:true,bob:0,
          opacity:Math.min(1,t01*10,(1-t01)*10)*.85};
      }));
    }
    lighting(race,dusk,stage) {
      const pos=[], color=[], dir=[];
      const add = (x,y,r,rgb,a,cone=0,theta=0) => {
        if (pos.length >= 36) return;
        pos.push(x,y,r,cone); color.push(...rgb,a);
        dir.push(Math.cos(theta),Math.sin(theta));
      };
      const {player:p,t} = race;
      const heading = p.angle, x = Math.cos(heading), y = Math.sin(heading);
      if (stage) {
        add(stage.x,stage.y-45,190,[1,.83,.62],3.1);
        add(stage.x-stage.span,stage.y+20,145,[.47,.77,1],2.3);
        add(stage.x+stage.span,stage.y+26,137,[1,.52,.64],2.0);
      } else {
        add(p.x+x*28,p.y+y*28,279,[.44,.78,1],2.2+race.lap*.57,.65,heading);
        if (race.boost > 0 || race.tier) add(p.x-x*26,p.y-y*26,98,[.2,.83,1],race.boost>0 ? 2.4 : 1.3);
        for (const car of race.police) {
          if (car.stun > 0 || race.jam > 0) continue;
          add(car.x,car.y,197,[.075,.28,1],2.8,.14,t*10+car.lane);
          add(car.x,car.y,197,[1,.045,.16],2.9,.14,t*10+car.lane+Math.PI);
        }
        const fx = race.effects.at(-1);
        if (fx) add(fx.x,fx.y,155,fx.kind===3 ? [1,.55,.19] : [.2,.62,1],(1-t+fx.start)*3.4);
      }
      const nearby = lamps.filter(([lx,ly])=>Math.hypot(lx-p.x,ly-p.y)<420).sort((a,b)=>
        Math.hypot(a[0]-p.x,a[1]-p.y)-Math.hypot(b[0]-p.x,b[1]-p.y));
      for (const [lx,ly,rgb] of nearby.slice(0,3)) {
        add(lx,ly,216,rgb,1.3+dusk*2.8);
      }
      return {pos,color,dir};
    }
    render(race,dt,ceremony=false) {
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
        this.resizeTarget(this.glow,Math.max(1,pw>>2),Math.max(1,ph>>2)) &&
        this.resizeMultisample(pw,ph);
      gl.bindFramebuffer(gl.FRAMEBUFFER,this.hdr ? (this.msaa || this.scene).fb : null);
      gl.viewport(0,0,pw,ph);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.useProgram(this.program);
      const iw=Math.round(w*dpr), ih=Math.round(h*dpr);
      if (ink.width !== iw || ink.height !== ih) { ink.width=iw; ink.height=ih; }
      const p = race.player;
      const heading = p.move;
      if (this.angle === null) this.angle = heading;
      this.angle += angleDelta(this.angle,heading)*(1-Math.exp(-dt*3.8));
      const lead = 21+Math.max(0,p.speed)*.065;
      const kick = race.shake*24;
      const eye = { x:p.x+Math.sin(race.t*97)*kick, y:p.y+Math.cos(race.t*67)*kick, speed:p.speed };
      if (ceremony) this.podiumTime+=dt;
      const push=ceremony ? Math.min(1,this.podiumTime/1.6) : 0;
      const v = ceremony ? Renderer.camera(w,h,{x:p.x,y:p.y,angle:0,speed:510*(1-push)},-Math.PI/2,0,0,true) :
        Renderer.camera(w,h,eye,-Math.PI/2,lead,this.angle);
      const stage=ceremony ? this.awardStage(v,w<h) : null;
      const depth = c => c.x*v.dx+c.y*v.dy;
      const visible = (c,margin = 84) => Math.abs((c.x-v.x)*v.rx+(c.y-v.y)*v.ry)<v.width/2+margin &&
                           Math.abs((c.x-v.x)*v.dx+(c.y-v.y)*v.dy)<v.height/2+margin;
      const props = canopies.filter(prop => visible(prop));
      const dusk = clamp(.53+(race.lap-1)*.19+race.t*.004,0,.98);
      const lights=this.lighting(race,dusk,stage);
      this.meshes.lights(v,dusk,lights,ceremony);
      gl.useProgram(this.program);
      gl.uniform1i(u.count,lights.dir.length/2);
      gl.uniform4fv(u.lightPos,lights.pos);
      gl.uniform4fv(u.lightColor,lights.color);
      gl.uniform2fv(u.lightDir,lights.dir);
      gl.uniform2f(u.camera,v.x,v.y);
      gl.uniform2f(u.right,v.rx,v.ry);
      gl.uniform2f(u.down,v.dx,v.dy);
      gl.uniform2f(u.viewport,v.width,v.height);
      gl.uniform1f(u.dusk,dusk);
      this.bind(0,"coast"); this.bind(1,"land");
      gl.uniform1i(u.mode,0); gl.uniform1f(u.alpha,1);
      gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
      if (visible(gatePositions[0])) this.stamp(gatePositions[0],gateHalfWidth*2/7,gateHalfWidth*2,5);
      for (const pad of boostPads) if (visible(pad)) this.stamp(pad,58,50,6);
      this.bind(0,"street");
      for (const p of roadDetails) if (visible(p)) {
        gl.uniform2f(u.facing,Math.cos(p.angle),Math.sin(p.angle));
        gl.uniform1i(u.mode,12);
        this.quad(p.x,p.y,p.w,p.h,p.opacity,p.sid,0,4,2);
        if (p.sid===2) {
          gl.uniform1i(u.mode,14);
          this.quad(p.x+Math.cos(p.angle)*54,p.y+Math.sin(p.angle)*54,99,20,.29);
        }
      }
      const cars = ceremony ? [] : [...race.rivals,...race.police,p].filter(car => visible(car));
      const boxes = ceremony ? [] : race.boxes.filter(box => box.ready<=race.t && visible(box));
      const activity = this.streetActors(race.t+(ceremony ? this.podiumTime : 0)).filter(actor=>visible(actor));
      gl.uniform1i(u.mode,3);
      for (const car of cars) {
        const size=car===p ? 30 : 23;
        this.quad(car.x+4,car.y+4,size*1.75,size*1.26,.66);
      }
      for (const box of boxes) this.quad(box.x,box.y,52,32,.8);
      for (const actor of activity) this.quad(actor.x+2,actor.y,actor.w*.7,actor.h*.32,.4*(actor.opacity??1));
      gl.uniform1i(u.mode,2); this.bind(0,"icons");
      if (!ceremony) for (const drop of race.drops) if (visible(drop)) this.quad(drop.x,drop.y,56,56,1,1,1,3,2);
      let spriteMode = 0;
      const layers = {2:["icons","icons"],8:["coast","land"],13:["street","street"]};
      for (const sprite of [...cars,...props,...boxes,...activity].sort((a,b)=>(a.anchor??depth(a))-(b.anchor??depth(b)))) {
        const mode = sprite.actor ? 13 : sprite.anchor!==undefined ? 8 : sprite.ready!==undefined ? 2 : null;
        if (spriteMode !== mode) {
          spriteMode = mode;
          if (layers[mode]) {
            gl.uniform1i(u.mode,mode);
            this.bind(0,layers[mode][0]);
            this.bind(1,layers[mode][1]);
          }
        }
        if (mode === 8) {
          this.quad(sprite.x,sprite.y,sprite.w,sprite.h,1);
          continue;
        }
        if (mode === 13) {
          this.quad(sprite.x,sprite.y-sprite.h*.22-sprite.bob,sprite.w,sprite.h,sprite.opacity??1,sprite.sid%4,1,4,2);
          continue;
        }
        if (mode === 2) {
          const phase=race.t*3.1+sprite.s*.006;
          const lift=13+Math.sin(phase*1.1)*5;
          this.quad(sprite.x-v.dx*lift,sprite.y-v.dy*lift,38+Math.abs(Math.cos(phase))*11,47,1,2,1,3,2);
          continue;
        }
        this.vehicle(sprite,race,dt);
      }
      gl.uniform1i(u.mode,1); this.bind(0,"fx"); this.bind(1,"fxNormals");
      if (!ceremony) for (const fx of race.effects) if (visible(fx)) {
        const age = race.t-fx.start;
        this.quad(fx.x,fx.y,104+age*140,104+age*140,1-age*.72,Math.min(3,Math.floor(age*4)),fx.kind,4,5);
      }
      if (stage) this.awards(race,v,dt,stage);
      if (this.hdr) this.finishFrame(pw,ph,Math.pow(race.shake/.36,5)*.11);
      ctx.setTransform(dpr,0,0,dpr,0,0);
      ctx.clearRect(0,0,w,h);
      ctx.translate(w/2,h/2);
      ctx.scale(v.zoom,v.zoom*squash);
      ctx.transform(v.rx,v.dx,v.ry,v.dy,0,0);
      ctx.translate(-v.x,-v.y);
      if (stage) {
        this.celebration(ctx,stage);
        return;
      }
      this.markings(ctx,race,visible);
      this.juice(ctx,race,dt,visible);
      if (race.boost>0) this.speedLines(ctx,w,h,dpr,race.t);
    }
    markings(ctx,race,visible) {
      for (const vent of roadDetails) if (vent.sid===3 && visible(vent)) {
        for (let i=0;i<4;i++) {
          const age=(race.t*.43+i*.25+vent.s*.008)%1;
          const x=vent.x+age*16+Math.sin(5*age+i)*age*9, y=vent.y-43*age;
          const radius=3+age*13, haze=ctx.createRadialGradient(x,y,0,x,y,radius);
          haze.addColorStop(0,"#c0e0ee");
          haze.addColorStop(1,"#c0e0ee00");
          ctx.globalAlpha=age*(1-age)*.73;
          ctx.fillStyle=haze; ctx.fillRect(x-radius,y-radius,radius*2,radius*2);
        }
      }
      ctx.globalAlpha=1;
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
          const spread = (this.particleRandom()-.5)*89;
          const spark=race.boost>0 || race.tier>0;
          this.particles.push({ ...point, vx:-Math.cos(a)*62+spread, vy:-Math.sin(a)*62+spread,
            age:0, life:.43+this.particleRandom()*.32, tint:"#c7d2eb", spark:false });
          if (spark) this.particles.push({...point,vx:-Math.cos(a)*170+spread,vy:-Math.sin(a)*170-spread,
            age:0,life:.17+this.particleRandom()*.23,tint,spark:true});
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
        const decay=1-f.age/f.life;
        if (f.spark) {
          ctx.globalAlpha=decay*.9; ctx.strokeStyle=f.tint; ctx.lineWidth=2+decay*2;
          ctx.beginPath(); ctx.moveTo(f.x,f.y); ctx.lineTo(f.x-f.vx*.072*decay,f.y-f.vy*.072*decay); ctx.stroke();
          ctx.fillStyle="#fff7ee"; ctx.fillRect(f.x-1,f.y-1,2,2);
        } else {
          const radius=4+f.age*27;
          const smoke=ctx.createRadialGradient(f.x,f.y,0,f.x,f.y,radius);
          smoke.addColorStop(0,f.tint);
          smoke.addColorStop(1,"#c7d2eb00");
          ctx.globalAlpha=decay*.47; ctx.fillStyle=smoke;
          ctx.fillRect(f.x-radius,f.y-radius,radius*2,radius*2);
        }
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
