import { NOISE_GLSL } from './noise.glsl.js';
import { BUMP, SMALL_WORLDS } from './worlds.glsl.js';

// 所有实体使用与 Three 内置材质相同的对数深度。先变换到相机坐标，避免在 10¹² m
// 量级的世界坐标中相减导致小天体表面抖动、近景穿透或行星环错位。
export const PLANET_VERT = /* glsl */`
#include <common>
#include <logdepthbuf_pars_vertex>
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
uniform sampler2D uImpact;
uniform bool uRelief;
varying vec3 vEast;
varying vec2 vUv;
varying vec3 vNormalW;
varying vec3 vPosL;
varying vec3 vToEye;
${NOISE_GLSL}
${BUMP}

void main(){
  #include <logdepthbuf_fragment>
  vec3 p = normalize(vPosL);
  vec3 n = normalize(vNormalW);
  vec3 l = uSunDir;
  vec3 litNormal = n;
  vec3 vdir = normalize(vToEye);
  vec3 col = uColor;

  #if BODY_TYPE == 4
    // 光球米粒、活动区与黑子群。空间尺度小于像素后减弱噪声以免缩放时闪烁。
    float life = uTime*0.018;
    float cells = fbm(108.*p+vec3(life,-life,2.7),3);
    float grain = smoothstep(0.001,0.010,length(fwidth(p)));
    float granule = 0.5 + mix(cells,snoise(51.*p+life)*0.22,grain);
    float field = fbm(5.1*p+vec3(4.,0.,uSeed),5);
    float convection = fbm(25.*p + 1.2*field,4);
    float activity = smoothstep(0.04,0.51,field + convection*0.5);
    float filaments = ridged(16.*p + field*2.5 + convection,4);
    float temp = clamp(0.50 + granule*0.45 + convection*0.38 - field*0.39,0.,1.);
    vec3 photosphere = mix(vec3(1.0,0.36,0.065),vec3(1.0,0.88,0.49),temp);
    float latitude = 1. - smoothstep(0.38,0.76,abs(p.y));
    float group = fbm(p*6.2 + 4.18,4) + 0.23*convection;
    float patches = fbm(p*32. + field,4) + 0.15*cells;
    float spot = smoothstep(0.46,0.65,group) * smoothstep(0.03,0.4,patches+group*0.29) * latitude;
    float rim = max(dot(n,vdir),0.);
    float facula = activity * (0.23+0.57*(1.-rim)) * smoothstep(0.51,0.93,filaments);
    col = photosphere * (0.87+0.19*sqrt(rim)) + vec3(0.1,0.64,0.52)*facula;
    col = mix(col,vec3(0.61,0.22,0.07),0.76*sqrt(spot));
    col = mix(col,vec3(0.16,0.057,0.022),smoothstep(0.38,0.73,spot));
    col.gb *= 0.57 + 0.43*sqrt(rim);
    col += vec3(0.21,0.18,0.09)*exp(-rim*17.);
    gl_FragColor = vec4(col, 1.0);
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
    // 稀薄沙尘下面的冲击地貌与暗色玄武岩区。
    float erosion = fbm(p*34.0 + vec3(terr*3.,fine*2.,dark),4);
    float highland = fbm(p*6.7 + vec3(erosion*0.58,fine,terr),4);
    vec4 dust = uRelief ? texture2D(uImpact,vUv+vec2(0.28,0.)) : vec4(0.5);
    vec3 east = normalize(vEast);
    vec3 north = normalize(cross(n,east));
    float relief = 0.67 * (1.0 - 0.86*(capN+capS));
    litNormal = normalize(n + relief * ((dust.g-0.5)*east+(dust.b-0.5)*north));
    float slope = smoothstep(0.,0.39,0.7*dark + highland - 0.21*terr);
    col = mix(col,vec3(0.32,0.23,0.18),0.52*slope*(1.-capN-capS));
    col *= 0.96 + 0.24*fine + 0.15*erosion + 0.62*(dust.r-0.5);
    col += vec3(0.05,0.065,0.069) * (1.-abs(p.y));
  #elif BODY_TYPE == 1
    // 纬向急流与沿纬线延伸的缕状云。用不同宽度和深度的云带代替等距条纹。
    float J = uId < 5.5 ? 1. : 0.;
    float lon = atan(p.z,p.x);
    vec2 storm = vec2(atan(sin(lon + 0.55),cos(lon + 0.55)), p.y + 0.355);
    vec2 oval = storm / vec2(0.154,0.084);
    float r = length(oval);
    float influence = J * (1. - smoothstep(0.88,2.75,r));
    float jet = p.y + influence * tanh(27.*storm.y) * (0.092 - min(0.092,abs(storm.y)));
    float drift = uTime * 0.00065;
    float eddy = fbm(vec3(p.x*7.0,jet*19.,p.z*7.) + vec3(drift,1.9,2.7),4);
    vec3 stream = vec3(p.x*15.,jet*58.,p.z*15.);
    float folds = fbm(stream + 1.7*eddy,4);
    float fine = fbm(1.97*stream + vec3(eddy,folds,eddy)*1.86,3);
    float lat = jet + (0.011 + J*0.023) * eddy + (0.006 + 0.014*J)*folds + fine*0.005;
    float lace = sin(lat*280. + folds*2.)*0.021 + sin(134.*lat + 4.*eddy)*0.026;
    if (J > 0.5) {
      vec3 white = vec3(0.93,0.879,0.79);
      vec3 umber = vec3(0.625,0.38,0.25);
      vec3 slate = vec3(0.41,0.455,0.50);
      float neb = 1. - smoothstep(0.048,0.106,abs(lat - 0.213));
      float seb = 1. - smoothstep(0.063,0.118,abs(lat + 0.234));
      float belt = max(neb,seb);
      float mid = smoothstep(0.33,0.40,abs(lat));
      float polar = smoothstep(0.56,0.985,abs(lat));
      float streak = 0.5 + 0.5*sin(lat*63. + 2.4*folds + sin(lat*34.));
      vec3 equator = mix(white, vec3(0.94,0.755,0.53),0.29+0.26*sin(lat*26.)+eddy*0.35);
      vec3 zones = mix(equator,umber,belt * (0.78 + 0.34*folds + 0.2*streak));
      float edge = exp(-abs(abs(lat)-0.134-0.022*eddy)*62.);
      zones = mix(zones,slate,edge * smoothstep(-0.52,0.38,folds+eddy)*0.9);
      vec3 outer = mix(white,vec3(0.60,0.49,0.4),0.42+0.4*streak+eddy*0.25);
      zones = mix(zones,outer,mid);
      zones = mix(zones,slate,polar*0.76);
      zones += (fine*0.10 + folds*0.11 + eddy*0.075 + lace) * vec3(0.9,1.,1.);
      // 大红斑仅位于固定经度，随木星自转进入视野。内外反向卷曲，外缘有明亮云墙。
      if (r < 2.8) {
        float swirl = atan(oval.y,oval.x) + 3.6 * exp(-r*r*0.84);
        float wave = fbm(vec3(cos(swirl)*r,sin(swirl)*r,3.)*4.7,4);
        float dist = r + wave*0.105 + fine*0.037;
        float wall = 1. - smoothstep(1.18,1.6,dist);
        zones = mix(zones,white * (1.+wave*0.16),wall*0.95);
        vec3 vortex = mix(vec3(0.72,0.24,0.10),vec3(0.95,0.52,0.29),0.34 + wave*0.47 + 0.19*sin(24.*dist));
        zones = mix(zones,vortex,1.-smoothstep(0.86,1.09,dist));
      }
      col = zones * 0.971;
    } else {
      vec3 pale = vec3(0.955,0.868,0.7);
      vec3 ochre = vec3(0.74,0.586,0.4);
      float pole = smoothstep(0.54,0.98,abs(lat));
      float broad = 0.32 + 0.15*sin(lat*15.+0.7) + 0.13*sin(lat*25.3+1.8);
      float ribbon = 0.06*cos(lat*66.+0.8) + 0.065*sin(32.*lat+0.3);
      col = mix(pale, ochre, broad+ribbon+smoothstep(0.12,0.28,abs(lat))*0.21);
      col = mix(col, vec3(0.52,0.59,0.615), pole*0.73);
      float hex = length(p.xz)*cos(mod(lon+PI/6.,PI/3.)-PI/6.);
      if (p.y > 0.91) col *= 0.84+0.16*smoothstep(0.164,0.181,hex+0.018*folds);
      col *= 0.98 + 0.063*eddy + 0.044*folds + 0.035*fine + 0.53*lace;
    }
  #elif BODY_TYPE == 2
    // 冰巨星：海王星的带状气流和甲烷冰云更清楚，天王星有较均匀的高空霾层。
    float drift = 0.003*uTime;
    float turb = fbm(vec3(p.x*6.+drift,p.y*18.,p.z*6.),4);
    float detail = 1. - smoothstep(0.005,0.023,length(fwidth(p)));
    float fine = fbm(vec3(p.x*14.,p.y*75.,p.z*14.) + 0.75*turb,3) * detail;
    float lat = p.y + 0.013*turb + 0.004*fine;
    float bands = 0.5 + 0.25*sin(lat*17.+turb*0.28) + 0.14*cos(lat*42.) + 0.11*sin(lat*88. + 2.*turb);
    if(uId < 7.5) {
      col = mix(vec3(0.51,0.76,0.81),vec3(0.68,0.87,0.87),0.55*bands+0.18*turb);
      float polar = smoothstep(0.47,0.84,lat);
      col = mix(col,vec3(0.78,0.90,0.88),polar*0.69);
      col += 0.011*fine + vec3(0.046,0.048,0.038) * exp(-abs(lat-0.64)*89.);
      col += 0.075*smoothstep(0.36,0.75,fine*0.69+turb*0.68);
    } else {
      float lon = atan(p.z, p.x);
      vec2 storm = vec2(atan(sin(lon-0.9),cos(lon-0.9)),p.y+0.32);
      float oval = length(storm/vec2(0.225,0.098));
      float gds = 1. - smoothstep(0.53,1.46,oval+0.15*turb);
      col = mix(vec3(0.158,0.32,0.58),vec3(0.35,0.58,0.87),0.91*bands+turb*0.23);
      col = mix(col,vec3(0.06,0.15,0.33),gds*0.76);
      float jets = fbm(vec3(p.x*4.8+drift,p.y*56.,p.z*4.8) + 0.48*turb,3);
      float wake = exp(-abs(oval-1.17)*6.) * smoothstep(-0.04,0.07,storm.y);
      float cirrus = smoothstep(0.36,0.77,0.96*jets+0.47*turb+0.20*fine+0.41*wake);
      col += (0.031*turb+0.039*fine+0.013*jets)*vec3(0.92,1.,1.05);
      col = mix(col,vec3(0.85,0.94,1.),cirrus*(0.24+0.32*detail)+0.27*wake);
    }
${SMALL_WORLDS}
  #else
    // 反照率、撞击坑两方向坡度、月海四个通道。法线随天体旋转，坑壁阴影随太阳方向变化。
    float large = fbm(p*3.3+uSeed,5);
    float rough = fbm(p*35.0,4);
    bool moon = uId > 8.5 && uId < 9.5;
    vec2 coord = moon ? vUv : vUv + vec2(uSeed*0.19,0.);
    vec4 surface = uRelief ? texture2D(uImpact,coord) : vec4(0.5,0.5,0.5,0.);
    float maria = 0.;
    if (moon && uRelief) {
      float ridge = fbm(p*13. + large + 1.7,4);
      vec2 delta = vec2(large+0.65*rough,ridge) * vec2(0.028,0.056);
      float basin = texture2D(uImpact,vUv+delta).a;
      // 古老熔岩原的边缘被山脊和溅射物打断，明暗不直接沿椭圆切换。
      float lava = 0.73 * basin + (0.74*ridge+0.41*large+0.34*rough)*(0.66+basin*0.37);
      maria = smoothstep(0.17,0.88,lava) * (0.86+0.11*rough);
    }
    float albedo = surface.r - 0.5;
    vec3 east = normalize(vEast);
    vec3 north = normalize(cross(n,east));
    vec2 slopes = (surface.gb-vec2(0.502)) * (1.68 - 1.02*maria);
    slopes *= 1.0 - smoothstep(0.993,1.0,abs(p.y));
    litNormal = normalize(n + slopes.x*east + slopes.y*north);
    if (moon) {
      col = mix(vec3(0.765,0.749,0.738),vec3(0.344,0.354,0.367),maria);
      col += (large*0.166 + rough*0.146 + albedo*1.52) * (1. - maria*0.34);
      col *= 0.95 + 0.104*fbm(p*12.0+2.3,4);
    } else {
      col = mix(uColor,uColor2,clamp(0.22 + large*0.38 + rough*0.2,0.,1.));
      col *= clamp(0.98 + large*0.46 + rough*0.28 + albedo,0.44,1.51);
      if (uId == 14.) { // 冥卫一北极的深色沉积
        col = mix(col, col*vec3(0.88,0.50,0.36),smoothstep(0.62,0.93,p.y+large*0.26));
      } else if (uId == 15.) { // 土卫八前、后半球的反照率差异和赤道山脊
        float frost = smoothstep(-0.47,0.43,p.z + 1.1*abs(p.y) + large*0.52 + rough*0.14);
        col *= mix(vec3(0.28,0.20,0.17),vec3(1.29,1.36,1.41),frost);
        float ridge = exp(-abs(p.y) * 78.);
        litNormal = normalize(litNormal + 0.42*ridge*sign(p.y)*north);
      } else if (uId == 16.) { // 土卫一的赫歇尔撞击坑
        vec3 center = normalize(vec3(0.73,-0.05,-0.68));
        float r = length(p - center) * 3.02 + rough*0.04;
        vec3 radial = p-center*dot(p,center);
        vec3 axis = east*dot(radial,vec3(p.z,0.,-p.x)) + north*radial.y;
        axis /= max(0.0001,length(axis));
        float wall = smoothstep(0.25,0.9,r)*(1.-smoothstep(0.9,1.,r));
        float peak = smoothstep(0.,0.12,r)*(1.-smoothstep(0.12,0.28,r));
        float rim = smoothstep(0.96,1.,r)*(1.-smoothstep(1.,1.22,r));
        litNormal = normalize(litNormal + axis*(0.48*peak + 0.33*rim - 0.60*wall));
        col *= 1.+0.32*rim+0.2*peak-0.12*wall;
      } else if (uId == 17.) { // 木卫四：密集的亮色溅射痕
        col *= 0.81;
        col += max(0.,albedo - 0.02) * 1.39;
      }
    }
  #endif

  float ndl = dot(n,l);
  float mu = clamp(dot(n,vdir),0.,1.);
  float day = pow(max(ndl,0.),0.54);
  float light = 0.035 + 1.1 * day;
  #if BODY_TYPE == 0 || BODY_TYPE == 7 || (BODY_TYPE >= 8 && BODY_TYPE != 11)
    float terrain = pow(max(0.,dot(litNormal,l)),0.56);
    light = 0.023 + smoothstep(-0.015,0.06,ndl) * (0.24*day+0.9*terrain);
  #endif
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
uniform float uTime;
uniform float uShell;
varying vec3 vNormalW;
varying vec3 vToEye;
${NOISE_GLSL}
void main(){
  #include <logdepthbuf_fragment>
  vec3 n = normalize(vNormalW);
  vec3 v = normalize(vToEye);
  float cs = dot(n,v);
  float alt = max(0.,uShell*sqrt(max(0.,1.-cs*cs))-1.);
  // 光球外的稀薄日冕。磁场轮廓沿半径展开，近处保留细丝与随时间变化的拱环。
  vec3 limb = normalize(n - v*cs);
  vec3 flow = limb + alt*vec3(0.011,-0.018,0.03);
  float broad = fbm(flow*4.7 + 3.8,3);
  float feather = fbm(flow*34. + 2.1*broad + 0.026*uTime,3);
  float ray = 0.79 + 0.32*broad + 0.24*feather;
  vec3 light = vec3(0.68,0.29,0.094) * exp(-alt*8.6) * ray;
  light += vec3(0.29,0.175,0.11) * exp(-alt*3.6) * (0.37 + broad*0.31);
  if (alt < 0.28) {
    float activity = smoothstep(-0.14,0.37,broad+0.47*feather);
    vec3 arc = limb * (1. + alt);
    float plasma = snoise(arc*11.5 + 0.058*uTime + 1.25*alt + 0.093*feather);
    float hot = exp(-abs(plasma)*23.) + 0.42*exp(-abs(plasma+0.26)*24.);
    float height = 0.023 + 0.074*activity;
    float arch = activity * hot * exp(-alt/height) * (1. - smoothstep(0.11,0.24,alt));
    light += vec3(1.0,0.25,0.035) * arch;
    light += vec3(1.,0.35,0.042) * exp(-alt*94.) * (0.72+0.51*feather+0.42*activity);
  }
  gl_FragColor = vec4(light,1.);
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
    float px = max(fwidth(t),0.004);
    float rings = 0.;
    for (int i=0;i<7;i++) {
      float f = float(i);
      float center = 0.095 + 0.133*f + 0.05*sin(f*2.27);
      float width = (i == 6 ? 0.028 : 0.013);
      rings += (1.-smoothstep(0.,width + px,abs(t-center))) * width/(width+0.45*px);
    }
    a = 0.024 + 0.88*rings;
    col = mix(uColor, uColor2, bands*0.6) * 0.77;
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
