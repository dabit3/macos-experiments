(() => {
  "use strict";
  const vertex = `#version 300 es
  precision highp float;
  layout(location=0) in vec3 point;
  layout(location=1) in vec3 normal;
  layout(location=2) in vec3 paint;
  uniform vec2 camera, viewport, right, down, center, heading;
  uniform vec4 suspension, wheel;
  uniform float size;
  out vec3 surface, norm, tint;
  mat2 rotation(float a) {
    float c=cos(a), s=sin(a);
    return mat2(c,s,-s,c);
  }
  void main() {
    vec3 p=point, n=normal;
    if (wheel.w > 0.) {
      p.xz=rotation(wheel.z)*p.xz;
      n.xz=rotation(wheel.z)*n.xz;
      p.xy=rotation(suspension.w)*p.xy+wheel.xy;
      n.xy=rotation(suspension.w)*n.xy;
      p.z+=.181;
    } else {
      p.yz=rotation(suspension.x)*p.yz; n.yz=rotation(suspension.x)*n.yz;
      p.xz=rotation(suspension.y)*p.xz; n.xz=rotation(suspension.y)*n.xz;
      p.z+=suspension.z;
    }
    mat2 yaw=mat2(heading,vec2(-heading.y,heading.x));
    p.xy=yaw*p.xy;
    n.xy=yaw*n.xy;
    surface=vec3(center+p.xy*size,p.z*size);
    norm=n; tint=paint;
    vec2 delta=surface.xy-camera;
    vec2 screen=vec2(dot(delta,right),dot(delta,down)-surface.z*.83)/viewport;
    float depth=-(dot(delta,down)+surface.z*.9)/viewport.y;
    gl_Position=vec4(screen.x*2.,-screen.y*2.,depth,1.);
  }`;
  const fragment = `#version 300 es
  precision highp float;
  in vec3 surface,norm,tint;
  uniform int count;
  uniform vec4 lightPos[9], lightColor[9];
  uniform vec2 lightDir[9];
  uniform float dusk;
  out vec4 outColor;
  void main() {
    vec3 n=normalize(norm);
    vec3 eye=normalize(vec3(0.,.58,.815));
    float key=dot(n,normalize(vec3(-.57,-.41,.83)));
    float ramp=.66+.22*smoothstep(-.27,-.12,key)+.29*smoothstep(.37,.51,key);
    vec3 shaded=tint*mix(vec3(.88,.88,1.0),vec3(.61,.62,.77),dusk)*ramp;
    shaded+=tint*vec3(.18,.26,.35)*pow(max(0.,1.-abs(dot(eye,n))),2.6);
    for(int i=0;i<9;i++) {
      if(i>=count) break;
      vec2 ray=lightPos[i].xy-surface.xy;
      float d=length(ray), range=lightPos[i].z;
      if(d>=range) continue;
      float beam=lightPos[i].w>0. ? smoothstep(lightPos[i].w,.96,dot(-ray/max(d,.01),lightDir[i])) : 1.;
      vec3 l=normalize(vec3(ray,46.-surface.z));
      float diffuse=smoothstep(-.12,.57,dot(n,l));
      float polish=pow(max(0.,dot(n,normalize(l+eye))),17.);
      float falloff=1.-d/range;
      shaded+=lightColor[i].rgb*lightColor[i].a*falloff*falloff*beam*
        (tint*(.07+.28*diffuse)+.096*polish);
    }
    outColor=vec4(shaded,1.);
  }`;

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
      this.u=Object.fromEntries(("camera viewport right down center heading suspension wheel size count lightPos lightColor lightDir dusk")
        .split(" ").map(k=>[k,gl.getUniformLocation(this.program,k)]));
      this.bodies=OCEAN_MESHES.map(({vertices,indices,wheels})=>
        ({...this.upload(decode(vertices,Float32Array),decode(indices,Uint32Array)),wheels}));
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
    lights(v,dusk,{pos,color,dir}) {
      const {gl,u}=this;
      gl.useProgram(this.program);
      gl.uniform2f(u.camera,v.x,v.y);
      gl.uniform2f(u.viewport,v.width,v.height);
      gl.uniform2f(u.right,v.rx,v.ry);
      gl.uniform2f(u.down,v.dx,v.dy);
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
      gl.uniform2f(u.center,car.x,car.y);
      gl.uniform2f(u.heading,Math.cos(a),Math.sin(a));
      gl.uniform1f(u.size,size);
      gl.uniform4f(u.wheel,0,0,0,0);
      gl.uniform4f(u.suspension,roll,pitch,bounce,0);
      gl.bindVertexArray(body.vao);
      gl.drawElements(gl.TRIANGLES,body.count,gl.UNSIGNED_INT,0);
      gl.bindVertexArray(tire.vao);
      for(const [x,y,front] of body.wheels) {
        gl.uniform4f(u.wheel,x,y,spin,1);
        gl.uniform4f(u.suspension,0,0,0,front>0 ? steer : 0);
        gl.drawElements(gl.TRIANGLES,tire.count,gl.UNSIGNED_INT,0);
      }
      gl.bindVertexArray(null);
      gl.disable(gl.DEPTH_TEST);
    }
  }
  globalThis.ViceKartMeshes=KartMeshes;
})();
