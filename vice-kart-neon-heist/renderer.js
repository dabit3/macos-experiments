(() => {
  "use strict";
  const { track, onRoute, nearest, circuit, gatePositions, gateHalfWidth, boostPads, abilities, turboColors } = Vice;
  const assets = "assets/";
  const images = {
    coast: "processed/sunset-coast.webp", land: "normals/sunset-coast.webp",
    plan: "plan/map_plan.png", karts: "processed/sunset-karts.webp", kartNormals: "normals/sunset-karts.webp",
    icons: "processed/sunset-gear.webp", fx: "processed/sunset-fx.webp", fxNormals: "normals/sunset-fx.webp",
    street: "processed/sunset-street.webp", streetNormals: "normals/sunset-street.webp",
    hotels: "processed/sunset-hotels.webp", hotelNormals: "normals/sunset-hotels.webp"
  };
  const squash = .66;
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
  const hotels = Array.from({length: 13}, (_,i) => {
    const s = circuit*(i+.35)/13;
    const side = i%3 ? 1 : -1;
    return {...onRoute(s,side*(179+(i*17)%29)),kind:i%6,size:230+(i*23)%66,hotel:true};
  }).filter(prop => prop.x>90 && prop.y>82 && prop.x<track.width-90 && prop.y<track.height-85 &&
    nearest(prop.x,prop.y).distance>gateHalfWidth+74);
  const vertex = `#version 300 es
  precision highp float;
  uniform vec2 camera, viewport, right, down;
  uniform vec4 rect;
  uniform int mode;
  uniform vec2 facing;
  uniform vec4 chassis;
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
      if (mode == 10) {
        vec2 pixels = vec2(p.x,p.y*.66);
        pixels += vec2(chassis.x*pixels.y, chassis.y*pixels.x);
        pixels.y = pixels.y*chassis.z-chassis.w;
        p = vec2(pixels.x,pixels.y/.66);
      }
      vec2 axis = facing;
      world = rect.xy + (mode == 5 || mode == 6 || mode == 9 ? axis*p.x+vec2(-axis.y,axis.x)*p.y : right*p.x+down*p.y);
      vec2 q = world - camera;
      if (mode == 4 || mode == 8) {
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
  uniform vec4 motion;
  uniform vec4 cockpit;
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
    vec2 uv = mode == 0 ? world/worldSize : atlas.xy + local*atlas.zw;
    vec4 texel = texture(albedo, uv);
    if (mode != 0 && texel.a < .02) discard;
    if (mode == 2) {
      outColor = vec4(texel.rgb*1.25,texel.a*alpha);
      return;
    }
    vec3 color = texel.rgb;
    vec3 n = texture(normals, uv).xyz*2.-1.;
    if (mode == 10) {
      vec2 axis = vec2(cos(motion.z),sin(motion.z));
      vec2 q = local-.5;
      vec2 body = vec2(dot(q,axis),dot(q,vec2(-axis.y,axis.x)));
      float front = smoothstep(0.,.18,body.x);
      float tire = smoothstep(.19,.29,abs(body.y)) * smoothstep(.13,.27,abs(body.x));
      float black = 1.-smoothstep(.13,.30,max(color.r,max(color.g,color.b)));
      float tread = sin((body.x+front*body.y*motion.y)*185. - motion.x);
      color += vec3(.10,.13,.17)*tire*black*motion.w*(.25+.75*max(tread,0.));
      if (cockpit.z > 0.) {
        vec2 head = (local-cockpit.xy)/vec2(cockpit.z,cockpit.z*1.18);
        float lid = 1.-smoothstep(.83,1.,length(head));
        vec3 enamel = mix(vec3(.12,.19,.27),vec3(.87,.92,.89),1.-smoothstep(-.9,.76,head.x+head.y));
        float visor = smoothstep(-.08,.08,dot(head,axis))*smoothstep(-.75,-.19,head.y)*cockpit.w;
        color = mix(color,mix(enamel,vec3(.08,.31,.42),visor*.88),lid);
      }
    }
    float wet = 0.;
    if (mode == 0) {
      vec3 zone = texture(plan, uv).rgb;
      wet = float(distance(zone,vec3(74.,65.,88.)/255.) < .044 ||
                  distance(zone,vec3(238.,206.,146.)/255.) < .06 ||
                  distance(zone,vec3(56.,180.,175.)/255.) < .06);
      float curb = float(distance(zone,vec3(115.,85.,104.)/255.) < .044);
      float grit = fract(dot(floor(world*1.32),vec2(.7549,.5698)));
      color = mix(color,vec3(.22,.23,.30)+color*.28+grit*.045,wet*.82);
      color = mix(color,vec3(.38,.25,.37)+color*.2,curb*.6);
      n = mix(n,vec3((grit-.5)*.18,0.,1.),wet*.73);
    } else {
      n.xy = right*n.x + down*n.y;
    }
    n = normalize(vec3(n.xy,max(.43,n.z)));
    float sun = max(.15,dot(n,normalize(vec3(-.62,-.45,.82))));
    vec3 ambient = mix(vec3(.72,.74,1.02),vec3(.22,.25,.49),dusk);
    if (mode == 0) ambient *= mix(.59,1.01,wet);
    else ambient += vec3(.07,.09,.17);
    vec3 lit = color*(ambient+sun*mix(vec3(.27,.14,.14),vec3(.07,.085,.19),dusk));
    if (mode == 8) {
      float saturated = max(texel.r,max(texel.g,texel.b))-min(texel.r,min(texel.g,texel.b));
      vec3 lamp = texel.rgb * smoothstep(.36,.66,saturated) *
                  smoothstep(.57,.91,max(texel.r,max(texel.g,texel.b)));
      lit += lamp * (.28+dusk*.61);
    }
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
      const speed = clamp((player.speed || 0)/510,0,1);
      const zoom = Math.max(minZoom, Math.min(w/(w<h ? 218 : 520),h/282,3.8)*(1-.18*speed));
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
      this.u = Object.fromEntries(("camera viewport worldSize right down rect mode atlas count alpha facing chassis motion cockpit " +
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
      this.particleSeed = 127;
      this.suspension = new WeakMap();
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
    vehicle(car,race,v,dt) {
      const {gl,u}=this, player=car===race.player;
      const rel=Math.atan2(Math.cos(car.angle)*v.dx+Math.sin(car.angle)*v.dy,
        Math.cos(car.angle)*v.rx+Math.sin(car.angle)*v.ry);
      const poseStep=Math.PI/4;
      const pose=Math.round(rel/poseStep);
      const frame=(pose+8)%8;
      const old=this.suspension.get(car) || {angle:car.angle,speed:car.speed,phase:0,roll:0,pitch:0,hit:0,clock:0};
      const moving=clamp(Math.abs(car.speed)/100,0,1);
      const turn=clamp(angleDelta(old.angle,car.angle)/Math.max(.001,dt)*.44,-1,1)*moving;
      const impact=player ? race.shake>old.hit : car.stun>Math.max(.15,old.hit);
      const acceleration=clamp((car.speed-old.speed)/Math.max(.001,dt)/700,-1,1);
      const drift=player ? race.driftSide : 0;
      const strength=1-Math.exp(-dt*14);
      old.roll+=(clamp(turn+drift*.62,-1,1)-old.roll)*strength;
      old.pitch+=(acceleration-old.pitch)*strength;
      old.phase=(old.phase+car.speed*dt*.082)%TAU;
      old.clock=impact ? .48 : Math.max(0,old.clock-dt);
      old.hit=player ? race.shake : car.stun;
      old.angle=car.angle; old.speed=car.speed;
      this.suspension.set(car,old);
      const kick=old.clock/.48*Math.sin((.48-old.clock)*22);
      const residual=angleDelta(pose*poseStep,rel);
      const stun=!player && car.stun>0 ? .19*Math.sin(car.stun*10)*Math.min(1,car.stun*3) : 0;
      const yaw=residual*.67+kick*.22+stun;
      const size=player ? 105 : 88;
      if ((player ? race.boost : car.boost)>0) {
        const x=Math.cos(car.angle),y=Math.sin(car.angle);
        const flicker=Math.sin(old.phase*3)*.6+Math.sin(race.t*80)*.4;
        gl.uniform1i(u.mode,9);
        gl.uniform2f(u.facing,x,y);
        gl.uniform4f(u.motion,race.t*57,0,0,0);
        this.quad(car.x-x*(53+flicker*5),car.y-y*(53+flicker*5),40+flicker*9,15*.66,.85);
      }
      gl.uniform1i(u.mode,10);
      gl.uniform4f(u.chassis,-yaw-old.roll*.14,yaw-old.roll*.08,
        1+old.pitch*.05-Math.abs(kick)*.09,
        1+Math.abs(car.speed)*.007*Math.sin(old.phase*1.6)+kick*7);
      gl.uniform4f(u.motion,old.phase*7,old.roll,pose*poseStep,moving);
      const open=car.skin<2, rear=frame>=5;
      const seat=rear ? .408 : .46;
      gl.uniform4f(u.cockpit,.5+Math.cos(pose*poseStep)*-.065-old.roll*.035,
        seat+Math.sin(pose*poseStep)*-.027-old.pitch*.02,open ? .047 : 0,rear ? .15 : 1);
      this.quad(car.x,car.y,size,size,1,frame%4,2*car.skin+(frame>>2),4,10);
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
      add(p.x+x*28,p.y+y*28,279,[.44,.78,1],2.2+race.lap*.57,.65,heading);
      if (race.boost > 0 || race.tier) add(p.x-x*26,p.y-y*26,98,[.2,.83,1],race.boost>0 ? 2.4 : 1.3);
      for (const car of race.police) {
        if (car.stun > 0 || race.jam > 0) continue;
        add(car.x,car.y,197,[.075,.28,1],2.8,.14,t*10+car.lane);
        add(car.x,car.y,197,[1,.045,.16],2.9,.14,t*10+car.lane+Math.PI);
      }
      const fx = race.effects.at(-1);
      if (fx) add(fx.x,fx.y,155,fx.kind===3 ? [1,.55,.19] : [.2,.62,1],(1-t+fx.start)*3.4);
      const lamps = props.filter(prop => prop.hotel || prop.kind===2 || prop.kind===4).sort((a,b)=>
        Math.hypot(a.x-p.x,a.y-p.y)-Math.hypot(b.x-p.x,b.y-p.y));
      for (const lamp of lamps.slice(0,3)) {
        const rgb = lamp.hotel ? (lamp.kind%2 ? [1,.095,.39] : [.10,.91,.83]) :
          lamp.kind===2 ? [1,.52,.13] : [.09,1,.73];
        add(lamp.x,lamp.y,216,rgb,1.3+dusk*2.8);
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
      const heading = onRoute(race.near.s+37+Math.max(0,p.speed)*.16).angle;
      if (this.angle === null) this.angle = heading;
      this.angle += angleDelta(this.angle,heading)*(1-Math.exp(-dt*3.8));
      const lead = 65+Math.max(0,p.speed)*.085;
      const kick = race.shake*24;
      const eye = { x:p.x+Math.sin(race.t*97)*kick, y:p.y+Math.cos(race.t*67)*kick, speed:p.speed };
      const v = Renderer.camera(w,h,eye,this.angle,lead);
      const depth = c => c.x*v.dx+c.y*v.dy;
      const visible = (c,margin = 84) => Math.abs((c.x-v.x)*v.rx+(c.y-v.y)*v.ry)<v.width/2+margin &&
                           Math.abs((c.x-v.x)*v.dx+(c.y-v.y)*v.dy)<v.height/2+margin;
      const props = [...street,...hotels].filter(prop => visible(prop,prop.size/squash));
      const dusk = clamp(.53+(race.lap-1)*.19+race.t*.004,0,.98);
      this.lighting(race,props,dusk);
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
      const cars = [...race.rivals,...race.police,p].filter(car => visible(car));
      const boxes = race.boxes.filter(box => box.ready<=race.t && visible(box));
      gl.uniform1i(u.mode,3);
      for (const prop of props) {
        this.quad(prop.x+prop.size*.19,prop.y+prop.size*.14,prop.size*.8,prop.size*.34,.61-dusk*.25);
        this.quad(prop.x,prop.y,prop.size*.40,prop.size*.20,.51);
      }
      for (const car of cars) this.quad(car.x+8,car.y+7,80,48,.66);
      for (const box of boxes) this.quad(box.x,box.y,52,32,.8);
      gl.uniform1i(u.mode,2); this.bind(0,"icons");
      for (const drop of race.drops) if (visible(drop)) this.quad(drop.x,drop.y,56,56,1,1,1,3,2);
      let spriteMode = 0;
      const layers = {10:["karts","kartNormals"],2:["icons","icons"],4:["street","streetNormals"],8:["hotels","hotelNormals"]};
      for (const sprite of [...cars,...props,...boxes].sort((a,b)=>depth(a)-depth(b))) {
        const mode = sprite.hotel ? 8 : sprite.kind!==undefined ? 4 : sprite.ready!==undefined ? 2 : 10;
        if (spriteMode !== mode) {
          spriteMode = mode;
          gl.uniform1i(u.mode,mode);
          this.bind(0,layers[mode][0]);
          this.bind(1,layers[mode][1]);
        }
        if (mode === 4 || mode === 8) {
          const x=(sprite.x-p.x)*v.rx+(sprite.y-p.y)*v.ry, y=depth(sprite)-depth(p);
          const cover=y>0 && y<sprite.size/squash && Math.abs(x)<sprite.size*.45;
          this.quad(sprite.x,sprite.y,sprite.size,sprite.size,cover ? .26 : 1,sprite.kind%3,Math.floor(sprite.kind/3),3,2);
          continue;
        }
        if (mode === 2) {
          const phase=race.t*3.1+sprite.s*.006;
          const lift=13+Math.sin(phase*1.1)*5;
          this.quad(sprite.x-v.dx*lift,sprite.y-v.dy*lift,38+Math.abs(Math.cos(phase))*11,47,1,2,1,3,2);
          continue;
        }
        this.vehicle(sprite,race,v,dt);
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
      ctx.strokeStyle = "#facc8d50"; ctx.lineWidth = 1.8;
      ctx.stroke(rails[0]); ctx.stroke(rails[2]);
      ctx.strokeStyle = "#fff4d15a"; ctx.lineWidth = 1.8; ctx.setLineDash([16,26]);
      ctx.stroke(rails[1]); ctx.setLineDash([]);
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
