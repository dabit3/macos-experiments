import {WIDTH, HEIGHT, GROUND_ASPECT, distance, TABLETS, areaName, nearbyTablet, wardenPhase} from './temple.js';

const art = ['temple','hero_combat','hero_run','sword','bow','hook','ocarina','era','props',
  ...['hero','sentry','wisp','guardian'].flatMap(a=>['stride','strike','reactions'].map(m=>a+'_'+m))];
const scenery = [
  [1,132,283,133],[1,390,391,121],[1,585,294,119],[1,865,640,115],[1,1030,395,112],[1,1318,673,139],
  [3,456,485,184],[3,1080,488,177],
  [7,285,631,84],[7,770,595,82],[7,1141,346,83],
  ...TABLETS.map(t=>[4,t.x,t.y,74])
];
const canopy=[[2,45,326,254],[2,458,262,223],[2,518,601,174],[2,963,303,235],[2,1366,465,236]];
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
uniform float flash, emission;
uniform bool ground;
uniform bool actor;
uniform vec2 texel;
in vec2 uv, where;
out vec4 pixel;
void main(){
  vec4 albedo=texture(colorMap,uv);
  if(albedo.a<.025) {
    if(!actor) discard;
    float edge=max(max(texture(colorMap,uv+vec2(texel.x,0)).a,texture(colorMap,uv-vec2(texel.x,0)).a),
      max(texture(colorMap,uv+vec2(0,texel.y)).a,texture(colorMap,uv-vec2(0,texel.y)).a));
    if(edge<.5) discard;
    pixel=vec4(.035,.061,.075,.82); return;
  }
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
    lit+=colors[i]*falloff*falloff*(.30+surface)*points[i].w;
  }
  if(ground) {
    vec2 arch=(at-vec2(467.,490.))/vec2(65.,35.);
    vec2 vines=(at-vec2(534.,600.))/vec2(94.,42.);
    vec2 vault=(at-vec2(1086.,505.))/vec2(63.,34.);
    float depth=min(dot(arch,arch),min(dot(vines,vines),dot(vault,vault)));
    lit*=mix(.63,1.,smoothstep(.06,1.5,depth));
  }
  vec3 bloom=max(vec3(0.),lit-1.20);
  lit=min(vec3(1.20),lit)+bloom/(1.+bloom*1.28);
  if(actor){
    lit=clamp(lit,vec3(.65),vec3(1.19));
    pixel=vec4(albedo.rgb*lit+vec3(.30,.20,.13)*flash,albedo.a);
    return;
  }
  pixel=vec4(albedo.rgb*max(lit,vec3(emission))+vec3(.58,.31,.18)*flash,albedo.a);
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
function cell(x,y,rows,cols=4) {return [x/cols+.001,y/rows+.001,1/cols-.002,1/rows-.002];}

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
    'colors[0]','ambient','flash','emission','ground','actor','texel'].map(k=>[k,gl.getUniformLocation(prog,k)]));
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
  const textures=Object.fromEntries(Object.entries(images).map(([k,pair])=>[k,pair.map((img,i)=>tex(img,!i))]));
  const points=new Float32Array(48), colors=new Float32Array(36);
  return {
    start(w,h,camera,era,lights) {
      gl.viewport(0,0,w,h);
      gl.clearColor(.026,.07,.072,1); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform2f(loc.screen,w,h); gl.uniform3fv(loc.camera,camera);
      gl.uniform3f(loc.ambient,.32-era*.16,.385-era*.115,.40-era*.035);
      points.fill(0);colors.fill(0);
      lights.slice(0,12).forEach(([x,y,r,p,c],i)=>{
        points.set([x,y,r,p],i*4); colors.set(c,i*3);
      });
      gl.uniform4fv(loc['points[0]'],points); gl.uniform3fv(loc['colors[0]'],colors);
    },
    additive(on) {gl.blendFunc(gl.SRC_ALPHA,on?gl.ONE:gl.ONE_MINUS_SRC_ALPHA);},
    draw(name,x,y,w,h,frame=full,flash=0,emission=0,actor=false) {
      const pair=textures[name];
      pair.forEach((t,i)=>{
        gl.activeTexture(gl.TEXTURE0+i); gl.bindTexture(gl.TEXTURE_2D,t);
      });
      gl.uniform4f(loc.rect,x,y,w,h); gl.uniform4fv(loc.frame,frame);
      gl.uniform1i(loc.ground,name==='temple'?1:0);
      gl.uniform1i(loc.actor,actor?1:0);
      if(actor) gl.uniform2f(loc.texel,1/images[name][0].width,1/images[name][0].height);
      gl.uniform1f(loc.flash,flash);gl.uniform1f(loc.emission,emission);gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
    }
  };
}

