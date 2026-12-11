import * as T from './vendor/three.module.min.js';
import {EYE, WEAPONS, direction, gatePosts, seeded} from './arena.mjs';

const assets = new URL('../assets/', import.meta.url);
export const url = path => new URL(path, assets);
const image = async path => {
  const bitmap = new Image();
  bitmap.src = url(path);
  await bitmap.decode();
  return bitmap;
};
const texture = (source, color = true) => {
  const t = new T.Texture(source);
  if (color) t.colorSpace=T.SRGBColorSpace;
  t.needsUpdate=true;
  return t;
};
const clip = (img, i, cols, rows) => {
  const canvas = document.createElement('canvas');
  canvas.width=img.width/cols;canvas.height=img.height/rows;
  canvas.getContext('2d').drawImage(img,(i%cols)*canvas.width,Math.floor(i/cols)*canvas.height,
    canvas.width,canvas.height,0,0,canvas.width,canvas.height);
  return canvas;
};
function dustLayer(mat) {
  mat.onBeforeCompile=shader=>{
    shader.vertexShader=shader.vertexShader
      .replace('#include <fog_pars_vertex>','#include <fog_pars_vertex>\nvarying vec3 dustWorld;')
      .replace('#include <fog_vertex>',`#include <fog_vertex>
        vec4 dustPosition=vec4(transformed,1.);
        #ifdef USE_INSTANCING
          dustPosition=instanceMatrix*dustPosition;
        #endif
        dustWorld=(modelMatrix*dustPosition).xyz;`);
    shader.fragmentShader=shader.fragmentShader
      .replace('#include <fog_pars_fragment>','#include <fog_pars_fragment>\nvarying vec3 dustWorld;')
      .replace('#include <fog_fragment>',`
        #ifdef USE_FOG
          float height=max(0.,(dustWorld.y+cameraPosition.y)*.5);
          float lengthToEye=length(dustWorld-cameraPosition);
          float streak=.89+.11*sin(dustWorld.x*.18+dustWorld.z*.17)*sin(dustWorld.y*.73);
          float opacity=1.-exp(-lengthToEye*(.005+.014*exp(-height*.15))*streak);
          gl_FragColor.rgb=mix(gl_FragColor.rgb,fogColor,opacity);
        #endif`);
  };
  return mat;
}

