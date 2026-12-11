import {target, buildAt, distance} from './sim.mjs';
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
uniform sampler2D albedo, normals, terrain0, terrain1, terrainN0, terrainN1;
uniform float dusk;
uniform int count;
uniform vec4 lights[14];
out vec4 color;
void main(){
  vec4 tex=texture(albedo,vUV);
  if(tex.a<0.31) discard;
  vec3 tangent=texture(normals,vUV).rgb*2.0-1.0;
  if(vFace==0.0 && vGlow==0.0){
    vec2 coords=vec2((vWorld.x+0.5-(vWorld.x<13.0?0.0:12.0))/14.0,(vWorld.y+0.5)/24.0);
    vec3 map=vWorld.x<13.0?texture(terrain0,coords).rgb:texture(terrain1,coords).rgb;
    vec3 mapN=vWorld.x<13.0?texture(terrainN0,coords).rgb:texture(terrainN1,coords).rgb;
    tex.rgb=mix(tex.rgb,map,0.52);
    tangent=mix(tangent,mapN*2.0-1.0,0.30);
  }
  tangent=normalize(vec3(tangent.xy*0.65,max(tangent.z,0.42)));
  vec3 n=tangent;
  if(vFace==1.0) n=vec3(tangent.z,tangent.x,tangent.y);
  if(vFace==2.0) n=vec3(tangent.x,tangent.z,tangent.y);
  if(vFace==3.0) n=normalize(vec3(0.42*tangent.z+tangent.x*0.55,0.42*tangent.z-tangent.x*0.55,0.62+tangent.y));
  float sun=max(dot(n,normalize(vec3(-0.53,0.22,1.0))),0.0);
  vec3 sky=mix(vec3(0.58,0.71,0.72)+sun*vec3(0.52,0.45,0.32),vec3(0.20,0.37,0.48)+sun*vec3(0.14,0.20,0.22),dusk);
  vec3 fire=vec3(0.0);
  for(int i=0;i<14;i++){
    if(i>=count) break;
    vec3 ray=lights[i].xyz-vWorld;
    float range=length(ray);
    float power=lights[i].w*max(0.0,1.0-range/5.3);
    fire+=vec3(1.0,0.47,0.14)*power*power*(0.42+0.8*max(0.0,dot(n,normalize(ray))));
  }
  if(vGlow<0.0) {color=vec4(vTint,tex.a*-vGlow);return;}
  float ember=smoothstep(0.18,0.64,tex.r-tex.b);
  float emissive=vGlow<0.6?vGlow*max(0.21,ember):vGlow;
  color=vec4(tex.rgb*vTint*mix(sky+min(fire,1.8),vec3(1.52,1.25,0.9),clamp(emissive,0.0,1.0)),tex.a);
}`;

function shader(gl,kind,source) {
  const shader=gl.createShader(kind);
  gl.shaderSource(shader,source); gl.compileShader(shader);
  if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
  return shader;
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
const material={grass:0,trail:1,water:2,ridge:3,cave:4,forest:5,granite:0,iron:4,camp:1,nest:4,ledge:3};
const actorSize={builder:[1.51,1.58],skitter:[1.42,.84],stalker:[1.46,1.60],golem:[1.72,1.9]};
const effectId={mine:0,torch:1,wall:2,turret:3};
const WHITE=[1,1,1];
const slope=.52, tileEdge=.501;
const cliffHeight=tile=>(tile?.z??0)*.68;
const terrainHeight=tile=>cliffHeight(tile)+(tile.kind==='water'?-.24:0);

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
  const prog=gl.createProgram();
  gl.attachShader(prog,shader(gl,gl.VERTEX_SHADER,vs)); gl.attachShader(prog,shader(gl,gl.FRAGMENT_SHADER,fs));
  gl.linkProgram(prog);
  if(!gl.getProgramParameter(prog,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(prog));
  const canvasRect=()=>canvas.getBoundingClientRect();
  const loc={};
  for(const k of ['viewport','albedo','normals','terrain0','terrain1','terrainN0','terrainN1','dusk','count','lights[0]']) loc[k]=gl.getUniformLocation(prog,k);
  const buffer=gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
  [2,3,2,3,1,1].reduce((offset,n,i)=>{
    gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i,n,gl.FLOAT,false,48,offset*4); return offset+n;
  },0);
  const manifest=await fetch(asset('processed/atlases.json'));
  if(!manifest.ok) throw Error('The texture atlas manifest could not be loaded.');
  const atlasSpec=await manifest.json();
  const [sets,maps] = await Promise.all([
    Promise.all(Object.entries(atlasSpec).map(async ([name,[cols,rows,art,normal]])=>
      [name,[cols,rows,...await Promise.all([texture(gl,'processed/'+art),texture(gl,'normals/'+normal)])]])),
    Promise.all(['processed/chunk0.webp','processed/chunk1.webp','normals/chunk0.png','normals/chunk1.png'].map(p=>texture(gl,p))),
  ]);
  const texs=Object.fromEntries(sets);
  texs.flat=[1,1,flat(gl,255,255,255),flat(gl,128,128,255)];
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
  function sprite(atlas,frame,x,y,z,w,h,tint=WHITE,glow=0,flip=false) {
    const [sx,sy]=project(x,y,z), r=w*unit/2, tall=h*unit;
    quad(atlas,frame,[[sx-r,sy-tall,x-.19,y-.19,z+h],[sx+r,sy-tall,x+.19,y+.19,z+h],
      [sx+r,sy,x+.19,y+.19,z],[sx-r,sy,x-.19,y-.19,z]],tint,3,glow,flip);
  }
  function polygon(x,y,z,r,tint,alpha) {
    quad('flat',0,[vertex(x-r,y-r,z),vertex(x+r,y-r,z),vertex(x+r,y+r,z),vertex(x-r,y+r,z)],tint,0,-alpha);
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
    const scale=Math.min(devicePixelRatio,1.65,Math.sqrt((software?220000:2000000)/(width*height)));
    const w=Math.round(width*scale), h=Math.round(height*scale);
    if(w!==canvas.width||h!==canvas.height) {canvas.width=w; canvas.height=h; gl.viewport(0,0,w,h);}
    unit=Math.max(33,Math.min(58,width/24,height/11));
    const p=s.player, follow=1-Math.exp(-dt*6);
    cx+=(p.x+.25-cx)*follow; cy+=(p.y-.25-cy)*follow;
    const shake=reducedMotion?0:s.impact*15;
    kickX=Math.sin(clock*67)*shake; kickY=Math.cos(clock*89)*shake*.6;
    const dusk=s.stage==='won'?.33:s.stage==='lost'||s.stage==='night'?1:Math.min(.72,Math.max(0,(s.elapsed/s.time.day-.65)*1.8));
    gl.clearColor(.043,.065,.069,1);
    gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    batches={};
    const camp=s.camp, lights=[[camp.x,camp.y,.83,(.92+Math.sin(clock*15)*.11)*(s.fire/100+.12)]];
    if(s.stage==='night') lights.push([p.x,p.y,.9,.67]);
    const visible=(x,y)=>{const [px,py]=project(x,y); return px>-unit*3&&px<width+unit*3&&py>-unit*2&&py<height+unit*3;};
    for(const b of s.builds.values()) if(b.id==='torch' && visible(b.x,b.y)) lights.push([b.x,b.y,1.1,.96+Math.sin(clock*17+b.x)*.12]);
    for(const e of s.bolts) lights.push([e.b.x,e.b.y,.7,.9]);
    for(const row of s.world) for(const t of row) {
      const {x,y}=t;
      if(!visible(x,y)) continue;
      const z=terrainHeight(t);
      const id=!t.hits&&t.kind==='granite'?6:!t.hits&&t.kind==='iron'?7:material[t.kind];
      const seed=(x*31+y*71)%17, variation=.83+seed/103;
      const tint=t.kind==='grass'?[.73,1.05,.89]:t.kind==='water'?[.48,.87,1.0]:t.kind==='cave'?[.63,.83,1.01]:WHITE;
      const col=tint.map(n=>n*variation);
      const r=tileEdge;
      const a=vertex(x-r,y-r,z), b=vertex(x+r,y-r,z), c=vertex(x+r,y+r,z),d=vertex(x-r,y+r,z);
      quad('materials',id,[a,b,c,d],col);
      if(z>0) {
        const east=cliffHeight(row[x+1]), south=cliffHeight(s.world[y+1]?.[x]);
        if(east<z) quad('materials',3,[b,c,vertex(x+r,y+r,east),vertex(x+r,y-r,east)],[.68,.70,.72],1);
        if(south<z) quad('materials',3,[d,c,vertex(x+r,y+r,south),vertex(x-r,y+r,south)],[.70,.72,.74],2);
      }
      if(t.hits) {
        const prop={forest:[0,1.67,2.48],granite:[1,1.08,.83],iron:[2,1.12,.9]}[t.kind], size=.86+variation*.17;
        sprite('props',prop[0],x,y,z+.012,prop[1]*size,prop[2]*size,WHITE,0,(x+y)%2===0);
      }
      if(t.kind==='grass'&&!t.hits&&seed<12){
        const frame=[0,1,7,0,6,7,3,1,0,7,6,3][seed];
        sprite('undergrowth',frame,x+.18,y-.14,z+.018,.78,.68,WHITE,frame===6?.2:0,seed%2===0);
      }
      if((t.kind==='cave'||t.kind==='iron')&&seed<5)
        sprite('undergrowth',2,x-.31,y-.28,z+.018,.68,.84,[.89,1.07,1.14],.37,seed%2===0);
      if(t.kind==='ledge'&&seed<7)
        sprite('undergrowth',3,x,y,z+.018,1.03,.72,[.88,.93,1],0,seed%2===0);
      if(t.kind==='camp') sprite('props',6,x,y,.02,1.03,.95,WHITE,.48);
      if(t.kind==='trail'&&x===11&&y===10) sprite('undergrowth',5,x-.25,y-.12,.018,.76,1.12,WHITE,.17);
      if(t.kind==='nest') sprite('undergrowth',4,x,y,.02,2.5,2.32,WHITE,.14);
      const placed=buildAt(s,x,y);
      if(placed) {
        const prop={wall:[3,1.12,.97],torch:[4,.65,1.34],turret:[5,1.24,1.12]}[placed.id];
        sprite('props',prop[0],x,y,.03,prop[1],prop[2],WHITE,placed.id==='torch'?.57:0);
      }
    }
    const aimPoint=aim?pick(s.world,aim.x,aim.y):undefined;
    const tile=target(s,slot,aimPoint);
    if(tile && distance(p,tile)<2.25) marker(tile,slot===0?tile.hits>0:!tile.hits&&!tile.z&&!buildAt(s,tile.x,tile.y)&&!['water','nest','camp'].includes(tile.kind));
    const entities=[[p,'builder',p.fx-p.fy,p.swing>0?[1.27,1.18,.91]:WHITE]];
    for(const e of s.enemies) entities.push([e,e.type.id,e.facing??1,e.flash>0?[1.65,1.35,1.08]:WHITE]);
    for(const [a,id,facing,tint] of entities) {
      if(!visible(a.x,a.y)) continue;
      polygon(a.x,a.y,.009,.29,[.04,.07,.07],.53);
      if(id==='builder'){
        const angle=Math.atan2((p.fx+p.fy)*slope,Math.abs(facing));
        const row=Math.max(0,Math.min(4,2-Math.round(angle/(Math.PI/4))));
        const frame=p.swing>0?20+Math.min(3,Math.floor((.27-p.swing)*15)):row*4+(Math.floor(p.walk*2.8)%4);
        sprite('miner',frame,p.x,p.y,.025,1.72,1.79,tint,.2,facing<0);
      } else sprite(id,Math.floor(a.walk*2)%4,a.x,a.y,.02,...actorSize[id],tint,.23,facing<0);
    }
    for(const fx of s.sparks) if(visible(fx.x,fx.y)) {
      sprite('effects',effectId[fx.id]*4+Math.min(3,Math.floor(fx.t/.095)),fx.x,fx.y,.28,1.35,1.25,WHITE,1);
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
    if(s.fire>0) particles(camp.x,camp.y,13,true);
    for(const b of s.builds.values()) if(b.id==='torch' && visible(b.x,b.y)) particles(b.x,b.y,6,false);
    for(let i=0;i<32;i++){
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
    const points=lights.slice(0,14);
    gl.uniform1i(loc.count,points.length); gl.uniform4fv(loc['lights[0]'],points.flat());
    maps.forEach((tex,i)=>{gl.activeTexture(gl.TEXTURE2+i);gl.bindTexture(gl.TEXTURE_2D,tex);});
    ['albedo','normals','terrain0','terrain1','terrainN0','terrainN1'].forEach((uniform,i)=>gl.uniform1i(loc[uniform],i));
    for(const [atlas,verts] of Object.entries(batches)) {
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D,texs[atlas][2]);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D,texs[atlas][3]);
      gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(verts),gl.DYNAMIC_DRAW);
      gl.drawArrays(gl.TRIANGLES,0,verts.length/12);
    }
  }
  return {render,pick,project};
}
