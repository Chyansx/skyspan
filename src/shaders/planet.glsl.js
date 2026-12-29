import { SOLAR_SURFACE, CORONA } from './sun.glsl.js';
import { NOISE_GLSL } from './noise.glsl.js';
import { HEIGHT_FIELD, MEASURED_ROCKS, CRATER_DETAIL, PROVINCES } from './relief.glsl.js';
import { CLOUD_DECKS } from './cloudDecks.glsl.js';
import { BUMP, COMET_CRUST, IMPACT_SHAPES, ROCKY_WORLDS, IO_CRUST } from './worlds.glsl.js';

import { ICE_FIELDS, PLUTO_ICE } from './ice.glsl.js';
import { BODY_UIDS } from '../data/figures.js';

const SURFACE_IDS = /* glsl */`
uniform float uId;
uniform sampler2D uImpact;
uniform float uRelief;
${Object.entries(BODY_UIDS).map(([id,k]) => `const float ID_${id.toUpperCase()} = ${k}.;`).join('\n')}
`;

// 所有实体使用与 Three 内置材质相同的对数深度。先变换到相机坐标，避免在 10¹² m
// 量级的世界坐标中相减导致小天体表面抖动、近景穿透或行星环错位。
export const PLANET_VERT = /* glsl */`
#include <common>
#include <logdepthbuf_pars_vertex>
// 雾层、云壳和彗尾也复用这个顶点程序，只有天体实体设置 BODY_TYPE。
#ifdef BODY_TYPE
${HEIGHT_FIELD}
${SURFACE_IDS}
${IMPACT_SHAPES}
#endif
#ifdef AXIAL_UV
uniform mat4 uLightMatrix;
varying vec3 vLightCoord;
#endif
#ifdef MEASURED
uniform float uRadius;
#endif
varying vec2 vUv;
varying vec3 vNormalW;
varying vec3 vPosL;
varying vec3 vToEye;
varying vec3 vEast;
void main(){
  // 极点的水平投影长度为零，改从球体 UV 求经线切向。
  float phi = uv.x * PI * 2.0;
  #ifdef AXIAL_UV
    vEast = normalize(mat3(modelMatrix) * vec3(0.,-sin(phi),cos(phi)));
  #else
    vEast = normalize(mat3(modelMatrix) * vec3(sin(phi),0.,cos(phi)));
  #endif
  vUv = uv;
  vPosL = position;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  vec3 point = position;
  #ifdef MEASURED
    // 只将格网的低频部分作用到轮廓，极点共享同一个位移，避免缝合处裂开。
    if (uTerrain>0.) {
      vec2 sampleUV = vec2(abs(position.y)>.99999 ? .5 : uv.x,uv.y);
      point *= 1. + uTerrain*heightKm(sampleUV,2.7)*1000./uRadius;
    }
  #elif defined(USE_ROCK_OFFSET)
    point *= 1.+rockOffset(normalize(position),uv);
  #endif
  #ifdef AXIAL_UV
    vLightCoord = (uLightMatrix*vec4(point,1.)).xyz*.5+.5;
  #endif
  vec4 mv = modelViewMatrix * vec4(point,1.0);
  vToEye = -mv.xyz * mat3(viewMatrix);
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}
`;

// 光线穿过环平面时与观察者使用同一份预乘颜色、垂直不透明度和纹理过滤。
const RING_PROFILE = /* glsl */`
uniform sampler2D uRing;
uniform vec2 uRadii;
uniform vec2 uAxes;
vec4 sampleRing(float r) {
  float x = (r-uRadii.x)/(uRadii.y-uRadii.x);
  vec4 ring = texture2D(uRing,vec2(x,0.5));
  float px = max(1.e-5,0.5*fwidth(x));
  return ring * smoothstep(-px,px,min(x,1.-x));
}
float ringOpacity(float a, float cosAngle) {
  return 1.-pow(max(0.,1.-a),1./max(0.18,abs(cosAngle)));
}
`;