function makeCanvas(ctx,images) {
  let lights;
  return {
    start(w,h,[x,y,z],era,points) {
      ctx.resetTransform(); ctx.fillStyle='#091719'; ctx.fillRect(0,0,w,h);
      ctx.setTransform(z,0,0,z,x,y);
      ctx.filter='brightness('+(.55-era*.16)+') saturate(1.2)';
      lights=points;
    },
    additive(on) {ctx.globalCompositeOperation=on?'lighter':'source-over';},
    draw(name,x,y,w,h,[u,v,s,t]=full,_flash=0,_emission=0,actor=false) {
      const [img]=images[name];
      ctx.imageSmoothingEnabled=false;
      if(actor) {ctx.save();ctx.filter='brightness(.85)';}
      ctx.drawImage(img,img.width*u,img.height*v,img.width*s,img.height*t,x,y,w,h);
      if(actor) ctx.restore();
      if(name==='temple') {
        ctx.save();ctx.filter='none';ctx.globalCompositeOperation='screen';
        for(const [x,y,r,p,[red,green,blue]] of lights) {
          const tint=[red,green,blue].map(c=>Math.round(255*c)).join(',');
          const glow=ctx.createRadialGradient(x,y,0,x,y,r);
          glow.addColorStop(0,'rgba('+tint+','+Math.min(.46,p*.22)+')');glow.addColorStop(1,'rgba('+tint+',0)');
          ctx.fillStyle=glow;ctx.fillRect(x-r,y-r,2*r,2*r);
        }
        ctx.restore();
      }
    }
  };
}

