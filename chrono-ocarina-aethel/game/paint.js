import {WIDTH, HEIGHT, distance} from './temple.js';
import {GRID} from './map.js';

const art = ['temple','hero','hero_combat','sentry','wisp','guardian','sword','bow','hook','ocarina'];
const dressed = new Set(['temple','hero','hero_combat']);
const vertex = `#version 300 es
in vec2 corner;
uniform vec4 rect, frame;
uniform vec3 camera;
uniform vec2 screen;
out vec2 uv, where;
void main(){
  where=rect.xy+corner*rect.zw;
  vec2 p=(where*camera.z+camera.xy)/screen;
  gl_Position=vec4(p.x*2.-1.,1.-p.y*2.,0.,1.);
  uv=frame.xy+corner*frame.zw;
}`;
const fragment = `#version 300 es
precision highp float;
uniform sampler2D colorMap, normalMap;
uniform vec4 points[12];
uniform vec3 colors[12];
uniform vec3 ambient;
uniform float flash;
in vec2 uv, where;
out vec4 pixel;
void main(){
  vec4 albedo=texture(colorMap,uv);
  if(albedo.a<.025) discard;
  vec3 n=texture(normalMap,uv).rgb*2.-1.;
  n=normalize(vec3(n.x,-n.y,max(n.z,.1)));
  vec3 lit=ambient*(.71+.29*max(0.,dot(n,normalize(vec3(-.35,-.45,1.)))));
  vec2 at=floor(where*.5)*2.;
  for(int i=0;i<12;i++){
    if(points[i].w<=0.) continue;
    vec2 v=points[i].xy-at;
    float d2=dot(v,v);
    if(d2>=points[i].z*points[i].z) continue;
    float falloff=1.-sqrt(d2)/points[i].z;
    float surface=max(0.,dot(n,normalize(vec3(v,66.))));
    lit+=colors[i]*falloff*falloff*(.28+surface)*points[i].w;
  }
  pixel=vec4(albedo.rgb*lit+vec3(.68,.23,.11)*flash,albedo.a);
}`;

function imageFile(path) {
  return new Promise((resolve,reject)=>{
    const img=new Image();
    img.onload=()=>resolve(img);
    img.onerror=()=>reject(new Error('Could not load '+path));
    img.src=path;
  });
}
const asset = (name, folder) => imageFile(new URL('../assets/'+folder+'/'+name+'.png',import.meta.url).href);
const full = [0,0,1,1];
function cell(x,y,rows) {return [x/4+.001,y/rows+.001,.248,1/rows-.002];}

function makeWebGL(gl, images) {
  const shader=(type,source)=>{
    const s=gl.createShader(type); gl.shaderSource(s,source); gl.compileShader(s);
    if(!gl.getShaderParameter(s,gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  };
  const prog=gl.createProgram();
  gl.attachShader(prog,shader(gl.VERTEX_SHADER,vertex));
  gl.attachShader(prog,shader(gl.FRAGMENT_SHADER,fragment));
  gl.linkProgram(prog);
  if(!gl.getProgramParameter(prog,gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
  gl.useProgram(prog);
  const loc=Object.fromEntries(['rect','frame','camera','screen','colorMap','normalMap','points[0]',
    'colors[0]','ambient','flash'].map(k=>[k,gl.getUniformLocation(prog,k)]));
  gl.uniform1i(loc.colorMap,0); gl.uniform1i(loc.normalMap,1);
  const v=gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER,v);
  gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([0,0,1,0,0,1,1,1]),gl.STATIC_DRAW);
  const corner=gl.getAttribLocation(prog,'corner');
  gl.enableVertexAttribArray(corner); gl.vertexAttribPointer(corner,2,gl.FLOAT,false,0,0);
  gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
  function tex(img, snap) {
    const t=gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D,t);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,img);
    for(const axis of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D,axis,gl.CLAMP_TO_EDGE);
    for(const kind of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D,kind,snap?gl.NEAREST:gl.LINEAR);
    return t;
  }
  const textures=Object.fromEntries(Object.entries(images).map(([k,pair])=>[k,pair.map((img,i)=>tex(img,!i&&dressed.has(k)))]));
  return {
    start(w,h,camera,night,lights) {
      gl.viewport(0,0,w,h);
      gl.clearColor(.026,.07,.072,1); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform2f(loc.screen,w,h); gl.uniform3fv(loc.camera,camera);
      gl.uniform3fv(loc.ambient,night?[.34,.46,.65]:[.63,.71,.73]);
      const points=new Float32Array(48), colors=new Float32Array(36);
      lights.slice(0,12).forEach(([x,y,r,p,c],i)=>{
        points.set([x,y,r,p],i*4); colors.set(c,i*3);
      });
      gl.uniform4fv(loc['points[0]'],points); gl.uniform3fv(loc['colors[0]'],colors);
    },
    draw(name,x,y,w,h,frame=full,flash=0) {
      const pair=textures[name];
      pair.forEach((t,i)=>{
        gl.activeTexture(gl.TEXTURE0+i); gl.bindTexture(gl.TEXTURE_2D,t);
      });
      gl.uniform4f(loc.rect,x,y,w,h); gl.uniform4fv(loc.frame,frame);
      gl.uniform1f(loc.flash,flash); gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
    }
  };
}

