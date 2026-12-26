// 固定种子的表面材质，按天体家族分别编译。冰裂隙、沉积物和火山口均为模拟纹理。
export const BUMP = /* glsl */`
#if BODY_TYPE == 0 || BODY_TYPE >= 8
uniform float uRadius;
// 从屏幕微分恢复世界空间坡度；不规则彗核也能随观察角度和日照方向改变明暗。
vec3 slopeNormal(vec3 n, float height) {
  vec3 coord = -vToEye / uRadius;
  vec3 dx = dFdx(coord), dy = dFdy(coord);
  vec3 rx = cross(dy, n), ry = cross(n, dx);
  float det = dot(dx, rx);
  vec3 slope = (dFdx(height)*rx + dFdy(height)*ry) * sign(det);
  // 掠射角处一个像素覆盖大片地形，减弱超过采样分辨率的坡度。
  float fade = 1. - smoothstep(0.008,0.046,max(length(dx),length(dy)));
  return normalize(n - fade * slope / max(abs(det), 1.e-12));
}
#endif

#if BODY_TYPE == 0
uniform vec4 uBasin;

// 坑缘亮带和坑壁的法线随局部地形变化，太阳从另一侧照射时阴影方向也会改变。
void basinRelief(vec3 p, vec3 n, float large, float rough, inout vec3 col, inout vec3 litNormal) {
  if (uBasin.w <= 0.) return;
  vec3 center = normalize(uBasin.xyz);
  float r = length(p - center) / uBasin.w;
  r *= 1. + 0.052*rough + 0.032*large;
  float base = 1. - smoothstep(0.54,0.99,r);
  float rim = smoothstep(0.85,0.99,r) * (1.-smoothstep(0.99,1.26,r));
  float peak = 1.-smoothstep(0.026,0.26,r);
  float wall = smoothstep(0.42,0.76,r)*(1.-smoothstep(0.76,0.98,r));
  float height = 0.025*rim - 0.090*base + 0.059*peak;
  float tone = 1. + 0.21*rim + 0.22*peak - 0.11*wall;
  if (uId == 18.) { // 土卫三的古老大坑内壁已松弛，伊萨卡峡谷从附近穿过。
    float d = abs(dot(p,center) + 0.12 + large*0.06 + rough*0.017);
    float scar = (1.-smoothstep(0.012,0.036,d)) * smoothstep(-0.28,0.45,p.x+0.75*p.z+large*0.22);
    height = 0.53*height - 0.014*scar;
    tone -= 0.20*scar;
  } else if (uId == 19.) { // 天卫二冰环位于暗色坑底。
    float ring = 1.-smoothstep(0.06,0.21,abs(0.59-r));
    col = mix(col*0.78,vec3(0.97,0.95,0.92),0.94*ring);
    tone -= 0.15*base;
  } else if (uId == 20.) { // 谷神星的盐类沉积，只在奥卡托坑的局部可见。
    float salt = 1.-smoothstep(0.09,0.25,r + rough*0.13);
    salt += 0.52*(1.-smoothstep(0.05,0.15,length(p-center-vec3(0.04,0.,0.025))/uBasin.w+rough*0.1));
    col = mix(col*0.78,vec3(1.),salt);
  }
  vec3 basinN = slopeNormal(n, height*uBasin.w);
  litNormal = normalize(basinN + (litNormal-n)*(1.-base*0.63));
  col *= tone;
}
#endif
`;

