import {target, buildAt, distance, DROP, RECOIL, STRIKE, SWING, TURN, VAULT} from './sim.mjs';
import {asset} from './assets.mjs';

const vs=`#version 300 es
precision highp float;
layout(location=0) in vec2 p;
layout(location=1) in vec3 w;
layout(location=2) in vec2 uv;
layout(location=3) in vec3 tint;
layout(location=4) in float face;
layout(location=5) in float glow;
uniform vec2 viewport;
out vec2 vUV;
out vec3 vWorld, vTint;
flat out float vFace, vGlow;
void main(){
  gl_Position=vec4(p.x*2.0/viewport.x-1.0,1.0-p.y*2.0/viewport.y,-(w.x+w.y+w.z*0.18)/72.0+0.25,1.0);
  vUV=uv; vWorld=w; vTint=tint; vFace=face; vGlow=glow;
}`;
const fs=`#version 300 es
precision highp float;
in vec2 vUV;
in vec3 vWorld,vTint;
flat in float vFace,vGlow;
uniform sampler2D albedo, normals, terrain0, terrain1, terrainN0, terrainN1, shore;
uniform float dusk, clock;
uniform vec2 focus;
uniform int count;
uniform vec4 lights[14];
out vec4 color;
void main(){
  if(vFace==4.0){
    float fade=1.0-smoothstep(0.09,0.49,length(vUV-0.5));
    if(fade<0.015) discard;
    color=vec4(vTint,fade*-vGlow);return;
  }
  if(vGlow<0.0) {color=vec4(vTint,-vGlow);return;}
  vec2 ground=(vWorld.xy+0.5)/vec2(26.0,24.0);
  vec2 uv=vUV;
  if(vFace==1.0||vFace==2.0) uv=vec2(fract((vWorld.x+vWorld.y)*0.054+vWorld.z*0.03),0.93-vWorld.z*0.53);
  vec4 tex=texture(albedo,uv);
  if(tex.a<0.31) discard;
  vec3 tangent=texture(normals,uv).rgb*2.0-1.0;
  float water=0.0, foam=0.0, reflection=0.0;
  if(vFace==0.0 && vGlow==0.0){
    vec2 a=vec2(ground.x*26.0/15.0,ground.y);
    vec2 b=a-vec2(11.0/15.0,0.0);
    float f=smoothstep(11.1,14.9,ground.x*26.0+0.2*sin(ground.y*67.0));
    if(f<0.001){tex.rgb=texture(terrain0,a).rgb;tangent=texture(terrainN0,a).rgb*2.0-1.0;}
    else if(f>0.999){tex.rgb=texture(terrain1,b).rgb;tangent=texture(terrainN1,b).rgb*2.0-1.0;}
    else{
      tex.rgb=mix(texture(terrain0,a).rgb,texture(terrain1,b).rgb,f);
      tangent=mix(texture(terrainN0,a).rgb,texture(terrainN1,b).rgb,f)*2.0-1.0;
    }
    float s=texture(shore,ground).r+0.017*sin(vWorld.y*4.2+vWorld.x*3.3);
    water=smoothstep(0.49,0.57,s);
    float depth=smoothstep(0.51,0.93,s);
    vec2 swell=vec2(vWorld.x*4.7+vWorld.y*3.8-clock*1.4,vWorld.x*8.5-vWorld.y*13.0+clock*1.21);
    vec2 ripple=vec2(cos(swell.x+0.63*sin(swell.y*.41)),sin(swell.y+0.78*cos(swell.x*.5)));
    vec2 detail=vec2(sin(swell.y*1.73+swell.x),cos(swell.x*2.8-swell.y));
    tangent=mix(tangent,vec3(ripple*.16+detail*.065,1.0),water);
    vec2 mirror=ground+vec2(0.065,0.014)+vec2(ripple.x*0.007,ripple.y*0.014);
    vec3 reflected=texture(terrain0,vec2(mirror.x*26.0/15.0,mirror.y)).rgb;
    float sheen=smoothstep(.26,.89,.45+.32*ripple.x+.18*ripple.y);
    vec3 bottom=mix(tex.rgb*.31+vec3(.045,.104,.103),vec3(.012,.047,.073),depth);
    tex.rgb=mix(tex.rgb,bottom+reflected*mix(.16,.065,depth)+vec3(.034,.068,.08)*sheen,water);
    reflection=water*pow(sheen,6.0)*(.24+.46*depth);
    float tread=.52+.011*sin(swell.x)+.007*cos(swell.y*.6);
    foam=(1.0-smoothstep(.004,.026,abs(s-tread)))*smoothstep(-.16,.84,ripple.x+.32*ripple.y);
  }
  tangent=normalize(vec3(tangent.xy*0.65,max(tangent.z,0.42)));
  vec3 n=tangent;
  if(vFace==1.0) n=vec3(tangent.z,tangent.x,tangent.y);
  if(vFace==2.0) n=vec3(tangent.x,tangent.z,tangent.y);
  if(vFace==3.0) n=normalize(vec3(0.42*tangent.z+tangent.x*0.55,0.42*tangent.z-tangent.x*0.55,0.62+tangent.y));
  float sun=max(dot(n,normalize(vec3(-0.53,0.22,1.0))),0.0);
  vec3 sky=mix(vec3(0.69,0.79,0.78)+sun*vec3(0.57,0.48,0.36),vec3(0.085,0.17,0.25)+sun*vec3(0.10,0.29,0.34),dusk);
  vec3 fire=vec3(0.0);
  float bloom=0.0;
  for(int i=0;i<14;i++){
    if(i>=count) break;
    vec3 ray=lights[i].xyz-vWorld;
    float range=length(ray);
    float power=lights[i].w*max(0.0,1.0-range/5.3);
    fire+=vec3(1.0,0.47,0.14)*power*power*(0.42+0.8*max(0.0,dot(n,normalize(ray))));
    bloom+=lights[i].w*exp(-range*range*0.68)*0.038;
  }
  float ember=smoothstep(0.18,0.64,tex.r-tex.b);
  float emissive=vGlow<0.6?vGlow*max(0.21,ember):vGlow;
  vec3 lit=tex.rgb*vTint*mix(sky+min(fire,2.3),vec3(1.52,1.25,0.9),clamp(emissive,0.0,1.0));
  float fog=smoothstep(3.0,13.0,length(vWorld.xy-focus))*dusk;
  fog*=0.34+0.16*sin(vWorld.x*0.84+vWorld.y*0.51+clock*0.25);
  float gleam=smoothstep(0.27,0.8,max(tex.g,tex.r)-min(tex.g,tex.b))*smoothstep(0.55,0.82,max(tex.r,tex.g));
  if(vFace==3.0 && vGlow>0.24 && vGlow<0.5) lit+=tex.rgb*(0.25*sun+gleam*0.45)*dusk;
  lit=mix(lit,vec3(0.052,0.115,0.145),fog);
  lit+=vec3(1.0,0.45,0.14)*bloom+vec3(0.25,0.40,0.37)*foam*(1.0-dusk*0.58);
  lit+=vec3(.085,.15,.18)*reflection*(1.0-dusk*.54);
  if(vFace<3.0){
    vec2 edge=min(vWorld.xy+.5,vec2(25.5,23.5)-vWorld.xy);
    float border=min(edge.x,edge.y)+.18*sin(vWorld.x*4.3+vWorld.y*2.8)*min(max(min(edge.x,edge.y),0.0),1.0);
    lit=mix(vec3(.023,.038,.046),lit,smoothstep(.035,1.24,border));
  }
  color=vec4(lit,tex.a);
}`;

