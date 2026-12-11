(function () {
  "use strict";
  const { W,H,ITEMS,ROUTE } = Sunset;
  const files = ["district","outrider","interceptor","bruiser","enforcer","drift","boost","ram","pulse"];
  const rgb = h => [1,3,5].map(i => parseInt(h.slice(i,i+2),16)/255);
  const markerColors = Object.fromEntries(Object.entries(ITEMS).map(([k,v])=>[k,rgb(v.color)]));
  const effectColors = {drift:rgb("#ff8d4e"),boost:rgb("#63f5d0"),ram:rgb("#ff7768"),pulse:rgb("#b281ee")};
  const clamp = (x,a,b) => Math.max(a,Math.min(b,x));
  function load(url) {
    return new Promise((resolve,reject)=>{
      const im = new Image();
      im.onload = () => resolve(im);
      im.onerror = () => reject(new Error("Cannot load " + url));
      im.src = globalThis.SUNSET_IMAGES?.[url] || url;
    });
  }

  const vertex = `#version 300 es
    in vec2 a;
    uniform vec4 uBox, uFrame;
    uniform vec4 uView;
    out vec2 uv, point;
    void main(){
      point=uBox.xy+a*uBox.zw;
      vec2 screen=(point-uView.xy)/uView.zw;
      gl_Position=vec4(screen.x*2.-1.,1.-screen.y*2.,0.,1.);
      uv=uFrame.xy+a*uFrame.zw;
    }`;
  const fragment = `#version 300 es
    precision highp float;
    in vec2 uv, point;
    out vec4 pixel;
    uniform sampler2D uArt,uNorm;
    uniform vec4 uLights[8];
    uniform vec3 uColors[8];
    uniform float uPaint,uEmissive;
    void main(){
      vec4 art=texture(uArt,uv);
      if(art.a<.25) discard;
      vec3 n=normalize(texture(uNorm,uv).rgb*2.-1.+vec3(0.,0.,.16));
      n.y=-n.y;
      vec3 color=art.rgb;
      float mask=smoothstep(.03,.22,color.r-color.b)*smoothstep(.06,.48,color.r);
      if(uPaint==1.) color=mix(color,vec3(color.g*.8,color.r*.91,color.r*.76),mask);
      if(uPaint==2.) color=mix(color,vec3(color.r*.8,color.g*.81,color.r*.99),mask);
      vec3 light=vec3(.84,.81,.85)+max(0.,dot(n,vec3(-.35,-.42,.83)))*vec3(.17,.12,.09);
      vec3 shine=vec3(0.);
      for(int i=0;i<8;i++){
        vec4 p=uLights[i];
        vec2 d=p.xy-floor(point);
        float edge=1.-clamp(length(d)/max(1.,p.z),0.,1.);
        float lambert=.19+.81*max(0.,dot(n,normalize(vec3(d,24.))));
        light+=uColors[i]*edge*edge*lambert*p.w;
        shine+=uColors[i]*edge*edge*lambert*p.w*.11;
      }
      pixel=vec4(mix(color*light+shine,color*1.17,uEmissive),art.a);
    }`;

  async function create(canvas,ink,mapCanvas) {
    const gl = canvas.getContext("webgl2",{alpha:false,antialias:false});
    if(!gl) throw new Error("WebGL 2 is required. Enable graphics acceleration or try another modern browser.");
    const shader = (type,source)=>{
      const sh=gl.createShader(type);
      gl.shaderSource(sh,source); gl.compileShader(sh);
      if(!gl.getShaderParameter(sh,gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
      return sh;
    };
    const program=gl.createProgram();
    gl.attachShader(program,shader(gl.VERTEX_SHADER,vertex));
    gl.attachShader(program,shader(gl.FRAGMENT_SHADER,fragment));
    gl.linkProgram(program);
    if(!gl.getProgramParameter(program,gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    const attr=gl.getAttribLocation(program,"a");
    const buf=gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER,buf);
    gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([0,0,1,0,0,1,1,1]),gl.STATIC_DRAW);
    gl.enableVertexAttribArray(attr); gl.vertexAttribPointer(attr,2,gl.FLOAT,false,0,0);
    const uniforms=Object.fromEntries(["uBox","uFrame","uView","uArt","uNorm","uPaint","uEmissive","uLights[0]","uColors[0]"].map(k=>[k,gl.getUniformLocation(program,k)]));
    gl.uniform1i(uniforms.uArt,0); gl.uniform1i(uniforms.uNorm,1);
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
    gl.clearColor(.06,.052,.083,1);
    function texture(im) {
      const tex=gl.createTexture();
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D,tex);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,im);
      for(const [p,v] of [[gl.TEXTURE_MIN_FILTER,gl.NEAREST],[gl.TEXTURE_MAG_FILTER,gl.NEAREST],
                          [gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE],[gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE]])gl.texParameteri(gl.TEXTURE_2D,p,v);
      return tex;
    }
    const assets=Object.fromEntries(await Promise.all(files.map(async name=>{
      const pair=await Promise.all([load("assets/"+name+".png"),load("assets/"+name+"_normal.png")]);
      return [name,pair.map(texture)];
    })));
    const ctx=ink.getContext("2d"), mini=mapCanvas.getContext("2d");
    const miniBg=document.createElement("canvas"), mc=miniBg.getContext("2d");
    const boundaries=[];
    const { cell,surfaces,legend }=MAP;
    miniBg.width=mapCanvas.width; miniBg.height=mapCanvas.height;
    const mw=miniBg.width/W,mh=miniBg.height/H;
    surfaces.forEach((row,y)=>row.forEach((v,x)=>{
      const drive=!!legend[v];
      mc.fillStyle=v==="water"?"#3d8188":v==="beach"?"#ad876e":drive?"#625266":"#2e2a3e";
      mc.fillRect(Math.floor(x*cell*mw),Math.floor(y*cell*mh),Math.ceil(cell*mw),Math.ceil(cell*mh));
      if(drive){
        if(!legend[row[x-1]]) boundaries.push([x*cell,y*cell,1,cell]);
        if(!legend[row[x+1]]) boundaries.push([(x+1)*cell-1,y*cell,1,cell]);
        if(!legend[surfaces[y-1]?.[x]]) boundaries.push([x*cell,y*cell,cell,1]);
        if(!legend[surfaces[y+1]?.[x]]) boundaries.push([x*cell,(y+1)*cell-1,cell,1]);
      }
    }));
    let vw=600,vh=340,cx=0,cy=0, snapCamera=true;
    function resize() {
      const {clientWidth:w,clientHeight:h}=canvas;
      if(!w||!h)return;
      const ratio=Math.max(w/750,h/(w<h?440:520));
      vw=canvas.width=ink.width=Math.max(1,Math.round(w/ratio));
      vh=canvas.height=ink.height=Math.max(1,Math.round(h/ratio));
      gl.viewport(0,0,vw,vh);
      snapCamera=true;
    }
    function draw(name,x,y,w,h,i=0,n=1,paint=0,emissive=0) {
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D,assets[name][0]);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D,assets[name][1]);
      gl.uniform4f(uniforms.uBox,Math.round(x),Math.round(y),w,h);
      gl.uniform4f(uniforms.uFrame,i/n,0,1/n,1);
      gl.uniform1f(uniforms.uPaint,paint); gl.uniform1f(uniforms.uEmissive,emissive);
      gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
    }
    function vehicle(c,kind,paint=0) {
      const i=((Math.round(c.a*4/Math.PI)%8)+8)%8;
      const d=kind==="bruiser"?59:55;
      draw(kind,c.x-d/2,c.y-d/2-3,d,d,i,8,paint,c.flash>0?.45:0);
    }
    function label(text,x,y,color) {
      ctx.font="bold 9px monospace";ctx.textAlign="center";
      const w=Math.ceil(ctx.measureText(text).width)+10;
      ctx.fillStyle="#1c1829";ctx.fillRect(Math.round(x-w/2),Math.round(y-9),w,13);
      ctx.fillStyle=color;ctx.fillText(text,Math.round(x),Math.round(y));
    }
    function ring(x,y,r,color,t) {
      ctx.strokeStyle=color;ctx.lineWidth=2;ctx.setLineDash([5,4]);ctx.lineDashOffset=-t*19;
      ctx.beginPath();ctx.ellipse(Math.round(x),Math.round(y),r,r*.8,0,0,Math.PI*2);ctx.stroke();ctx.setLineDash([]);
    }
    function render(s,dt) {
      const p=s.p;
      const nx=clamp(p.x-vw/2+p.vx*.19,0,W-vw);
      const ny=clamp(p.y-vh*(vw<360?.47:.52)+p.vy*.12,0,H-vh);
      cx=snapCamera?nx:cx+(nx-cx)*Math.min(1,dt*6);
      cy=snapCamera?ny:cy+(ny-cy)*Math.min(1,dt*6);
      snapCamera=false;
      const x0=Math.round(cx),y0=Math.round(cy);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform4f(uniforms.uView,x0,y0,vw,vh);
      const lights=[],colors=[];
      function light(x,y,r,power,color) {
        if(lights.length<32){lights.push(x,y,r,power);colors.push(...color);}
      }
      const a=p.a;
      light(p.x+Math.cos(a)*33-Math.sin(a)*8,p.y+Math.sin(a)*33+Math.cos(a)*8,64,1.7,[1,.83,.58]);
      light(p.x+Math.cos(a)*33+Math.sin(a)*8,p.y+Math.sin(a)*33-Math.cos(a)*8,64,1.7,[1,.83,.58]);
      const garage=s.map.zones.garage;
      light(garage.x,garage.y,72,2.2,markerColors.garage);
      if(s.active && s.active.kind==="sprint") {
        const [x,y]=ROUTE[s.active.gate]||ROUTE.at(-1);
        light(x,y,80,1.7,markerColors.sprint);
      }
      for(const fx of s.effects.slice(-3).reverse())light(fx.x,fx.y,62,2.4*(1-fx.age/.64),effectColors[fx.id]);
      for(const e of s.enemies)light(e.x,e.y,48,.95,e.kind==="enforcer"?[.24,.66,1]:[1,.27,.49]);
      while(lights.length<32)light(0,0,0,0,[0,0,0]);
      gl.uniform4fv(uniforms["uLights[0]"],lights);
      gl.uniform3fv(uniforms["uColors[0]"],colors);
      draw("district",0,0,W,H);
      for(const e of [...s.enemies].sort((a,b)=>a.y-b.y))vehicle(e,e.kind);
      vehicle(p,"outrider",s.paint);
      for(const v of s.effects) {
        const i=Math.min(5,Math.floor(v.age/.64*6));
        const d=v.id==="pulse"?146:v.id==="ram"?102:78;
        draw(v.id,v.x-d/2,v.y-d*.32,d,d*.67,i,6,0,.75);
      }
      ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,vw,vh);
      ctx.translate(-x0,-y0);
      ctx.fillStyle="#fed8aa3d";
      for(const b of boundaries)ctx.fillRect(...b);
      for(const t of s.marks) {
        ctx.fillStyle=t.age<1?"#3321399c":"#33213961";
        const dx=Math.sin(t.a)*5,dy=Math.cos(t.a)*5;
        ctx.fillRect(Math.round(t.x+dx),Math.round(t.y-dy),3,2);
        ctx.fillRect(Math.round(t.x-dx),Math.round(t.y+dy),3,2);
      }
      for(const [id,v] of Object.entries(ITEMS)) {
        if(s.done[id]||s.active&&s.active.kind===id)continue;
        const pos=s.map.zones[id],x=pos.x,y=pos.y;
        ring(x,y,23,v.color,s.time);
        label(id==="garage"?"◈ GARAGE":id.toUpperCase(),x,y-26,v.color);
      }
      const active=s.active;
      if(active?.kind==="sprint") {
        const [x,y]=ROUTE[active.gate]||ROUTE.at(-1);
        ring(x,y,28,ITEMS.sprint.color,s.time);
        label(`CHECKPOINT ${active.gate+1}/${ROUTE.length}`,x,y-31,ITEMS.sprint.color);
      } else if(active?.kind==="enforcer") {
        const {x,y}=s.map.zones.enforcer;
        ring(x,y,65,ITEMS.enforcer.color,s.time);
        label("HOLD TURF",x,y-56,ITEMS.enforcer.color);
      }
      for(const e of s.enemies) {
        ctx.fillStyle="#281b2e";ctx.fillRect(Math.round(e.x-12),Math.round(e.y-21),24,3);
        ctx.fillStyle=e.frozen?"#9af0cf":"#ff748b";ctx.fillRect(Math.round(e.x-12),Math.round(e.y-21),Math.ceil(e.hp/e.maxHp*24),2);
      }
      ctx.fillStyle="#fff5d0";
      ctx.fillRect(Math.round(p.x)-2,Math.round(p.y)-23,5,2);
      ctx.fillRect(Math.round(p.x)-1,Math.round(p.y)-21,3,1);
      mini.drawImage(miniBg,0,0);
      for(const [id,v] of Object.entries(ITEMS)) {
        const {x,y}=s.map.zones[id];
        mini.fillStyle=s.done[id]?"#85d6a6":v.color;
        mini.fillRect(Math.round(x*mw)-2,Math.round(y*mh)-2,5,5);
      }
      if(s.active?.kind==="sprint") {
        const [x,y]=ROUTE[s.active.gate]||ROUTE.at(-1);
        mini.fillStyle="#ffae63";mini.fillRect(Math.round(x*mw)-2,Math.round(y*mh)-2,5,5);
      }
      mini.fillStyle="#fff8de";mini.fillRect(Math.round(p.x*mw)-1,Math.round(p.y*mh)-1,3,3);
    }
    resize();
    return {resize,render,reset:()=>{snapCamera=true;}};
  }
  globalThis.SunsetRender={create};
})();
