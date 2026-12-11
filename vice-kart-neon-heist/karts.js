(() => {
  "use strict";
  const vertex = `#version 300 es
  precision highp float;
  precision highp int;
  layout(location=0) in vec3 point;
  layout(location=1) in vec3 normal;
  layout(location=2) in vec3 paint;
  uniform vec2 camera, viewport, right, down, center, heading;
  uniform vec2 elevation;
  uniform vec4 suspension, wheel;
  uniform float size, ink, headTurn;
  uniform int part;
  out vec3 surface, norm, tint, local;
  mat2 rotation(float a) {
    float c=cos(a), s=sin(a);
    return mat2(c,s,-s,c);
  }
  void main() {
    vec3 p=point, n=normal;
    local=point;
    if (part == 3) {
      p.xz=rotation(wheel.z)*p.xz;
      n.xz=rotation(wheel.z)*n.xz;
      p.xy=rotation(suspension.w)*p.xy+wheel.xy;
      n.xy=rotation(suspension.w)*n.xy;
      p.z+=.181;
    } else {
      if (part == 2) {
        p.xy=rotation(headTurn)*p.xy+vec2(-.145,0.);
        n.xy=rotation(headTurn)*n.xy;
      }
      p.yz=rotation(suspension.x)*p.yz; n.yz=rotation(suspension.x)*n.yz;
      p.xz=rotation(suspension.y)*p.xz; n.xz=rotation(suspension.y)*n.xz;
      p.z+=suspension.z;
    }
    p+=normalize(n)*ink;
    mat2 yaw=mat2(heading,vec2(-heading.y,heading.x));
    p.xy=yaw*p.xy;
    n.xy=yaw*n.xy;
    surface=vec3(center+p.xy*size,p.z*size);
    norm=n; tint=paint;
    vec2 delta=center-camera, offset=surface.xy-center;
    float across=dot(offset,right), along=dot(offset,down);
    vec2 screen=vec2(dot(delta,right)+across,dot(delta,down)+along*elevation.x-surface.z*elevation.y)/viewport;
    float depth=-(dot(delta,down)+along*elevation.y+surface.z*elevation.x)/viewport.y+ink*.14;
    gl_Position=vec4(screen.x*2.,-screen.y*2.,depth,1.);
  }`;
  const fragment = `#version 300 es
  precision highp float;
  precision highp int;
  in vec3 surface,norm,tint,local;
  uniform int count;
  uniform vec4 lightPos[9], lightColor[9];
  uniform vec2 lightDir[9];
  uniform float dusk, ink;
  uniform vec2 down,elevation;
  uniform int part, skin;
  out vec4 outColor;
  void main() {
    if (ink>0.) {
      outColor=vec4(.032,.023,.063,1.);
      return;
    }
    vec3 n=normalize(norm);
    vec3 pigment=tint;
    if (part==0) {
      if (skin==4) {
        if (local.z>.39 && (n.z<.57 || local.x>.28)) pigment=vec3(.10,.18,.29);
        if (local.x>.43 && n.z>.30) pigment=vec3(.085,.19,.34);
      } else {
        float band=abs(local.y);
        float stripe=skin==0 || skin==3 ? abs(band-.054) : band;
        if (local.x>.20 && stripe<.032 && n.z>.32) pigment=vec3(.94,.87,.65);
        if (local.z<.135 && n.z<.53) pigment=vec3(.115,.12,.19);
        if (local.x>.40 && n.x>.42 && band>.17 && band<.30) pigment=vec3(.77,.97,1.);
      }
    }
    vec3 eye=vec3(down*elevation.y,elevation.x);
    float key=dot(n,normalize(vec3(-.57,-.41,.83)));
    float ramp=.62+.26*smoothstep(-.18,-.10,key)+.27*smoothstep(.48,.56,key);
    vec3 shaded=pigment*mix(vec3(.95,.92,1.0),vec3(.68,.72,.86),dusk)*ramp;
    shaded+=pigment*vec3(.21,.28,.38)*pow(max(0.,1.-abs(dot(eye,n))),2.6);
    for(int i=0;i<9;i++) {
      if(i>=count) break;
      vec2 ray=lightPos[i].xy-surface.xy;
      float d=length(ray), range=lightPos[i].z;
      if(d>=range) continue;
      float beam=lightPos[i].w>0. ? smoothstep(lightPos[i].w,.96,dot(-ray/max(d,.01),lightDir[i])) : 1.;
      vec3 l=normalize(vec3(ray,46.-surface.z));
      float diffuse=smoothstep(-.12,.57,dot(n,l));
      float polish=smoothstep(.89,.95,dot(n,normalize(l+eye)));
      float falloff=1.-d/range;
      shaded+=lightColor[i].rgb*lightColor[i].a*falloff*falloff*beam*
        (pigment*(.07+.25*diffuse)+(part==3 ? .048 : .14)*polish);
    }
    outColor=vec4(shaded,1.);
  }`;

  function details(skin,head=false) {
    const vertices=[], indices=[], rows=12, cols=20;
    const warm=[.87,.79,.60], metal=[.29,.37,.45], dark=[.10,.14,.22];
    const suits=[[.10,.61,.60],[.76,.20,.105],[.93,.55,.09],[.52,.23,.71]];
    function piece(x,y,z,rx,ry,rz,color,shape=1,visor=false) {
      const offset=vertices.length/9;
      const curve=v=>Math.sign(v)*Math.pow(Math.abs(v),shape);
      for(let j=0;j<=rows;j++) for(let i=0;i<cols;i++) {
        const a=i*Math.PI*2/cols,b=j*Math.PI/rows;
        const n=[Math.sin(b)*Math.cos(a),Math.sin(b)*Math.sin(a),Math.cos(b)];
        const [px,py,pz]=n.map(curve);
        const badge=visor && px>.14 && pz>-.36 && pz<.32;
        const paint=badge ? (pz>.15 ? [.28,.61,.71] : [.08,.21,.31]) : visor && Math.abs(py)<.23 ? warm : color;
        vertices.push(x+px*rx,y+py*ry,z+pz*rz,...n,...paint);
        if(j<rows) {
          const u=offset+j*cols+i,v=offset+j*cols+(i+1)%cols;
          indices.push(u,u+cols,v,v,u+cols,v+cols);
        }
      }
    }
    if(head) {
      piece(0,0,.485,.154,.142,.149,suits[skin],.88,true);
    } else if(skin===4) {
      piece(-.02,0,.723,.087,.283,.043,dark,.32);
      piece(-.02,-.125,.76,.072,.112,.042,[.09,.65,1.],.32);
      piece(-.02,.125,.76,.072,.112,.042,[1.,.17,.24],.32);
    } else {
      piece(-.16,0,.27,.155,.175,.18,dark,.56);
      piece(-.13,0,.34,.125,.168,.134,suits[skin],.69);
      for(const side of [-1,1]) {
        piece(.04,side*.134,.32,.158,.045,.05,suits[skin]);
        piece(.16,side*.102,.343,.059,.038,.042,warm);
        piece(-.68,side*.213,.33,.067,.044,.173,metal,.55);
        piece(-.705,side*.466,.495,.139,.026,.087,skin===0||skin===3 ? metal : warm,.42);
      }
      piece(-.72,0,.49,.141,.47,.038,skin===0||skin===3 ? metal : warm,.32);
      piece(.18,0,.323,.038,.14,.068,dark,.52);
    }
    return [new Float32Array(vertices),new Uint32Array(indices)];
  }

  function tireMesh() {
    const vertices=[], indices=[], segments=24;
    const rings=[
      [-.112,.001,[.27,.31,.36]],[-.109,.063,[.19,.22,.26]],[-.105,.111,[.48,.50,.55]],
      [-.101,.139,[.21,.25,.30]],[-.084,.175,[.075,.081,.098]],
      [-.051,.181,[.12,.132,.153]],[.051,.181,[.12,.132,.153]],
      [.084,.175,[.075,.081,.098]],[.101,.139,[.21,.25,.30]],
      [.105,.111,[.48,.50,.55]],[.109,.063,[.19,.22,.26]],[.112,.001,[.27,.31,.36]]
    ];
    for(let j=0;j<rings.length;j++) {
      const [y,r,color]=rings[j];
      const a=rings[Math.max(0,j-1)], b=rings[Math.min(j+1,rings.length-1)];
      const d=Math.hypot(b[0]-a[0],b[1]-a[1]), rad=(b[0]-a[0])/d, lat=(a[1]-b[1])/d;
      for(let i=0;i<segments;i++) {
        const theta=i*Math.PI*2/segments, c=Math.cos(theta), s=Math.sin(theta);
        const tread= j===5 || j===6 ? (i%2 ? .68 : 1.12) : j===2 || j===9 ? (i%4===0 ? 1.26 : .79) : 1;
        vertices.push(r*c,y,r*s,rad*c,lat,rad*s,...color.map(channel=>channel*tread));
        if(j) {
          const a=(j-1)*segments+i,b=(j-1)*segments+(i+1)%segments;
          indices.push(a,a+segments,b,b,a+segments,b+segments);
        }
      }
    }
    return [new Float32Array(vertices),new Uint32Array(indices)];
  }

  function decode(b64, type) {
    return new type(Uint8Array.from(atob(b64),letter=>letter.charCodeAt(0)).buffer);
  }

  class KartMeshes {
    constructor(gl, compile) {
      this.gl=gl;
      this.program=compile(gl,vertex,fragment);
      this.u=Object.fromEntries(("camera viewport right down center heading suspension wheel size count lightPos lightColor lightDir dusk ink part skin headTurn elevation")
        .split(" ").map(k=>[k,gl.getUniformLocation(this.program,k)]));
      this.bodies=OCEAN_MESHES.map(({vertices,indices,wheels},skin)=>
        ({...this.upload(decode(vertices,Float32Array),decode(indices,Uint32Array)),wheels,
          trim:this.upload(...details(skin)),head:skin===4 ? null : this.upload(...details(skin,true))}));
      this.tire=this.upload(...tireMesh());
    }
    upload(vertices,indices) {
      const {gl}=this;
      const vao=gl.createVertexArray();
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER,vertices,gl.STATIC_DRAW);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,gl.createBuffer());
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,indices,gl.STATIC_DRAW);
      for(let i=0;i<3;i++) {
        gl.enableVertexAttribArray(i);
        gl.vertexAttribPointer(i,3,gl.FLOAT,false,36,12*i);
      }
      gl.bindVertexArray(null);
      return {vao,count:indices.length};
    }
    lights(v,dusk,{pos,color,dir},ceremony) {
      const {gl,u}=this;
      gl.useProgram(this.program);
      gl.uniform2f(u.camera,v.x,v.y);
      gl.uniform2f(u.viewport,v.width,v.height);
      gl.uniform2f(u.right,v.rx,v.ry);
      gl.uniform2f(u.down,v.dx,v.dy);
      const pitch=ceremony ? .62 : .79;
      gl.uniform2f(u.elevation,pitch,Math.sqrt(1-pitch*pitch));
      this.zoom=v.zoom;
      gl.uniform1f(u.dusk,dusk);
      gl.uniform1i(u.count,dir.length/2);
      gl.uniform4fv(u.lightPos,pos);
      gl.uniform4fv(u.lightColor,color);
      gl.uniform2fv(u.lightDir,dir);
    }
    draw(car, size, yaw, {roll,pitch,bounce,steer,spin}) {
      const {gl,u,tire}=this, body=this.bodies[car.skin], a=car.angle+yaw;
      gl.useProgram(this.program);
      gl.enable(gl.DEPTH_TEST);
      gl.frontFace(gl.CW);
      gl.uniform2f(u.center,car.x,car.y);
      gl.uniform2f(u.heading,Math.cos(a),Math.sin(a));
      gl.uniform1f(u.size,size);
      gl.uniform1i(u.skin,car.skin);
      gl.uniform1f(u.headTurn,steer*.66+yaw*.32);
      const drawMesh=(mesh,part)=>{
        gl.uniform1i(u.part,part);
        gl.bindVertexArray(mesh.vao);
        gl.drawElements(gl.TRIANGLES,mesh.count,gl.UNSIGNED_INT,0);
      };
      const inkWidth=.03+(.017-.03)*Math.min(1,Math.max(0,(size*this.zoom-35)/83));
      for(const ink of [inkWidth,0]) {
        gl.uniform1f(u.ink,ink);
        if (ink) { gl.enable(gl.CULL_FACE); gl.cullFace(gl.FRONT); }
        else gl.disable(gl.CULL_FACE);
        gl.uniform4f(u.suspension,roll,pitch,bounce,0);
        drawMesh(body,0);
        drawMesh(body.trim,1);
        if (body.head) drawMesh(body.head,2);
        for(const [x,y,front] of body.wheels) {
          gl.uniform4f(u.wheel,x,y,spin,1);
          gl.uniform4f(u.suspension,0,0,0,front>0 ? steer : 0);
          drawMesh(tire,3);
        }
      }
      gl.cullFace(gl.BACK);
      gl.frontFace(gl.CCW);
      gl.bindVertexArray(null);
      gl.disable(gl.DEPTH_TEST);
    }
  }
  globalThis.ViceKartMeshes=KartMeshes;
})();