export async function createView(parent, plan) {
  const webgl = new T.WebGLRenderer({powerPreference:'high-performance', antialias:false});
  webgl.toneMapping=T.ACESFilmicToneMapping;
  webgl.toneMappingExposure=1.05;
  parent.append(webgl.domElement);
  const camera = new T.PerspectiveCamera(62,1,.075,270);
  camera.rotation.order='YXZ';
  const scene=new T.Scene();
  const daylight = new T.Color('#ba8060'), thermalSky = new T.Color('#436968');
  scene.fog=new T.FogExp2(daylight,.015);
  const hemi=new T.HemisphereLight('#eee2c9','#77605a',1.48);
  const sun = new T.DirectionalLight('#ffd6a4',2.55);
  sun.position.set(23,26,-38);
  scene.add(hemi,sun);
  const pulseLight = new T.PointLight('#68e8e3',0,31,1.65);
  scene.add(pulseLight);
  const sky = new T.Mesh(new T.SphereGeometry(215,24,12),new T.ShaderMaterial({
    side:T.BackSide,depthWrite:false,
    uniforms:{
      horizon:{value:daylight.clone()}, zenith:{value:new T.Color('#373b3c')},
      heat:{value:0}, time:{value:0}, sunward:{value:new T.Vector3(.19,.20,-1).normalize()}
    },
    vertexShader:`
      varying vec3 ray;
      void main() {
        ray=position;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      varying vec3 ray;
      uniform vec3 horizon, zenith, sunward;
      uniform float heat, time;
      void main() {
        vec3 dir=normalize(ray);
        float altitude=max(0.,dir.y);
        float sunDistance=1.-max(0.,dot(dir,sunward));
        float flare=exp(-sunDistance*20.);
        float halo=exp(-sunDistance*230.);
        float disk=1.-smoothstep(.00195,.00246,sunDistance);
        float cloud=sin(dir.x*21.+dir.z*12.+time*.035)*sin(dir.y*77.+dir.x*10.);
        vec3 color=mix(horizon,zenith,smoothstep(.015,.56,altitude));
        color*=1.+cloud*.12*smoothstep(.015,.09,altitude);
        color+=vec3(.32,.14,.050)*flare+vec3(.29,.166,.08)*halo;
        color+=vec3(1.02,.69,.37)*disk*(.8+.2*cloud);
        color=mix(color,color*vec3(.47,.85,.92),heat);
        gl_FragColor=vec4(color,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  }));
  sky.renderOrder=20;
  scene.add(sky);
  const colorTarget=new T.WebGLRenderTarget(1,1,{
    type:webgl.extensions.has('EXT_color_buffer_float')?T.HalfFloatType:T.UnsignedByteType
  });
  const post=new T.Scene(), postCamera=new T.Camera();
  const grade=new T.ShaderMaterial({
    depthTest:false,depthWrite:false,
    uniforms:{
      worldMap:{value:colorTarget.texture}, texel:{value:new T.Vector2()},
      heat:{value:0}, time:{value:0}
    },
    vertexShader:`
      varying vec2 screen;
      void main() {
        screen=uv;
        gl_Position=vec4(position.xy,0.,1.);
      }`,
    fragmentShader:`
      varying vec2 screen;
      uniform sampler2D worldMap;
      uniform vec2 texel;
      uniform float heat, time;
      void main() {
        vec3 col=texture2D(worldMap,screen).rgb;
        vec2 d=texel*3.;
        vec3 spill=max(vec3(0.),texture2D(worldMap,screen+d).rgb-.74);
        spill+=max(vec3(0.),texture2D(worldMap,screen-d).rgb-.74);
        spill+=max(vec3(0.),texture2D(worldMap,screen+vec2(d.x,-d.y)).rgb-.74);
        spill+=max(vec3(0.),texture2D(worldMap,screen+vec2(-d.x,d.y)).rgb-.74);
        col+=spill*.055;
        col*=mix(vec3(1.03,1.00,.95),vec3(.77,1.04,1.01),heat);
        vec2 xy=(screen-.5)*vec2(1.08,1.);
        col*=1.-.35*smoothstep(.19,.63,dot(xy,xy));
        float grain=fract(sin(dot(gl_FragCoord.xy+fract(time*.019)*88.,vec2(12.9898,78.233)))*43758.5453);
        col+=(grain-.5)*.014;
        gl_FragColor=vec4(max(vec3(0.),col),1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
  const postQuad=new T.Mesh(new T.PlaneGeometry(2,2),grade);
  postQuad.frustumCulled=false;
  post.add(postQuad);

  const viewCanvas=document.createElement('canvas');
  viewCanvas.setAttribute('aria-hidden','true');
  viewCanvas.style.cssText='position:absolute;inset:0;pointer-events:none';
  parent.append(viewCanvas);
  const overlay=viewCanvas.getContext('2d');
  const names=['basalt','limestone','bronze','asphalt','district_0','district_1','vfx',
    'belt-scout-motion','belt-raider-motion','belt-ward-motion','belt-rogue-motion','belt-landmarks'];
  const pairs=await Promise.all(names.map(async name => [name, await Promise.all([
    image('processed/'+name+'.webp'),image('normals/'+name+'_normal.webp')
  ])]));
  const art=Object.fromEntries(pairs);
  const material=(name,color='#ffffff',scale=.52)=>{
    const [map,normalMap]=art[name].map((item,i)=>texture(item,i===0));
    return dustLayer(new T.MeshStandardMaterial({map,normalMap,normalScale:new T.Vector2(scale,scale),
      color,roughness:.94}));
  };
  const unit = new T.BoxGeometry(1,1,1);
  const glowGeo=new T.IcosahedronGeometry(.17,1);
  const boltGeo=new T.SphereGeometry(.084,7,5);
  const glow=new T.MeshBasicMaterial({color:'#73fff9'});
  const boltMat=new T.MeshBasicMaterial({color:new T.Color(3.2,1.3,.37)});
  const world = new T.Group(), actors = new T.Group(), fx = new T.Group();
  scene.add(world,actors,fx);
  const rng=seeded(plan.seed+13);
  const ground=material('asphalt','#a69b89',.57);
  const size=plan.cellSize, cols=plan.walls[0].length, rows=plan.walls.length;
  const width=cols*size, depth=rows*size;
  const dustTex=ground.map;
  for (const t of [dustTex,ground.normalMap]) {
    t.wrapS=t.wrapT=T.RepeatWrapping;
    t.repeat.set(cols*.72,rows*.82);
  }
  const floor=new T.Mesh(new T.PlaneGeometry(width+80,depth+80),ground);
  floor.rotation.x=-Math.PI/2; floor.position.set(width/2,-.024,depth/2);world.add(floor);
  for (let i=0;i<2;i++) {
    const previous=i===0?0:9, covered=i===0?13:14, first=i*11;
    const count = i===0?11:cols-11;
    const paint=material('district_'+i,'#9a9185',.30);
    paint.transparent=true;paint.opacity=.25;paint.depthWrite=false;
    for (const t of [paint.map,paint.normalMap]) {
      t.repeat.x=count/covered;
      t.offset.x=(first-previous)/covered;
    }
    const tile=new T.Mesh(new T.PlaneGeometry(count*size,depth),paint);
    tile.rotation.x=-Math.PI/2;tile.position.set((first+count/2)*size,-.014,depth/2);
    tile.renderOrder=1;world.add(tile);
  }
  const ruinMats=[material('basalt','#b6b0a8'),material('limestone','#b9aea0'),material('bronze','#ae978a')];
  const dark=dustLayer(new T.MeshLambertMaterial({color:'#3c3834'}));
  const beaconMats=['#7ef1d5','#ffae63','#8ea7a4'].map(color=>dustLayer(new T.MeshBasicMaterial({color})));
  const sets=[[],[],[],[],[],[],[]];
  const matrix=new T.Matrix4(), position=new T.Vector3(), scale=new T.Vector3(), identity=new T.Quaternion();
  const addBox=(bucket,x,y,z,w,h,d)=>sets[bucket].push([x,y,z,w,h,d]);
  for (let z=0;z<rows;z++) for (let x=0;x<cols;x++) {
    if (!plan.walls[z][x]) continue;
    const cx=(x+.5)*size, cz=(z+.5)*size;
    const boundary=x===0||z===0||x===cols-1||z===rows-1;
    const kind=Math.floor(rng()*3);
    const high = rng()<.27;
    const h = boundary ? 7+rng()*19 : high ? 12+rng()*17 : 3.4+rng()*8;
    addBox(kind,cx,h/2,cz,size,h,size);
    addBox(3,cx,h*.67,cz,size+.13,.23,size+.13);
    if ((x+z)%3===1) {
      addBox(kind,cx-.53,h*.52,cz,size*.70,h*.72,size+.26);
      addBox(3,cx-.53,.66,cz,size*.71,1.32,size+.39);
    }
    if (high || boundary) {
      addBox(kind,cx+.3,h+1.3,cz-.15,size*.73,2.65,size*.71);
      if (rng()<.53) addBox(3,cx+.6,h+3.1,cz,.18,2.7,.18);
    }
    if (!boundary || rng()<.55) for (const side of [-1,1]) {
      addBox(3,cx+side*size*.34,h*.4,cz,size*.10,h*.8,size+.10);
      if (rng()<.44) addBox(4+Math.floor(rng()*3),cx+side*size*.30,2.45,cz,.25,.38,size+.14);
    }
  }
  for (let i=0;i<66;i++) {
    const cx=rng()*(width+80)-40,cz=rng()*(depth+110)-55;
    if (cx>-9&&cz>-9&&cx<width+9&&cz<depth+9) continue;
    const h=13+rng()*50,w=3+rng()*9,d=5+rng()*12;
    addBox(i%3,cx,h/2,cz,w,h,d);
    if(i%3===0) addBox(3,cx+.5,h+3,cz,.3,8,.3);
  }
  for (let z=2;z<rows-2;z++) for (let x=2;x<cols-2;x++) {
    if (plan.walls[z][x]) continue;
    const cx=(x+.5)*size,cz=(z+.5)*size;
    if (plan.walls[z][x-1] && plan.walls[z][x+1] && (x+z)%4===1) {
      addBox(0,cx,5.25,cz,size*1.42,.70,1.8);
      addBox(2,cx,5.78,cz-.83,size*1.17,.60,.18);
      addBox(4,cx,5.10,cz+.87,size*.82,.075,.06);
    }
    if (plan.walls[z][x-1] && (x+z)%3===0) {
      addBox(3,x*size+.09,.14,cz,.18,.28,3.6);
      addBox(5,x*size+.191,.20,cz-.81,.018,.06,.81);
    }
  }
  for(const prop of plan.setpieces??[]) {
    const cx=(prop.x+.5)*size,cz=(prop.z+.5)*size;
    const box=(bucket,x,y,z,w,h,d)=>prop.turn?
      addBox(bucket,cx+z,y,cz+x,d,h,w):addBox(bucket,cx+x,y,cz+z,w,h,d);
    if(prop.kind==='gate') {
      for(const post of gatePosts(prop,size))
        addBox(0,post.x,post.height/2,post.z,post.width,post.height,post.depth);
      for(const side of [-1,1]) {
        const x=side*size*.48;
        box(2,x,3.24,0,.52,1.38,1.25);
        box(4,x,3.43,.64,.16,1.07,.04);
      }
      box(0,0,5.26,0,size+.26,1.05,1.06);
      box(2,0,5.14,.60,size*.84,.42,.34);
      box(4,0,4.85,.75,size*.68,.055,.04);
      box(5,-1,.017,1.02,.38,.012,.22);
      box(5,1,.017,1.02,.38,.012,.22);
    } else if(prop.kind==='road') {
      for(const side of [-1,1]) {
        box(3,side*1.13,.001,0,.075,.021,size);
        box(5,side*1.13,.013,0,.15,.012,.24);
      }
      box(5,0,.012,1.3,.095,.012,1.3);
    }
  }
  [...ruinMats,dark,...beaconMats].forEach((mat,i)=>{
    const mesh=new T.InstancedMesh(unit,mat,sets[i].length);
    sets[i].forEach(([x,y,z,w,h,d],j)=> {
      matrix.compose(position.set(x,y,z),identity,scale.set(w,h,d));
      mesh.setMatrixAt(j,matrix);
    });
    mesh.computeBoundingSphere();
    world.add(mesh);
  });
  const dust=new Float32Array(215*3);
  for(let i=0;i<dust.length;i+=3) {
    dust[i]=rng()*width;dust[i+1]=.12+rng()*10;dust[i+2]=rng()*depth;
  }
  const motes=new T.BufferGeometry();
  motes.setAttribute('position',new T.BufferAttribute(dust,3));
  const drifting=new T.Points(motes,new T.PointsMaterial({
    size:.058,color:'#ffbe8b',transparent:true,opacity:.55,depthWrite:false
  }));
  scene.add(drifting);
  const plane=new T.PlaneGeometry(1,1);
  const landmarkMats=Array.from({length:4},(_,i)=>{
    const [map,normalMap]=art['belt-landmarks'].map((im,j)=>texture(clip(im,i,2,2),j===0));
    return dustLayer(new T.MeshStandardMaterial({map,normalMap,alphaTest:.31,side:T.DoubleSide,
      roughness:.92,normalScale:new T.Vector2(.43,.43)}));
  });
  function landmark(kind,x,y,z,w,h,yaw=0) {
    const mesh=new T.Mesh(plane,landmarkMats[kind]);
    mesh.position.set(x,y,z);mesh.rotation.y=yaw;mesh.scale.set(w,h,1);world.add(mesh);
  }
  landmark(3,17.5,10.15,65.08,23,10);
  landmark(1,21.3,3.12,72.0,4.1,7.1);
  landmark(1,106.8,5.05,7.14,6.6,10.5);
  landmark(3,102.5,10.8,13.8,20,9);
  for(let z=2;z<rows-2;z++) for(let x=2;x<cols-2;x++) {
    if(plan.walls[z][x]||(x+z*3)%7!==2)continue;
    const cx=(x+.5)*size,cz=(z+.5)*size;
    if(plan.walls[z-1][x]) {
      landmark(0,cx,2.05,z*size+.019,3.85,4.55);
      landmark(2,cx-1.65,.91,z*size+.40,3.1,2.25,.16);
    } else if(plan.walls[z][x+1]) {
      landmark(2,(x+1)*size-.45,.88,cz,3.1,2.15,-Math.PI*.5);
    }
  }
  const opponent=['scout','raider','ward','rogue'].flatMap(name=>Array.from({length:16},(_,i)=>
    art['belt-'+name+'-motion'].map((im,j)=>texture(clip(im,i,4,4),j===0))));
  const loadout=await image('processed/belt-loadout.webp');
  const hands=Array.from({length:4},(_,i)=>clip(loadout,i,2,2));
  const sparks=Array.from({length:12},(_,i)=>art.vfx.map((im,j)=>texture(clip(im,i,4,4),j===0)));
  const sparkCanvas=Array.from({length:8},(_,i)=>clip(art.vfx[0],i,4,4));
  const blast=new T.Mesh(plane,new T.MeshStandardMaterial({transparent:true,depthWrite:false,
    side:T.DoubleSide,emissive:'#70d9ff',emissiveIntensity:.88}));
  const blastRing=new T.Mesh(new T.RingGeometry(.88,1,56),new T.MeshBasicMaterial({
    color:'#87f6ff',transparent:true,blending:T.AdditiveBlending,side:T.DoubleSide,depthWrite:false}));
  blastRing.rotation.x=-Math.PI/2;
  fx.add(blast,blastRing);
  const tracerMat=new T.LineBasicMaterial({color:'#ffd28f',transparent:true,opacity:0});
  const traceGeo=new T.BufferGeometry();
  const tracePoints=new T.BufferAttribute(new Float32Array(6),3);
  traceGeo.setAttribute('position',tracePoints);
  const tracer=new T.Line(traceGeo,tracerMat);tracer.frustumCulled=false;fx.add(tracer);
  const particleGeo=new T.BufferGeometry();
  const particlePositions=new T.BufferAttribute(new Float32Array(96*3),3);
  particleGeo.setAttribute('position',particlePositions);
  const particleMat=new T.PointsMaterial({color:'#ffc177',size:.10,transparent:true,
    depthWrite:false,blending:T.AdditiveBlending});
  const particleMesh=new T.Points(particleGeo,particleMat);
  particleMesh.frustumCulled=false;
  fx.add(particleMesh);
  const particles=[];
  const scorchGeo=new T.CircleGeometry(.115,8);
  const scorchMat=new T.MeshBasicMaterial({color:'#211b18',transparent:true,opacity:.65,
    depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2});
  const scorches=Array.from({length:20},()=>{
    const mesh=new T.Mesh(scorchGeo,scorchMat);
    mesh.visible=false;fx.add(mesh);return mesh;
  });
  const boltPool=[], grenadePool=[];
  const shadowCanvas=document.createElement('canvas');
  shadowCanvas.width=shadowCanvas.height=64;
  const shadowContext=shadowCanvas.getContext('2d');
  const penumbra=shadowContext.createRadialGradient(32,32,2,32,32,32);
  penumbra.addColorStop(0,'#110e0bbf');penumbra.addColorStop(.48,'#110e0b70');
  penumbra.addColorStop(1,'#110e0b00');
  shadowContext.fillStyle=penumbra;shadowContext.fillRect(0,0,64,64);
  const shadowMat=new T.MeshBasicMaterial({map:texture(shadowCanvas),transparent:true,depthWrite:false});
  let enemies=[], blastTime=1, flashTime=1, flashWeapon=0, motion=0, bob=0, shake=0,
    previousYaw=0, previousPitch=0, yawLag=0, pitchLag=0,
    widthPx=0, heightPx=0, drawHands=0, swap=0, oldWeapon=0, renderedWeapon=0, scorch=0;
  let resolution=1, filteredFrame=1/60, load=0, lastScale=0, heat=0;
  const zoneColor=new T.Color(), white=new T.Color('#ffffff'), injury=new T.Color('#fa986b');
  const neutralGlow=new T.Color('#cdb38f'), synthGlow=new T.Color('#60e0bc'), targetGlow=new T.Color('#ff9b48');
  const muzzlePosition=new T.Vector3(), blastPosition=new T.Vector3(), boltVector=new T.Vector3();
  const axial=new T.Vector3(0,0,1);

  function reset(state) {
    for (const mesh of enemies) {actors.remove(mesh,mesh.userData.shadow);mesh.material.dispose();}
    enemies=state.enemies.map(e=>{
      const mat=dustLayer(new T.MeshStandardMaterial({alphaTest:.39,roughness:.92,side:T.DoubleSide,
        normalScale:new T.Vector2(.57,.57),emissive:'#57c5bc',emissiveIntensity:0}));
      const obj=new T.Mesh(plane,mat);
      obj.userData.frame=-1;
      obj.userData.heading=e.yaw;
      const shadow=new T.Mesh(plane,shadowMat);
      shadow.rotation.x=-Math.PI/2;
      obj.userData.shadow=shadow;
      actors.add(obj,shadow);
      return obj;
    });
    motion=bob=shake=heat=0;flashTime=blastTime=1;drawHands=swap=0;
    previousYaw=state.player.yaw;previousPitch=state.player.pitch;
    yawLag=pitchLag=0;
    oldWeapon=renderedWeapon=state.player.weapon;
    particles.length=scorch=0;
    for (const mesh of scorches) mesh.visible=false;
  }
  function spray(x,y,z,count,speed) {
    for(let i=0;i<count&&particles.length<particlePositions.count;i++) {
      particles.push({x,y,z,dx:(rng()-.5)*speed,dy:rng()*speed*.8,
        dz:(rng()-.5)*speed,life:.1+rng()*.32});
    }
  }
  function event(e,p) {
    if (e.type==='blast') {
      blast.position.set(e.x,e.y+.52,e.z);
      blastRing.position.set(e.x,.065,e.z);
      blastPosition.set(e.x,e.y+.55,e.z);blastTime=0;
      shake=Math.max(shake,Math.max(0,1-Math.hypot(p.x-e.x,p.z-e.z)/28)*.76);
      spray(e.x,e.y,e.z,37,17);
    }
    if(e.type==='damage')shake=Math.max(shake,.47);
    if(e.type==='swap') {oldWeapon=renderedWeapon;swap=.28;}
    if(e.type==='kill') {
      e.enemy.fallen=0;
      spray(e.enemy.x,e.enemy.spec.height*.56,e.enemy.z,14,5);
    }
    if (e.type==='throw') drawHands=.38;
    if (e.type==='visor') drawHands=.21;
    if (e.type==='fire') {
      flashWeapon=e.weapon;flashTime=0;
      const aim=direction(p.yaw,p.pitch), rx=Math.cos(p.yaw), rz=Math.sin(p.yaw);
      muzzlePosition.set(p.x+aim.x*.57+rx*.19,EYE-.28,p.z+aim.z*.57+rz*.19);
      tracePoints.setXYZ(0,muzzlePosition.x,muzzlePosition.y,muzzlePosition.z);
      tracePoints.setXYZ(1,e.x,e.y,e.z);
      tracePoints.needsUpdate=true;
      shake=Math.max(shake,e.weapon===1?.31:.14);
      if(e.impact) {
        spray(e.x-aim.x*.12,e.y+.015,e.z-aim.z*.12,e.weapon===1?15:9,6);
        if(e.impact!=='actor') {
          const mark=scorches[scorch++%scorches.length];
          mark.visible=true;mark.position.set(e.x-aim.x*.011,e.y+.008,e.z-aim.z*.011);
          mark.rotation.set(e.impact==='ground'||e.impact==='wall-y'?-Math.PI/2:0,e.impact==='wall-x'?Math.PI/2:0,0);
          mark.rotateZ(rng()*Math.PI*2);
        }
      }
    }
  }
  function pooled(list, items, geometry, mat, update) {
    while (list.length<items.length) {
      const mesh=new T.Mesh(geometry,mat);
      list.push(mesh);fx.add(mesh);
    }
    list.forEach((mesh,i)=>{
      mesh.visible=i<items.length;
      if (mesh.visible) update(mesh,items[i]);
    });
  }
  function draw(state,dt) {
    const frame=Math.min(.2,dt);
    if(frame>0)filteredFrame+=(frame-filteredFrame)*.06;
    load=Math.max(0,load+dt*(filteredFrame>.030?1:filteredFrame<.019?-1.3:-.45));
    const relax=filteredFrame<.019;
    if(load>.46&&resolution>.5) {
      resolution=Math.max(.5,resolution-.13);load=0;lastScale=state.time;
    } else if(relax&&resolution<1&&state.time>lastScale+8) {
      resolution=Math.min(1,resolution+.1);lastScale=state.time;
    }
    if(widthPx!==parent.clientWidth||heightPx!==parent.clientHeight||webgl.getPixelRatio()!==resolution) {
      widthPx=parent.clientWidth;heightPx=parent.clientHeight;
      camera.aspect=widthPx/Math.max(1,heightPx);
      camera.fov=widthPx<heightPx?74:65;camera.updateProjectionMatrix();
      if(viewCanvas.width!==widthPx||viewCanvas.height!==heightPx) {
        viewCanvas.width=widthPx;viewCanvas.height=heightPx;
      }
      webgl.setPixelRatio(resolution);
      webgl.setSize(widthPx,heightPx,false);
      colorTarget.setSize(webgl.domElement.width,webgl.domElement.height);
      grade.uniforms.texel.value.set(1/colorTarget.width,1/colorTarget.height);
    }
    const p=state.player;
    bob=T.MathUtils.damp(bob,p.moving?1:0,12,dt);
    motion=p.travel*1.72;
    const yawDelta=Math.atan2(Math.sin(p.yaw-previousYaw),Math.cos(p.yaw-previousYaw));
    yawLag=T.MathUtils.damp(T.MathUtils.clamp(yawLag+yawDelta,-.14,.14),0,11,dt);
    pitchLag=T.MathUtils.damp(T.MathUtils.clamp(pitchLag+p.pitch-previousPitch,-.12,.12),0,11,dt);
    previousYaw=p.yaw;previousPitch=p.pitch;
    shake*=Math.exp(-dt*12);
    const sway=Math.cos(motion*.5)*.022*bob;
    camera.position.set(p.x+sway*Math.cos(p.yaw),EYE+Math.sin(motion)*.035*bob,p.z+sway*Math.sin(p.yaw));
    camera.rotation.set(p.pitch+Math.sin(state.time*81)*shake*.038,-p.yaw+Math.cos(state.time*71)*shake*.025,
      sway*.17+Math.sin(state.time*92)*shake*.03);
    heat=T.MathUtils.damp(heat,p.thermal?1:0,12,dt);
    sky.position.copy(camera.position);
    sky.material.uniforms.heat.value=heat;
    sky.material.uniforms.time.value=state.time;
    zoneColor.copy(daylight).lerp(thermalSky,heat*.72);
    scene.fog.color.copy(zoneColor);
    sun.intensity=2.55-heat*1.7;
    drifting.position.x=Math.sin(state.time*.12)*9;
    enemies.forEach((mesh,i)=>{
      const e=state.enemies[i];
      if(e.hp<=0) e.fallen=(e.fallen??0)+dt;
      const fall=Math.min(1,(e.fallen??0)/.72);
      mesh.visible=mesh.userData.shadow.visible=fall<1;
      if (!mesh.visible) return;
      const data=mesh.userData;
      const course=Math.atan2(Math.sin(e.yaw-data.heading),Math.cos(e.yaw-data.heading));
      data.heading+=course*(1-Math.exp(-dt*10));
      const bearing=Math.atan2(camera.position.x-e.x,e.z-camera.position.z);
      const side=Math.sin(data.heading-bearing);
      const pose=fall>0?13+Math.min(2,Math.floor(fall*4)):
        e.hurt>0?13:e.firing>0?(e.firing>.182?12:11):
          Math.abs(course)>.48?(course>0?9:10):
            e.moving?1+Math.floor(e.stride*8)%8:Math.abs(side)>.63?(side>0?9:10):0;
      const frame=e.spec.frame*16+pose;
      if (mesh.userData.frame!==frame) {
        [mesh.material.map,mesh.material.normalMap]=opponent[frame];
        if(data.frame<0)mesh.material.needsUpdate=true;
        data.frame=frame;
      }
      mesh.material.color.copy(white).lerp(injury,Math.max(fall*.55,e.hurt*5));
      mesh.material.emissive.copy(heat>.15?(e.kind==='bounty'?targetGlow:synthGlow):neutralGlow);
      mesh.material.emissiveIntensity=Math.max(e.hurt*3,(1-fall)*heat*.68);
      mesh.position.set(e.x,e.spec.height*(.56-.25*fall*fall),e.z);
      mesh.scale.set(e.spec.height*1.13,e.spec.height*1.13,1);
      mesh.rotation.set(0,Math.atan2(camera.position.x-e.x,camera.position.z-e.z),0,'YXZ');
      mesh.rotateZ(fall*fall*.65);
      mesh.userData.shadow.position.set(e.x,.019,e.z);
      mesh.userData.shadow.scale.set(e.spec.height*.82,e.spec.height*.51,1);
    });
    pooled(boltPool,state.bolts,boltGeo,boltMat,(mesh,b)=>{
      const t=b.t/b.duration;
      mesh.position.set(T.MathUtils.lerp(b.x,b.tx,t),T.MathUtils.lerp(b.y,b.ty,t),T.MathUtils.lerp(b.z,b.tz,t));
      boltVector.set(b.tx-b.x,b.ty-b.y,b.tz-b.z).normalize();
      mesh.quaternion.setFromUnitVectors(axial,boltVector);
      mesh.scale.set(1,1,2.2);
    });
    pooled(grenadePool,state.grenades,glowGeo,glow,(mesh,g)=>mesh.position.set(g.x,g.y,g.z));
    for(let i=particles.length-1;i>=0;i--) {
      const mote=particles[i];
      mote.life-=dt;
      if(mote.life<=0){particles.splice(i,1);continue;}
      mote.dy-=dt*12;
      mote.x+=mote.dx*dt;mote.y+=mote.dy*dt;mote.z+=mote.dz*dt;
    }
    particles.forEach((mote,i)=>particlePositions.setXYZ(i,mote.x,mote.y,mote.z));
    particlePositions.needsUpdate=true;
    particleGeo.setDrawRange(0,particles.length);
    blastTime+=dt;flashTime+=dt;drawHands=Math.max(0,drawHands-dt);
    if(blastTime<.48) {
      pulseLight.position.copy(blastPosition);pulseLight.color.set('#72ecff');
      pulseLight.intensity=(1-blastTime/.48)*190;
    } else if(flashTime<.105) {
      pulseLight.position.copy(muzzlePosition);pulseLight.color.set('#ff9d57');
      pulseLight.intensity=(1-flashTime/.105)*52;
    } else {
      pulseLight.position.copy(camera.position);pulseLight.color.set('#75f0e6');
      pulseLight.intensity=heat*26;
    }
    blast.visible=blastRing.visible=blastTime<.54;
    if(blast.visible) {
      const frame=Math.min(3,Math.floor(blastTime*7.8));
      if(blast.userData.frame!==frame) {
        [blast.material.map,blast.material.normalMap]=sparks[8+frame];
        blast.material.needsUpdate=true;blast.userData.frame=frame;
      }
      blast.material.opacity=1-blastTime*.95;
      blast.scale.setScalar(2.5+10*blastTime);
      blast.lookAt(camera.position);
      blastRing.scale.setScalar(.4+17*blastTime);
      blastRing.material.opacity=1-blastTime*1.85;
    }
    tracerMat.opacity=Math.max(0,.46-flashTime*5);
    grade.uniforms.heat.value=heat;
    grade.uniforms.time.value=state.time;
    webgl.setRenderTarget(colorTarget);
    webgl.render(scene,camera);
    webgl.setRenderTarget(null);
    webgl.render(post,postCamera);
    overlay.clearRect(0,0,widthPx,heightPx);
    swap=Math.max(0,swap-dt);
    renderedWeapon=swap>.14?oldWeapon:p.weapon;
    const handsSlot=drawHands>0?(drawHands>.22?2:drawHands>.04&&drawHands<=.21&&p.thermal?3:renderedWeapon):renderedWeapon;
    const viewWidth=Math.min(widthPx*.96,heightPx*1.04),viewHeight=viewWidth*.75;
    const reloadProgress=p.reload>0?1-p.reload/WEAPONS[p.weapon].reload:0;
    const smooth=T.MathUtils.smoothstep;
    const reload=smooth(reloadProgress,0,.22)*(1-smooth(reloadProgress,.68,1));
    const kick=Math.exp(-flashTime*(flashWeapon?13:20))*(1-Math.exp(-flashTime*155));
    const settle=Math.sin(flashTime*34)*Math.exp(-flashTime*13);
    const abilityDip=drawHands>0?Math.sin(drawHands/(drawHands>.21?.38:.21)*Math.PI)*.11:0;
    const x=widthPx*.5-viewWidth*.31+Math.cos(motion*.5)*bob*8-viewWidth*(yawLag*.8+reload*.07);
    const y=heightPx-viewHeight*.83+Math.sin(motion)*bob*4+viewHeight*
      (kick*(flashWeapon?.13:.085)+settle*.013+pitchLag*.78+reload*.36+Math.sin(swap/.28*Math.PI)*.65+abilityDip);
    overlay.save();
    overlay.translate(x+viewWidth*.8,y+viewHeight*.88);
    overlay.rotate(-kick*(flashWeapon?.25:.16)+settle*.02+reload*.30+sway*.6-yawLag*.48);
    overlay.drawImage(hands[handsSlot],-viewWidth*.8,-viewHeight*.88,viewWidth,viewHeight);
    if (flashTime<.16) {
      const sprite=sparkCanvas[flashWeapon*4+Math.min(3,Math.floor(flashTime*25))];
      const f=viewWidth*(flashWeapon?.32:.26);
      overlay.globalAlpha=1-flashTime*3.5;
      overlay.globalCompositeOperation='lighter';
      overlay.drawImage(sprite,viewWidth*(flashWeapon?-.50:-.42)-f*.5,-viewHeight*.48-f*.48,f,f);
    }
    overlay.restore();
  }
  return {reset,draw,event};
}