export const SMALL_WORLDS = /* glsl */`
  #elif BODY_TYPE == 8
    // 彗核：分层的断崖、暴露的冰和较平坦的积尘区。
    vec3 rock = vPosL + uSeed*0.37;
    float terrainN = fbm(rock*2.2, 4);
    float fissure = ridged(rock*5.2 + 0.96*terrainN, 4);
    float cracks = smoothstep(0.77,0.98,fissure);
    float pebble = fbm(vPosL*54., 3);
    float silt = smoothstep(0.28,0.70, 0.54 - 0.72*terrainN + 0.22*pebble);
    float seam = sin(53.*vPosL.z + 17.*vPosL.x + 3.8*terrainN + fissure);
    float rocky = (1.-0.82*silt) * (seam*0.14 + pebble*0.56 + cracks);
    litNormal = slopeNormal(n, rocky*0.0011 + 0.006*fissure + 0.019*terrainN);
    float ice = smoothstep(0.34,0.84,0.38*pebble + terrainN + 0.18*cracks);
    col = mix(vec3(0.28,0.261,0.245),vec3(0.60,0.57,0.52),0.22+0.69*silt+0.15*seam);
    col *= 0.97 + 0.35*pebble - 0.32*cracks;
    col = mix(col,vec3(0.66,0.65,0.63),ice*0.52);
  #elif BODY_TYPE == 9
    // 冰壳卫星。用球面上的扭曲等值线产生多代交叠断裂，不依赖经纬图的极点。
    bool europa = uId == 10.;
    bool enceladus = uId == 11.;
    bool triton = uId == 13.;
    vec3 field = p + vec3(uSeed*0.17, 0.38, 7.8);
    float large = fbm(field*3.9,5);
    float frost = fbm(field*54. + large,4);
    float bands = fbm(field*13.,4);
    float d = snoise(field*1.6 + 0.10*large + 0.018*bands);
    float e = snoise(field*2.9 + vec3(2.9,0.2,5.4) + 0.082*large);
    float f = snoise(p*6.8 + 1.6 + bands*0.02);
    float cracks = min(abs(d), min(abs(e)*1.36,abs(f)*2.9));
    float aa = clamp(fwidth(cracks), 0.004,0.06);
    float line = 1. - smoothstep(0.006,0.018 + aa, cracks);
    float stain = 1. - smoothstep(0.012,0.102,cracks);
    float rime = 1. - smoothstep(0.,0.016+aa*0.5,abs(cracks-0.028));
    vec4 pits = uRelief ? texture2D(uImpact,vUv+vec2(0.23*uSeed,0.)) : vec4(0.5);
    float pock = europa ? 0.04 : enceladus ? 0.19 : triton ? 0.12 : 0.65;
    float relief = 0.0028*bands + 0.00062*frost - 0.00055*stain + 0.00029*rime;
    if (europa) {
      vec3 ice = mix(vec3(0.73,0.56,0.39),vec3(0.95,0.90,0.77),clamp(0.54+large+bands*0.39,0.,1.));
      float mineral = smoothstep(0.05,0.73,0.76*large + bands*0.67 + 0.11*frost);
      ice = mix(ice,vec3(0.56,0.315,0.202),min(1.,0.78*mineral + 0.38*stain));
      col = mix(ice,vec3(0.31,0.178,0.135),0.64*line);
    } else if (triton) {
      float cap = 1.-smoothstep(-0.45,-0.12,p.y+large*0.28+0.16*bands);
      col = mix(vec3(0.61,0.58,0.53),vec3(0.92,0.86,0.81),cap);
      col += vec3(0.38,0.24,0.18)*large - 0.085*stain;
    } else if (uId == 21.) {
      // 土卫四：冰崖的亮面沿裂隙延伸，背向运动的一侧有多条长弧。
      float slope = smoothstep(-0.41,0.6, -p.z + large*0.36);
      float arc = abs(dot(p,normalize(vec3(-0.3,0.93,0.45))) + 0.46 + 0.19*d + 0.036*bands);
      float ribbon = 1.-smoothstep(0.004,0.019+aa*0.31,abs(arc-0.025));
      float cliffs = min(1.,ribbon+0.28*stain+0.80*line)*slope;
      col = mix(vec3(0.79,0.78,0.74),vec3(0.45,0.43,0.42),slope*0.8+0.37*large);
      col = mix(col,vec3(0.96,0.96,0.93),cliffs);
      relief += 0.0017*cliffs;
      pock = 0.94;
    } else if (uId == 22.) {
      // 天卫五：暗色旧地形穿插方向各异的卵形冕区，内部带有一层层槽沟。
      vec2 q = vec2(0.85*p.x-0.52*p.z,0.52*p.x+0.85*p.z);
      float coronaA = length(vec2(q.x*1.65,p.y + 0.06)) + 1.8*max(0.,-q.y);
      float coronaB = abs(q.y)*0.89 + abs(p.y+q.y*0.42+0.33)*0.83 + max(0.,-q.x);
      float coronaC = length(q*vec2(1.,1.57)+vec2(0.22,0.14)) + 1.6*max(0.,p.y);
      float zone = min(min(coronaA,coronaB),coronaC) + 0.038*large + 0.011*bands;
      float crust = 1.-smoothstep(0.51,0.58,zone);
      float terrace = smoothstep(0.32,0.55,zone) * (1.-smoothstep(0.60,0.72,zone));
      float folds = sin(92.*zone + 0.83*bands) * (1.-smoothstep(0.013,0.042,fwidth(zone)));
      col = mix(vec3(0.49,0.48,0.455),vec3(0.72,0.69,0.63),crust);
      col += 0.19*large + 0.14*terrace*folds - 0.10*line;
      relief += 0.006*crust + 0.0035*terrace*folds;
      pock = 1.18 - 0.86*crust;
    } else if (uId == 23. || uId == 24.) {
      // 天卫一的分支峡谷与天卫三较长的裂谷，沟底较平坦，老地层保留撞击坑。
      bool ariel = uId == 23.;
      float belt = abs(dot(p,normalize(vec3(0.28,-0.95,0.37)))+0.19*d+0.043*large+0.016*bands);
      float fault = abs(dot(p,normalize(vec3(-0.71,0.18,0.85)))+0.43+0.09*e+0.025*bands);
      float branch = abs(dot(p,normalize(vec3(0.56,0.69,-0.45))) + 0.22 + 0.18*d + 0.025*e);
      float distanceToFloor = ariel ? min(belt,min(branch,fault)*1.33) : fault;
      float erosion = smoothstep(-0.14,0.59,(ariel ? 0.32 + 0.37*p.x : p.z+0.32*p.y) + large*0.51 + 0.18*e);
      float canyon = (1.-smoothstep(0.006,0.029,distanceToFloor))*erosion;
      float edge = (1.-smoothstep(0.,0.017,abs(distanceToFloor-0.030)))*erosion;
      col = ariel ? vec3(0.617,0.613,0.59) : vec3(0.703,0.65,0.605);
      col += 0.143*large + 0.10*edge - 0.076*canyon - 0.032*stain;
      relief += 0.00056*edge - 0.003*canyon;
      pock = (ariel ? 0.78 : 1.26)*(1.-0.83*canyon);
    } else {
      vec3 white = enceladus ? vec3(0.94,0.965,0.98) : vec3(0.72,0.67,0.59);
      vec3 dark = enceladus ? vec3(0.67,0.80,0.86) : vec3(0.29,0.24,0.21);
      float province = smoothstep(-0.18,0.28,large + 0.63*bands + 0.043*e);
      col = mix(white,dark,0.69*province + 0.12*stain + 0.21*line);
      if (enceladus) {
        float stripes = smoothstep(0.72,1.,sin(98.*p.x + 11.*p.z + 1.25*bands)) * smoothstep(0.86,0.99,-p.y);
        col -= stripes * vec3(0.38,0.22,0.13);
      }
    }
    vec3 east = normalize(vEast);
    vec3 north = normalize(cross(n,east));
    vec3 bumps = ((pits.g-0.5)*east + (pits.b-0.5)*north)*pock;
    litNormal = normalize(slopeNormal(n, relief) + bumps);
    col += 0.10*frost + 0.10*bands + 0.060*rime + (pits.r - 0.5)*pock*0.73;
  #elif BODY_TYPE == 10
    // 木卫一：硫磺与二氧化硫的浅色沉积、红色喷发晕和玄武岩质火山口。
    float land = fbm(p*4.1 + 0.7, 5);
    float dust = fbm(p*13. + 1.55*land, 4);
    float fine = fbm(p*66. + 0.37*dust, 3);
    float caldera = snoise(p*10. + 4.7 + 0.08*fine);
    float vents = smoothstep(0.58,0.80,caldera + 0.18*dust + 0.10*fine);
    float aureole = smoothstep(0.2,0.72,caldera + 0.2*dust);
    float mineral = smoothstep(-0.31,0.33,land + 0.74*dust);
    col = mix(vec3(0.94,0.85,0.62),vec3(0.87,0.61,0.19),mineral);
    col = mix(col,vec3(0.61,0.28,0.13),smoothstep(0.56,1.0,abs(p.y) + 0.21*dust)*0.75 + aureole*0.61);
    col = mix(col,vec3(0.18,0.12,0.09),vents);
    col += 0.16*dust + 0.11*fine;
    litNormal = slopeNormal(n,0.00092*fine + 0.0028*dust - 0.0022*vents);
  #elif BODY_TYPE == 11
    // 土卫六：不透明的烃类雾霾掩盖地貌，北、南半球有轻微色差。
    float stratus = fbm(vec3(4.*p.x, 37.*p.y, 4.*p.z), 4);
    float haze = smoothstep(-0.1,0.53,p.y + 0.06*stratus);
    float cap = smoothstep(0.72,0.99,abs(p.y) + stratus*0.024);
    col = mix(vec3(0.93,0.654,0.27),vec3(0.76,0.527,0.28),haze);
    col = mix(col,vec3(0.63,0.48,0.32),cap);
    col += 0.026*stratus + 0.036*fbm(p*5.,3);
  #elif BODY_TYPE == 12
    // 冥王星：红棕色低反照率带和汤博区的两片氮冰平原（位置和边界均为示意）。
    float highland = fbm(p*4.3,5);
    float ridge = fbm(p*19.+highland,4);
    float fleck = fbm(p*73.,3);
    vec2 q = p.zy + vec2(highland,ridge)*0.073;
    float west = length((q-vec2(-0.17,0.26)) / vec2(0.29,0.53));
    float east = length((q-vec2(0.19,0.28)) / vec2(0.29,0.43));
    float heart = (1.-smoothstep(0.76,1.08,min(west,east)+0.09*ridge)) * smoothstep(0.48,0.78,-p.x);
    float plain = smoothstep(0.20,0.82,abs(p.y)+highland*0.56+0.21*ridge);
    float dark = 1.-smoothstep(0.07,0.36,abs(p.y+0.08 + 0.24*highland + 0.09*ridge));
    vec4 craters = uRelief ? texture2D(uImpact, vUv + vec2(0.604,0.)) : vec4(0.5);
    col = mix(vec3(0.70,0.51,0.38),vec3(0.84,0.78,0.72),plain);
    col = mix(col,vec3(0.27,0.135,0.096),dark*0.88);
    col += highland*0.22 + ridge*0.19 + fleck*0.15 + (craters.r-0.5)*0.78;
    col = mix(col,vec3(0.91,0.84,0.76)+0.046*ridge+0.048*fleck,heart);
    vec3 x = normalize(vEast);
    vec3 slope = x*(craters.g-0.5) + normalize(cross(n,x))*(craters.b-0.5);
    litNormal = normalize(slopeNormal(n,(0.0032*ridge+0.00075*fleck)*(1.-heart)) + slope*(1.-heart)*1.1);
`;