function makeCanvas(ctx,images) {
  return {
    start(w,h,[x,y,z],night) {
      ctx.resetTransform(); ctx.fillStyle='#091719'; ctx.fillRect(0,0,w,h);
      ctx.setTransform(z,0,0,z,x,y); ctx.filter=night?'brightness(.62) saturate(1.2)':'none';
    },
    draw(name,x,y,w,h,[u,v,s,t]=full) {
      const [img]=images[name];
      ctx.imageSmoothingEnabled=!dressed.has(name);
      ctx.drawImage(img,img.width*u,img.height*v,img.width*s,img.height*t,x,y,w,h);
    }
  };
}

export async function makePainter(canvas, overlay) {
  const images=Object.fromEntries(await Promise.all(art.map(async name=>{
    const key=dressed.has(name)?'pixel_'+name:name;
    return [name,await Promise.all([asset(key,'processed'),asset(key+'_normal','normals')])];
  })));
  const gl=canvas.getContext('webgl2',{alpha:false,antialias:false});
  const layer=gl?makeWebGL(gl,images):makeCanvas(canvas.getContext('2d'),images);
  const ink=overlay.getContext('2d');
  const cam={x:0,y:0,ready:false};
  const sizing=()=>{
    for(const c of [canvas,overlay]) {
      c.width=Math.max(1,c.clientWidth); c.height=Math.max(1,c.clientHeight);
    }
  };
  window.addEventListener('resize',sizing); sizing();
  canvas.dataset.renderer=gl?'webgl2':'canvas2d';
  return {
    reset(){cam.ready=false;},
    draw(s) {
      const w=canvas.width,h=canvas.height,p=s.hero;
      const z=w<650?Math.max(.95,Math.min(1.21,h/740)):Math.max(1,Math.min(1.42,Math.max(w/915,h/535)));
      function follow(value,screen,size) {
        return screen>size*z?(screen-size*z)/2:Math.max(screen-size*z,Math.min(0,screen*.5-value*z));
      }
      const tx=follow(p.x+p.face.x*34,w,WIDTH),ty=follow(p.y+p.face.y*18,h,HEIGHT);
      cam.x=cam.ready?cam.x+(tx-cam.x)*.13:tx;cam.y=cam.ready?cam.y+(ty-cam.y)*.13:ty;cam.ready=true;
      const night=s.phase==='twilight', shrine=s.markers.o[0], anchor=s.markers.a[0];
      const braziers=[...s.markers.f,{x:554,y:316},{x:554,y:553},{x:881,y:316},{x:881,y:553}];
      const lights=braziers.map(({x,y},i)=>[x,y,174,1.07+Math.sin(s.elapsed*(5+i*.25)+i*2)*.18,[1,.62,.31]]);
      lights.push([p.x,p.y,190,night?.74:.46,[1,.72,.38]],
        [shrine.x,shrine.y,205,s.shrine?1.18:.33,[.30,1,.87]]);
      if(night) lights.push([anchor.x,anchor.y,200,1.3,[.26,.83,1]]);
      for(const a of s.arrows) lights.push([a.x,a.y,95,1,[1,.67,.28]]);
      for(const e of s.effects) if(e.type!=='hurt') lights.push([e.x,e.y,154,1-e.age/e.life,
        e.type==='sword'||e.type==='bow'?[1,.60,.22]:[.37,.87,1]]);
      layer.start(w,h,[cam.x,cam.y,z],night,lights);
      layer.draw('temple',0,0,WIDTH,HEIGHT);
      const actors=[...s.enemies.filter(e=>e.hp>0),{...p,type:'hero'}].sort((a,b)=>a.y-b.y);
      ink.resetTransform(); ink.clearRect(0,0,w,h); ink.setTransform(z,0,0,z,cam.x,cam.y);
      for(const a of actors) {
        const boss=a.type==='guardian', hero=a.type==='hero', size=boss?175:hero?127:a.type==='wisp'?96:108;
        const f=a.face, row=Math.abs(f.x)>Math.abs(f.y)?(f.x<0?0:2):(f.y<0?1:3);
        const combat=hero&&(p.swing||p.guard);
        const column=combat?(p.swing?Math.min(2,Math.floor((.34-p.swing)*9)):3):a.walk?Math.floor(a.walk*10)%4:0;
        const bob=a.type==='wisp'?Math.sin(s.elapsed*6)*7:0;
        if(!hero || !p.inv || Math.floor(p.inv*15)%2)
          layer.draw(combat?'hero_combat':a.type,Math.round(a.x-size/2),Math.round(a.y-size*(hero?.73:.66)+bob),size,size,cell(column,row,4),a.flash?1.1:0);
        ink.beginPath(); ink.ellipse(a.x,a.y+11,boss?30:18,8,0,0,7);
        ink.fillStyle='#05121b60';ink.fill();
        if(!hero && a.mode==='windup') {
          const radius=boss?122:61;
          ink.beginPath();ink.ellipse(a.x,a.y,radius,radius*.63,0,0,7);
          ink.strokeStyle='#ff8259';ink.lineWidth=3;ink.setLineDash([10,6]);ink.stroke();ink.setLineDash([]);
          ink.fillStyle='#ee6e4325';ink.fill();
        }
        if(boss && a.mode==='recover') ring(a.x,a.y-30,23,'#81ffdf',2,ink);
        if(!hero && !boss) {
          ink.fillStyle='#0c1d1e';ink.fillRect(a.x-19,a.y-52,38,5);
          ink.fillStyle='#fc946e';ink.fillRect(a.x-19,a.y-52,38*a.hp/a.max,5);
        }
      }
      if(p.guard) {
        const ang=Math.atan2(p.face.y,p.face.x);
        ink.beginPath();ink.arc(p.x,p.y-16,35,ang-1.14,ang+1.14);
        ink.strokeStyle='#fbdb8f';ink.lineWidth=4;ink.stroke();
      }
      for(const e of s.effects) {
        if(e.type==='hurt') continue;
        const n=Math.min(11,Math.floor(12*e.age/e.life)), size=e.type==='ocarina'?132:113;
        layer.draw(e.type,e.x-size/2,e.y-size/2,size,size,cell(n%4,Math.floor(n/4),4));
        if(e.type==='sword') {
          ink.beginPath();ink.arc(e.x,e.y,28+30*e.age/e.life,e.angle-1.3,e.angle+1.3);
          ink.strokeStyle='#ffe1a5';ink.lineWidth=4*(1-e.age/e.life);ink.stroke();
        }
      }
      for(const a of s.arrows) {
        ink.beginPath();ink.moveTo(a.x-a.vx*.042,a.y-a.vy*.042-13);
        ink.lineTo(a.x,a.y-13);ink.strokeStyle='#fff0a9';ink.lineWidth=3;ink.stroke();
      }
      if(s.rope) {
        ink.beginPath();ink.moveTo(p.x,p.y-17);ink.lineTo(s.rope.dest.x,s.rope.dest.y-18);
        ink.setLineDash([6,4]);ink.strokeStyle='#c7faff';ink.lineWidth=4;ink.stroke();ink.setLineDash([]);
      }
      for(const v of s.particles) {
        ink.globalAlpha=1-v.age/v.life;ink.fillStyle=v.tint;ink.fillRect(v.x,v.y,3.5,3.5);
      }
      ink.globalAlpha=1;
      const sw=s.markers.b[0],gate=s.markers.G[0];
      if(!s.cleared) {
        ink.fillStyle='#162520ee';ink.fillRect(gate.x-16,gate.y-44,31,88);
        for(let i=-3;i<=3;i++) {
          ink.fillStyle='#b39554';ink.fillRect(gate.x-15,gate.y+i*12-2,30,4);
        }
      }
      if(!s.shrine) beacon(sw,'◆','#ff9c79',s.elapsed,ink);
      else beacon(shrine,'♫','#b8ffdc',s.elapsed,ink);
      if(night) beacon(anchor,'◎','#9cefff',s.elapsed,ink);
      braziers.forEach((f,i)=>drawBrazier(ink,f,s.elapsed,i,i>=s.markers.f.length));
      if(distance(p,shrine)<125 && s.shrine && !s.tune && !night) {
        ink.font='bold 15px Aethel, monospace';ink.textAlign='center';
        ink.fillStyle='#11261f';ink.fillRect(shrine.x-45,shrine.y+29,90,23);
        ink.fillStyle='#beffe6';ink.fillText('♪  OCARINA',shrine.x,shrine.y+45);
      }
    }
  };
}