function shader(gl,kind,source) {
  const shader=gl.createShader(kind);
  gl.shaderSource(shader,source); gl.compileShader(shader);
  if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
  return shader;
}
function link(gl,vertex,fragment) {
  const program=gl.createProgram();
  const stages=[shader(gl,gl.VERTEX_SHADER,vertex),shader(gl,gl.FRAGMENT_SHADER,fragment)];
  for(const stage of stages){gl.attachShader(program,stage);gl.deleteShader(stage);}
  gl.linkProgram(program);
  if(!gl.getProgramParameter(program,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
  return program;
}
const screenVertex=`#version 300 es
out vec2 uv;
void main(){
  uv=vec2((gl_VertexID << 1) & 2,gl_VertexID & 2);
  gl_Position=vec4(uv*2.0-1.0,0.0,1.0);
}`;
const screenFragment=`#version 300 es
precision highp float;
in vec2 uv;
out vec4 color;
uniform sampler2D scene, streak;
uniform vec2 resolution, moon;
uniform float dusk, clock;
uniform bool extract;
vec3 bright(vec2 point){
  vec3 c=texture(scene,point).rgb;
  float v=max(c.r,max(c.g,c.b));
  return c*smoothstep(.53,.89,v);
}
vec3 blur(vec2 dir){
  if(extract) return bright(uv)*.227+
    (bright(uv+dir*1.385)+bright(uv-dir*1.385))*.316+
    (bright(uv+dir*3.231)+bright(uv-dir*3.231))*.070;
  return texture(streak,uv).rgb*.227+
    (texture(streak,uv+dir*1.385).rgb+texture(streak,uv-dir*1.385).rgb)*.316+
    (texture(streak,uv+dir*3.231).rgb+texture(streak,uv-dir*3.231).rgb)*.070;
}
void main(){
  if(extract){color=vec4(blur(vec2(4.0/resolution.x,0.0)),1.0);return;}
  vec4 plate=texture(scene,uv);
  vec3 base=plate.rgb, bloom=blur(vec2(0.0,4.0/resolution.y));
  vec3 lit=base+bloom*(.19+dusk*.31);
  if(dusk>.01){
    vec2 r=(uv-moon)*vec2(resolution.x/resolution.y,1.0);
    float a=atan(r.y,r.x), ray=pow(.5+.5*cos(a*19.0+1.71*sin(a*5.0)),4.0);
    float mist=.39+.30*sin(uv.x*10.0+uv.y*13.0+clock*.08)+.16*cos(uv.y*27.0-uv.x*11.0-clock*.12);
    float shaft=ray*exp(-length(r)*1.58)*smoothstep(.06,.22,length(r));
    float shadow=1.0-smoothstep(.07,.45,dot(base,vec3(.25,.63,.12)));
    lit+=vec3(.063,.16,.19)*(mist*.26+shaft*.35)*dusk*shadow*plate.a;
  }
  float falloff=smoothstep(.28,.73,length((uv-.5)*vec2(1.02,.97)));
  color=vec4(lit*(1.0-falloff*(.09+dusk*.12)),1.0);
}`;
function postprocess(gl) {
  const program=link(gl,screenVertex,screenFragment);
  const loc=Object.fromEntries(['scene','streak','extract','dusk','clock','resolution','moon']
    .map(name=>[name,gl.getUniformLocation(program,name)]));
  function target(){
    const tex=gl.createTexture(), buffer=gl.createFramebuffer();
    gl.bindTexture(gl.TEXTURE_2D,tex);
    for(const k of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D,k,gl.LINEAR);
    for(const k of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D,k,gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER,buffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,tex,0);
    return {tex,buffer};
  }
  const scene=target(), streak=target(), depth=gl.createRenderbuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER,scene.buffer);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,depth);
  let width=0,height=0,smallWidth=0,smallHeight=0,complete=false;
  function begin(w,h) {
    if(w!==width||h!==height){
      width=w;height=h;smallWidth=Math.max(1,w>>1);smallHeight=Math.max(1,h>>1);
      complete=true;
      for(const [t,x,y] of [[scene,w,h],[streak,smallWidth,smallHeight]]){
        gl.bindTexture(gl.TEXTURE_2D,t.tex);
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,x,y,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
        gl.bindFramebuffer(gl.FRAMEBUFFER,t.buffer);
        if(t===scene){
          gl.bindRenderbuffer(gl.RENDERBUFFER,depth);
          gl.renderbufferStorage(gl.RENDERBUFFER,gl.DEPTH_COMPONENT16,w,h);
        }
        complete=complete&&gl.checkFramebufferStatus(gl.FRAMEBUFFER)===gl.FRAMEBUFFER_COMPLETE;
      }
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER,complete?scene.buffer:null);
    gl.viewport(0,0,width,height);
  }
  function present(dusk,clock,moonX,moonY) {
    if(!complete)return;
    gl.disable(gl.DEPTH_TEST);gl.disable(gl.BLEND);gl.useProgram(program);
    gl.uniform1i(loc.scene,0);gl.uniform1i(loc.streak,1);
    gl.uniform1f(loc.dusk,dusk);gl.uniform1f(loc.clock,clock);
    gl.uniform2f(loc.resolution,width,height);gl.uniform2f(loc.moon,moonX,moonY);
    gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,scene.tex);
    gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,scene.tex);
    gl.bindFramebuffer(gl.FRAMEBUFFER,streak.buffer);gl.viewport(0,0,smallWidth,smallHeight);
    gl.uniform1i(loc.extract,1);gl.drawArrays(gl.TRIANGLES,0,3);
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.viewport(0,0,width,height);
    gl.bindTexture(gl.TEXTURE_2D,streak.tex);
    gl.uniform1i(loc.extract,0);gl.drawArrays(gl.TRIANGLES,0,3);
    gl.enable(gl.DEPTH_TEST);gl.enable(gl.BLEND);
  }
  return {begin,present};
}
async function texture(gl, path) {
  const img=new Image();
  img.src=asset(path);
  await img.decode();
  const tex=gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D,tex);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,img);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  return tex;
}
function flat(gl,r,g,b) {
  const tex=gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D,tex);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array([r,g,b,255]));
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
  return tex;
}
const actorSize={skitter:[2.13,1.35],stalker:[2.28,2.47],golem:[2.7,2.92]};
const effectId={mine:0,torch:1,wall:2,turret:3};
const WHITE=[1,1,1];
const slope=.52, tileEdge=.501;
const progressFrame=(remaining,duration)=>Math.min(7,Math.max(0,Math.floor((1-remaining/duration)*8)));
const strideFrame=walk=>Math.floor(walk*8)%8;
const cliffHeight=tile=>(tile?.z??0)*.68;
const terrainHeight=cliffHeight;

