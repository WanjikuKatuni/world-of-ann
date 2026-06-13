// GLSL building blocks used by the companion + atmosphere.

// Classic Ashima 3D simplex noise (psrdnoise-free, public domain).
export const NOISE3D = /* glsl */`
vec3 mod289(vec3 x){return x-floor(x*(1.0/289.0))*289.0;}
vec4 mod289(vec4 x){return x-floor(x*(1.0/289.0))*289.0;}
vec4 permute(vec4 x){return mod289(((x*34.0)+1.0)*x);}
vec4 taylorInvSqrt(vec4 r){return 1.79284291400159-0.85373472095314*r;}
float snoise(vec3 v){
  const vec2 C=vec2(1.0/6.0,1.0/3.0);
  const vec4 D=vec4(0.0,0.5,1.0,2.0);
  vec3 i=floor(v+dot(v,C.yyy));
  vec3 x0=v-i+dot(i,C.xxx);
  vec3 g=step(x0.yzx,x0.xyz);
  vec3 l=1.0-g;
  vec3 i1=min(g.xyz,l.zxy);
  vec3 i2=max(g.xyz,l.zxy);
  vec3 x1=x0-i1+C.xxx;
  vec3 x2=x0-i2+C.yyy;
  vec3 x3=x0-D.yyy;
  i=mod289(i);
  vec4 p=permute(permute(permute(
      i.z+vec4(0.0,i1.z,i2.z,1.0))
    + i.y+vec4(0.0,i1.y,i2.y,1.0))
    + i.x+vec4(0.0,i1.x,i2.x,1.0));
  float n_=0.142857142857;
  vec3 ns=n_*D.wyz-D.xzx;
  vec4 j=p-49.0*floor(p*ns.z*ns.z);
  vec4 x_=floor(j*ns.z);
  vec4 y_=floor(j-7.0*x_);
  vec4 x=x_*ns.x+ns.yyyy;
  vec4 y=y_*ns.x+ns.yyyy;
  vec4 h=1.0-abs(x)-abs(y);
  vec4 b0=vec4(x.xy,y.xy);
  vec4 b1=vec4(x.zw,y.zw);
  vec4 s0=floor(b0)*2.0+1.0;
  vec4 s1=floor(b1)*2.0+1.0;
  vec4 sh=-step(h,vec4(0.0));
  vec4 a0=b0.xzyw+s0.xzyw*sh.xxyy;
  vec4 a1=b1.xzyw+s1.xzyw*sh.zzww;
  vec3 p0=vec3(a0.xy,h.x);
  vec3 p1=vec3(a0.zw,h.y);
  vec3 p2=vec3(a1.xy,h.z);
  vec3 p3=vec3(a1.zw,h.w);
  vec4 norm=taylorInvSqrt(vec4(dot(p0,p0),dot(p1,p1),dot(p2,p2),dot(p3,p3)));
  p0*=norm.x;p1*=norm.y;p2*=norm.z;p3*=norm.w;
  vec4 m=max(0.6-vec4(dot(x0,x0),dot(x1,x1),dot(x2,x2),dot(x3,x3)),0.0);
  m=m*m;
  return 42.0*dot(m*m,vec4(dot(p0,x0),dot(p1,x1),dot(p2,x2),dot(p3,x3)));
}
`;

// --- Companion core: a living, displaced, iridescent sphere ---
export const CORE_VERT = /* glsl */`
uniform float uTime;
uniform float uDisplace;
uniform float uPulse;
varying vec3 vNormal;
varying vec3 vViewPos;
varying float vNoise;
varying vec3 vPos;
${NOISE3D}
void main(){
  vec3 p = position;
  float t = uTime*0.45;
  float n  = snoise(p*1.3 + vec3(0.0,t,0.0));
  float n2 = snoise(p*2.7 - vec3(t*0.7,0.0,t*0.3));
  float disp = (n*0.6 + n2*0.25) * uDisplace * (1.0 + uPulse*1.4);
  vec3 displaced = p + normal * disp;
  vNoise = n*0.5+0.5;
  vPos = displaced;
  vNormal = normalize(normalMatrix * normal);
  vec4 mv = modelViewMatrix * vec4(displaced,1.0);
  vViewPos = mv.xyz;
  gl_Position = projectionMatrix * mv;
}
`;