export async function makePainter(canvas, overlay) {
  const images=Object.fromEntries(await Promise.all(art.map(async name=>{
    const key='pixel_'+name;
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
    draw(s,aftermath=0) {
      const w=canvas.width,h=canvas.height,p=s.hero,time=s.elapsed+aftermath;
      const z=w<650?Math.max(.95,Math.min(1.21,h/740)):Math.max(1,Math.min(1.42,Math.max(w/915,h/535)));
      function follow(value,screen,size) {
        return screen>size*z?(screen-size*z)/2:Math.max(screen-size*z,Math.min(0,screen*.5-value*z));
      }
      const tx=follow(p.x+p.face.x*34,w,WIDTH),ty=follow(p.y+p.face.y*18,h,HEIGHT);
      cam.x=cam.ready?cam.x+(tx-cam.x)*.13:tx;cam.y=cam.ready?cam.y+(ty-cam.y)*.13:ty;cam.ready=true;
      const dx=Math.round(cam.x+Math.sin(time*94)*s.shake*21),dy=Math.round(cam.y+Math.cos(time*81)*s.shake*15);
      const night=s.phase==='twilight', shrine=s.markers.o[0], anchor=s.markers.a[0];
      const sw=s.markers.b[0],gate=s.markers.G[0];
      const braziers=[...s.markers.f,{x:333,y:377},{x:554,y:316},{x:562,y:567},{x:872,y:327},{x:1090,y:633},{x:1310,y:370}];
      const lights=braziers.map(({x,y},i)=>[x,y-10,208,2.18+Math.sin(time*(5+i*.25)+i*2)*.28,[1,.63,.32]]);
      lights.push([p.x,p.y-24,106,.92,[.83,.72,.54]],
        [shrine.x,shrine.y,222,s.shrine?2.35:.46,[.30,1,.87]],
        [sw.x,sw.y,96,s.shrine?.22:1.65,[1,.39,.26]]);
      if(night) lights.push([anchor.x,anchor.y,195,2.2,[.26,.83,1]]);
      const boss=s.enemies[2];
      if(boss.hp) lights.push([boss.x,boss.y-41,178,boss.mode==='recover'?2.3:1.25,
        wardenPhase(boss)===3?[.65,.39,1]:wardenPhase(boss)===2?[1,.56,.22]:[.32,.88,.97]]);
      for(const a of s.arrows) lights.push([a.x,a.y,120,2,[1,.67,.28]]);
      for(const e of s.effects) lights.push([e.x,e.y,e.type==='era'?370:140,
        (e.type==='era'||e.type==='surge'?.56:1.04)*(1-e.age/e.life),
        e.type==='sword'||e.type==='bow'||e.type==='hurt'?[1,.60,.22]:e.type==='surge'?[.70,.53,1]:[.37,.87,1]]);
      const nearby=lights.filter(([x,y,r])=>x*z+dx+r*z>0 && y*z+dy+r*z>0 && x*z+dx-r*z<w && y*z+dy-r*z<h);
      nearby.sort((a,b)=>b[3]/(160+distance(p,{x:b[0],y:b[1]}))-a[3]/(160+distance(p,{x:a[0],y:a[1]})));
      layer.start(w,h,[dx,dy,z],s.eraBlend,nearby);
      layer.draw('temple',0,0,WIDTH,HEIGHT);
      layer.additive(true);
      for(const e of s.effects) {
        if(e.type==='hurt') continue;
        const n=Math.min(11,Math.floor(12*e.age/e.life)),
          size=e.type==='era'?140+e.age*226:e.type==='surge'?88+e.age*90:e.type==='ocarina'?112:108;
        layer.draw(e.type==='surge'?'era':e.type,e.x-size/2,e.y-size/2,size,size,
          cell(n%4,Math.floor(n/4),4),0,e.type==='era'||e.type==='surge'?.47:.73);
      }
      layer.additive(false);
      const props=[...scenery,...braziers.map(({x,y})=>[0,x,y,62]),[5,sw.x,sw.y,79]];
      if(night) props.push([6,anchor.x,anchor.y,86]);
      const actors=[...s.enemies.filter(e=>e.hp>0||e.death<1.12),{...p,type:'hero'},
        ...props.map(([sprite,x,y,size])=>({sprite,x,y,size}))].sort((a,b)=>a.y-b.y);
      ink.resetTransform(); ink.clearRect(0,0,w,h); ink.setTransform(z,0,0,z,dx,dy);
      atmosphere(ink,s.eraBlend,time,w,h,dx,dy,z);
      for(const a of actors) {
        if(a.sprite!==undefined) {
          paintProp(layer,a.sprite,a.x,a.y,a.size);continue;
        }
        const boss=a.type==='guardian', hero=a.type==='hero', size=boss?175:hero?127:a.type==='wisp'?96:108;
        const f=hero&&p.swing?p.swingFace:a.face, row=Math.abs(f.x)>Math.abs(f.y)?(f.x<0?0:2):(f.y<0?1:3);
        const dead=a.hp<=0, recovery=!hero&&a.mode==='recover';
        const pose=actorFrame(a,s,p,time,dead,recovery,finishTime(hero,aftermath,a));
        const bob=a.type==='wisp'?Math.sin(time*6)*6-7:0;
        const squash=pose.motion==='stride'||pose.motion==='run'?1+.024*Math.cos(a.travel*4*Math.PI):1;
        const width=size/squash,height=size*squash,dy=height*(hero?.73:.72);
        layer.draw(a.type+'_'+pose.motion,Math.round(a.x-width/2),Math.round(a.y-dy+bob),width,height,
          cell(pose.frame,row,4,pose.motion==='combat'?4:8),a.flash||hero&&p.recoil?.27:0,0,true);
        if(dead) continue;
        if(!hero && a.mode==='windup') {
          const radius=a.attackReach, at=a.target??a;
          ring(at.x,at.y,radius,a.target?'#bc9aff':'#ff8259',2.5,ink);
          ink.fillStyle=a.target?'#9b68ff42':'#ee6e4325';ink.fill();
          ink.setLineDash([8,5]);
          ring(at.x,at.y,radius*Math.max(.15,a.timer/(a.windSpan??a.wind)),a.target?'#ffcbff':'#ffdb8c',2,ink);
          ink.setLineDash([]);
        }
        if(boss && a.mode==='recover') ring(a.x,a.y-30,23,'#81ffdf',2,ink);
        if(!hero && !boss && areaName(a.x)===areaName(p.x) && distance(a,p)<a.aggro) {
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
        if(e.type==='era') {
          ink.globalAlpha=.52*Math.max(0,1-e.age/e.life);
          const r=45+e.age*465;
          ring(e.x,e.y,r,'#8ff9ff',5,ink);ring(e.x,e.y,r*.89,'#adc7ff',2,ink);
          ink.globalAlpha=1;
        }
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
        ink.globalAlpha=(v.kind==='dust'?.37:.83)*(1-v.age/v.life);ink.fillStyle=v.tint;
        const size=v.kind==='dust'?3+Math.floor(v.age*17):3;
        ink.fillRect(Math.round(v.x),Math.round(v.y),size,size);
      }
      ink.globalAlpha=1;
      if(!s.cleared) {
        ink.fillStyle='#0d161df0';ink.fillRect(gate.x-17,gate.y-42,34,86);
        for(let i=-2;i<=2;i++) {
          const x=gate.x+i*6;
          ink.fillStyle='#4c4538';ink.fillRect(x-1,gate.y-41,4,84);
          ink.fillStyle='#8e7a52';ink.fillRect(x-1,gate.y-41,1,84);
          ink.fillStyle='#af9c64';ink.fillRect(x-1,gate.y-41,4,2);
        }
        ink.fillStyle='#594b36';ink.fillRect(gate.x-17,gate.y-24,34,5);ink.fillRect(gate.x-17,gate.y+25,34,5);
        ink.fillStyle='#c1a269';ink.fillRect(gate.x-3,gate.y-3,7,10);
        ink.fillStyle='#1f252a';ink.fillRect(gate.x-1,gate.y,3,4);
      }
      if(!s.shrine) beacon(sw,'◆','#ff9c79',time,ink);
      else beacon(shrine,'♫','#b8ffdc',time,ink);
      if(night) beacon(anchor,'◎','#9cefff',time,ink);
      braziers.forEach((f,i)=>drawBrazier(ink,f,time,i));
      for(const prop of canopy) paintProp(layer,...prop);
      const tablet=nearbyTablet(s);
      if(tablet && !s.tune && s.noticeTime<=0) beacon(tablet,'◆','#ffe6a0',time,ink);
    }
  };
}

function finishTime(hero,aftermath,a) {
  return hero?aftermath:a.death;
}

function actorFrame(a,s,p,time,dead,recovery,deathTime) {
  const hero=a.type==='hero';
  if(dead) return {motion:'reactions',frame:deathTime<.26?6:7};
  if(hero&&p.recoil || a.flash) return {motion:'reactions',frame:(hero?p.recoil:a.flash)>.115?4:5};
  if(hero&&p.swing) return {motion:'strike',frame:Math.min(7,Math.floor((1-p.swing/.34)*8))};
  if(hero&&s.rope) return {motion:'run',frame:s.rope.age<.13?2:s.rope.age<.29?3:6};
  if(a.mode==='windup') return {motion:'strike',frame:Math.min(3,Math.floor((1-a.timer/(a.windSpan??a.wind))*4))};
  if(recovery && a.recover-a.timer<.33) return {motion:'strike',frame:4+Math.min(3,Math.floor((a.recover-a.timer)*12))};
  if(a.turn>.07) return {motion:'reactions',frame:a.turn>.123?2:3};
  if(a.pace>19) return {motion:a.running?'run':'stride',frame:Math.floor(a.travel*8)%8};
  if(hero&&p.guard) return {motion:'combat',frame:3};
  return {motion:'reactions',frame:Math.floor(time*2.8+a.x/61)%2};
}

function ring(x,y,r,color,width,ink) {
  ink.beginPath();ink.ellipse(x,y,r,r*GROUND_ASPECT,0,0,7);ink.strokeStyle=color;ink.lineWidth=width;ink.stroke();
}
function beacon(p,icon,color,time,ink) {
  ring(p.x,p.y,23+4*Math.sin(time*3),color,2,ink);
  const y=p.y-25+4*Math.sin(time*4);
  ink.font='bold 24px Aethel, monospace';ink.textAlign='center';ink.shadowBlur=7;ink.shadowColor=color;
  ink.fillStyle=color;ink.fillText(icon,p.x,y);ink.shadowBlur=0;
}

function paintProp(layer,index,x,y,size) {
  layer.draw('props',Math.round(x-size/2),Math.round(y-size*.72),size,size,cell(index%4,Math.floor(index/4),2));
}

function atmosphere(ink,era,time,w,h,dx,dy,z) {
  for(let i=0;i<35;i++) {
    const y=(i*53+time*24)%740+97,x=910+(i*31)%60, width=9+i%4*4;
    ink.fillStyle=i%3?'#397e8b36':'#71bfc04d';
    ink.fillRect(Math.round(x+Math.sin(y*.088+time)*6),Math.round(y),width,2);
  }
  for(let i=0;i<7;i++) {
    const x=(i*269+time*9)%(WIDTH+320)-160,y=200+i%3*179;
    ink.save();ink.translate(x,y);ink.scale(1,.23);
    const fog=ink.createRadialGradient(0,0,0,0,0,190);
    fog.addColorStop(0,'rgba(105,170,182,'+(.035+era*.047)+')');fog.addColorStop(1,'#45636600');
    ink.fillStyle=fog;ink.fillRect(-190,-190,380,380);ink.restore();
  }
  for(let i=0;i<49;i++) {
    const x=(i*107+time*(i%4+3))%WIDTH,y=(i*137+Math.sin(time+i)*27+HEIGHT)%HEIGHT;
    if(x*z+dx<0||x*z+dx>w||y*z+dy<0||y*z+dy>h) continue;
    ink.globalAlpha=.22+.19*Math.sin(time*2+i);
    ink.fillStyle=i%5?'#c1edd5':'#ffdc91';ink.fillRect(Math.floor(x),Math.floor(y),i%5?2:3,2);
  }
  ink.globalAlpha=1;
}

function drawBrazier(ink,{x,y},time,index) {
  x=Math.round(x); y=Math.round(y)-13;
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
  const ctx=canvas.getContext('2d');
  ctx.clearRect(0,0,canvas.width,canvas.height);
  const edge=!s.cleared?52:s.phase==='day'?99:144;
  ctx.fillStyle='#221a196d';ctx.fillRect(edge,0,canvas.width-edge,canvas.height);
  const x=Math.round(s.hero.x/WIDTH*canvas.width), y=Math.round(s.hero.y/HEIGHT*canvas.height);
  ctx.fillStyle='#070d13';ctx.fillRect(x-4,y-4,9,9);
  ctx.fillStyle='#ffd786';ctx.fillRect(x-2,y-2,5,5);
}