// 按类型独立编译，地球首屏无需编译太阳、岩石、气态巨行星等其它分支。
export const PLANET_FRAG = /* glsl */`
#include <common>
#include <logdepthbuf_pars_fragment>
uniform vec3 uColor;
uniform vec3 uColor2;
uniform vec3 uSunDir;
uniform vec3 uAtmo;
uniform vec3 uPole;
uniform float uTime;
uniform float uSeed;
${SURFACE_IDS}
varying vec3 vEast;
varying vec2 vUv;
varying vec3 vNormalW;
varying vec3 vPosL;
varying vec3 vToEye;
${NOISE_GLSL}
${IMPACT_SHAPES}
${BUMP}
${HEIGHT_FIELD}
${CRATER_DETAIL}
${PROVINCES}
${MEASURED_ROCKS}
${ROCKY_WORLDS}
${COMET_CRUST}
${ICE_FIELDS}
${PLUTO_ICE}
${IO_CRUST}
#ifdef AXIAL_UV
uniform sampler2D uShadowDepth;
uniform float uCast;
varying vec3 vLightCoord;
float bodySun(float cosine) {
  if (uCast<=0. || cosine<=0.) return 1.;
  vec2 texel = 1./vec2(textureSize(uShadowDepth,0));
  float bias = .000093;
  float light = 0.;
  for (int i=-1; i<=1; ++i) {
    for (int j=-1; j<=1; ++j) {
      float d = texture2D(uShadowDepth,vLightCoord.xy+vec2(i,j)*texel).r;
      light += smoothstep(-.00035,.000072,d-vLightCoord.z+bias);
    }
  }
  return mix(1.,.067+.933*light/9.,uCast);
}
#endif
${CLOUD_DECKS}
${SOLAR_SURFACE}
#ifdef RINGED
${RING_PROFILE}
#endif

void main(){
  #include <logdepthbuf_fragment>
  vec3 p = normalize(vPosL);
  vec3 n = normalize(vNormalW);
  vec3 l = uSunDir;
  vec3 litNormal = n;
  vec3 vdir = normalize(vToEye);
  vec3 col = uColor;

  #if BODY_TYPE == 4
    col = photosphere(p,clamp(dot(n,vdir),0.,1.),max(length(dFdx(p)),length(dFdy(p))));
    gl_FragColor = vec4(col, 1.);
  #else
  #if BODY_TYPE == 6
    col = venusian(p,length(fwidth(p)));
  #elif BODY_TYPE == 11
    col = titanHaze(p);
  #elif defined(MEASURED)
    float pixel = pixelSpan(p);
    Landform ground = landform(p,n,pixel);
    #if BODY_TYPE == 7
      col = martian(p,n,ground,pixel,litNormal);
    #elif defined(DAWN)
      col = dawnSurface(p,n,ground,pixel,litNormal);
    #else
      col = airless(p,n,ground,pixel,litNormal);
    #endif
  #elif BODY_TYPE == 1
    float pixel = length(fwidth(p));
    col = uId == ID_JUPITER ? jovian(p,pixel) : saturnian(p,pixel);
  #elif BODY_TYPE == 2
    col = iceGiant(p,length(fwidth(p)));
  #elif BODY_TYPE == 8
    col = cometRock(vPosL,n,litNormal);
  #elif BODY_TYPE == 9
    col = icyMoon(p,n,pixelSpan(p),litNormal);
  #elif BODY_TYPE == 10
    col = ioSurface(p,n,pixelSpan(p),litNormal);
  #elif BODY_TYPE == 12
    col = plutoSurface(p,n,pixelSpan(p),litNormal);
  #else
    col = crateredWorld(p,n,pixelSpan(p),litNormal);
  #endif

  float ndl = dot(n,l);
  float mu = clamp(dot(n,vdir),0.,1.);
  float day = pow(max(ndl,0.),0.54);
  float light = 0.035 + 1.1 * day;
  #if BODY_TYPE == 0 || BODY_TYPE == 7 || (BODY_TYPE >= 8 && BODY_TYPE != 11)
    float terrain = pow(max(0.,dot(litNormal,l)),0.56);
    light = 0.023 + smoothstep(-0.015,0.06,ndl) * (0.24*day+0.9*terrain);
    #ifdef AXIAL_UV
      light *= bodySun(ndl);
    #endif
    #ifdef MEASURED
      #ifdef DAWN
        light = light*(1.-.67*ground.shadow)+.038*day;
      #else
        light *= 1.-.82*ground.shadow;
      #endif
      #if BODY_TYPE == 7
        light += .068*smoothstep(-.092,.12,ndl);
      #endif
    #endif
  #endif
  #ifdef RINGED
    // 从扁球面的法线还原位置。每条向日光线与赤道平面相交，斜入射穿过更厚的环层。
    float elev = dot(l,uPole);
    vec3 surface = n*uAxes.x*uAxes.x + uPole*dot(n,uPole)*(uAxes.y*uAxes.y-uAxes.x*uAxes.x);
    surface /= sqrt(dot(surface,n));
    float t = -dot(surface,uPole)*sign(elev)/max(0.0001,abs(elev));
    float alpha = sampleRing(length(surface + t*l)).a;
    float occult = ringOpacity(alpha,elev)*smoothstep(0.,0.004,abs(elev))*step(0.,t);
    light *= 1. - 0.72*occult;
  #endif
  #if BODY_TYPE == 1 || BODY_TYPE == 2 || BODY_TYPE == 6 || BODY_TYPE == 11
    // 云顶散射让临边过渡更柔和。太阳没入地平线之后仍有很窄的薄暮。
    float rim = pow(1.-mu,2.5);
    float air = smoothstep(-.13,.31,ndl);
    float phase = .56+.44*sqrt(mu);
    col *= (light*.93 + .061*air) * phase;
    col = mix(col,uAtmo*(.44+.57*day),(.41*rim+.04)*air);
    col += uAtmo*(.035*rim+.083*exp(-mu*10.))*air;
  #else
    col *= light * (0.81 + 0.19 * sqrt(mu));
    #if BODY_TYPE == 7
      float dust = pow(1.-mu,2.32)*smoothstep(-.11,.32,ndl);
      col = mix(col,uAtmo*(.48+.48*day),.65*dust);
      col += vec3(.262,.341,.39)*dust*exp(-mu*8.6);
    #else
      col += pow(1. - mu, 3.0) * uAtmo * (0.09 + 0.9*day);
    #endif
  #endif
  // 明亮冰面和矿物沉积处按最亮通道平滑收束，保留颜色比例与向阳坡的层次。
  float excess = max(0.,max(col.r,max(col.g,col.b))-0.75);
  col *= (0.75 + 0.25*excess/(excess+0.25))/(0.75+excess);
  gl_FragColor = vec4(col, 1.);
  #endif
}
`;