export function pickTerrain(world,groundX,groundY) {
  let hit=null, depth=-Infinity;
  const consider=(tile,x,y,z)=>{
    const score=x+y+z*.18;
    if (score>=depth) {hit=tile; depth=score;}
  };
  for(const row of world) for(const tile of row) {
    const {x,y}=tile, z=terrainHeight(tile);
    const offset=z/(2*slope), topX=groundX+offset, topY=groundY+offset;
    if (Math.abs(topX-x)<=tileEdge && Math.abs(topY-y)<=tileEdge) consider(tile,topX,topY,z);
    if (z<=0) continue;
    const eastX=x+tileEdge, eastY=groundY+eastX-groundX, eastZ=(eastX-groundX)*2*slope;
    if (Math.abs(eastY-y)<=tileEdge && eastZ>=cliffHeight(row[x+1]) && eastZ<=z) {
      consider(tile,eastX,eastY,eastZ);
    }
    const southY=y+tileEdge, southX=groundX+southY-groundY, southZ=(southY-groundY)*2*slope;
    if (Math.abs(southX-x)<=tileEdge && southZ>=cliffHeight(world[y+1]?.[x]) && southZ<=z) {
      consider(tile,southX,southY,southZ);
    }
  }
  return hit;
}

export async function makeRenderer(canvas) {
  const gl=canvas.getContext('webgl2',{alpha:false,antialias:false});
  if (!gl) throw Error('WebGL2 is unavailable. Enable graphics acceleration or try another browser.');
  const debug=gl.getExtension('WEBGL_debug_renderer_info');
  const software=debug&&/swiftshader|llvmpipe|software/i.test(gl.getParameter(debug.UNMASKED_RENDERER_WEBGL));
  const prog=link(gl,vs,fs), post=!software?postprocess(gl):null;
  const canvasRect=()=>canvas.getBoundingClientRect();
  const loc={};
  for(const k of ['viewport','albedo','normals','terrain0','terrain1','terrainN0','terrainN1','shore','dusk','clock','focus','count','lights[0]']) loc[k]=gl.getUniformLocation(prog,k);
  const buffer=gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
  [2,3,2,3,1,1].reduce((offset,n,i)=>{
    gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i,n,gl.FLOAT,false,48,offset*4); return offset+n;
  },0);
  const loadManifest=async path=>{
    const response=await fetch(asset('processed/'+path));
    if(!response.ok) throw Error('The texture atlas manifest could not be loaded.');
    return response.json();
  };
  const [baseSets,motionSets]=await Promise.all(['atlases.json','motion.json'].map(loadManifest));
  const atlasSpec={...baseSets,...motionSets};
  const [sets,maps] = await Promise.all([
    Promise.all(Object.entries(atlasSpec).map(async ([name,[cols,rows,art,normal]])=>
      [name,[cols,rows,...await Promise.all([texture(gl,'processed/'+art),texture(gl,'normals/'+normal)])]])),
    Promise.all(['processed/wilds0.webp','processed/wilds1.webp','normals/wilds0.png','normals/wilds1.png','processed/shore.png'].map(p=>texture(gl,p))),
  ]);
  const texs=Object.fromEntries(sets);
  texs.flat=[1,1,flat(gl,255,255,255),flat(gl,128,128,255)];
  texs.shadow=texs.flat;
  gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL);
  gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
  let width=1,height=1,unit=36,cx=11,cy=11,kickX=0,kickY=0;
  const reducedMotion=matchMedia('(prefers-reduced-motion:reduce)').matches;
  const project=(x,y,z=0)=>[width*.5+kickX+(x-cx-y+cy)*unit,height*.48+kickY+(x-cx+y-cy)*unit*slope-z*unit];
  function pick(world,x,y) {
    const rect=canvasRect(), a=(x-rect.left-width*.5-kickX)/unit,b=(y-rect.top-height*.48-kickY)/(unit*slope);
    return pickTerrain(world,cx+(a+b)/2,cy+(b-a)/2);
  }
  let batches={};
  function quad(atlas,frame,verts,tint=WHITE,face=0,glow=0,flip=false) {
    const [cols,rows]=texs[atlas], u=(frame%cols)/cols,v=Math.floor(frame/cols)/rows;
    const du=1/cols,dv=1/rows, pad=.0025;
    const left=u+(flip?du-pad:pad),right=u+(flip?pad:du-pad);
    const coords=[[left,v+pad],[right,v+pad],[right,v+dv-pad],[left,v+dv-pad]];
    const dst=batches[atlas]??(batches[atlas]=[]);
    for(const i of [0,1,2,0,2,3]) dst.push(...verts[i],...coords[i],...tint,face,glow);
  }
  const vertex=(x,y,z)=>[...project(x,y,z),x,y,z];
  function sprite(atlas,frame,x,y,z,w,h,tint=WHITE,glow=0,flip=false,sway=0) {
    const [sx,sy]=project(x,y,z), r=w*unit/2, tall=h*unit;
    quad(atlas,frame,[[sx-r+sway,sy-tall,x-.19,y-.19,z+h],[sx+r+sway,sy-tall,x+.19,y+.19,z+h],
      [sx+r,sy,x+.19,y+.19,z],[sx-r,sy,x-.19,y-.19,z]],tint,3,glow,flip);
  }
  function shadow(x,y,z,r){
    const w=r*1.35,h=r*.96;
    quad('shadow',0,[vertex(x-w,y-h,z),vertex(x+w,y-h,z),vertex(x+w,y+h,z),vertex(x-w,y+h,z)],[.02,.039,.041],4,-.48);
  }
  function line(a,b,w,tint,alpha) {
    const dx=b[0]-a[0], dy=b[1]-a[1], l=Math.hypot(dx,dy)||1, x=-dy/l*w,y=dx/l*w;
    quad('flat',0,[[a[0]+x,a[1]+y,...a.slice(2)],[b[0]+x,b[1]+y,...b.slice(2)],
      [b[0]-x,b[1]-y,...b.slice(2)],[a[0]-x,a[1]-y,...a.slice(2)]],tint,0,-alpha);
  }
  function marker(tile,good) {
    if(!tile) return;
    const {x,y}=tile, z=terrainHeight(tile), r=.475, tint=good?[.94,.73,.37]:[.9,.35,.20];
    const points=[vertex(x-r,y-r,z+.02),vertex(x+r,y-r,z+.02),vertex(x+r,y+r,z+.02),vertex(x-r,y+r,z+.02)];
    for(let i=0;i<4;i++) line(points[i],points[(i+1)%4],1.1,tint,.68);
  }
  function render(s,slot,aim,clock,dt) {
    const rect=canvasRect();
    width=rect.width; height=rect.height;
    const scale=Math.min(devicePixelRatio,1,Math.sqrt((software?220000:2073600)/(width*height)));
    const w=Math.round(width*scale), h=Math.round(height*scale);
    if(w!==canvas.width||h!==canvas.height) {canvas.width=w; canvas.height=h; gl.viewport(0,0,w,h);}
    unit=Math.max(33,Math.min(58,width/24,height/11));
    const p=s.player, follow=1-Math.exp(-dt*6);
    cx+=(p.x+.25-cx)*follow; cy+=(p.y-.25-cy)*follow;
    const shake=reducedMotion?0:s.impact*15;
    kickX=Math.sin(clock*67)*shake; kickY=Math.cos(clock*89)*shake*.6;
    const dusk=s.stage==='won'?.33:s.stage==='lost'||s.stage==='night'?1:Math.min(.72,Math.max(0,(s.elapsed/s.time.day-.65)*1.8));
    post?.begin(w,h);
    gl.clearColor(.023,.038,.046,0);
    gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    batches={flat:[],strata:[],shadow:[]};
    const camp=s.camp, lights=[[camp.x,camp.y,.83,(1.52+Math.sin(clock*15)*.15)*(s.fire/100+.12)]];
    const visible=(x,y)=>{const [px,py]=project(x,y); return px>-unit*3&&px<width+unit*3&&py>-unit*2&&py<height+unit*3;};
    for(const b of s.builds.values()) if(b.id==='torch' && visible(b.x,b.y)) lights.push([b.x,b.y,1.1,1.43+Math.sin(clock*17+b.x)*.12]);
    for(const e of s.bolts) lights.push([e.b.x,e.b.y,.7,.9]);
    for(const row of s.world) for(const t of row) {
      const {x,y}=t;
      if(!visible(x,y)) continue;
      const z=terrainHeight(t);
      const hash=(Math.imul(x+915,374761393)^Math.imul(y+919,668265263))>>>0;
      const seed=((hash^(hash>>>13))>>>0)%53, variation=.79+seed/92;
      const r=tileEdge;
      const a=vertex(x-r,y-r,z), b=vertex(x+r,y-r,z), c=vertex(x+r,y+r,z),d=vertex(x-r,y+r,z);
      quad('flat',0,[a,b,c,d]);
      if(z>0) {
        const east=cliffHeight(row[x+1]), south=cliffHeight(s.world[y+1]?.[x]);
        if(east<z) quad('strata',0,[b,c,vertex(x+r,y+r,east),vertex(x+r,y-r,east)],[.64,.74,.74],1);
        if(south<z) quad('strata',0,[d,c,vertex(x+r,y+r,south),vertex(x-r,y+r,south)],[.69,.75,.74],2);
        const interior=x>0&&y>0&&x<row.length-1&&y<s.world.length-1;
        if(interior && south<z && (x+y)%2===0)
          sprite('cliff-bank',seed%4,x-.12,y+.49,south+.015,2.9+seed*.018,(z-south)*1.12+.39,[.72,.83,.81],0,seed%3===0);
        if(interior && east<z && (x+y)%2!==0)
          sprite('cliff-bank',seed%4,x+.49,y-.12,east+.015,2.7+seed*.016,(z-east)*1.12+.38,[.69,.79,.8],0,seed%3===0);
      }
      if(t.hits && t.kind==='forest'){
        const frame=seed%4, size=.71+seed*.013, ox=(seed%7-3)*.065, oy=(seed%9-4)*.044;
        const tint=[.83+seed/235,.92+seed/330,.91+(seed%19)/170];
        shadow(x+ox-.13,y+oy+.08,z+.01,.6*size);
        sprite('wildwood',frame,x+ox,y+oy,z+.024,2.18*size,3.42*size,tint,0,seed%2===0,reducedMotion?0:Math.sin(clock*1.7+x*.27+y*.43)*unit*.11);
        if(seed<16) sprite('wildwood',7,x-.32,y+.28,z+.02,.85,.86,tint);
      } else if(t.hits) {
        const iron=t.kind==='iron';
        sprite(iron?'undergrowth':'props',iron?2:1,x,y,z+.012,1.1*variation,.98*variation,WHITE,iron?.48:0,seed%2===0);
      }
      if(t.kind==='grass'&&!t.hits&&seed<12&&Math.sin(x*.6+y*.81)>.04){
        const frame=[0,1,7,0,6,7,3,1,0,7,6,3][seed];
        sprite('undergrowth',frame,x+.18,y-.14,z+.018,.78,.68,WHITE,frame===6?.2:0,seed%2===0);
      }
      if(t.kind==='cave'&&seed<11)
        sprite('undergrowth',2,x-.31,y-.28,z+.018,.68,.84,[.89,1.07,1.14],.37,seed%2===0);
      if(t.kind==='ledge'&&seed<7)
        sprite('undergrowth',3,x,y,z+.018,1.03,.72,[.88,.93,1],0,seed%2===0);
      if(t.kind==='camp') sprite('props',6,x,y,.02,1.03,.95,WHITE,.48);
      if(t.kind==='trail'&&x===11&&y===10) sprite('undergrowth',5,x-.25,y-.12,.018,.76,1.12,WHITE,.17);
      if((x===9&&y===8)||(x===14&&y===14)||(x===18&&y===5)) sprite('wildwood',4,x,y,z+.02,1.85,1.34);
      if(x===18&&y===12) sprite('wildwood',5,x,y,z+.02,1.9,1.52,WHITE,.15);
      if((x===13&&y===6)||(x===9&&y===17)) sprite('wildwood',6,x,y,z+.02,2.2,1.79);
      if(t.kind==='nest') sprite('undergrowth',4,x,y,.02,2.5,2.32,WHITE,.14);
      const placed=buildAt(s,x,y);
      if(placed) {
        const prop={wall:[3,1.12,.97],torch:[4,.65,1.34],turret:[5,1.24,1.12]}[placed.id];
        sprite('props',prop[0],x,y,.03,prop[1],prop[2],WHITE,placed.id==='torch'?.57:0);
      }
    }
    const aimPoint=aim?pick(s.world,aim.x,aim.y):undefined;
    const tile=target(s,slot,aimPoint);
    if(tile && distance(p,tile)<2.25 && (aim||slot>0||tile.hits)) marker(tile,slot===0?tile.hits>0:!tile.hits&&!tile.z&&!buildAt(s,tile.x,tile.y)&&!['water','nest','camp'].includes(tile.kind));
    const entities=[[p,'builder',p.fx-p.fy,p.swing>0?[1.27,1.18,.91]:WHITE]];
    for(const e of [...s.fallen,...s.enemies]) entities.push([e,e.type.id,e.facing??1,e.flash>0?[1.65,1.35,1.08]:WHITE]);
    for(const [a,id,facing,tint] of entities) {
      if(!visible(a.x,a.y)) continue;
      shadow(a.x,a.y,.023,id==='golem'?.58:.37);
      if(id==='builder'){
        const angle=Math.atan2((p.fx+p.fy)*slope,Math.abs(facing));
        const row=Math.max(0,Math.min(4,2-Math.round(angle/(Math.PI/4))));
        const vault=p.vault>0, lift=vault?.86*Math.max(0,Math.sin(Math.PI*(1-p.vault/VAULT))-.16):0;
        const [cycle,frame]=p.recoil>0?['recoil',progressFrame(p.recoil,RECOIL)]
          :vault?['vault',progressFrame(p.vault,VAULT)]
          :p.swing>0?['mine',(p.attackKind==='attack'?8:0)+progressFrame(p.swing,SWING)]
          :p.turn>0&&p.pace<1.55?['vault',8+progressFrame(p.turn,TURN)]
          :['walk',(p.running?8:0)+(p.pace>.13?strideFrame(p.walk):2)];
        const atlas='motion-builder-'+row+'-'+cycle;
        const squash=vault&&frame===6?.91:p.recoil>.20?.95:1;
        if(texs[atlas]) sprite(atlas,frame,p.x,p.y,.025+lift,2.79/squash,2.93*squash,tint,.30,facing<0);
        else {
          const old=p.swing>0?20+Math.min(3,Math.floor((SWING-p.swing)*11)):row*4+(p.pace>.13?Math.floor(p.walk*4)%4:0);
          sprite('miner',old,p.x,p.y,.025+lift,2.65/squash,2.75*squash,tint,.30,facing<0);
        }
      } else {
        const [cycle,frame]=a.death!==undefined?['recoil',8+progressFrame(DROP-a.death,DROP)]
          :a.recoil>0?['recoil',progressFrame(a.recoil,RECOIL)]
          :['walk',a.strike>0?8+progressFrame(a.strike,STRIKE):a.pace>0?strideFrame(a.walk):2];
        const atlas='motion-'+id+'-2-'+cycle;
        const [w,h]=actorSize[id], shove=a.strike>0?Math.sin(Math.PI*progressFrame(a.strike,STRIKE)/7)*unit*.18:0;
        if(texs[atlas]) sprite(atlas,frame,a.x,a.y,.026,w*1.14,h*1.12,tint,.34,facing<0,shove*(facing<0?-1:1));
        else {
          const old=a.death!==undefined?8+Math.min(3,Math.floor(a.death/.12)):a.strike>0?4+Math.floor(progressFrame(a.strike,STRIKE)/2):Math.floor(a.walk*4)%4;
          sprite('wilds-'+id,old,a.x,a.y,.026,w,h,tint,.34,facing<0);
        }
      }
    }
    for(const fx of s.sparks) if(visible(fx.x,fx.y)) {
      sprite('effects',effectId[fx.id]*4+Math.min(3,Math.floor(fx.t/.095)),fx.x,fx.y,.28,1.35,1.25,WHITE,1);
    }
    for(const dust of s.dust) if(visible(dust.x,dust.y)){
      const phase=dust.t/.34;
      for(let i=0;i<3;i++){
        const x=dust.x+(i-1)*(.17+phase*.23),y=dust.y+dust.side*.10+(i%2)*.17;
        const at=vertex(x,y,.09+phase*.22), r=(2+i+phase*3)*unit/48;
        line([at[0]-r,at[1],...at.slice(2)],[at[0]+r,at[1]-r*.25,...at.slice(2)],r*.53,[.56,.45,.33],(1-phase)*.22*(1-dusk*.6));
      }
    }
    for(const bolt of s.bolts) {
      const a=vertex(bolt.a.x,bolt.a.y,.79), b=vertex(bolt.b.x,bolt.b.y,.68), energy=1-bolt.t/.19;
      line(a,b,4.5,[1,.43,.16],energy*.30);
      line(a,b,1.5,[1,.88,.59],energy);
    }
    const particles=(x,y,total,fire)=>{
      for(let i=0;i<total;i++){
        const phase=(clock*(.51+i*.08)+i*.27)%1, px=x+Math.sin(i*4.1+phase*3)*phase*.36, py=y+Math.cos(i*7.1)*phase*.3;
        const at=vertex(px,py,.43+phase*1.2), r=1.6-phase*.95;
        line([at[0]-r,at[1],...at.slice(2)],[at[0]+r,at[1]-r,...at.slice(2)],r*.7,[1,fire?.66:.76,.22],(1-phase)*.78);
      }
    };
    if(s.fire>0) particles(camp.x,camp.y,software?23:42,true);
    for(const b of s.builds.values()) if(b.id==='torch' && visible(b.x,b.y)) particles(b.x,b.y,software?6:14,false);
    for(let i=0;i<(software?32:56);i++){
      const x=Math.floor(p.x)+(i*11%23)-11,y=Math.floor(p.y)+(i*17%19)-9;
      if(!visible(x,y)) continue;
      const phase=(clock*.24+i*.37)%1, at=vertex(x+Math.sin(phase*6+i)*.62,y+Math.cos(phase*6+i)*.57,.8+phase*.65);
      const pulse=.1+Math.sin(phase*Math.PI)**2*.5;
      line([at[0]-2,at[1],...at.slice(2)],[at[0]+2,at[1],...at.slice(2)],2,[.29,.96,.75],pulse*.24);
      line([at[0]-.7,at[1],...at.slice(2)],[at[0]+.7,at[1],...at.slice(2)],.9,[.72,1,.87],pulse);
    }
    if(s.warning&&visible(s.warning.x,s.warning.y)){
      const {x,y}=s.warning, blink=.55+.4*Math.sin(clock*12);
      const a=vertex(x-.46,y,.08),b=vertex(x,y-.46,.08),c=vertex(x+.46,y,.08),d=vertex(x,y+.46,.08);
      for(const [f,t] of [[a,b],[b,c],[c,d],[d,a]]) line(f,t,2,[1,.28,.16],blink);
    }
    gl.useProgram(prog);
    gl.uniform2f(loc.viewport,width,height); gl.uniform1f(loc.dusk,dusk);
    gl.uniform1f(loc.clock,clock); gl.uniform2f(loc.focus,p.x,p.y);
    const points=lights.slice(0,14);
    gl.uniform1i(loc.count,points.length); gl.uniform4fv(loc['lights[0]'],points.flat());
    maps.forEach((tex,i)=>{gl.activeTexture(gl.TEXTURE2+i);gl.bindTexture(gl.TEXTURE_2D,tex);});
    ['albedo','normals','terrain0','terrain1','terrainN0','terrainN1','shore'].forEach((uniform,i)=>gl.uniform1i(loc[uniform],i));
    for(const [atlas,verts] of Object.entries(batches)) {
      gl.depthMask(atlas!=='shadow');
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D,texs[atlas][2]);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D,texs[atlas][3]);
      gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(verts),gl.DYNAMIC_DRAW);
      gl.drawArrays(gl.TRIANGLES,0,verts.length/12);
    }
    gl.depthMask(true);
    const [mx,my]=project(7,17,5);
    post?.present(dusk,clock,mx/width,1-my/height);
  }
  return {render,pick,project};
}
