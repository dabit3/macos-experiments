(() => {
  "use strict";
  const R=SunsetRace, THREE=globalThis.THREE, textures=RACE_ART;
  const V=(x,y,z)=>new THREE.Vector3(x,y,z);
  const C=(color)=>new THREE.Color(color);
  const PI=Math.PI;
  const neon=[0x49c7ff,0xff9d39,0xdd65ff];
  function create(canvas) {
    const gl=canvas.getContext("webgl2",{alpha:false,antialias:false,powerPreference:"high-performance"});
    if (!gl) throw Error("WebGL2 unavailable");
    const debug=gl.getExtension("WEBGL_debug_renderer_info");
    const software=debug && /SwiftShader|llvmpipe|software/i.test(gl.getParameter(debug.UNMASKED_RENDERER_WEBGL));
    const renderer=new THREE.WebGLRenderer({canvas,context:gl});
    renderer.outputColorSpace=THREE.SRGBColorSpace;
    renderer.toneMapping=THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure=1.18;
    const scene=new THREE.Scene();
    scene.fog=new THREE.FogExp2(0xffbfad,.0047);
    const camera=new THREE.PerspectiveCamera(62,1,.15,1060);
    const preview=new THREE.Scene();
    preview.background=C(0x111425);
    preview.fog=new THREE.FogExp2(0x121526,.045);
    const showcase=new THREE.PerspectiveCamera(39,1,.1,100);
    const podium=new THREE.Scene();
    podium.background=C(0x151428);
    podium.fog=new THREE.FogExp2(0x251932,.06);
    const podiumCamera=new THREE.PerspectiveCamera(45,1,.1,85);
    const look=V(0,0,0), wanted=V(0,0,0);
    let width=0,height=0,seed=90473,camLane=0;
    const hdr=!software&&gl.getExtension("EXT_color_buffer_float");
    const target=hdr?new THREE.WebGLRenderTarget(1,1,{type:THREE.HalfFloatType,depthBuffer:true}):null;
    if(target){
      const samples=gl.getInternalformatParameter(gl.RENDERBUFFER,gl.RGBA16F,gl.SAMPLES);
      target.samples=samples.includes(2)?2:0;
    }
    const overlay=new THREE.Scene(), ortho=new THREE.OrthographicCamera(-1,1,1,-1,0,1);
    const post=new THREE.ShaderMaterial({
      uniforms:{source:{value:target?.texture},pixel:{value:new THREE.Vector2(1,1)},sun:{value:new THREE.Vector2()},
        energy:{value:0},time:{value:0},day:{value:0}},
      vertexShader:`varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}`,
      fragmentShader:`
        uniform sampler2D source;
        uniform vec2 pixel,sun;
        uniform float energy,time,day;
        varying vec2 v;
        vec3 bloom(vec2 at) {
          vec3 rgb=texture2D(source,at).rgb;
          return max(rgb-vec3(.72),0.);
        }
        void main(){
          vec2 uv=v;
          float asphalt=smoothstep(.32,.52,v.y)*(1.-smoothstep(.55,.7,v.y))*day;
          uv.x+=sin(v.y*219.+time*5.)*sin(v.x*34.-time*4.)*.00105*asphalt;
          vec2 motion=(v-vec2(.5,.53))*dot(v-.5,v-.5)*energy*.09;
          vec3 base=texture2D(source,uv).rgb*.74;
          base+=(texture2D(source,uv-motion).rgb+texture2D(source,uv+motion).rgb)*.13;
          vec2 a=pixel*4.5,b=pixel*12.;
          vec3 halos=bloom(uv)*.19;
          halos+=(bloom(uv+a)+bloom(uv-a)+bloom(uv+vec2(a.x,-a.y))+bloom(uv+vec2(-a.x,a.y)))*.049;
          halos+=(bloom(uv+b)+bloom(uv-b)+bloom(uv+vec2(b.x,-b.y))+bloom(uv+vec2(-b.x,b.y)))*.029;
          vec2 d=v-sun;d.x*=pixel.y/pixel.x;
          float dist=length(d);
          float visibility=day*(1.-smoothstep(.5,.85,length(sun-.5)));
          float light=.20*exp(-dist*3.6)+.075*exp(-abs(d.y)*25.-abs(d.x)*3.);
          float ray=pow(max(0.,cos(atan(d.y,d.x)*7.+.6)),8.)*.027*exp(-dist*2.8);
          vec3 rgb=base+(halos+vec3(1.,.52,.27)*(light+ray)*visibility);
          float vignette=dot(v-.5,v-.5);
          rgb=mix(rgb*vec3(.94,1.01,1.10),rgb*vec3(1.08,1.015,.96),smoothstep(.13,1.22,dot(base,vec3(.2126,.7152,.0722))));
          gl_FragColor=vec4(rgb*(1.-vignette*.35),1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      depthWrite:false,depthTest:false
    });
    if(target){const quad=new THREE.Mesh(new THREE.PlaneGeometry(2,2),post);quad.frustumCulled=false;overlay.add(quad);}
    function render(world, view, t, energy=0, day=0) {
      if(!target){renderer.render(world,view);return;}
      post.uniforms.energy.value=energy;post.uniforms.time.value=t;post.uniforms.day.value=day;
      view.updateMatrixWorld();
      const sun=V(-340,162,375).project(view);
      post.uniforms.sun.value.set(sun.z>1?-2:.5+.5*sun.x,.5+.5*sun.y);
      renderer.setRenderTarget(target);renderer.render(world,view);renderer.setRenderTarget(null);
      renderer.render(overlay,ortho);
    }
    function rand(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;}
    function lighting(target,intensity) {
      target.add(new THREE.HemisphereLight(0xffeee0,0x657bad,2.45));
      const sun=new THREE.DirectionalLight(0xffcfaa,intensity);
      sun.position.set(-55,29,85); target.add(sun);
      const rim=new THREE.DirectionalLight(0x90daff,.9);
      rim.position.set(20,18,-38); target.add(rim);
    }
    lighting(scene,2.55); lighting(preview,3.2); lighting(podium,3.5);
    const loader=new THREE.TextureLoader();
    const maps=new Map(), loads=[];
    function tex(key,normal=false,repeat=false){
      if(!textures[key]) return null;
      if(maps.has(key)) return maps.get(key);
      let ok;
      loads.push(new Promise(resolve=>{ok=resolve;}));
      const t=loader.load(textures[key],ok,undefined,ok);
      t.colorSpace=normal?THREE.NoColorSpace:THREE.SRGBColorSpace;
      t.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());
      if(repeat)t.wrapS=t.wrapT=THREE.RepeatWrapping;
      maps.set(key,t); return t;
    }
    const standard=(color,opts={})=>software
      ? new THREE.MeshLambertMaterial({color,map:opts.map??null,alphaTest:opts.alphaTest??0,
        side:opts.side??THREE.FrontSide,emissive:opts.emissive??0,emissiveIntensity:opts.emissiveIntensity??1})
      : new THREE.MeshStandardMaterial({color,...opts});
    const basic=(color,opts={})=>new THREE.MeshBasicMaterial({color,...opts});
    const boxGeo=new THREE.BoxGeometry(1,1,1), flatGeo=new THREE.PlaneGeometry(1,1);
    const cylGeo=new THREE.CylinderGeometry(1,1,1,14), ballGeo=new THREE.SphereGeometry(1,16,12);
    const quad=new THREE.Object3D(), batches=new Map();
    function staticThing(geo,mat,x,y,z,w,h,d,yaw=0,pitch=0,roll=0){
      const key=geo.id+":"+mat.id;
      if(!batches.has(key))batches.set(key,{geo,mat,transforms:[]});
      quad.position.set(x,y,z);quad.rotation.set(pitch,yaw,roll,"YXZ");quad.scale.set(w,h,d);quad.updateMatrix();
      batches.get(key).transforms.push(quad.matrix.clone());
    }
    const box=(mat,x,y,z,w,h,d,yaw=0)=>staticThing(boxGeo,mat,x,y,z,w,h,d,yaw);
    function mesh(parent,geo,mat,x=0,y=0,z=0,w=1,h=1,d=1){
      const m=new THREE.Mesh(geo,mat);m.position.set(x,y,z);m.scale.set(w,h,d);parent.add(m);return m;
    }
    function ground(mat,x,y,z,w,d){
      const g=new THREE.PlaneGeometry(w,d);
      const uv=g.attributes.uv;for(let i=0;i<uv.count;i++)uv.setXY(i,uv.getX(i)*w/18,uv.getY(i)*d/18);
      const m=mesh(scene,g,mat,x,y,z);m.rotation.x=-PI/2;return m;
    }
    const sky=new THREE.Mesh(new THREE.PlaneGeometry(2,2),new THREE.ShaderMaterial({
      uniforms:{art:{value:tex("sky")},heading:{value:0}},
      vertexShader:"varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy,0.99999,1.0);}",
      fragmentShader:"uniform sampler2D art;uniform float heading;varying vec2 v; void main(){vec2 p=vec2(.5+.47*sin(heading*.5+(v.x-.5)*1.9),.11+v.y*.89);gl_FragColor=vec4(texture2D(art,p).rgb,1.); #include <colorspace_fragment>\n}".replace("; #",";\n#"),
      depthWrite:false,depthTest:false
    }));
    sky.frustumCulled=false;sky.renderOrder=-999;scene.add(sky);
    const material=(i,color,scale)=>standard(color,{map:tex("materials-"+i,false,true),
      normalMap:tex("materials-n"+i,true,true),normalScale:new THREE.Vector2(scale,scale),roughness:i===3?.42:.94});
    const asphalt=material(0,0xa4a0aa,.21), pavement=material(1,0xffdbca,.24), sand=material(2,0xffdfa6,.19);
    const water=software?basic(0x62d5db,{map:tex("materials-3",false,true)}):material(3,0x59c7d4,.24);
    ground(water,-45,-1.55,110,1200,950);
    ground(sand,-91,-.43,104,215,292);
    ground(pavement,-102,-.31,109,145,258);
    function strip(mat,a,b,offset=0,l0=0,l1=R.LENGTH,step=2.15,u=5,v=7) {
      const pos=[],uv=[],idx=[];
      const count=Math.ceil((l1-l0)/step);
      for(let i=0;i<=count;i++){
        const s=l0+(l1-l0)*i/count,p=R.sample(s,a),q=R.sample(s,b);
        pos.push(p.x,p.y+offset,p.z,q.x,q.y+offset,q.z);uv.push(a/u,s/v,b/u,s/v);
        if(i){const j=i*2;idx.push(j-2,j-1,j,j-1,j+1,j);}
      }
      const g=new THREE.BufferGeometry();
      g.setAttribute("position",new THREE.Float32BufferAttribute(pos,3));
      g.setAttribute("uv",new THREE.Float32BufferAttribute(uv,2));g.setIndex(idx);g.computeVertexNormals();
      return mesh(scene,g,mat);
    }
    strip(asphalt,-10,10);
    const paverEdge=standard(0xb16976), white=standard(0xffe8ce), ochre=standard(0xf8b55c), blueRail=standard(0x107c91);
    const barrier=standard(0x37415d), chrome=standard(0x9699ae,{metalness:.48,roughness:.31}), palmShadow=basic(0x371f48,{transparent:true,opacity:.21,depthWrite:false});
    strip(pavement,-14.4,-10.1,.04);strip(pavement,10.1,14.4,.04);
    strip(sand,-36,-14.4,-.23,3,R.LENGTH*.252,3,13,13);
    strip(material(2,0xd3ac80,.17),-41,-36,-.29,3,R.LENGTH*.252,3,13,13);
    strip(white,-9.68,-9.49,.025);strip(white,9.49,9.68,.025);
    strip(paverEdge,-12.28,-12.08,.055);strip(paverEdge,12.08,12.28,.055);
    const stripeA=standard(0xf48179), stripeB=standard(0xffecd6);
    for(let i=0,s=0;s<R.LENGTH;i++,s+=2.4){
      const lin=R.sample(s),section=s/R.LENGTH;
      if(i%4===0){
        for(const x of [-3.3,3.3]){
          const p=R.sample(s,x);
          box(white,p.x,p.y+.028,p.z,.125,.048,3.8,p.heading);
        }
        const p=R.sample(s);
        box(ochre,p.x,p.y+.022,p.z,.17,.04,5,p.heading);
      }
      for(const k of [-1,1]){
        const p=R.sample(s,k*10.07);
        box(i%2?stripeA:stripeB,p.x,p.y+.115,p.z,.4,.24,2.48,p.heading);
        if(i%2===0){
          const b=R.sample(s,k*13.8);
          box(barrier,b.x,b.y+.54,b.z,.17,1.01,.17,b.heading);
          box(section<.49?blueRail:chrome,b.x,b.y+.99,b.z,.16,.16,4.88,b.heading);
          box(barrier,b.x,b.y+.49,b.z,.105,.1,4.88,b.heading);
        }
      }
      if(i%8===0 && section>.29 && section<.48){
        box(barrier,lin.x,lin.y/2-1.45,lin.z,2.35,lin.y+3,2.35,lin.heading);
      }
    }
    const signs=new Map();
    function sign(label,main,back="#152438",size=768){
      if(signs.has(label))return signs.get(label);
      const c=document.createElement("canvas");c.width=size;c.height=Math.round(size/4);
      const ctx=c.getContext("2d"),w=c.width,h=c.height;
      ctx.fillStyle=back;ctx.fillRect(0,0,w,h);
      ctx.fillStyle=main;ctx.fillRect(0,0,w,h*.045);ctx.fillRect(0,h*.955,w,h*.045);
      ctx.textAlign="center";ctx.textBaseline="middle";
      ctx.font="italic 900 "+Math.round(h*.7)+"px Barlow Condensed, Impact, sans-serif";
      ctx.shadowColor=main;ctx.shadowBlur=h*.036;ctx.fillText(label,w/2,h*.48,w*.95);
      const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;
      const mat=basic(0xffffff,{map:t,side:THREE.DoubleSide});signs.set(label,mat);return mat;
    }
    const face=Array.from({length:6},(_,i)=>standard(0xffe8dc,{map:tex("facades-"+i),
      normalMap:tex("facades-n"+i,true),normalScale:new THREE.Vector2(.33,.33),roughness:.8}));
    const hotelNames=["PALOMA","THE MERIDIAN","NIGHT SWIM","SHELL CLUB","BLUE HOUR","CASA SOL"];
    for(let j=0;j<35;j++){
      const s=16+j*R.LENGTH/35, f=s/R.LENGTH;
      if(f>.31&&f<.51)continue;
      const side=f<.28?1:-1;
      const p=R.sample(s,side*(23+rand()*3));
      const height=10+rand()*13+(f>.55&&f<.8?8:0), w=15+rand()*6, d=12+rand()*7, yaw=p.heading+PI/2;
      const wall=face[j%face.length], offset=V(Math.sin(yaw),0,Math.cos(yaw));
      box(wall,p.x,p.y+height/2,p.z,w,height,d,yaw);
      box(paverEdge,p.x,p.y+height,p.z,w+1,.45,d+1,yaw);
      box(white,p.x,p.y+height*1.03,p.z,w*.41,1.15,d*.65,yaw);
      const front=side*-(d/2+.05);
      staticThing(flatGeo,sign(hotelNames[j%6],["#ffbbc9","#74fff0","#ffd187"][j%3]),p.x+offset.x*front,p.y+2.9,p.z+offset.z*front,w*.68,w*.17,1,yaw);
      if(j%3===0){
        for(const k of [-1,1])box(blueRail,p.x+k*3,p.y+height+1.35,p.z,.16,2.6,.16,yaw);
      }
    }
    const props=Array.from({length:4},(_,i)=>standard(0xfff2e2,{map:tex("props-"+i),alphaTest:.55,side:THREE.DoubleSide,roughness:1}));
    const palmStencils=[0,1].map(i=>basic(0x31183d,{map:tex("props-"+i),transparent:true,opacity:.21,depthWrite:false}));
    const shadowTex=(()=>{
      const c=document.createElement("canvas");c.width=c.height=64;const ctx=c.getContext("2d");
      const g=ctx.createRadialGradient(32,32,4,32,32,32);
      g.addColorStop(0,"rgba(19,18,43,.83)");g.addColorStop(.63,"rgba(29,19,41,.55)");g.addColorStop(1,"rgba(32,20,47,0)");
      ctx.fillStyle=g;ctx.fillRect(0,0,64,64);return new THREE.CanvasTexture(c);
    })();
    palmShadow.map=shadowTex;
    for(let i=0;i<125;i++){
      const s=(i+.3)*R.LENGTH/125,f=s/R.LENGTH, edge=i%4===0?1:-1;
      if(f>.32&&f<.48)continue;
      const p=R.sample(s,edge*(15+rand()*4)),h=7+rand()*7,zz=rand()*TAU();
      for(let a=0;a<2;a++)staticThing(flatGeo,props[i%2],p.x,p.y+h/2-.25,p.z,h*.78,h,1,zz+a*PI/2);
      staticThing(flatGeo,palmShadow,p.x+3,p.y+.09,p.z-3,h*.42,h*1.65,1,-.8,-PI/2);
      if(i%2===0 && f<.27){
        const shade=R.sample(s+2,edge*8);
        staticThing(flatGeo,palmStencils[i%2],shade.x,shade.y+.056,shade.z,h*.69,h*1.3,1,p.heading+edge*1.37,-PI/2);
      }
      if(i%3===0){
        const q=R.sample(s+2,edge*15);
        for(let a=0;a<2;a++)staticThing(flatGeo,props[2],q.x,q.y+.85,q.z,3.45,1.9,1,zz+a*PI/2);
      }
      if(f<.245 && !(i%2)){
        const q=R.sample(s+5,-(26+rand()*9));
        for(let a=0;a<2;a++)staticThing(flatGeo,props[3],q.x,1.05,q.z,3.95,3.1,1,zz+a*PI/2);
      }
    }
    function TAU(){return Math.PI*2;}
    const lamp=standard(0x31505f), lampGlow=basic(0xffcf80);
    for(let s=9;s<R.LENGTH;s+=21){
      const p=R.sample(s,12.55);
      box(lamp,p.x,p.y+3.1,p.z,.12,6.2,.12,p.heading);
      box(lamp,p.x-.63,p.y+6.18,p.z,1.44,.13,.16,p.heading);
      box(lampGlow,p.x-1.16,p.y+6.12,p.z,.53,.11,.2,p.heading);
    }
    const gateMat=standard(0x172b49,{roughness:.45,metalness:.28});
    function gate(s,title,color){
      const p=R.sample(s);
      for(const k of [-12.15,12.15]){
        const q=R.sample(s,k);box(gateMat,q.x,q.y+3.45,q.z,.68,6.9,1,q.heading);
        box(stripeA,q.x,q.y+.88,q.z,1.28,1.76,1.61,q.heading);
      }
      box(gateMat,p.x,p.y+6.45,p.z,25.4,1.8,.85,p.heading);
      staticThing(flatGeo,sign(title,color),p.x,p.y+6.45,p.z,24.9,1.68,1,p.heading);
      const q=R.sample(s-.46);
      staticThing(flatGeo,sign(title,color),q.x,q.y+6.45,q.z,24.9,1.68,1,q.heading+PI);
    }
    gate(1.5,"S U N S E T    O U T L A W S","#ffba91");
    gate(.47*R.LENGTH,"S O L A R    C A U S E W A Y","#99fafa");
    gate(.73*R.LENGTH,"N E O N    D I S T R I C T","#ffa9d9");
    for(let i=0;i<20;i++)for(let j=0;j<2;j++){
      const p=R.sample(1+j*.95,-9.5+i+j*.01);
      box((i+j)%2?gateMat:white,p.x,p.y+.019,p.z,1,.05,.95,p.heading);
    }
    const maxRamp=.49;
    R.PADS.forEach(p=>{
      const mat=standard(0x35f3e1,{emissive:0x00aab5,emissiveIntensity:1.3,metalness:.5});
      const g=new THREE.Group(),q=R.sample(p.s,p.lane);
      g.position.set(q.x,q.y+.055,q.z);g.rotation.y=q.heading;scene.add(g);
      mesh(g,boxGeo,gateMat,0,0,0,4.05,.11,4.1);
      for(let n=-1;n<=1;n++)for(const k of [-1,1]){
        const m=mesh(g,boxGeo,mat,k*.72,.08,n*1.15,1.62,.04,.34);m.rotation.y=k*.42;
      }
    });
    for(const p of R.RAMPS){
      const q=R.sample(p.s,p.lane);
      staticThing(boxGeo,stripeA,q.x,q.y+maxRamp/2,q.z,3.4,.22,3.5,q.heading,-.19);
      for(const k of [-1,1])box(ochre,q.x+k*1.5,q.y+.24,q.z,.16,.26,3.3,q.heading);
    }
    for(const {geo,mat,transforms} of batches.values()){
      const m=new THREE.InstancedMesh(geo,mat,transforms.length);
      transforms.forEach((t,i)=>m.setMatrixAt(i,t));m.computeBoundingSphere();scene.add(m);
    }
    const question=(()=>{
      const c=document.createElement("canvas");c.width=c.height=128;
      const g=c.getContext("2d"),fill=g.createLinearGradient(0,0,128,128);
      fill.addColorStop(0,"#17ffef");fill.addColorStop(.52,"#426bff");fill.addColorStop(1,"#f353ff");
      g.fillStyle=fill;g.fillRect(0,0,128,128);
      g.strokeStyle="#cfffff";g.lineWidth=6;g.strokeRect(8,8,112,112);
      g.strokeStyle="#75d4ff";g.lineWidth=2;g.strokeRect(16,16,96,96);
      g.font="italic 900 100px Barlow Condensed, sans-serif";g.textAlign="center";
      g.shadowBlur=17;g.shadowColor="#f8ffff";g.fillStyle="#fff";g.fillText("?",60,98);
      const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;return t;
    })();
    const cubeMat=basic(0xffffff,{map:question}), lineMat=new THREE.LineBasicMaterial({color:0xc7ffff,transparent:true,opacity:.87});
    const edges=new THREE.EdgesGeometry(boxGeo), coinMat=standard(0xffc73d,{metalness:.57,roughness:.36,emissive:0xa64d04,emissiveIntensity:.45});
    const coinFace=basic(0xffffff,{map:tex("items-5"),side:THREE.DoubleSide,alphaTest:.48});
    const boxes=R.BOXES.map(p=>{
      const q=R.sample(p.s,p.lane),g=new THREE.Group();
      g.position.set(q.x,q.y+1.25,q.z);scene.add(g);
      mesh(g,boxGeo,cubeMat,0,0,0,1.35,1.35,1.35);
      const ring=new THREE.LineSegments(edges,lineMat);ring.scale.setScalar(1.53);g.add(ring);
      return {g,q};
    });
    const coins=R.COINS.map(p=>{
      const q=R.sample(p.s,p.lane),g=new THREE.Group();
      g.position.set(q.x,q.y+.96,q.z);scene.add(g);
      const disk=mesh(g,cylGeo,coinMat,0,0,0,.39,.13,.39);disk.rotation.x=PI/2;
      mesh(g,flatGeo,coinFace,0,0,.078,.75,.75,1);mesh(g,flatGeo,coinFace,0,0,-.078,.75,.75,1);
      return {g,q};
    });
    const tire=standard(0x1c2030,{roughness:.91}), rubber=standard(0x303442), rim=standard(0xb7b6ba,{metalness:.73,roughness:.27});
    const dark=standard(0x1d2337,{metalness:.2,roughness:.63}), coral=basic(0xff4866), aqua=basic(0xbff6ff);
    const visor=standard(0x203a57,{metalness:.58,roughness:.13});
    const vents=standard(0x30283a,{roughness:.72});
    function rounded(w,h,d,r){
      const x=-w/2,y=-h/2,s=new THREE.Shape();
      s.moveTo(x+r,y);s.lineTo(x+w-r,y);s.quadraticCurveTo(x+w,y,x+w,y+r);
      s.lineTo(x+w,y+h-r);s.quadraticCurveTo(x+w,y+h,x+w-r,y+h);s.lineTo(x+r,y+h);
      s.quadraticCurveTo(x,y+h,x,y+h-r);s.lineTo(x,y+r);s.quadraticCurveTo(x,y,x+r,y);
      const g=new THREE.ExtrudeGeometry(s,{depth:d,bevelEnabled:true,bevelThickness:.065,bevelSize:.063,bevelSegments:2,steps:1,curveSegments:4});
      g.translate(0,0,-d/2);return g;
    }
    const base=rounded(2.25,.42,2.95,.2), rear=rounded(2.4,.4,.57,.15), nose=rounded(1.43,.45,1.31,.17), pontoon=rounded(.42,.38,1.66,.14);
    const torus=new THREE.TorusGeometry(.75,.17,10,22), tireGeo=new THREE.CylinderGeometry(.52,.52,.44,19,1);
    const flameMats=neon.map(color=>basic(color,{transparent:true,opacity:.82,blending:THREE.AdditiveBlending,depthWrite:false}));
    const fxMats=Array.from({length:6},(_,i)=>new THREE.SpriteMaterial({
      map:tex("effects-"+i),color:0xffffff,transparent:true,blending:THREE.AdditiveBlending,depthWrite:false
    }));
    function effect(parent,size){
      const fx=new THREE.Sprite(fxMats[0].clone());
      fx.scale.setScalar(size);fx.visible=false;parent.add(fx);return fx;
    }
    function tube(g,m,a,b,r){
      const x=V(...a),y=V(...b),v=y.clone().sub(x),q=x.addScaledVector(v,.5);
      const o=mesh(g,cylGeo,m,q.x,q.y,q.z,r,v.length(),r);o.quaternion.setFromUnitVectors(V(0,1,0),v.normalize());return o;
    }
    function kart(color,parent){
      const root=new THREE.Group(),g=new THREE.Group();root.add(g);parent.add(root);
      const paint=standard(color,{metalness:.42,roughness:.28}), accent=standard(C(color).multiplyScalar(.65),{metalness:.4,roughness:.34});
      const helmet=standard(C(color).lerp(C(0xffca67),.34),{metalness:.31,roughness:.27});
      mesh(g,base,accent,0,.46,0);mesh(g,rear,paint,0,.71,-1.13);
      mesh(g,nose,paint,0,.66,.93).rotation.x=-.17;
      mesh(g,boxGeo,white,0,.913,1,.24,.028,1.1).rotation.x=-.17;
      mesh(g,boxGeo,dark,0,.84,.25,1.06,.28,.39).rotation.x=-.35;
      mesh(g,boxGeo,dark,0,.94,-.49,.89,.8,.18).rotation.x=.15;
      mesh(g,ballGeo,paint,0,1,-.15,.45,.56,.32);
      mesh(g,ballGeo,helmet,0,1.52,-.02,.4,.41,.4);
      mesh(g,ballGeo,white,0,1.56,-.026,.115,.391,.408);
      mesh(g,ballGeo,visor,0,1.54,.247,.362,.215,.196);
      mesh(g,torus,dark,0,1.06,.58,.39,.33,.5).rotation.x=-.38;
      for(const k of [-1,1]){
        mesh(g,pontoon,paint,k*1.04,.61,.18);
        mesh(g,boxGeo,white,k*1.08,.82,.29,.16,.048,.78);
        mesh(g,boxGeo,coral,k*.79,.77,-1.49,.35,.14,.035);
        mesh(g,boxGeo,white,k*.79,.779,-1.514,.24,.029,.014);
        mesh(g,boxGeo,aqua,k*.47,.68,1.61,.26,.13,.036);
        tube(g,rim,[k*.93,.74,-1.32],[k*.72,1.72,-.65],.057);
        tube(g,rim,[k*.72,1.72,-.65],[k*.9,.7,.17],.055);
        tube(g,dark,[k*.55,.47,-1.08],[k*.55,.47,-1.65],.095);
        tube(g,rim,[k*.55,.47,-1.6],[k*.55,.47,-1.68],.101);
      }
      for(let j=0;j<5;j++)mesh(g,boxGeo,vents,(j-2)*.117,.66,-1.49,.073,.2,.051);
      const plate=mesh(g,boxGeo,white,0,.85,-1.49,.43,.16,.038);
      plate.rotation.x=.1;
      tube(g,rim,[-.72,1.72,-.65],[.72,1.72,-.65],.057);
      tube(g,dark,[-1,.44,-1.47],[1,.44,-1.47],.067);
      const wheels=[];
      for(const z of [-1.0,1.03])for(const k of [-1,1]){
        const pivot=new THREE.Group();pivot.position.set(k*1.27,.46,z);g.add(pivot);wheels.push(pivot);
        mesh(pivot,tireGeo,tire).rotation.z=PI/2;
        mesh(pivot,cylGeo,rubber,k*.225,0,0,.404,.038,.404).rotation.z=PI/2;
        mesh(pivot,cylGeo,rim,k*.25,0,0,.28,.046,.28).rotation.z=PI/2;
        mesh(pivot,cylGeo,dark,k*.279,0,0,.11,.055,.11).rotation.z=PI/2;
        for(let j=0;j<5;j++){
          const a=j*TAU()/5;
          mesh(pivot,boxGeo,dark,k*.28,Math.cos(a)*.16,Math.sin(a)*.16,.025,.15,.055).rotation.x=a;
        }
      }
      const shadow=mesh(root,flatGeo,basic(0xffffff,{map:shadowTex,transparent:true,depthWrite:false,opacity:.86}),0,.026,0,4.25,4.75,1);
      shadow.rotation.x=-PI/2;
      const flames=new THREE.Group();g.add(flames);
      const flair=effect(g,2.4);flair.position.set(0,.56,-1.7);
      for(const k of [-1,1]){
        const f=mesh(flames,ballGeo,flameMats[0],k*.55,.46,-1.92,.15,.14,.65);f.rotation.x=-.04;
      }
      const bubble=mesh(g,new THREE.SphereGeometry(1,14,10),basic(0x80fff6,{wireframe:true,transparent:true,opacity:.45}),0,.86,0,1.9,1.46,2.1);
      return {root,g,wheels,shadow,flames,flair,bubble,paint,accent,helmet};
    }
    const karts=R.CREW.map(c=>kart(c.color,scene));
    const model=kart(R.CREW[0].color,preview);model.flames.visible=model.bubble.visible=false;
    const stageMat=standard(0x33334e,{roughness:.54,metalness:.4});
    mesh(preview,cylGeo,stageMat,0,-.15,0,3.38,.3,3.38);
    const stageRing=mesh(preview,new THREE.TorusGeometry(3.38,.027,6,96),basic(0xff8a7d),0,-.02,0);stageRing.rotation.x=PI/2;
    const podiumKarts=[0,1,2].map(i=>{
      const x=[0,-3.15,3.15][i],y=[1.32,.82,.54][i], z=[0,.33,.55][i];
      const k=kart(R.CREW[i].color,podium);
      k.flames.visible=k.bubble.visible=false;
      k.root.scale.setScalar(.84);k.root.position.set(x,y,z);k.root.rotation.y=[.18,.36,-.35][i];
      const gold=[0xffc75e,0xbddefa,0xf69b78][i];
      mesh(podium,boxGeo,stageMat,x,y/2-.04,z,3.07,y,2.9);
      mesh(podium,boxGeo,basic(gold),x,y-.085,z,3.08,.095,2.92);
      mesh(podium,flatGeo,sign(String(i+1),["#ffe28b","#c3f3ff","#ffb493"][i]),x,y*.43-.06,z+1.456,2.55,.68,1);
      return k;
    });
    const dustGeo=new THREE.SphereGeometry(1,6,4);
    const sparkMat=neon.map(c=>basic(c,{transparent:true,blending:THREE.AdditiveBlending,depthWrite:false}));
    const smokeMat=basic(0xffbb9b,{transparent:true,opacity:.24,depthWrite:false});
    const skidMat=basic(0x242236,{transparent:true,opacity:.37,depthWrite:false});
    const pool=Array.from({length:96},()=>{
      const m=mesh(scene,dustGeo,smokeMat);m.visible=false;return {m,life:0,v:V(0,0,0)};
    });
    const skids=Array.from({length:84},()=>{
      const m=mesh(scene,flatGeo,skidMat);m.visible=false;m.rotation.order="YXZ";m.rotation.x=-PI/2;return m;
    });
    let sparkCursor=0,skidCursor=0,trails=0,lastRace,shots=[];
    const burst=effect(scene,3.5);
    let burstTime=0,burstArt=0;
    const shotMats=R.ITEMS.map((_,i)=>basic(0xffffff,{map:tex("items-"+i),transparent:true,alphaTest:.35,side:THREE.DoubleSide,depthWrite:false}));
    function particle(x,y,z,color,h,grow){
      const q=pool[sparkCursor++%pool.length];q.m.material=color;q.m.visible=true;q.m.position.set(x,y,z);
      q.m.scale.setScalar(h);q.life=.29+rand()*.33;q.grow=grow;
      q.v.set((rand()-.5)*7,rand()*3+.5,(rand()-.5)*6);
    }
    function resize(){
      const w=canvas.clientWidth,h=canvas.clientHeight;
      if(w===width && h===height)return;
      width=w;height=h;
      renderer.setPixelRatio(Math.min(devicePixelRatio,1.22,Math.sqrt((software?305000:950000)/Math.max(w*h,1))));
      renderer.setSize(w,h,false);camera.aspect=showcase.aspect=podiumCamera.aspect=w/Math.max(h,1);
      if(target){
        const pw=gl.drawingBufferWidth,ph=gl.drawingBufferHeight;
        target.setSize(pw,ph);post.uniforms.pixel.value.set(1/pw,1/ph);
      }
    }
    function kartFrame(k,c,t){
      const p=R.sample(c.s,c.lane), up=R.sample(c.s+1,c.lane);
      const air=c.air>0 ? Math.sin(PI*c.air/Math.max(c.air,c.airMax))*(c.airMax>.4?3.35:.64):0;
      k.root.position.set(p.x,p.y,p.z);k.root.rotation.y=p.heading;
      k.g.position.y=air;
      k.g.rotation.set(-(up.y-p.y)+(c.trick?Math.sin(c.air*7)*.25:0),-c.drift*.37-c.steer*.15+(c.spin?c.spin*TAU()*2:0),c.drift*.12+c.steer*.11+(c.trick?c.air*7.3:0),"YXZ");
      for(let i=0;i<k.wheels.length;i++){k.wheels[i].rotation.x=t*c.speed*1.7;if(i>=2)k.wheels[i].rotation.y=-c.steer*.35;}
      k.flames.visible=c.boost>0;k.flames.scale.z=1+Math.sin(t*86)*.3;
      for(const flame of k.flames.children)flame.material=flameMats[c.boostLevel-1];
      const charge=R.tier(c.charge), spark=(c.boost>0?c.boostLevel:charge);
      k.flair.visible=!!spark&&!!fxMats[spark-1].map;
      if(k.flair.visible){
        k.flair.material.map=fxMats[spark-1].map;k.flair.material.opacity=.74+Math.sin(t*113)*.16;
        k.flair.material.rotation=Math.sin(t*33)*.62;k.flair.scale.setScalar(c.boost?2.5:1.65);
      }
      k.bubble.visible=c.shield>0;k.bubble.rotation.y=t*2;
      k.shadow.material.opacity=.85-air*.15;
      return p;
    }
    function setPaint(k,color){
      k.paint.color.set(color);k.accent.color.copy(k.paint.color).multiplyScalar(.65);
      k.helmet.color.copy(k.paint.color).lerp(C(0xffca67),.34);
    }
    function draw(race,mode,dt,t,selection,selected){
      resize();
      if(mode==="select"){
        setPaint(model,R.CREW[selected].color);
        model.root.rotation.y=t*.48+2.4;
        showcase.fov=width<height?53:39;
        showcase.position.set(width<height?3.4:4.9,2.8,width<height?8:6.7);
        showcase.lookAt(width<height?0:-1.62,width<height?-.38:.8,0);showcase.updateProjectionMatrix();
        render(preview,showcase,t);return;
      }
      if(mode==="title")return;
      if(mode==="results"){
        for(const car of race.cars)if(car.place<=3)setPaint(podiumKarts[car.place-1],R.CREW[car.skin].color);
        const portrait=width<height;
        podiumCamera.position.set(.36+Math.sin(t*.25)*.65,4.15,portrait?15.5:17.3);
        podiumCamera.lookAt(portrait?0:.84,portrait?-.62:1.03,0);podiumCamera.updateProjectionMatrix();
        render(podium,podiumCamera,t);return;
      }
      const c=race.player;
      if(lastRace!==race){
        lastRace=race;camLane=c.lane;trails=0;burstTime=0;
        race.cars.forEach((car,i)=>setPaint(karts[i],R.CREW[car.skin].color));
        for(const m of skids)m.visible=false;
        for(const q of pool){q.life=0;q.m.visible=false;}
      }
      race.cars.forEach((car,i)=>{
        const k=karts[i],gap=c.s-car.s;
        k.root.visible=!i || mode==="intro" || gap<2.9 || gap>9.5 || Math.abs(c.lane-car.lane)>2;
        if(k.root.visible)kartFrame(k,car,t);
      });
      boxes.forEach(({g,q},i)=>{
        g.visible=race.pickups[i]===0;g.rotation.set(.15+Math.sin(t*2+i)*.15,t*1.6+i*.42,.16);g.position.y=q.y+1.42+Math.sin(t*3+i)*.22;
      });
      coins.forEach(({g,q},i)=>{g.visible=race.coins[i]===0;g.rotation.y=t*5+i*.35;g.position.y=q.y+.95+Math.sin(t*3+i)*.11;});
      while(shots.length<race.shots.length)shots.push(mesh(scene,flatGeo,shotMats[0]));
      shots.forEach((m,i)=>{
        const q=race.shots[i]; m.visible=!!q;if(!q)return;
        const p=R.sample(q.s,q.lane);m.material=shotMats[q.item];
        m.position.set(p.x,p.y+(q.item===3?.29:.75),p.z);m.scale.setScalar(q.item===3?1.63:1.33);
        m.rotation.set(q.item===3?-.56:0,p.heading,t*(q.item===3?0:8));
      });
      if(water.map){water.map.offset.x=t*.012;water.map.offset.y=t*.006;}
      const up=R.sample(c.s+9,c.lane*.49), p=R.sample(c.s,c.lane);
      if(mode==="race") for(const e of race.events){
        if(e.id!==0||!["item","coin","turbo","hit"].includes(e.type))continue;
        burstTime=.38;burstArt=e.type==="coin"?4:e.type==="item"?5:e.type==="turbo"?e.value-1:3;
      }
      burstTime=Math.max(0,burstTime-dt);burst.visible=burstTime>0&&!!fxMats[burstArt].map;
      if(burst.visible){
        burst.position.set(p.x,p.y+1.1,p.z);burst.material.map=fxMats[burstArt].map;
        burst.material.opacity=burstTime/.38;burst.scale.setScalar(2.5+(.38-burstTime)*5);
      }
      camLane+=(c.lane-camLane)*Math.min(1,dt*7.8);
      const tier=R.tier(c.charge);
      trails+=dt;
      if(trails>.033 && (c.drift || c.boost || c.speed>24 && Math.abs(c.lane)>9.7)){
        trails=0;
        for(const k of [-1,1]){
          const q=R.sample(c.s-1.2,c.lane+k*.96);
          particle(q.x,q.y+.29,q.z,tier||c.boost?sparkMat[(tier||c.boostLevel)-1]:smokeMat,tier?.14:.27,!tier);
          if(c.drift && c.air===0){
            const m=skids[skidCursor++%skids.length];m.visible=true;m.position.set(q.x,q.y+.035,q.z);
            m.rotation.y=q.heading;m.scale.set(.19,1.6,1);
          }
        }
      }
      for(const q of pool)if(q.life>0){
        q.life-=dt;q.m.position.addScaledVector(q.v,dt);q.v.y-=dt*5;
        q.m.scale.multiplyScalar(1+dt*(q.grow?1.6:-1.7));q.m.visible=q.life>0;
      }
      const portrait=height>width*1.07;
      if(mode==="intro"){
        const orbit=R.sample(18+selection*37,-26+selection*13);
        const target=R.sample(63+selection*52,4);
        wanted.set(orbit.x,orbit.y+8+10*(1-selection),orbit.z);look.set(target.x,target.y+3,target.z);
      }else{
        const turn=p.heading;
        const lean=camLane+Math.sin(t*73)*(c.boost?.13:c.spin?.09:0);
        const base=R.sample(c.s,lean);
        const depth=portrait?8.1:7.9, cameraY=portrait?4.6:3.75;
        wanted.set(base.x-Math.sin(turn)*depth,base.y+cameraY+karts[0].g.position.y*.23,base.z-Math.cos(turn)*depth);
        look.set(up.x,up.y+(portrait?1.8:1.55),up.z);
      }
      camera.position.copy(wanted);
      camera.fov=(portrait?72:59)+(c.boost>0?6:0)+c.speed*.048;
      camera.lookAt(look);camera.rotateZ(c.steer*.02);camera.updateProjectionMatrix();
      sky.material.uniforms.heading.value=p.heading;
      render(scene,camera,t,c.boost>0?1:c.speed/95,1);
    }
    return {draw,ready:Promise.all(loads)};
  }
  globalThis.ViceCircuit={create};
})();