export const GLOW_FRAG = CORONA;

// 将行星中心作为原点，避免在片元着色器中直接减两个日心坐标。
export const RING_VERT = /* glsl */`
#include <common>
#include <logdepthbuf_pars_vertex>
varying vec3 vRelative;
varying vec3 vToEye;
void main(){
  vRelative = mat3(modelMatrix) * position;
  vec4 mv = modelViewMatrix * vec4(position,1.);
  vToEye = -mv.xyz * mat3(viewMatrix);
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}
`;
export const RING_FRAG = /* glsl */`
#include <common>
#include <logdepthbuf_pars_fragment>
uniform vec3 uSunDir;
uniform vec3 uPole;
uniform float uPlanetR;
varying vec3 vRelative;
varying vec3 vToEye;
${RING_PROFILE}

// 将遮光的扁球和光线一起缩放到单位球空间后求最近点。
vec3 spherical(vec3 v) {
  return v/uAxes.x + uPole*dot(v,uPole)*(1./uAxes.y-1./uAxes.x);
}
void main(){
  #include <logdepthbuf_fragment>
  vec3 q = vRelative / uPlanetR;
  vec4 ring = sampleRing(length(q));
  vec3 pos = spherical(q);
  vec3 sun = normalize(spherical(uSunDir));
  float d = length(pos + sun*max(0.,-dot(pos,sun)));
  float penumbra = 0.002 + fwidth(d)*0.61;
  float light = smoothstep(1.-penumbra,1.+penumbra,d);

  float incoming = dot(uSunDir,uPole);
  float view = dot(normalize(vToEye),uPole);
  float face = smoothstep(-.015,.015,incoming*view);
  float a = ringOpacity(ring.a, view);
  // 背光侧稀疏的冰粒透光更强，致密的 B 环较暗。行星本影内保留少量反照光。
  float backlight = .96 - .33*ring.a;
  float diffuse = (.78+.22*sqrt(abs(incoming))) * mix(backlight,1.025,face);
  vec3 rgb = ring.rgb/max(.004,ring.a);
  rgb *= mix(vec3(.085,.071,.062),vec3(diffuse),light);
  gl_FragColor = vec4(rgb,a);
}
`;

