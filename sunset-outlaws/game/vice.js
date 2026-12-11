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
    podium.fog=new THREE.FogExp2(0xe78876,.019);
    const podiumCamera=new THREE.PerspectiveCamera(45,1,.1,85);
    const look=V(0,0,0), wanted=V(0,0,0), chaseLook=V(0,0,0);
    let chaseReady=false, chaseRoll=0;
    let width=0,height=0,seed=90473,camLane=0;
    const hdr=!software&&gl.getExtension("EXT_color_buffer_float");
    const target=hdr?new THREE.WebGLRenderTarget(1,1,{type:THREE.HalfFloatType,depthBuffer:true}):null;
    if(target){
      const samples=gl.getInternalformatParameter(gl.RENDERBUFFER,gl.RGBA16F,gl.SAMPLES);
      target.samples=samples.includes(2)?2:0;
      target.depthTexture=new THREE.DepthTexture(1,1,THREE.UnsignedIntType);
    }
    const overlay=new THREE.Scene(), ortho=new THREE.OrthographicCamera(-1,1,1,-1,0,1);
    const post=new THREE.ShaderMaterial({
      uniforms:{source:{value:target?.texture},depth:{value:target?.depthTexture},pixel:{value:new THREE.Vector2(1,1)},sun:{value:new THREE.Vector2()},
        cameraRange:{value:new THREE.Vector2()},
        energy:{value:0},time:{value:0},day:{value:0}},
      vertexShader:`varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}`,
      fragmentShader:`
        uniform sampler2D source,depth;
        uniform vec2 pixel,sun,cameraRange;
        uniform float energy,time,day;
        varying vec2 v;
        vec3 bloom(vec2 at) {
          vec3 rgb=texture2D(source,at).rgb;
          return max(rgb-vec3(.72),0.);
        }
        float viewDepth(vec2 uv){
          float z=texture2D(depth,uv).r;
          return cameraRange.x*cameraRange.y/(cameraRange.y-z*(cameraRange.y-cameraRange.x));
        }
        float occluder(vec2 uv,float center){
          float d=center-viewDepth(uv);
          return smoothstep(.025,.25,d)*(1.-smoothstep(.45,2.4,d));
        }
        void main(){
          vec2 uv=v;
          float asphalt=smoothstep(.32,.52,v.y)*(1.-smoothstep(.55,.7,v.y))*day;
          uv.x+=sin(v.y*219.+time*5.)*sin(v.x*34.-time*4.)*.00105*asphalt;
          vec2 motion=(v-vec2(.5,.53))*dot(v-.5,v-.5)*energy*.09;
          vec3 base=texture2D(source,uv).rgb*.74;
          base+=(texture2D(source,uv-motion).rgb+texture2D(source,uv+motion).rgb)*.13;
          vec2 a=pixel*4.5,b=pixel*12.;
          float z=viewDepth(uv);
          if(z<42.)base*=1.-.085*(occluder(uv+a,z)+occluder(uv-a,z)+occluder(uv+vec2(a.x,-a.y),z)+occluder(uv+vec2(-a.x,a.y),z));
          vec3 halos=bloom(uv)*.19;
          halos+=(bloom(uv+a)+bloom(uv-a)+bloom(uv+vec2(a.x,-a.y))+bloom(uv+vec2(-a.x,a.y)))*.049;
          halos+=(bloom(uv+b)+bloom(uv-b)+bloom(uv+vec2(b.x,-b.y))+bloom(uv+vec2(-b.x,b.y)))*.029;
          vec2 d=v-sun;d.x*=pixel.y/pixel.x;
          float dist=length(d);
          float visibility=day*(1.-smoothstep(.5,.85,length(sun-.5)));
          float light=.20*exp(-dist*3.6)+.075*exp(-abs(d.y)*25.-abs(d.x)*3.);
          float ray=pow(max(0.,cos(atan(d.y,d.x)*9.+.6)),14.)*.073*exp(-dist*2.55);
          float openSky=0.;
          for(int i=1;i<=4;i++)openSky+=step(.998,texture2D(depth,mix(v,sun,float(i)*.16)).r);
          ray*=openSky*.25;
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
      post.uniforms.cameraRange.value.set(view.near,view.far);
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
    const reflection=(()=>{
      if(software)return null;
      const c=document.createElement("canvas");c.width=512;c.height=256;const g=c.getContext("2d");
      const sky=g.createLinearGradient(0,0,0,256);
      for(const [at,color] of [[0,"#4f83b5"],[.38,"#b8d9ec"],[.51,"#fff0cd"],[.57,"#a28897"],[1,"#32394f"]])sky.addColorStop(at,color);
      g.fillStyle=sky;g.fillRect(0,0,512,256);
      for(const [x,y,r,color] of [[365,103,83,"#ffd392"],[121,81,49,"#e1f8ff"]]){
        const bloom=g.createRadialGradient(x,y,0,x,y,r);bloom.addColorStop(0,color);bloom.addColorStop(1,color+"00");
        g.fillStyle=bloom;g.fillRect(x-r,y-r,r*2,r*2);
      }
      const map=new THREE.CanvasTexture(c);map.colorSpace=THREE.SRGBColorSpace;map.mapping=THREE.EquirectangularReflectionMapping;
      return map;
    })();
    const enamel=(color,opts={})=>software?standard(color,opts):new THREE.MeshPhysicalMaterial({color,
      envMap:reflection,envMapIntensity:.75,clearcoat:1,clearcoatRoughness:.17,...opts});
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
      fragmentShader:`uniform sampler2D art;uniform float heading;varying vec2 v;void main(){
        vec2 p=vec2(.5+.47*sin(heading*.5+(v.x-.5)*1.53),.09+v.y*.87);
        vec3 cloud=texture2D(art,p).rgb;
        cloud=mix(cloud,vec3(.64,.64,.7),.19*exp(-v.y*12.));
        gl_FragColor=vec4(cloud*vec3(1.09,1.035,1.02),1.);
        #include <colorspace_fragment>
      }`,
      depthWrite:false,depthTest:false
    }));
    sky.frustumCulled=false;sky.renderOrder=-999;scene.add(sky);
    const material=(i,color,scale)=>standard(color,{map:tex("materials-"+i,false,true),
      normalMap:tex("materials-n"+i,true,true),normalScale:new THREE.Vector2(scale,scale),roughness:i===3?.42:.94});
    const asphalt=material(0,0xa4a0aa,.49), pavement=material(1,0xf3dfd1,.52), sand=material(2,0xffdfa6,.19);
    if(!software){
      asphalt.envMap=reflection;asphalt.envMapIntensity=.47;asphalt.roughness=.61;asphalt.roughnessMap=tex("materials-r0",true,true);
      pavement.roughnessMap=tex("materials-r1",true,true);
    }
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
    strip(pavement,-14.4,-10.1,.04,0,R.LENGTH,2.15,2.75,2.75);strip(pavement,10.1,14.4,.04,0,R.LENGTH,2.15,2.75,2.75);
    strip(sand,-36,-14.4,-.23,3,R.LENGTH*.252,3,13,13);
    strip(material(2,0xd3ac80,.17),-41,-36,-.29,3,R.LENGTH*.252,3,13,13);
    strip(white,-9.68,-9.49,.025);strip(white,9.49,9.68,.025);
    strip(paverEdge,-12.28,-12.08,.055);strip(paverEdge,12.08,12.28,.055);
    const stripeA=standard(0xf48179), stripeB=standard(0xffecd6);
    const patch=material(0,0x837e88,.15);
    const crosswalk=standard(0xffdcb3), concrete=standard(0xb1a7ac,{roughness:.9});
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
      normalMap:tex("facades-n"+i,true),roughnessMap:tex("facades-r"+i,true),normalScale:new THREE.Vector2(.49,.49),roughness:.89}));
    const hotelNames=["PALOMA","THE MERIDIAN","NIGHT SWIM","SHELL CLUB","BLUE HOUR","CASA SOL"];
    const plaster=standard(0xffd8b9,{roughness:.82}), storefront=standard(0x284e61,{roughness:.39,metalness:.31,envMap:reflection});
    const hotelNeons=[0xff8caf,0x62f7f6,0xffd078].map(c=>basic(C(c).multiplyScalar(1.35),{toneMapped:false}));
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
      const fx=p.x+offset.x*(front-side*.78),fz=p.z+offset.z*(front-side*.78);
      box(plaster,fx,p.y+4.42,fz,w*.91,.21,1.63,yaw);
      box(hotelNeons[j%3],fx+offset.x*(-side*.87),p.y+4.43,fz+offset.z*(-side*.87),w*.89,.068,.058,yaw);
      for(const u of [-.31,.31]){
        const x=p.x+Math.cos(yaw)*w*u+offset.x*front,z=p.z-Math.sin(yaw)*w*u+offset.z*front;
        box(plaster,x,p.y+1.15,z,2.03,2.31,.25,yaw);
        box(storefront,x+offset.x*(-side*.17),p.y+1.26,z+offset.z*(-side*.17),1.83,1.87,.116,yaw);
      }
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
    const crowd=standard(0xffedda,{map:tex("crowd"),side:THREE.DoubleSide,alphaTest:.48});
    for(const fraction of [.014,.081,.141,.248,.544,.79,.951]){
      const s=R.LENGTH*fraction;
      for(let i=-4;i<=4;i++){
        const p=R.sample(s,i*1.91);
        box(crosswalk,p.x,p.y+.033,p.z,1.08,.035,2.7,p.heading);
      }
      for(const edge of [-1,1])for(let i=-1;i<=1;i++){
        const p=R.sample(s+i*6.15,edge*(14.45+rand()*.6));
        staticThing(flatGeo,crowd,p.x,p.y+1.3,p.z,5.7,2.38,1,p.heading+PI/2);
        const b=R.sample(s+i*6.15,edge*13.85);
        staticThing(flatGeo,sign(["SUNSTATE","DRIFT CLUB","JET SODA"][i+1],["#90f9ef","#ffd98b","#ffcfde"][i+1]),b.x,b.y+.59,b.z,5.3,.54,1,b.heading+PI/2);
      }
    }
    for(let i=0;i<55;i++){
      const s=6+rand()*(R.LENGTH-12),p=R.sample(s,rand()*17-8.5),yaw=p.heading+(rand()-.5)*.52;
      staticThing(flatGeo,patch,p.x,p.y+.019,p.z,1.2+rand()*2.5,1.3+rand()*4,1,yaw,-PI/2);
    }
    const beam=standard(0xf5d7cb,{metalness:.16,roughness:.64});
    const cable=standard(0x528bb2,{metalness:.45,roughness:.43});
    function span(mat,start,end,width) {
      const dx=end.x-start.x,dy=end.y-start.y,dz=end.z-start.z;
      staticThing(boxGeo,mat,(start.x+end.x)/2,(start.y+end.y)/2,(start.z+end.z)/2,width,width,Math.hypot(dx,dy,dz),
        Math.atan2(dx,dz),-Math.atan2(dy,Math.hypot(dx,dz)));
    }
    for(const fraction of [.341,.395,.451]){
      const s=fraction*R.LENGTH,p=R.sample(s);
      for(const edge of [-1,1]){
        const a=R.sample(s,edge*13.24);
        box(beam,a.x,(a.y+15.5)/2-1.35,a.z,.82,a.y+18.2,1.02,a.heading);
        box(blueRail,a.x,a.y+9.1,a.z,1.08,.55,1.32,a.heading);
        for(const d of [-19,-12,-6,6,12,19]){
          const b=R.sample(s+d,edge*13.0);
          span(cable,{x:a.x,y:a.y+9,z:a.z},{x:b.x,y:b.y+.7,z:b.z},.126);
        }
      }
      box(beam,p.x,p.y+8.4,p.z,26.5,.49,.66,p.heading);
    }
    const ceiling=standard(0x434050,{roughness:.77}), wall=standard(0x4e4663,{map:tex("materials-1",false,true),roughness:.8});
    const tubePink=basic(C(0xff5dbe).multiplyScalar(1.7),{toneMapped:false});
    const tubeCyan=basic(C(0x48e8ff).multiplyScalar(1.6),{toneMapped:false});
    const underpass=[.61,.687].map(f=>f*R.LENGTH);
    for(let s=underpass[0];s<underpass[1];s+=2.3){
      const p=R.sample(s);
      box(ceiling,p.x,p.y+7.45,p.z,25.2,1,4.9,p.heading);
      for(const k of [-1,1]){
        const q=R.sample(s,k*11.95);
        box(wall,q.x,q.y+3.5,q.z,1.15,7.25,4.9,q.heading);
        if(Math.round((s-underpass[0])/2.3)%2===0){
          box(k>0?tubePink:tubeCyan,q.x-k*.38,q.y+3.44,q.z,.34,.21,4.83,q.heading);
        }
      }
      const c=R.sample(s,3.05);box(tubeCyan,c.x,c.y+6.94,c.z,.28,.025,1.55,c.heading);
      const d=R.sample(s,-3.05);box(tubePink,d.x,d.y+6.94,d.z,.28,.025,1.55,d.heading);
    }
    gate(underpass[0]-2,"N I G H T   S W I M   T U N N E L","#ff9ada");
    const timber=standard(0x88645b), buoy=standard(0xc55053), hull=standard(0xe6eee7,{metalness:.26,roughness:.5});
    const glass=standard(0x326d8a,{metalness:.32,roughness:.24});
    for(const s of [.16,.263].map(f=>f*R.LENGTH)){
      const coast=R.sample(s,-32),port=R.sample(s,-72);
      span(timber,{x:coast.x,y:.1,z:coast.z},{x:port.x,y:.1,z:port.z},.5);
      for(let j=0;j<13;j++){
        const p=R.sample(s,-32-j*3.32);
        box(timber,p.x,.2,p.z,3.49,.28,3.8,p.heading);
        for(const d of [-1.6,1.6]){
          box(concrete,p.x+Math.sin(p.heading)*d,-.85,p.z+Math.cos(p.heading)*d,.31,2.6,.31,p.heading);
          box(beam,p.x+Math.sin(p.heading)*d,.86,p.z+Math.cos(p.heading)*d,.13,1.05,.13,p.heading);
        }
      }
      for(const j of [-1,1,2]){
        const p=R.sample(s+j*10,-57-j*5),yaw=p.heading+j*.43;
        staticThing(ballGeo,hull,p.x,-.75,p.z,1.63,.52,4.62,yaw);
        box(buoy,p.x,-.89,p.z,2.19,.13,5.45,yaw);
        box(hull,p.x,-.18,p.z,1.76,.68,3.01,yaw);
        box(glass,p.x,.272,p.z,1.16,.42,1.5,yaw);
        box(beam,p.x,.53,p.z,1.49,.12,1.81,yaw);
        box(chrome,p.x,1.18,p.z,.071,1.42,.072,yaw);
      }
    }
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
      for(let i=0;i<3;i++){
        const a=R.sample(p.s+i*.76-1,p.lane);
        for(const k of [-1,1])staticThing(boxGeo,tubePink,a.x+Math.cos(q.heading)*k*.59,a.y+.29+i*.1,a.z-Math.sin(q.heading)*k*.59,1.34,.024,.115,q.heading+k*.35,-.18);
      }
    }
    for(const {geo,mat,transforms} of batches.values()){
      const m=new THREE.InstancedMesh(geo,mat,transforms.length);
      transforms.forEach((t,i)=>m.setMatrixAt(i,t));m.computeBoundingSphere();scene.add(m);
    }
    const question=(()=>{
      const c=document.createElement("canvas");c.width=c.height=128;
      const g=c.getContext("2d");
      g.font="italic 900 100px Barlow Condensed, sans-serif";g.textAlign="center";
      g.lineWidth=8;g.strokeStyle="#3475b9";g.strokeText("?",60,96);
      g.shadowBlur=13;g.shadowColor="#b8fff1";g.fillStyle="#fff";g.fillText("?",60,96);
      const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;return t;
    })();
    const cubeMat=new THREE.ShaderMaterial({uniforms:{time:{value:0}},transparent:true,depthWrite:false,
      vertexShader:`varying vec2 v;varying vec3 p,n;void main(){v=uv;p=position;n=normal;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader:`varying vec2 v;varying vec3 p,n;uniform float time;void main(){
        vec2 edge=min(v,1.-v);float border=1.-smoothstep(.012,.075,min(edge.x,edge.y));
        vec3 rainbow=.63+.57*cos(6.283*(dot(p,vec3(.41,.57,.31))+time*.28)+vec3(0.,2.,4.));
        float glint=pow(.5+.5*sin(36.*(v.x-v.y*.53)-time*8.),19.);
        float facet=.5+.5*step(.4,fract(v.x*7.+v.y*5.));
        vec3 rgb=.61*rainbow+vec3(.21,.34,.49)+border*.8+glint*.31;
        gl_FragColor=vec4(rgb,.37+border*.57+glint*.18+facet*.045);
        #include <colorspace_fragment>
      }`
    });
    const questionMat=basic(0xffffff,{map:question,transparent:true,alphaTest:.1,depthWrite:false});
    const lineMat=new THREE.LineBasicMaterial({color:0xc7ffff,transparent:true,opacity:.83,depthWrite:false});
    const edges=new THREE.EdgesGeometry(boxGeo), coinMat=standard(0xffc73d,{metalness:.57,roughness:.36,emissive:0xa64d04,emissiveIntensity:.45});
    const coinFace=basic(0xffffff,{map:tex("items-5"),side:THREE.DoubleSide,alphaTest:.48});
    const boxes=R.BOXES.map(p=>{
      const q=R.sample(p.s,p.lane),g=new THREE.Group();
      g.position.set(q.x,q.y+1.25,q.z);scene.add(g);
      mesh(g,boxGeo,cubeMat,0,0,0,1.35,1.35,1.35);
      for(let j=0;j<4;j++){
        const a=j*PI/2,m=mesh(g,flatGeo,questionMat,Math.sin(a)*.683,0,Math.cos(a)*.683,1.08,1.08,1);
        m.rotation.y=a;
      }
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
    const vents=standard(0x30283a,{roughness:.72});
    function rounded(w,h,d,r){
      const x=-w/2,y=-h/2,s=new THREE.Shape();
      s.moveTo(x+r,y);s.lineTo(x+w-r,y);s.quadraticCurveTo(x+w,y,x+w,y+r);
      s.lineTo(x+w,y+h-r);s.quadraticCurveTo(x+w,y+h,x+w-r,y+h);s.lineTo(x+r,y+h);
      s.quadraticCurveTo(x,y+h,x,y+h-r);s.lineTo(x,y+r);s.quadraticCurveTo(x,y,x+r,y);
      const g=new THREE.ExtrudeGeometry(s,{depth:d,bevelEnabled:true,bevelThickness:.065,bevelSize:.063,bevelSegments:2,steps:1,curveSegments:4});
      g.translate(0,0,-d/2);return g;
    }
    function fuselage(sections) {
      const pos=[],idx=[],n=24;
      for(const [z,w,y,h] of sections)for(let i=0;i<n;i++){
        const a=i*2*PI/n;
        const f=x=>Math.sign(x)*Math.pow(Math.abs(x),.57);
        pos.push(w*f(Math.cos(a)),y+h*f(Math.sin(a)),z);
      }
      for(let j=1;j<sections.length;j++)for(let i=0;i<n;i++){
        const a=(j-1)*n+i,b=(j-1)*n+(i+1)%n;
        idx.push(a,b,b+n,a,b+n,a+n);
      }
      const geo=new THREE.BufferGeometry();
      geo.setAttribute("position",new THREE.Float32BufferAttribute(pos,3));geo.setIndex(idx);geo.computeVertexNormals();return geo;
    }
    const base=rounded(2.14,.21,2.98,.13), rear=fuselage([[-1.637,.01,.75,.01],[-1.62,.72,.75,.11],[-1.51,1.04,.74,.19],[-1.27,1.11,.7,.25],[-.92,.92,.62,.19],[-.74,.5,.61,.13]]);
    const nose=fuselage([[.26,.36,.63,.18],[.67,.67,.66,.26],[1.04,.77,.63,.24],[1.41,.66,.57,.16],[1.57,.46,.52,.11],[1.61,.12,.5,.07]]);
    const pontoon=rounded(.34,.31,1.54,.13), splitter=rounded(1.65,.1,.49,.045);
    const torus=new THREE.TorusGeometry(.75,.17,10,22);
    const tireGeo=new THREE.LatheGeometry([[.28,-.23],[.41,-.235],[.48,-.214],[.52,-.17],[.532,-.1],[.532,.1],[.52,.17],[.48,.214],[.41,.235],[.28,.23]].map(([x,y])=>new THREE.Vector2(x,y)),28);
    const trimGeo=new THREE.TorusGeometry(.36,.027,7,26);
    const livery=R.CREW.map((c,i)=>{
      const cv=document.createElement("canvas");cv.width=256;cv.height=96;const g=cv.getContext("2d");
      const grad=g.createLinearGradient(0,0,250,96);grad.addColorStop(0,"#101527");grad.addColorStop(1,c.color);
      g.fillStyle=grad;g.fillRect(0,0,256,96);g.fillStyle="#fff4d0";g.fillRect(0,0,256,7);g.fillRect(0,89,256,7);
      g.font="italic 900 62px Barlow Condensed";g.fillText(String(i+1).padStart(2,"0"),13,75);
      g.font="italic 900 31px Barlow Condensed";g.fillText(c.name.toUpperCase(),91,55,150);
      g.font="700 14px Barlow Condensed";g.fillText("SUNSTATE  /  SKL",95,75);
      const t=new THREE.CanvasTexture(cv);t.colorSpace=THREE.SRGBColorSpace;return t;
    });
    const sponsorMaps=R.CREW.map((_,i)=>tex("liveries-"+i));
    const sponsorNormals=R.CREW.map((_,i)=>tex("liveries-n"+i,true));
    const secondary=[0xffdfa0,0x9cfcff,0x102b34,0xffe0ee,0x92f9f8,0x8f293f,0x7aa9ed,0xffeca5];
    function compact(group){
      const inputs=new Map();
      for(const m of group.children)if(m.isMesh && m.geometry.attributes.normal && m.geometry.attributes.uv && !m.material.transparent){
        if(!inputs.has(m.material))inputs.set(m.material,[]);
        inputs.get(m.material).push(m);
      }
      const normal=new THREE.Matrix3(),v=V(0,0,0);
      for(const [mat,meshes] of inputs){
        if(meshes.length<2)continue;
        const p=[],n=[],uv=[];
        for(const m of meshes){
          m.updateMatrix();normal.getNormalMatrix(m.matrix);
          const geo=m.geometry, a=geo.attributes, index=geo.index;
          for(let j=0;j<(index?index.count:a.position.count);j++){
            const i=index?index.getX(j):j;
            v.fromBufferAttribute(a.position,i).applyMatrix4(m.matrix);p.push(v.x,v.y,v.z);
            v.fromBufferAttribute(a.normal,i).applyMatrix3(normal).normalize();n.push(v.x,v.y,v.z);
            uv.push(a.uv.getX(i),a.uv.getY(i));
          }
        }
        const g=new THREE.BufferGeometry();
        g.setAttribute("position",new THREE.Float32BufferAttribute(p,3));g.setAttribute("normal",new THREE.Float32BufferAttribute(n,3));
        g.setAttribute("uv",new THREE.Float32BufferAttribute(uv,2));group.remove(...meshes);mesh(group,g,mat);
      }
    }
    const flameMats=neon.map(color=>new THREE.ShaderMaterial({
      uniforms:{color:{value:C(color)},time:{value:0}},transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,
      vertexShader:`varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader:`uniform vec3 color;uniform float time;varying vec2 v;void main(){
        float taper=pow(1.-v.y,1.1)*(.38+.09*sin(v.y*35.+time*81.));
        float core=exp(-pow(abs(v.x-.5)/max(taper,.02),2.)*2.8)*(1.-v.y);
        gl_FragColor=vec4(color*(1.7+core*1.9)+core*.75,core*.87);
        #include <colorspace_fragment>
      }`
    }));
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
    function kart(skin,parent){
      const root=new THREE.Group(),g=new THREE.Group();root.add(g);parent.add(root);
      const color=R.CREW[skin].color;
      const paint=enamel(color,{metalness:.32,roughness:.32}), accent=standard(C(color).multiplyScalar(.65),{metalness:.4,roughness:.34});
      const helmet=enamel(C(color).lerp(C(0xffca67),.34),{metalness:.24,roughness:.29});
      const trim=standard(secondary[skin],{metalness:.35,roughness:.31});
      const decal=basic(0xffffff,{map:livery[skin],side:THREE.DoubleSide});
      const sponsor=standard(0xffffff,{map:sponsorMaps[skin],normalMap:sponsorNormals[skin],normalScale:new THREE.Vector2(.32,.32),
        roughness:.42,side:THREE.DoubleSide});
      const shieldVisor=enamel(0x25465d,{metalness:.65,roughness:.12,envMapIntensity:1.35});
      const wheelMetal=standard(0xd8e2f1,{envMap:reflection,envMapIntensity:1.15,metalness:.8,roughness:.22});
      mesh(g,base,accent,0,.4,0);mesh(g,rear,paint);mesh(g,nose,paint);
      mesh(g,splitter,dark,0,.42,1.31);
      mesh(g,rounded(.92,.74,.2,.15),dark,0,.92,-.52).rotation.x=.19;
      const steeringWheel=mesh(g,torus,dark,0,1.12,.65,.32,.27,.23);steeringWheel.rotation.x=-.43;
      const hood=mesh(g,flatGeo,sponsor,0,.874,.93,.55,.64,1);hood.rotation.x=-1.67;
      const driver=new THREE.Group();driver.position.set(0,.92,-.19);g.add(driver);
      mesh(driver,ballGeo,paint,0,.15,0,.37,.44,.28);
      const backPatch=mesh(driver,flatGeo,sponsor,0,.24,-.29,.34,.23,1);backPatch.rotation.y=PI;
      mesh(driver,torus,trim,0,.48,-.012,.2,.18,.22).rotation.x=-PI/2;
      const scarf=new THREE.Group();scarf.position.set(.17,.49,-.1);driver.add(scarf);
      const ribbon=mesh(scarf,rounded(.135,.046,.36,.022),trim,0,0,-.17);
      const scarfTip=mesh(scarf,rounded(.115,.039,.3,.019),trim,.038,-.043,-.42);
      const head=new THREE.Group();head.position.set(0,.66,.035);driver.add(head);
      mesh(head,ballGeo,helmet,0,0,0,.342,.365,.358);
      mesh(head,ballGeo,trim,0,.026,-.03,.103,.342,.343);
      mesh(head,ballGeo,shieldVisor,0,.025,.226,.322,.15,.15);
      const glint=mesh(head,ballGeo,aqua,-.084,.075,.36,.133,.016,.018);glint.rotation.z=-.16;
      const helmetMark=mesh(head,flatGeo,decal,0,.035,-.365,.22,.16,1);helmetMark.rotation.y=PI;
      const arms=[];
      for(const k of [-1,1]){
        mesh(g,pontoon,paint,k*1.04,.61,.18);
        mesh(g,boxGeo,trim,k*1.075,.784,.22,.16,.028,1.14);
        const side=mesh(g,flatGeo,sponsor,k*1.221,.635,.08,.82,.22,1);side.rotation.y=k*PI/2;
        mesh(g,boxGeo,coral,k*.76,.755,-1.525,.33,.092,.046).rotation.y=k*.15;
        mesh(g,boxGeo,white,k*.76,.759,-1.551,.23,.018,.014);
        mesh(g,boxGeo,aqua,k*.435,.572,1.549,.25,.085,.029).rotation.y=k*.19;
        tube(g,rim,[k*.96,.63,-1.36],[k*.688,1.78,-.65],.052);
        tube(g,rim,[k*.688,1.78,-.65],[k*.93,.68,.28],.052);
        tube(g,rim,[k*.93,.68,.28],[k*.83,.61,.88],.044);
        tube(g,dark,[k*.49,.505,-.92],[k*.58,.455,-1.74],.095);
        tube(g,rim,[k*.57,.46,-1.56],[k*.60,.455,-1.78],.105);
        tube(g,vents,[k*.60,.455,-1.777],[k*.60,.455,-1.789],.066);
        tube(g,rim,[k*.38,.54,.97],[k*1.18,.48,1.04],.047);
        tube(g,trim,[k*.76,.76,1.05],[k*1.08,.45,1.05],.054);
        mesh(head,ballGeo,rim,k*.31,.016,-.016,.04,.095,.088);
        const arm=new THREE.Group();arm.position.set(k*.31,.25,.02);driver.add(arm);arms.push(arm);
        tube(arm,paint,[0,0,0],[k*.06,-.15,.27],.108);
        tube(arm,trim,[k*.06,-.15,.27],[-k*.096,-.055,.62],.076);
        mesh(arm,ballGeo,dark,-k*.096,-.055,.62,.106,.085,.11);
        mesh(arm,ballGeo,trim,-k*.096,.009,.64,.078,.029,.065);compact(arm);
      }
      mesh(g,flatGeo,decal,0,.81,-1.633,.63,.225,1).rotation.y=PI;
      for(let j=0;j<7;j++)mesh(g,boxGeo,vents,(j-3)*.082,.625,-1.593,.05,.12,.03).rotation.z=-.25;
      tube(g,rim,[-.688,1.78,-.65],[.688,1.78,-.65],.052);
      tube(g,dark,[-1,.41,-1.55],[1,.41,-1.55],.067);
      const wings=new THREE.Group();g.add(wings);
      const bar=mesh(wings,rounded(1.88,.09,.42,.04),trim,0,1.1,-1.36);bar.rotation.x=.1;
      for(const k of [-1,1]){
        mesh(wings,boxGeo,accent,k*.69,.94,-1.29,.09,.33,.23).rotation.x=.22;
        mesh(wings,boxGeo,trim,k*.96,1.11,-1.36,.07,.2,.48);
      }
      compact(g);compact(wings);
      const wheels=[];
      for(const z of [-1.0,1.03])for(const k of [-1,1]){
        const pivot=new THREE.Group(), spin=new THREE.Group();pivot.position.set(k*1.25,.49,z);g.add(pivot);pivot.add(spin);wheels.push({pivot,spin});
        mesh(spin,tireGeo,tire).rotation.z=PI/2;
        mesh(spin,trimGeo,wheelMetal,k*.235,0,0).rotation.y=PI/2;
        mesh(spin,cylGeo,rubber,k*.217,0,0,.363,.036,.363).rotation.z=PI/2;
        mesh(spin,cylGeo,trim,k*.26,0,0,.123,.065,.123).rotation.z=PI/2;
        for(let j=0;j<7;j++){
          const a=j*TAU()/7;
          mesh(spin,boxGeo,wheelMetal,k*.249,Math.cos(a)*.221,Math.sin(a)*.221,.051,.23,.043).rotation.x=a+.16;
        }
        for(let j=0;j<18;j++){
          const a=j*TAU()/18,o=mesh(spin,boxGeo,rubber,0,Math.cos(a)*.523,Math.sin(a)*.523,.355,.022,.065);
          o.rotation.set(a,0,(j%2?1:-1)*.11);
        }
        compact(spin);
      }
      const shadow=mesh(root,flatGeo,basic(0xffffff,{map:shadowTex,transparent:true,depthWrite:false,opacity:.86}),0,.026,0,4.25,4.75,1);
      shadow.rotation.x=-PI/2;
      const flames=new THREE.Group();g.add(flames);
      const flair=effect(g,2.4);flair.position.set(0,.56,-1.7);
      for(const k of [-1,1]){
        for(const a of [-PI/2,0]){
          const socket=new THREE.Group();socket.position.set(k*.60,.455,-1.79);socket.rotation.z=a;flames.add(socket);
          const f=mesh(socket,flatGeo,flameMats[0],0,0,-.76,.55,1.52,1);f.rotation.x=-PI/2;
        }
      }
      const bubble=mesh(g,new THREE.SphereGeometry(1,14,10),basic(0x80fff6,{wireframe:true,transparent:true,opacity:.45}),0,.86,0,1.9,1.46,2.1);
      return {root,g,wheels,shadow,flames,flair,bubble,paint,accent,helmet,head,driver,arms,trim,decal,sponsor,wings,scarf,ribbon,scarfTip,steeringWheel,skin:-1};
    }
    const karts=R.CREW.map((_,i)=>kart(i,scene));
    const model=kart(0,preview);model.flames.visible=model.bubble.visible=false;
    const bayArt=tex("beachbay");
    if(bayArt)preview.background=bayArt;
    preview.fog=new THREE.FogExp2(0xc59c9b,.012);
    const stageMat=standard(0x33334e,{roughness:.54,metalness:.4});
    const stageGround=mesh(preview,flatGeo,pavement,0,-.33,0,23,12,1);stageGround.rotation.x=-PI/2;
    mesh(preview,cylGeo,stageMat,0,-.15,0,3.38,.3,3.38);
    const stageRing=mesh(preview,new THREE.TorusGeometry(3.38,.027,6,96),basic(0xff8a7d),0,-.02,0);stageRing.rotation.x=PI/2;
    for(let i=0;i<16;i++){
      const a=i*TAU()/16;
      const light=mesh(preview,boxGeo,i%2?tubeCyan:tubePink,Math.sin(a)*3.25,-.067,Math.cos(a)*3.25,.19,.065,.075);
      light.rotation.y=a;
    }
    const podiumKarts=[0,1,2].map(i=>{
      const x=[0,-3.15,3.15][i],y=[1.32,.82,.54][i], z=[0,.33,.55][i];
      const k=kart(i,podium);
      k.flames.visible=k.bubble.visible=false;
      k.root.scale.setScalar(.84);k.root.position.set(x,y,z);k.root.rotation.y=[.18,.36,-.35][i];
      const gold=[0xffc75e,0xbddefa,0xf69b78][i];
      mesh(podium,boxGeo,stageMat,x,y/2-.04,z,3.07,y,2.9);
      mesh(podium,boxGeo,basic(gold),x,y-.085,z,3.08,.095,2.92);
      mesh(podium,flatGeo,sign(String(i+1),["#ffe28b","#c3f3ff","#ffb493"][i]),x,y*.43-.06,z+1.456,2.55,.68,1);
      return k;
    });
    const sunset=tex("sunset");
    if(sunset)podium.background=sunset;
    const board=mesh(podium,flatGeo,material(1,0xa17e77,.12),0,-.065,5,55,13,1);board.rotation.x=-PI/2;
    const sunsetRail=standard(0x423151,{roughness:.65});
    for(let i=-9;i<=9;i++){
      mesh(podium,boxGeo,sunsetRail,i*1.65,.47,-1.31,.12,1.04,.12);
      mesh(podium,boxGeo,beam,i*1.65,.94,-1.31,1.69,.11,.12);
    }
    for(const [side,z,h] of [[-1,-2,6.6],[1,-3.8,7.9],[-1,-6,5.8]]){
      const m=mesh(podium,flatGeo,props[side>0?1:0],side*(7.3+Math.abs(z)*.4),h*.48,z,h*.66,h,1);m.rotation.y=side*.3;
    }
    mesh(podium,flatGeo,crowd,-6.8,.89,-.95,5.6,1.9,1);
    mesh(podium,flatGeo,crowd,6.8,.92,-.85,5.1,1.89,1);
    const celebration=new THREE.InstancedMesh(boxGeo,basic(0xffffff,{toneMapped:false}),164);
    const fireworks=new THREE.InstancedMesh(new THREE.CylinderGeometry(.04,1,1,3),basic(0xffffff,{
      transparent:true,blending:THREE.AdditiveBlending,depthWrite:false,toneMapped:false
    }),156);
    podium.add(celebration,fireworks);celebration.frustumCulled=fireworks.frustumCulled=false;
    const party=[0xff79b7,0xffdd8c,0x77ffff,0xcba5ff,0xfff8cf].map(c=>C(c));
    for(let i=0;i<164;i++)celebration.setColorAt(i,party[i%party.length]);
    function animateParty(t){
      for(let i=0;i<164;i++){
        const fall=R.mod(t*(.7+(i%5)*.12)+i*.71,10);
        quad.position.set(Math.sin(i*4.45)*12+Math.sin(t+i)*1.7,9.35-fall,-3+Math.cos(i*5.6)*7);
        quad.rotation.set(t+i,t*2+i*.2,t*3.2+i);quad.scale.set(.05+(i%4)*.035,.12+(i%3)*.027,.011);
        quad.updateMatrix();celebration.setMatrixAt(i,quad.matrix);
      }
      const col=C(0xffffff),axis=V(0,1,0),line=V(0,0,0);
      for(let i=0;i<156;i++){
        const group=Math.floor(i/39),j=i%39,phase=R.mod(t+group*.93,3.9),active=phase<2.05;
        const a=j*TAU()/39+group, travel=phase*2.65*(.6+j%7*.083),dy=Math.sin(a)*travel-phase*phase*.29;
        quad.position.set(-10+group*6.7+Math.cos(a)*travel,6.4+(group%2)*1.2+dy,-8.2-group*1.6+Math.sin(j*8)*1.5);
        quad.quaternion.setFromUnitVectors(axis,line.set(Math.cos(a),Math.sin(a)-phase*.16,0).normalize());
        quad.scale.set(.025,active?.19+phase*.28:0,.025);quad.updateMatrix();fireworks.setMatrixAt(i,quad.matrix);
        fireworks.setColorAt(i,col.copy(party[(j%3+group)%party.length]).multiplyScalar(active?(2.2-phase)*1.15:0));
      }
      for(const m of [celebration,fireworks]){m.instanceMatrix.needsUpdate=true;m.instanceColor.needsUpdate=true;}
    }
    const streakGeo=new THREE.CylinderGeometry(.03,1,1,3), shardGeo=new THREE.TetrahedronGeometry(1);
    const vfxMat=basic(0xffffff,{transparent:true,blending:THREE.AdditiveBlending,depthWrite:false,toneMapped:false});
    const streaks=new THREE.InstancedMesh(streakGeo,vfxMat,180), shards=new THREE.InstancedMesh(shardGeo,vfxMat,96);
    for(const m of [streaks,shards]){m.count=0;m.frustumCulled=false;scene.add(m);}
    const smokeTexture=(()=>{
      const c=document.createElement("canvas");c.width=c.height=64;const ctx=c.getContext("2d");
      for(let i=0;i<11;i++){
        const a=i*2.4,x=32+Math.cos(a)*(i%3)*5,y=32+Math.sin(a)*(i%3)*5,r=19+i%4*2;
        const grad=ctx.createRadialGradient(x,y,1,x,y,r);grad.addColorStop(0,"#fff");grad.addColorStop(1,"#fff0");
        ctx.globalAlpha=.25;ctx.fillStyle=grad;ctx.fillRect(0,0,64,64);
      }
      return new THREE.CanvasTexture(c);
    })();
    const smokePool=Array.from({length:30},()=>{
      const m=new THREE.Sprite(new THREE.SpriteMaterial({map:smokeTexture,color:0xe1c8ce,transparent:true,depthWrite:false}));
      m.visible=false;scene.add(m);return {m,life:0,v:V(0,0,0)};
    });
    const streakColors=neon.map(c=>C(c));
    const skidMat=basic(0x242236,{transparent:true,opacity:.37,depthWrite:false});
    const pool=Array.from({length:230},()=>({life:0,v:V(0,0,0),p:V(0,0,0),color:C(0xffffff)}));
    const skids=Array.from({length:84},()=>{
      const m=mesh(scene,flatGeo,skidMat);m.visible=false;m.rotation.order="YXZ";m.rotation.x=-PI/2;return m;
    });
    let sparkCursor=0,smokeCursor=0,skidCursor=0,trails=0,smokeTime=0,lastRace,shots=[];
    const burst=effect(scene,3.5);
    let burstTime=0,burstArt=0;
    const shotMats=R.ITEMS.map((_,i)=>basic(0xffffff,{map:tex("items-"+i),transparent:true,alphaTest:.35,side:THREE.DoubleSide,depthWrite:false}));
    function spark(p,color,heading,shatter=false){
      const q=pool[sparkCursor++%pool.length];q.p.set(p.x,p.y,p.z);q.color.copy(color);
      q.life=q.total=.24+rand()*.37;q.shatter=shatter;q.width=shatter?.07+rand()*.12:.018+rand()*.031;
      q.length=shatter?.17+rand()*.22:.17+rand()*.65;
      const speed=shatter?4:6+rand()*11;
      q.v.set(-Math.sin(heading)*speed+(rand()-.5)*7,rand()*(shatter?5:3)+.7,-Math.cos(heading)*speed+(rand()-.5)*7);
    }
    function updateParticles(dt,t){
      const indices=[0,0],direction=V(0,0,0),axis=V(0,1,0),fade=C(0xffffff);
      for(const q of pool)if(q.life>0){
        q.life-=dt;
        if(q.life<=0)continue;
        q.p.addScaledVector(q.v,dt);q.v.y-=dt*8;
        const id=q.shatter?1:0,m=q.shatter?shards:streaks,index=indices[id]++;
        if(index>=m.instanceMatrix.count)continue;
        const life=q.life/q.total;
        quad.position.copy(q.p);
        if(q.shatter)quad.rotation.set(t*8+index,t*6-index,t*4);
        else quad.quaternion.setFromUnitVectors(axis,direction.copy(q.v).normalize());
        quad.scale.set(q.width*life,q.length*(life*.7+.3),q.width*life);quad.updateMatrix();
        m.setMatrixAt(index,quad.matrix);m.setColorAt(index,fade.copy(q.color).multiplyScalar(life*2.4));
      }
      for(const [i,m] of [streaks,shards].entries()){
        m.count=Math.min(indices[i],m.instanceMatrix.count);m.instanceMatrix.needsUpdate=true;
        if(m.instanceColor)m.instanceColor.needsUpdate=true;
      }
      for(const q of smokePool)if(q.life>0){
        q.life-=dt;q.m.visible=q.life>0;q.m.position.addScaledVector(q.v,dt);
        q.m.scale.setScalar(.7+(.75-q.life)*2.1);q.m.material.opacity=Math.max(0,q.life)*.43;
      }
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
      const dt=k.frameDelta, blend=1-Math.exp(-dt*12);
      const turn=Math.sin(R.sample(c.s+6).heading-p.heading)*Math.min(c.speed/23,1);
      const impact=k.lastAir>0&&c.air===0;
      k.lastAir=c.air;
      if(impact)k.suspensionSpeed=(k.suspensionSpeed||0)-(c.airMax>.4?3.9:1.9);
      let travel=k.suspension||0, velocity=k.suspensionSpeed||0;
      for(let time=dt;time>0;){
        const h=Math.min(time,1/120);time-=h;
        velocity+=(-travel*205-velocity*15)*h;travel+=velocity*h;
      }
      k.suspension=travel;k.suspensionSpeed=velocity;
      const hit=R.clamp(c.spin/.77,0,1), flip=Math.sin(PI*hit);
      const bias=(c.id%2?1:-1), drift=c.drift;
      const bank=R.clamp(-turn*.27+c.steer*.11+drift*.12,-.24,.24);
      k.bank=(k.bank||0)+(bank-(k.bank||0))*blend;
      k.root.position.set(p.x,p.y,p.z);k.root.rotation.y=p.heading;
      k.g.position.y=air+travel+flip*.43;
      if(c.trick&&!k.trickAir)k.trickAir=c.air;
      if(!c.trick)k.trickAir=0;
      const trickPhase=k.trickAir?1-c.air/k.trickAir:0;
      const trickRoll=TAU()*trickPhase*trickPhase*(3-2*trickPhase);
      k.g.rotation.set(-(up.y-p.y)+.14*Math.sin(c.air*9)+flip*.26,
        -drift*.45-c.steer*.14+bias*hit*TAU()*2,k.bank+bias*flip*.78+trickRoll,"YXZ");
      for(let i=0;i<k.wheels.length;i++){
        const {pivot,spin}=k.wheels[i];spin.rotation.x-=c.speed*dt/.532;
        pivot.position.y=.49-travel*.75+(i%2===0?1:-1)*k.bank*.34-Math.min(air,.25)*.33;
        if(i>=2)pivot.rotation.y+=(-c.steer*.52+drift*.34-pivot.rotation.y)*blend;
      }
      k.driver.rotation.z+=(-c.steer*.24-drift*.18-bias*flip*.33-k.driver.rotation.z)*blend;
      k.driver.rotation.x+=(travel*1.2-flip*.32-k.driver.rotation.x)*blend;
      k.head.rotation.y+=(-c.steer*.32-drift*.18+bias*flip*1.12-k.head.rotation.y)*blend;
      k.head.rotation.x=.025*Math.sin(t*(6+c.speed*.34)+c.id)-travel*1.5+flip*.21;
      k.arms[0].rotation.x+=(-c.steer*.35+drift*.17-flip*.52-k.arms[0].rotation.x)*blend;
      k.arms[1].rotation.x+=(c.steer*.35-drift*.17-flip*.54-k.arms[1].rotation.x)*blend;
      k.steeringWheel.rotation.z=-c.steer*.65;
      animateScarf(k,t,c.speed,drift);
      k.flames.visible=c.boost>0;k.flames.scale.z=1+Math.sin(t*86)*.17;
      for(const socket of k.flames.children)socket.children[0].material=flameMats[c.boostLevel-1];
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
    function animateScarf(k,t,speed=0,drift=0){
      const wave=t*(8+speed*.46), flutter=.09+speed*.005;
      k.scarf.rotation.set(.48-speed*.015+Math.sin(wave)*flutter,drift*.41+Math.sin(wave*.72)*flutter,0);
      k.ribbon.rotation.y=Math.sin(wave-.7)*flutter;
      k.scarfTip.rotation.x=Math.cos(wave-1.1)*flutter*1.85;
    }
    function setPaint(k,skin){
      if(k.skin===skin)return;k.skin=skin;
      k.paint.color.set(R.CREW[skin].color);k.accent.color.copy(k.paint.color).multiplyScalar(.65);
      k.helmet.color.copy(k.paint.color).lerp(C(0xffca67),.34);
      k.trim.color.set(secondary[skin]);k.decal.map=livery[skin];
      k.sponsor.map=sponsorMaps[skin];
      if(!software)k.sponsor.normalMap=sponsorNormals[skin];
      k.wings.visible=![0,2,6].includes(skin);
      k.wings.scale.set(1,skin%3===0?1.24:.95,skin%2===0?1:1.16);
      k.wheels.forEach(({spin},i)=>spin.scale.set(i<2?1.12+(skin%3)*.09:.83+(skin%2)*.12,1,1));
    }
    function draw(race,mode,dt,t,selection,selected){
      resize();
      if(mode==="select"){
        setPaint(model,selected);
        model.root.rotation.y=t*.49-.68;
        model.head.rotation.y=Math.sin(t*1.4)*.22;
        animateScarf(model,t,3);
        showcase.fov=width<height?53:39;
        showcase.position.set(width<height?3.4:4.9,2.8,width<height?8:6.7);
        showcase.lookAt(width<height?0:-1.62,width<height?-.38:.8,0);showcase.updateProjectionMatrix();
        render(preview,showcase,t);return;
      }
      if(mode==="title")return;
      if(mode==="results"){
        for(const car of race.cars)if(car.place<=3){
          const k=podiumKarts[car.place-1],a=t*5+car.place;
          setPaint(k,car.skin);k.driver.position.y=1.11+Math.max(0,Math.sin(a))*.15;
          k.driver.rotation.z=Math.sin(a*.59)*.14;k.head.rotation.y=Math.sin(a*.4)*.29;
          k.arms[0].rotation.x=-1.92+Math.sin(a)*.28;
          k.arms[1].rotation.x=-2.02+Math.cos(a)*.23;
          k.arms[0].rotation.z=-.45;k.arms[1].rotation.z=.45;
        }
        animateParty(t);
        const portrait=width<height;
        podiumCamera.position.set(.36+Math.sin(t*.25)*.65,4.05,portrait?15.5:17.3);
        podiumCamera.lookAt(portrait?0:.84,portrait?-.62:1.85,0);podiumCamera.updateProjectionMatrix();
        render(podium,podiumCamera,t,0,.52);return;
      }
      const c=race.player;
      if(lastRace!==race){
        lastRace=race;camLane=c.lane;trails=0;burstTime=0;chaseReady=false;
        race.cars.forEach((car,i)=>{
          const k=karts[i];setPaint(k,car.skin);k.lastAir=k.suspension=k.suspensionSpeed=k.bank=k.trickAir=0;
        });
        for(const m of skids)m.visible=false;
        for(const q of [...pool,...smokePool]){q.life=0;if(q.m)q.m.visible=false;}
      }
      race.cars.forEach((car,i)=>{
        const k=karts[i],gap=c.s-car.s;
        k.root.visible=!i || mode==="intro" || gap<2.9 || gap>9.5 || Math.abs(c.lane-car.lane)>2;
        if(k.root.visible){k.frameDelta=dt;kartFrame(k,car,t);}
      });
      cubeMat.uniforms.time.value=t;
      for(const mat of flameMats)mat.uniforms.time.value=t;
      boxes.forEach(({g,q},i)=>{
        const live=race.pickups[i]===0;
        if(!live&&g.visible&&mode==="race")for(let j=0;j<18;j++)spark({x:q.x,y:g.position.y,z:q.z},streakColors[j%3],rand()*TAU(),true);
        g.visible=live;g.rotation.set(.21+Math.sin(t*2+i)*.17,t*1.6+i*.42,.29);g.position.y=q.y+1.52+Math.sin(t*3+i)*.22;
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
      trails+=dt;smokeTime+=dt;
      if(trails>.033 && (c.drift || c.boost || c.speed>24 && Math.abs(c.lane)>9.7)){
        trails=0;
        for(const k of [-1,1]){
          const q=R.sample(c.s-1.2,c.lane+k*.96);
          if(tier||c.boost)for(let i=0;i<4;i++)spark({x:q.x,y:q.y+.26,z:q.z},streakColors[(tier||c.boostLevel)-1],q.heading);
          if(smokeTime>.072&&c.drift){
            const puff=smokePool[smokeCursor++%smokePool.length];puff.life=.73;puff.m.visible=true;
            puff.m.position.set(q.x,q.y+.3,q.z);puff.v.set((rand()-.5)*2,.93,(rand()-.5)*2);
          }
          if(c.drift && c.air===0){
            const m=skids[skidCursor++%skids.length];m.visible=true;m.position.set(q.x,q.y+.035,q.z);
            m.rotation.y=q.heading;m.scale.set(.19,1.6,1);
          }
        }
      }
      if(smokeTime>.072)smokeTime=0;
      updateParticles(dt,t);
      const portrait=height>width*1.07;
      if(mode==="intro"){
        const orbit=R.sample(18+selection*37,-26+selection*13);
        const target=R.sample(63+selection*52,4);
        wanted.set(orbit.x,orbit.y+8+10*(1-selection),orbit.z);look.set(target.x,target.y+3,target.z);
      }else{
        const lean=camLane+Math.sin(t*73)*(c.boost?.13:c.spin?.09:0);
        const depth=portrait?8.1:7.9, cameraY=portrait?4.6:3.75;
        const base=R.sample(c.s-depth,R.clamp(lean,-8.7,8.7));
        wanted.set(base.x,base.y+cameraY+karts[0].g.position.y*.23,base.z);
        look.set(up.x,up.y+(portrait?1.8:1.55),up.z);
      }
      const fov=(portrait?72:59)+(c.boost>0?6:0)+c.speed*.048;
      if(mode==="intro"||!chaseReady){
        camera.position.copy(wanted);chaseLook.copy(look);camera.fov=fov;chaseRoll=0;chaseReady=mode==="race";
      }else{
        camera.position.lerp(wanted,1-Math.exp(-dt*18));
        chaseLook.lerp(look,1-Math.exp(-dt*12));
        camera.fov+=(fov-camera.fov)*(1-Math.exp(-dt*9));
        chaseRoll+=(c.steer*.035+c.drift*.025-chaseRoll)*(1-Math.exp(-dt*9));
      }
      camera.lookAt(chaseLook);camera.rotateZ(chaseRoll);camera.updateProjectionMatrix();
      sky.material.uniforms.heading.value=p.heading;
      render(scene,camera,t,c.boost>0?1:c.speed/95,1);
    }
    return {draw,ready:Promise.all(loads)};
  }
  globalThis.ViceCircuit={create};
})();
