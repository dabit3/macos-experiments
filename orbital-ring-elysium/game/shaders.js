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
uniform float uAdvanced;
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
  if (uAdvanced > .5) {
    float ward = smoothstep(1000.,1180.,vWorld.x);
    vec3 reflected = reflect(normalize(vec3(-.3,.4,-1.)),n);
    float sheen = pow(max(0.,reflected.z),18.) * ward;
    light += vec3(.19,.35,.42) * sheen;
  }
  outColor = vec4(albedo.rgb*uTint.rgb*light,albedo.a*uTint.a);
}`;

export const screenVertex = `#version 300 es
precision highp float;
in vec2 aCorner;
out vec2 screenUV;
void main() {
  screenUV = aCorner;
  gl_Position = vec4(aCorner*2.-1.,0.,1.);
}`;

export const screenFragment = `#version 300 es
precision highp float;
in vec2 screenUV;
uniform sampler2D uScene;
uniform vec2 uPixel;
uniform vec2 uLamp;
uniform vec4 uPlasma;
uniform float uTime, uWard, uTier;
out vec4 outColor;

vec3 bright(vec2 uv) {
  vec3 rgb = texture(uScene,uv).rgb;
  return max(vec3(0.),rgb-.64);
}

void main() {
  vec2 uv = screenUV;
  vec2 rel = uv-uPlasma.xy;
  float wave = sin(dot(rel,rel)*220. - uTime*19.);
  uv += rel * wave * uPlasma.z * .22 * exp(-dot(rel,rel)*72.);
  vec3 rgb = texture(uScene,uv).rgb;
  vec2 d = uPixel*6.;
  vec3 glow = bright(uv)*.20;
  glow += (bright(uv+d*vec2(1.,0.))+bright(uv+d*vec2(-1.,0.))
          +bright(uv+d*vec2(0.,1.))+bright(uv+d*vec2(0.,-1.)))*.12;
  glow += (bright(uv+d)+bright(uv-d)+bright(uv+d*vec2(1.,-1.))+bright(uv+d*vec2(-1.,1.)))*.065;
  rgb += glow*.64;
  if (uTier > .8) {
    vec2 ray = uLamp-uv;
    vec3 shafts = vec3(0.);
    for (int i=1;i<=4;i++) shafts += bright(uv+ray*(float(i)*.1));
    rgb += shafts*.045*exp(-dot(ray,ray)*4.);
    vec2 grit = fract(uv*vec2(37.,24.));
    float smudge = 1.-smoothstep(0.,.17,length(grit-vec2(.41,.67)));
    rgb += glow*smudge*.13;
    if (all(greaterThanEqual(uLamp,vec2(0.))) && all(lessThanEqual(uLamp,vec2(1.)))) {
      vec3 source = bright(uLamp);
      float streak = exp(-abs(ray.y)*290.-abs(ray.x)*9.);
      vec2 echo = uv-(1.-uLamp)*.45-.275;
      rgb += source*(streak*.15+exp(-dot(echo,echo)*480.)*.035);
    }
  }
  rgb *= mix(vec3(1.05,.98,.91),vec3(.93,1.02,1.06),uWard);
  rgb *= 1.-.23*dot(screenUV-.5,screenUV-.5);
  rgb = rgb/(.77+rgb*.3);
  outColor = vec4(clamp(rgb,0.,1.),1.);
}`;

export const dustVertex = `#version 300 es
precision highp float;
in vec2 aCorner;
uniform vec4 uView;
uniform float uTime;
out vec2 grainUV;
out vec4 grainColor;
float hash(float x) { return fract(sin(x*103.19)*43758.5453); }
void main() {
  float seed = float(gl_InstanceID)+1.;
  vec2 start = vec2(hash(seed),hash(seed+419.));
  vec2 speed = vec2(.008+hash(seed+753.)*.027,-.013-hash(seed+17.)*.02);
  vec2 p = fract(start+speed*uTime);
  vec2 world = p*vec2(2048.,896.);
  float size = .7+hash(seed+234.)*2.4;
  vec2 q = (world + (aCorner-.5)*size-uView.xy)/uView.zw;
  gl_Position = vec4(q*vec2(2.,-2.)+vec2(-1.,1.),0.,1.);
  grainUV = aCorner;
  float ward = smoothstep(960.,1120.,world.x);
  vec3 color = mix(vec3(1.,.57,.24),vec3(.53,.9,1.),ward);
  float light = .4 + .6 * exp(-abs(world.x-995.)/440.);
  grainColor = vec4(color, (.12+.31*hash(seed+272.))*(.7+.3*sin(seed+uTime))*light);
}`;

export const dustFragment = `#version 300 es
precision highp float;
in vec2 grainUV;
in vec4 grainColor;
out vec4 outColor;
void main() {
  outColor = vec4(grainColor.rgb,grainColor.a*(1.-smoothstep(.1,.5,length(grainUV-.5))));
}`;