export const CORE_FRAG = /* glsl */`
precision highp float;
uniform float uTime;
uniform vec3 uColA;
uniform vec3 uColB;
uniform vec3 uColC;
uniform float uPulse;
varying vec3 vNormal;
varying vec3 vViewPos;
varying float vNoise;
varying vec3 vPos;
void main(){
  vec3 N = normalize(vNormal);
  vec3 V = normalize(-vViewPos);
  float fres = pow(1.0 - max(dot(N,V),0.0), 2.2);
  // soft internal lighting from upper-front
  float lit = max(dot(N, normalize(vec3(0.4,0.7,0.9))),0.0);
  // iridescent mix driven by noise + facing
  float mixv = clamp(vNoise*0.7 + fres*0.5, 0.0, 1.0);
  vec3 base = mix(uColA, uColB, mixv);
  base = mix(base, uColC, smoothstep(0.55,1.0,fres));
  vec3 col = base*(0.45 + 0.75*lit);
  // bright fresnel rim halo
  col += uColC * fres * (1.1 + uPulse*1.6);
  // gentle inner glow toward center
  col += base * 0.25;
  gl_FragColor = vec4(col, 1.0);
}
`;

// --- Additive halo shell (fake volumetric glow) ---
export const HALO_VERT = /* glsl */`
varying vec3 vNormal;
varying vec3 vView;
void main(){
  vNormal = normalize(normalMatrix * normal);
  vec4 mv = modelViewMatrix * vec4(position,1.0);
  vView = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}
`;
export const HALO_FRAG = /* glsl */`
precision highp float;
uniform vec3 uColor;
uniform float uStrength;
varying vec3 vNormal;
varying vec3 vView;
void main(){
  float rim = pow(1.0 - max(dot(vNormal, vView),0.0), 4.5);
  gl_FragColor = vec4(uColor, rim * uStrength);
}
`;

// --- GPU particle field ---
export const PARTICLE_VERT = /* glsl */`
uniform float uTime;
uniform float uSize;
uniform vec2 uPointer;
uniform float uScroll;
attribute float aScale;
attribute float aSpeed;
attribute vec3 aColor;
attribute float aPhase;
varying vec3 vColor;
varying float vAlpha;
${NOISE3D}
void main(){
  vColor = aColor;
  vec3 p = position;
  float t = uTime*0.06*aSpeed;
  // slow drifting flow
  p.x += sin(t + aPhase)*0.9 + uPointer.x*aScale*1.4;
  p.y += cos(t*0.8 + aPhase*1.3)*0.9 + uPointer.y*aScale*1.4;
  p.z += sin(t*0.5 + aPhase)*0.6;
  // parallax depth toward camera as you scroll
  p.z += uScroll*2.0*aScale;
  vec4 mv = modelViewMatrix * vec4(p,1.0);
  float d = -mv.z;
  vAlpha = smoothstep(34.0, 6.0, d) * smoothstep(0.5, 3.0, d);
  gl_PointSize = uSize * aScale * (60.0 / max(d,1.0));
  gl_Position = projectionMatrix * mv;
}
`;
export const PARTICLE_FRAG = /* glsl */`
precision highp float;
varying vec3 vColor;
varying float vAlpha;
void main(){
  vec2 uv = gl_PointCoord - 0.5;
  float r = length(uv);
  float a = smoothstep(0.5, 0.0, r);
  a = pow(a, 1.6);
  gl_FragColor = vec4(vColor, a*vAlpha*0.9);
}
`;
