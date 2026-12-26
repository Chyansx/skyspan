import { NOISE_GLSL } from './noise.glsl.js';

// 所有实体使用与 Three 内置材质相同的对数深度。先变换到相机坐标，避免在 10¹² m
// 量级的世界坐标中相减导致小天体表面抖动、近景穿透或行星环错位。
export const PLANET_VERT = /* glsl */`
#include <common>
#include <logdepthbuf_pars_vertex>
varying vec2 vUv;
varying vec3 vNormalW;
varying vec3 vPosL;
varying vec3 vToEye;
void main(){
  vUv = uv;
  vPosL = position;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  vec4 mv = modelViewMatrix * vec4(position,1.0);
  vToEye = -mv.xyz * mat3(viewMatrix);
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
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
uniform float uId;
varying vec3 vNormalW;
varying vec3 vPosL;
varying vec3 vToEye;
${NOISE_GLSL}

void main(){
  #include <logdepthbuf_fragment>
  vec3 p = normalize(vPosL);
  vec3 n = normalize(vNormalW);
  vec3 l = uSunDir;
  vec3 vdir = normalize(vToEye);
  vec3 col = uColor;

  #if BODY_TYPE == 4
    // 太阳：米粒组织 + 明亮活动区 + 黑子（半影/本影）+ 临边昏暗（日冕由外层光晕壳负责）
    float gran = fbm(p*28.0 + vec3(uTime*0.05, 0.0, 0.0), 5);
    float gran2 = fbm(p*70.0 + vec3(0.0, uTime*0.04, 0.0), 3);
    float actv = fbm(p*9.0 + vec3(4.0, 0.0, uSeed), 4);
    float spotN = smoothstep(0.46, 0.68, fbm(p*4.2 + uSeed, 4));
    float spot = spotN * smoothstep(0.54, 0.76, fbm(p*11.0 + uSeed*0.5, 3));
    vec3 hot = vec3(1.0, 0.95, 0.82);
    vec3 cool = vec3(1.0, 0.64, 0.20);
    col = mix(hot, cool, clamp(0.34 + gran*0.32 + gran2*0.24, 0.0, 1.0));
    col = mix(col, vec3(1.0, 0.42, 0.07), smoothstep(0.10, 0.62, actv) * 0.26);
    // 黑子：暗核 + 较浅半影
    float penumbra = smoothstep(0.42, 0.68, spotN);
    col = mix(col, vec3(0.60, 0.26, 0.06), penumbra * 0.55);
    col = mix(col, vec3(0.36, 0.12, 0.03), spot * 0.72);
    // 临边昏暗：日面边缘更暗更红
    float mu = max(dot(n, vdir), 0.0);
    col *= 0.60 + 0.40 * pow(mu, 0.55);
    col.r *= 0.92 + 0.08 * mu;
    gl_FragColor = vec4(col * vec3(1.24,1.06,0.83), 1.0);
  #else
  #if BODY_TYPE == 6
    // 金星：浓厚硫酸云，Y 形超旋转条带 + 极区暗冠，柔和奶油黄
    float sw = fbm(vec3(p.x*2.6 + uTime*0.003, p.y*4.6, p.z*2.6) + uSeed, 5);
    float chev = fbm(vec3(p.x*4.0 - abs(p.y)*2.6, p.y*7.0, p.z*4.0) + sw*0.7, 4);
    float yband = sin(p.y*11.0 + chev*4.0)*0.5+0.5;
    col = mix(vec3(0.78, 0.63, 0.36), vec3(0.98, 0.90, 0.68), sw*0.42 + yband*0.34 + 0.16);
    col = mix(col, vec3(0.70, 0.56, 0.33), smoothstep(0.72, 0.95, abs(p.y))*0.55);
    col += vec3(0.055, 0.045, 0.02) * smoothstep(0.40, 0.90, fbm(p*8.0 + 2.0, 3));
  #elif BODY_TYPE == 7
    // 火星：铁锈/赭石色 + 低反照率暗区（玄武岩）+ 极冠 + 水手谷式赤道暗纹
    float terr = fbm(p*3.1 + uSeed, 5);
    float dark = smoothstep(0.08, 0.55, fbm(p*1.9 + vec3(9.0, 2.0, 4.0), 4));
    float fine = fbm(p*9.0 + vec3(1.0), 4);
    vec3 rustA = vec3(0.56, 0.26, 0.12), rustB = vec3(0.86, 0.50, 0.27), basalt = vec3(0.33, 0.20, 0.14);
    col = mix(rustA, rustB, terr*0.5 + 0.5);
    col = mix(col, basalt, dark*0.56);
    float canyon = smoothstep(0.62, 0.86, fbm(vec3(p.x*5.0, p.y*20.0, p.z*2.0), 3)) * (1.0 - smoothstep(0.05, 0.30, abs(p.y + 0.12)));
    col = mix(col, vec3(0.38, 0.19, 0.10), canyon*0.42);
    float capN = smoothstep(0.945, 0.978, p.y + fine*0.012);
    float capS = smoothstep(0.95, 0.982, -p.y + fine*0.012);
    col = mix(col, vec3(0.97, 0.96, 0.93), clamp(capN + capS, 0.0, 1.0));
    col *= 0.92 + 0.14*fine;
  #elif BODY_TYPE == 1
    // 气态巨行星：湍流扭曲的纬向带纹 + 风暴
    float turb = fbm(p*7.0 + vec3(uTime*0.004), 4);
    float fineT = fbm(p*18.0 + turb, 3);
    float lat = p.y + turb*0.035 + fineT*0.012;
    if(uId > 4.5 && uId < 5.5){
      // 木星：奶油/赭褐交替条带 + 灰蓝极区 + 大红斑椭圆涡旋
      float b1 = sin(lat*23.0 + 0.4)*0.5 + 0.5;
      float b2 = sin(lat*47.0 + 1.7)*0.5 + 0.5;
      float b3 = sin(lat*95.0 + 0.9)*0.5 + 0.5;
      vec3 cream = vec3(0.93, 0.84, 0.68);
      vec3 ochre = vec3(0.74, 0.46, 0.23);
      vec3 rust  = vec3(0.60, 0.32, 0.17);
      vec3 zone = mix(ochre, cream, smoothstep(0.25, 0.78, b1));
      zone = mix(zone, rust, b2*0.30);
      zone = mix(zone, cream, b3*0.14);
      float beltDark = smoothstep(0.35, 0.9, sin(lat*12.0 + 0.6)*0.5 + 0.5);
      zone *= 1.0 - 0.16*beltDark;
      float pole = smoothstep(0.62, 0.96, abs(p.y));
      zone = mix(zone, vec3(0.42, 0.44, 0.50), pole*0.62);
      float lon = atan(p.z, p.x);
      float dLon = abs(lon - (-0.55));
      float dLat = abs(p.y - (-0.35));
      float oval = (1.0 - smoothstep(0.05, 0.20, dLat + dLon*0.10)) * (1.0 - smoothstep(0.25, 0.52, dLon));
      float swirl = 0.5 + 0.5*sin(atan(p.y + 0.35, (lon + 0.55)*0.35)*6.0 + dLat*38.0);
      vec3 grs = mix(vec3(0.70, 0.26, 0.14), vec3(0.88, 0.44, 0.24), swirl*0.5 + 0.2);
      zone = mix(zone, grs, oval*0.92);
      col = zone * (0.86 + 0.22*turb + 0.06*fineT);
    } else if(uId > 5.5 && uId < 6.5){
      // 土星：柔和金赭条带 + 北极六边形急流暗环
      float b1 = sin(lat*17.0 + 0.3)*0.5 + 0.5;
      float b2 = sin(lat*37.0 + 1.1)*0.5 + 0.5;
      vec3 pale = vec3(0.93, 0.86, 0.70);
      vec3 gold = vec3(0.80, 0.67, 0.44);
      vec3 tanC = vec3(0.68, 0.54, 0.34);
      col = mix(tanC, gold, b1*0.65 + 0.20);
      col = mix(col, pale, smoothstep(0.35, 0.9, b2)*0.42);
      float pole = smoothstep(0.70, 0.97, abs(p.y));
      col = mix(col, vec3(0.55, 0.58, 0.60), pole*0.55);
      float ang = atan(p.z, p.x)*6.0;
      float hexd = length(vec2(cos(ang)*0.50, (p.y - 0.93)*2.4));
      float hex = smoothstep(0.88, 0.95, p.y) * (1.0 - smoothstep(0.30, 0.62, hexd));
      col = mix(col, vec3(0.44, 0.50, 0.57), hex*0.42);
      col *= 0.90 + 0.16*turb;
    } else {
      float bands = sin(p.y*42.0 + turb*2.4 + uSeed);
      float fine = sin(p.y*96.0 + turb*4.0)*0.5 + 0.5;
      col = mix(uColor, uColor2, smoothstep(-0.7, 0.7, bands)*0.75 + fine*0.2);
      col *= 0.82 + 0.25*turb;
      col *= 1.0 - 0.25*smoothstep(0.55, 0.95, abs(p.y));
    }
  #elif BODY_TYPE == 2
    // 冰巨星
    float turb = fbm(p*3.2 + vec3(uTime*0.002), 4);
    if(uId > 6.5 && uId < 7.5){
      // 天王星：均质淡青 + 微弱纬向带 + 极区亮冠
      float b = sin(p.y*22.0 + turb*0.8)*0.5 + 0.5;
      col = mix(vec3(0.62, 0.84, 0.88), vec3(0.72, 0.90, 0.93), b*0.7 + turb*0.15);
      col = mix(col, vec3(0.79, 0.93, 0.95), smoothstep(0.55, 0.95, p.y)*0.50);
      col *= 0.94 + 0.10*turb;
    } else {
      // 海王星：深蓝 + 大暗斑 + 白色甲烷卷云
      float b = sin(p.y*18.0 + turb*1.2)*0.5 + 0.5;
      col = mix(vec3(0.14, 0.28, 0.68), vec3(0.28, 0.46, 0.86), b*0.65 + turb*0.18);
      float lon = atan(p.z, p.x);
      float dLon = abs(lon - 0.9), dLat = abs(p.y + 0.32);
      float gds = (1.0 - smoothstep(0.08, 0.26, dLat + dLon*0.12)) * (1.0 - smoothstep(0.30, 0.60, dLon));
      col = mix(col, vec3(0.06, 0.12, 0.36), gds*0.82);
      float cir = smoothstep(0.62, 0.82, fbm(vec3(p.x*3.0, p.y*22.0, p.z*3.0) + turb, 4));
      col = mix(col, vec3(0.86, 0.93, 1.0), cir*0.42);
      col *= 0.92 + 0.12*turb;
    }
  #else
    // 岩石行星 / 卫星 / 矮行星 / 小行星：撞击坑 + 起伏 + 月海（月球用大尺度暗海与高地）
    float crater = ridged(p*13.0 + uSeed, 6);
    float rough = fbm(p*30.0, 5);
    float h = crater*0.62 + rough*0.38;
    col = uColor * (0.60 + 0.66*h);
    col = mix(col, uColor2, smoothstep(0.58, 0.88, h)*0.8);
    if(uId > 8.5 && uId < 9.5){
      float mariaM = smoothstep(0.42, 0.68, fbm(p*1.8 + vec3(4.2, 1.3, 7.7), 4));
      col = mix(col, vec3(0.31, 0.32, 0.35), mariaM*0.58);
      col = mix(col, vec3(0.80, 0.79, 0.77), smoothstep(0.55, 0.90, h)*0.18);
    } else {
      float maria = smoothstep(0.48, 0.72, fbm(p*2.0 + vec3(uSeed*0.37), 4));
      col *= 1.0 - maria*0.32;
    }
    // 新鲜撞击坑的明亮辐射纹
    float rays = smoothstep(0.68, 0.88, ridged(p*22.0 + uSeed*1.7, 4));
    col += uColor * rays * 0.10;
  #endif

  float ndl = dot(n,l);
  float mu = clamp(dot(n,vdir),0.,1.);
  float day = pow(max(ndl,0.),0.54);
  float light = 0.035 + 1.1 * day;
  #if BODY_TYPE == 1
    // 太阳光线与环平面相交处决定土星本体上的环影。
    if (uId == 6. && abs(dot(l,uPole)) > 0.001) {
      float t = -dot(n,uPole) / dot(l,uPole);
      float x = (length(n + t*l) - 1.24) / 1.03;
      float occult = smoothstep(0.08,0.26,x) * (1. - smoothstep(0.83,0.93,x));
      occult *= smoothstep(0.008,0.023,abs(x-0.585));
      if (t > 0.) light *= 1. - 0.54*occult;
    }
  #endif
  col *= light * (0.81 + 0.19 * sqrt(mu));
  col += pow(1. - mu, 3.0) * uAtmo * (0.09 + 0.9*day);
  gl_FragColor = vec4(col, 1.);
  #endif
}
`;

