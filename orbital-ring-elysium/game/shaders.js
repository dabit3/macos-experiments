export const vertex = `#version 300 es
precision highp float;
in vec2 aCorner;
uniform vec4 uRect, uView, uUV;
uniform vec2 uRot;
out vec2 vLocal, vWorld, vUV;
void main() {
  vLocal = aCorner;
  vec2 local = (aCorner - .5) * uRect.zw;
  vWorld = uRect.xy + vec2(local.x*uRot.x-local.y*uRot.y, local.x*uRot.y+local.y*uRot.x);
  vec2 screen = (vWorld-uView.xy)/uView.zw;
  gl_Position = vec4(screen*vec2(2.,-2.)+vec2(-1.,1.),0.,1.);
  vUV = mix(uUV.xy,uUV.zw,aCorner);
}`;

export const fragment = `#version 300 es
precision highp float;
in vec2 vLocal, vWorld, vUV;
uniform vec4 uTint;
uniform vec2 uRot;
uniform float uMode;
uniform sampler2D uAlbedo, uNormal;
uniform vec4 uLight[8];
uniform vec3 uColor[8];
out vec4 outColor;
void main() {
  if (uMode > .5) {
    float r = length((vLocal-.5)*2.);
    float mask = 1.;
    if (uMode < 1.5) mask = 1.-smoothstep(.82,1.,r);
    else if (uMode < 2.5) mask = smoothstep(.78,.91,r)*(1.-smoothstep(.94,1.,r));
    else if (uMode < 3.5) mask = pow(max(0.,1.-r),2.);
    outColor = vec4(uTint.rgb, uTint.a*mask);
    return;
  }
  vec4 albedo = texture(uAlbedo,vUV);
  if (albedo.a < .015) discard;
  vec3 n = texture(uNormal,vUV).rgb*2.-1.;
  n = normalize(vec3(n.x*uRot.x+n.y*uRot.y,n.x*uRot.y-n.y*uRot.x,max(.18,n.z)));
  vec3 light = mix(vec3(.88,.78,.68),vec3(.78,.85,.90),smoothstep(900.,1140.,vWorld.x));
  for (int i=0;i<8;i++) {
    if (uLight[i].w <= 0.) break;
    vec2 delta = uLight[i].xy-vWorld;
    float radius = uLight[i].z;
    float d2 = dot(delta,delta);
    if (d2 >= radius*radius) continue;
    float falloff = 1.-sqrt(d2)/radius;
    light += uColor[i]*falloff*falloff*uLight[i].w*(.2+.8*max(0.,dot(n,normalize(vec3(delta,85.)))));
  }
  outColor = vec4(albedo.rgb*uTint.rgb*light,albedo.a*uTint.a);
}`;