// 星带：开普勒差速旋转（角速度按轨道半径，随仿真时刻演化）
export const BELT_VERT = /* glsl */`
#include <common>
#include <logdepthbuf_pars_vertex>
attribute float aSize;
attribute float aOmega;   // rad / day（仿真日）
uniform float uPhi;       // 当前仿真日距 J2000
varying float vDepth;
void main(){
  float ang = -uPhi * aOmega;           // 负号：与行星公转方向一致
  float ca = cos(ang), sa = sin(ang);
  vec3 p = vec3(position.x*ca + position.z*sa, position.y, -position.x*sa + position.z*ca);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
  gl_PointSize = aSize;
  vDepth = -mv.z;
}
`;
export const BELT_FRAG = /* glsl */`
#include <common>
#include <logdepthbuf_pars_fragment>
uniform vec3 uColor;
uniform float uOpacity;
varying float vDepth;
void main(){
  #include <logdepthbuf_fragment>
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c) * 2.0;
  float a = (1.0 - smoothstep(0.25, 1.0, d)) * uOpacity;
  gl_FragColor = vec4(uColor, a);
}
`;

// 星空：每点独立大小与颜色，圆形柔边辉光 + 轻微闪烁（亮星几乎不闪）
export const STARS_VERT = /* glsl */`
attribute float aSize;
attribute vec3 aColor;
attribute float aTwinkle;
uniform float uRatio;
uniform float uTime;
varying vec3 vColor;
void main(){
  float tw = 1.0 + aTwinkle * (0.22 * sin(uTime * (1.2 + aTwinkle * 2.2) + position.x * 0.001));
  vColor = aColor * tw;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0);
  gl_PointSize = max(1.3, aSize * uRatio * tw);
}
`;
export const STARS_FRAG = /* glsl */`
precision highp float;
varying vec3 vColor;
void main(){
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c) * 2.0;
  float a = (1.0 - smoothstep(0.0, 1.0, d));
  a *= 0.58 + 0.42 * a;
  float core = (1.0 - smoothstep(0.0, 0.38, d));
  gl_FragColor = vec4(vColor * (a + core*0.7), a);
}
`;

// 彗尾：蓝灰色离子尾指向背日方向，宽而弯曲的尘埃尾从核附近逐渐散开。
export const TAIL_FRAG = /* glsl */`
#include <common>
#include <logdepthbuf_pars_fragment>
uniform float uOpacity;
uniform float uTime;
varying vec3 vPosL;
void main(){
  #include <logdepthbuf_fragment>
  float t = clamp(-vPosL.y, 0., 1.);
  float x = vPosL.x;
  float w = 0.0016 + 0.035*sqrt(t) + 0.16*t;
  float dustX = (x - 0.22*t*t) / w;
  float dust = exp(-dustX*dustX*1.6) * pow(1.-t,2.6);
  float ionX = (x - 0.005*t*sin(t*19.-uTime*0.5))/(0.0015 + 0.023*t);
  float ion = exp(-abs(ionX)) * pow(1.-t,1.4);
  float filaments = 0.87 + 0.07*sin(dustX*26.+t*7.) + 0.06*cos(dustX*43.-t*10.);
  vec3 light = vec3(0.78,0.73,0.62)*dust*filaments + vec3(0.32,0.62,0.92)*ion;
  gl_FragColor = vec4(light, 0.46*uOpacity);
}
`;