export const GLOW_FRAG = /* glsl */`
#include <common>
#include <logdepthbuf_pars_fragment>
uniform vec3 uColor;
uniform float uTime;
uniform float uShell;
varying vec3 vNormalW;
varying vec3 vToEye;
void main(){
  #include <logdepthbuf_fragment>
  vec3 n = normalize(vNormalW);
  vec3 v = normalize(vToEye);
  float cs = dot(n,v);
  float alt = max(0.,uShell * sqrt(max(0.,1.-cs*cs))-1.);
  vec3 tangent = normalize(n - v*cs);
  float rays = 0.9 + 0.07 * sin(tangent.x*147. + uTime*0.2) + 0.03*cos(tangent.y*300.);
  float k = 0.68*exp(-alt*14.) + 0.32*exp(-alt*3.2) + 0.07*exp(-alt*1.6);
  gl_FragColor = vec4(uColor * rays * k, 1.);
}
`;

// 行星环：径向真实结构（C/B/A 环 + 卡西尼缝 + 恩克缝）+ 受光/背光 + 行星本影（土星环影）
export const RING_VERT = /* glsl */`
#include <common>
#include <logdepthbuf_pars_vertex>
varying vec3 vPosL;
varying vec3 vRelative;
void main(){
  vPosL = position;
  vRelative = mat3(modelMatrix) * position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0);
  #include <logdepthbuf_vertex>
}
`;
export const RING_FRAG = /* glsl */`
#include <common>
#include <logdepthbuf_pars_fragment>
uniform vec3 uColor;
uniform vec3 uColor2;
uniform float uInner;
uniform float uOuter;
uniform float uGap;
uniform float uKind;
uniform vec3 uSunDir;
uniform float uPlanetR;
varying vec3 vPosL;
varying vec3 vRelative;
void main(){
  #include <logdepthbuf_fragment>
  float r = length(vPosL.xy);
  float t = (r - uInner) / (uOuter - uInner);
  if(t < 0.0 || t > 1.0) discard;
  float fine = 0.5 + 0.45*sin(t*520.0 + sin(t*137.0)*2.0) / (1.0 + 220. * fwidth(t));
  float bands = 0.52 + 0.34*sin(t*63.0 + sin(t*17.0)*1.6) + 0.14*cos(t*199.);
  float a; vec3 col;
  if(uKind > 0.5){
    // 土星：0–0.22 C 环（暗）、0.22–0.575 B 环（最亮）、0.575–0.60 卡西尼缝、0.60–0.90 A 环（含 0.855 恩克缝）、0.965 F 环
    float cRing = smoothstep(0.0, 0.03, t) * (1.0 - smoothstep(0.20, 0.235, t));
    float bRing = smoothstep(0.215, 0.255, t) * (1.0 - smoothstep(0.555, 0.578, t));
    float aRing = smoothstep(0.578, 0.605, t) * (1.0 - smoothstep(0.90, 0.925, t));
    a = cRing*0.22*(0.45 + 0.55*bands)
      + bRing*(0.56 + 0.38*bands)*(0.74 + 0.26*fine)
      + aRing*(0.56 + 0.30*bands)*(0.80 + 0.20*fine);
    a *= 1.0 - 0.94*(1.0 - smoothstep(0.0, 0.026, abs(t - 0.585)));
    a *= 1.0 - 0.80*(1.0 - smoothstep(0.0, 0.010, abs(t - 0.855)));
    a += 0.34*(1.0 - smoothstep(0.0, 0.005, abs(t - 0.968)));
    vec3 bright = mix(uColor2, uColor, clamp(bRing*0.52 + bands*0.36, 0.0, 1.0));
    col = bright * (0.80 + 0.34*bands) * (0.90 + 0.12*fine);
    // 环边缘与薄环略透明
    a *= smoothstep(0.0, 0.015, t) * (1.0 - smoothstep(0.985, 1.0, t));
  } else {
    // 天王星等窄暗环
    a = 0.10 + 0.32*bands;
    a *= 1.0 - 0.85*(1.0 - smoothstep(0.0, 0.05, abs(t - uGap)));
    a *= smoothstep(0.0, 0.06, t) * (1.0 - smoothstep(0.92, 1.0, t));
    col = mix(uColor, uColor2, bands*0.6);
  }
  // 行星本影：环点落在行星背光圆柱内时压暗（晨昏线附近半影过渡）
  float tSun = dot(-vRelative, uSunDir);
  float d = length(vRelative + uSunDir * tSun) / uPlanetR;
  float shadow = step(0., tSun) * (1. - smoothstep(0.97,1.03,d));
  col *= mix(1., 0.09, shadow);
  gl_FragColor = vec4(col, clamp(a, 0., 1.));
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

// 彗尾：沿局部 -Y 方向延伸的锥形，离核越远越淡 + 等离子尾闪烁
export const TAIL_FRAG = /* glsl */`
#include <common>
#include <logdepthbuf_pars_fragment>
uniform vec3 uColor;
uniform float uTime;
varying vec3 vPosL;
void main(){
  #include <logdepthbuf_fragment>
  float t = clamp(-vPosL.y, 0.0, 1.0);
  float flick = 0.85 + 0.15 * sin(uTime * 2.1 + vPosL.y * 46.0) * sin(uTime * 3.7 + vPosL.y * 17.0);
  float width = (0.018 + 1.19*t) * flick;
  float r = length(vPosL.xz);
  float a = (1.0 - smoothstep(0.0, width, r)) * pow(1.0 - t, 1.6) * flick;
  gl_FragColor = vec4(uColor * a * 1.4, a);
}
`;