function ring(x,y,r,color,width,ink) {
  ink.beginPath();ink.ellipse(x,y,r,r*.63,0,0,7);ink.strokeStyle=color;ink.lineWidth=width;ink.stroke();
}
function beacon(p,icon,color,time,ink) {
  ring(p.x,p.y,23+4*Math.sin(time*3),color,2,ink);
  const y=p.y-25+4*Math.sin(time*4);
  ink.font='bold 24px Aethel, monospace';ink.textAlign='center';ink.shadowBlur=7;ink.shadowColor=color;
  ink.fillStyle=color;ink.fillText(icon,p.x,y);ink.shadowBlur=0;
}

function drawBrazier(ink,{x,y},time,index,baked) {
  x=Math.round(x); y=Math.round(y)-3;
  if(!baked) {
    ink.fillStyle='#0a1119a0';ink.fillRect(x-11,y+12,31,5);
    ink.fillStyle='#30434a';ink.fillRect(x-7,y,14,17);
    ink.fillStyle='#98805b';ink.fillRect(x-8,y+11,16,3);ink.fillRect(x-12,y+2,24,4);
    ink.fillStyle='#493934';ink.fillRect(x-10,y+4,20,4);
  }
  const flicker=Math.floor(time*12+index*1.25)%4;
  const colors=['#8b4650','#d3774f','#e4bd75','#fff1c1'];
  for(let i=0;i<4;i++) {
    const widths=[14,10,6,3],height=5+flicker+i;
    ink.fillStyle=colors[i];
    ink.fillRect(x-Math.floor(widths[i]/2)+(i>1?flicker-1:0),y-3-i*3,widths[i],height);
  }
  for(let i=0;i<7;i++) {
    const t=(time*(.27+i*.043)+i*.137+index*.22)%1;
    const dx=Math.round(Math.sin(time*1.8+i*6+index)*t*27),dy=Math.round(t*53);
    ink.globalAlpha=(1-t)*.74;ink.fillStyle=colors[i%4];
    ink.fillRect(x+dx,y-dy-7,i%3?2:3,2);
  }
  ink.globalAlpha=1;
}

