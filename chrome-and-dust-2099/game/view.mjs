import * as T from './vendor/three.module.min.js';
import {EYE, seeded} from './arena.mjs';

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

export async function createView(parent, plan) {
  const webgl = new T.WebGLRenderer({powerPreference:'high-performance', antialias:false});
  webgl.setPixelRatio(1);
  webgl.toneMapping=T.ACESFilmicToneMapping;
  webgl.toneMappingExposure=1.24;
  parent.append(webgl.domElement);
  const camera = new T.PerspectiveCamera(62,1,.075,270);
  camera.rotation.order='YXZ';
  const scene=new T.Scene();
  const daylight = new T.Color('#bd714c'), thermalSky = new T.Color('#3b6060');
  scene.background=daylight.clone();
  scene.fog=new T.FogExp2(daylight,.018);
  const hemi=new T.HemisphereLight('#ffe0b5','#643b37',2.65);
  const sun = new T.DirectionalLight('#ffb075',2.15);
  sun.position.set(23,26,-38);
  scene.add(hemi,sun);
  const plasmaLight = new T.PointLight('#55eaff',0,20,1.6);
  const muzzleLight = new T.PointLight('#ffa54d',0,13,1.8);
  const visorLight = new T.PointLight('#68e8e3',0,24,1.7);
  scene.add(plasmaLight,muzzleLight,visorLight);

  const viewCanvas=document.createElement('canvas');
  viewCanvas.setAttribute('aria-hidden','true');
  viewCanvas.style.cssText='position:absolute;inset:0;pointer-events:none';
  parent.append(viewCanvas);
  const overlay=viewCanvas.getContext('2d');
  const names=['wall','copper','steel','dust','district_0','district_1','opponents','vfx'];
  const pairs=await Promise.all(names.map(async name => [name, await Promise.all([
    image('processed/'+name+'.webp'),image('normals/'+name+'_normal.webp')
  ])]));
  const art=Object.fromEntries(pairs);
  const material=(name,color='#ffffff',scale=.52)=>{
    const [map,normalMap]=art[name].map((item,i)=>texture(item,i===0));
    return new T.MeshStandardMaterial({map,normalMap,normalScale:new T.Vector2(scale,scale),
      color,roughness:.94});
  };
  const unit = new T.BoxGeometry(1,1,1);
  const glowGeo=new T.IcosahedronGeometry(.17,1);
  const boltGeo=new T.SphereGeometry(.085,6,5);
  const glow=new T.MeshBasicMaterial({color:'#73fff9'});
  const boltMat=new T.MeshBasicMaterial({color:'#ffb77b'});
  const world = new T.Group(), actors = new T.Group(), fx = new T.Group();
  scene.add(world,actors,fx);
  const rng=seeded(plan.seed+13);
  const ground=material('dust','#aa7256',.55);
  const size=plan.cellSize, cols=plan.walls[0].length, rows=plan.walls.length;
  const width=cols*size, depth=rows*size;
  const dustTex=ground.map;
  for (const t of [dustTex,ground.normalMap]) {
    t.wrapS=t.wrapT=T.RepeatWrapping;
    t.repeat.set(cols*1.4,rows*1.4);
  }
  const floor=new T.Mesh(new T.PlaneGeometry(width+80,depth+80),ground);
  floor.rotation.x=-Math.PI/2; floor.position.set(width/2,-.024,depth/2);world.add(floor);
  for (let i=0;i<2;i++) {
    const previous=i===0?0:9, covered=i===0?13:14, first=i*11;
    const count = i===0?11:cols-11;
    const paint=material('district_'+i,'#c3967c',.35);
    paint.transparent=true;paint.opacity=.43;paint.depthWrite=false;
    for (const t of [paint.map,paint.normalMap]) {
      t.repeat.x=count/covered;
      t.offset.x=(first-previous)/covered;
    }
    const tile=new T.Mesh(new T.PlaneGeometry(count*size,depth),paint);
    tile.rotation.x=-Math.PI/2;tile.position.set((first+count/2)*size,-.014,depth/2);
    tile.renderOrder=1;world.add(tile);
  }
  const ruinMats=[material('wall','#715854'),material('copper','#89644f'),material('steel','#877274')];
  const dark=new T.MeshStandardMaterial({color:'#3d2b29',roughness:1});
  const beaconMats=['#6aded3','#ffab58','#b46f48'].map(color=>new T.MeshBasicMaterial({color}));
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
  [...ruinMats,dark,...beaconMats].forEach((mat,i)=>{
    const mesh=new T.InstancedMesh(unit,mat,sets[i].length);
    sets[i].forEach(([x,y,z,w,h,d],j)=> {
      matrix.compose(position.set(x,y,z),identity,scale.set(w,h,d));
      mesh.setMatrixAt(j,matrix);
    });
    mesh.computeBoundingSphere();
    world.add(mesh);
  });
  const solar=new T.Mesh(new T.CircleGeometry(12,48),new T.MeshBasicMaterial({
    color:'#ffe1a2',fog:false,transparent:true,opacity:.79,depthWrite:false,toneMapped:false}));
  solar.position.set(55,34,-87);scene.add(solar);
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
  const opponent=Array.from({length:16},(_,i)=>art.opponents.map((im,j)=>texture(clip(im,i,4,4),j===0)));
  const loadout=await image('processed/loadout.webp');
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
  const boltPool=[], grenadePool=[];
  let enemies=[], blastTime=1, flashTime=1, flashWeapon=0, motion=0, widthPx=0, heightPx=0, drawHands=0;
  const zoneColor = new T.Color(), white = new T.Color('#ffffff');

  function reset(state) {
    for (const mesh of enemies) {actors.remove(mesh);mesh.material.dispose();}
    enemies=state.enemies.map(e=>{
      const mat=new T.MeshStandardMaterial({alphaTest:.39,roughness:.92,side:T.DoubleSide,
        normalScale:new T.Vector2(.57,.57),emissive:'#57c5bc',emissiveIntensity:0});
      const obj=new T.Mesh(plane,mat);
      obj.userData.frame=-1;
      actors.add(obj);
      return obj;
    });
    motion=0;flashTime=blastTime=1;drawHands=0;
  }
  function event(e,p) {
    if (e.type==='blast') {
      blast.position.set(e.x,e.y+.52,e.z);
      blastRing.position.set(e.x,.065,e.z);
      plasmaLight.position.set(e.x,e.y+.55,e.z);blastTime=0;
    }
    if (e.type==='throw') drawHands=.38;
    if (e.type==='visor') drawHands=.21;
    if (e.type==='fire') {
      flashWeapon=e.weapon;flashTime=0;
      muzzleLight.position.set(p.x,EYE-.2,p.z);
      tracePoints.setXYZ(0,p.x,EYE-.21,p.z);tracePoints.setXYZ(1,e.x,e.y,e.z);
      tracePoints.needsUpdate=true;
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
    if(widthPx!==parent.clientWidth||heightPx!==parent.clientHeight) {
      widthPx=parent.clientWidth;heightPx=parent.clientHeight;
      camera.aspect=widthPx/Math.max(1,heightPx);
      camera.fov=widthPx<heightPx?75:62;camera.updateProjectionMatrix();
      viewCanvas.width=widthPx;viewCanvas.height=heightPx;
      webgl.setSize(widthPx,heightPx,false);
    }
    const p=state.player;
    motion+=p.moving?dt*12:0;
    camera.position.set(p.x,EYE+(p.moving?Math.sin(motion)*.035:0),p.z);
    camera.rotation.set(p.pitch,-p.yaw,0);
    zoneColor.copy(daylight).lerp(thermalSky,p.thermal?.77:0);
    scene.background.copy(zoneColor);scene.fog.color.copy(zoneColor);
    visorLight.position.copy(camera.position);visorLight.intensity=p.thermal?24:0;
    sun.intensity=p.thermal?1.03:2.15;
    drifting.position.x=Math.sin(state.time*.12)*9;
    solar.lookAt(camera.position);
    enemies.forEach((mesh,i)=>{
      const e=state.enemies[i];
      mesh.visible=e.hp>0;
      if (!mesh.visible) return;
      const frame=e.spec.frame*4+(e.firing>0?3:e.moving?(Math.floor(e.anim*5)%2)+1:0);
      if (mesh.userData.frame!==frame) {
        [mesh.material.map,mesh.material.normalMap]=opponent[frame];
        mesh.material.needsUpdate=true;mesh.userData.frame=frame;
      }
      mesh.material.color.copy(e.hurt>0?zoneColor:white);
      mesh.material.emissive.copy(p.thermal?new T.Color(e.kind==='bounty'?'#ff851f':'#40d8b3'):white);
      mesh.material.emissiveIntensity=e.hurt>0?.58:p.thermal?.57:0;
      mesh.position.set(e.x,e.spec.height*.56+(e.moving?Math.sin(e.anim*12)*.074:0),e.z);
      mesh.scale.set(e.spec.height*1.13,e.spec.height*1.13,1);
      mesh.rotation.y=Math.atan2(camera.position.x-e.x,camera.position.z-e.z);
    });
    pooled(boltPool,state.bolts,boltGeo,boltMat,(mesh,b)=>{
      const t=b.t/b.duration;
      mesh.position.set(T.MathUtils.lerp(b.x,b.tx,t),T.MathUtils.lerp(b.y,b.ty,t),T.MathUtils.lerp(b.z,b.tz,t));
    });
    pooled(grenadePool,state.grenades,glowGeo,glow,(mesh,g)=>mesh.position.set(g.x,g.y,g.z));
    blastTime+=dt;flashTime+=dt;drawHands=Math.max(0,drawHands-dt);
    plasmaLight.intensity=Math.max(0,1-blastTime*2)*155;
    muzzleLight.intensity=Math.max(0,1-flashTime*9)*66;
    blast.visible=blastRing.visible=blastTime<.54;
    if(blast.visible) {
      const frame=Math.min(3,Math.floor(blastTime*7.8));
      [blast.material.map,blast.material.normalMap]=sparks[8+frame];
      blast.material.needsUpdate=true;
      blast.material.opacity=1-blastTime*.95;
      blast.scale.setScalar(2.5+10*blastTime);
      blast.lookAt(camera.position);
      blastRing.scale.setScalar(.4+17*blastTime);
      blastRing.material.opacity=1-blastTime*1.85;
    }
    tracerMat.opacity=Math.max(0,.46-flashTime*5);
    webgl.render(scene,camera);
    overlay.clearRect(0,0,widthPx,heightPx);
    const handsSlot=drawHands>0?(drawHands>.22?2:drawHands>.04&&drawHands<=.21&&p.thermal?3:p.weapon):p.weapon;
    const viewWidth=Math.min(widthPx*.83,heightPx*.91), viewHeight=viewWidth*.75;
    const x=widthPx*.5-viewWidth*.2+(p.moving?Math.cos(motion*.54)*7:0);
    const recoil=Math.max(0,1-flashTime*9)*(p.weapon===1?34:20);
    const y=heightPx-viewHeight*.74+recoil+(p.reload>0?Math.sin(p.reload/1.35*Math.PI)*viewHeight*.55:0);
    overlay.drawImage(hands[handsSlot],x,y,viewWidth,viewHeight);
    if (flashTime<.16) {
      const sprite=sparkCanvas[flashWeapon*4+Math.min(3,Math.floor(flashTime*25))];
      const f=viewWidth*.32;
      overlay.drawImage(sprite,widthPx*.5-f*.38,heightPx*.50-f*.21,f,f);
    }
  }
  return {reset,draw,event};
}