export function drawMinimap(canvas,s) {
  const ctx=canvas.getContext('2d'), cell=9;
  ctx.fillStyle='#101b24';ctx.fillRect(0,0,canvas.width,canvas.height);
  for(let row=0;row<GRID.length;row++) for(let col=0;col<GRID[row].length;col++) {
    const tile=GRID[row][col], x=col*cell, y=row*cell;
    const shown=col<=5||s.cleared&&col<=10||s.phase==='twilight';
    if(!shown) continue;
    ctx.fillStyle=tile==='#'?'#293b40':tile==='~'?'#122b40':'#627166';
    ctx.fillRect(x,y,cell,cell);
    if(tile==='#') {ctx.fillStyle='#183239';ctx.fillRect(x,y+cell-2,cell,2);}
    if(tile==='G'&&!s.cleared) {ctx.fillStyle='#c79b5e';ctx.fillRect(x+3,y,3,cell);}
    if(tile==='o'&&s.shrine||tile==='a'&&s.phase==='twilight') {ctx.fillStyle='#8de9d3';ctx.fillRect(x+2,y+2,5,5);}
  }
  const x=Math.round(s.hero.x/WIDTH*canvas.width), y=Math.round(s.hero.y/HEIGHT*canvas.height);
  ctx.fillStyle='#070d13';ctx.fillRect(x-4,y-4,9,9);
  ctx.fillStyle='#ffd786';ctx.fillRect(x-2,y-2,5,5);
}
