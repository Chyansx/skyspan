// 固定种子的表面材质，按天体家族分别编译。冰裂隙、沉积物和火山口均为模拟纹理。
export const BUMP = /* glsl */`
#if BODY_TYPE == 0 || BODY_TYPE >= 8
uniform mat4 modelMatrix;
uniform float uRadius;

// 把本体坐标中的梯度转到世界坐标，再投影到实际网格的切平面。
// 屏幕微分只估计一个像素覆盖的范围，不参与相邻像素的明暗计算。
vec3 worldSlope(vec3 n, vec3 gradient) {
  vec3 g = mat3(modelMatrix)*gradient/uRadius;
  return g - n*dot(n,g);
}
float stepSlope(float lo, float hi, float x) {
  float t = clamp((x-lo)/(hi-lo),0.,1.);
  return 6.*t*(1.-t)/(hi-lo);
}
float pixelSpan(vec3 p) {
  return max(length(dFdx(p)),length(dFdy(p)));
}
#endif

#if BODY_TYPE == 0 || BODY_TYPE == 7 || BODY_TYPE == 9 || BODY_TYPE == 12
// 不规则天体沿长轴展开 UV。用 UV 纬度处理极点，避免错把本体 Y 轴当成极轴。
vec3 impactSlope(vec3 n, vec2 encoded) {
  vec3 east = vEast - n*dot(n,vEast);
  east /= max(length(east),1.e-5);
  vec2 slope = (encoded - 128./255.) * (1.-smoothstep(0.92,1.,abs(2.*vUv.y-1.)));
  return east*slope.x + cross(n,east)*slope.y;
}
#endif

#if BODY_TYPE >= 8 && BODY_TYPE != 11
// 频率超过像素覆盖能力时让这一层的颜色和坡度一起消退。
float reliefFbm(vec3 p, float freq, int oct, float pixel, out vec3 gradient) {
  float value = 0., amplitude = 0.5;
  gradient = vec3(0.);
  for (int i=0; i<5; ++i) {
    if (i>=oct) break;
    float weight = amplitude*(1.-smoothstep(0.16,0.59,freq*pixel));
    vec3 g;
    value += weight*snoise(p*freq,g);
    gradient += weight*freq*g;
    freq *= 2.03;
    amplitude *= 0.5;
  }
  return value;
}
#endif

#if BODY_TYPE == 0
uniform vec4 uBasin;

// 沿坑底、坑缘和中央峰的径向剖面求坡度。碎石扰动轮廓和反照率，
// 不把亚像素级的噪声放大成整片陡坡。
void basinRelief(vec3 p, vec3 n, float large, float rough, inout vec3 col, inout vec3 litNormal) {
  if (uBasin.w <= 0.) return;
  vec3 center = normalize(uBasin.xyz);
  vec3 delta = p-center;
  float dist = length(delta);
  float warp = 1. + 0.025*rough + 0.052*large;
  float r = dist*warp/uBasin.w;
  float base = 1. - smoothstep(0.54,0.99,r);
  float rim = smoothstep(0.85,0.99,r) - smoothstep(0.99,1.26,r);
  float peak = 1.-smoothstep(0.026,0.26,r);
  float wall = smoothstep(0.42,0.76,r)*(1.-smoothstep(0.76,0.98,r));
  float profile = 0.025*(stepSlope(0.85,0.99,r)-stepSlope(0.99,1.26,r))
                + 0.090*stepSlope(0.54,0.99,r) - 0.059*stepSlope(0.026,0.26,r);
  vec3 gradient = delta * (warp*profile/max(dist,1.e-5));
  float tone = 1. + 0.15*rim + 0.17*peak - 0.095*wall;
  if (uId == 18.) { // 土卫三的古老大坑内壁已松弛，伊萨卡峡谷从附近穿过。
    float d = dot(p,center) + 0.12 + large*0.06 + rough*0.009;
    float reach = smoothstep(-0.28,0.45,p.x+0.75*p.z+large*0.22);
    float scar = (1.-smoothstep(0.012,0.036,abs(d))) * reach;
    gradient = 0.53*gradient + center*(0.014*uBasin.w*reach*sign(d)*stepSlope(0.012,0.036,abs(d)));
    tone -= 0.20*scar;
  } else if (uId == 19.) { // 天卫二冰环位于暗色坑底。
    float ring = 1.-smoothstep(0.06,0.21,abs(0.59-r));
    col = mix(col*0.78,vec3(0.97,0.95,0.92),0.94*ring);
    tone -= 0.15*base;
  } else if (uId == 20.) { // 谷神星的盐类沉积，只在奥卡托坑的局部可见。
    float salt = 1.-smoothstep(0.09,0.25,r + rough*0.13);
    salt += 0.52*(1.-smoothstep(0.05,0.15,length(p-center-vec3(0.04,0.,0.025))/uBasin.w+rough*0.1));
    col = mix(col*0.78,vec3(1.),min(salt,1.));
  }
  float fade = 1.-smoothstep(0.028,0.16,pixelSpan(p)/uBasin.w);
  gradient = (gradient-p*dot(gradient,p))/length(vPosL);
  litNormal = normalize(n - fade*worldSlope(n,gradient) + (litNormal-n)*(1.-base*0.63));
  col *= mix(1.,tone,fade);
}
#endif
`;

export const SMALL_WORLDS = /* glsl */`
  #elif BODY_TYPE == 8
    // 彗核：分层的断崖、暴露的冰和较平坦的积尘区。
    vec3 rock = vPosL + uSeed*0.37;
    float pixel = pixelSpan(vPosL);
    vec3 bed, grit;
    float terrainN = reliefFbm(rock,2.2,4,pixel,bed);
    float fissure = ridged(rock*5.2 + 0.96*terrainN, 4);
    float cracks = smoothstep(0.77,0.98,fissure);
    float pebble = reliefFbm(vPosL,54.,3,pixel,grit);
    float silt = smoothstep(0.28,0.70, 0.54 - 0.72*terrainN + 0.22*pebble);
    float angle = 53.*vPosL.z + 17.*vPosL.x + 3.8*terrainN + fissure;
    float seam = sin(angle);
    vec3 layer = cos(angle)*(vec3(17.,0.,53.)+3.8*bed);
    vec3 rockSlope = 0.019*bed + (1.-0.82*silt)*(0.00059*grit+0.00036*layer);
    litNormal = normalize(n - worldSlope(n,rockSlope));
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
    float pixel = pixelSpan(p);
    vec3 plate, crystals, grain;
    float large = reliefFbm(field,3.9,5,pixel,plate);
    float frost = reliefFbm(field+large/54.,54.,4,pixel,crystals);
    float bands = reliefFbm(field,13.,4,pixel,grain);
    float d = snoise(field*1.6 + 0.10*large + 0.018*bands);
    float e = snoise(field*2.9 + vec3(2.9,0.2,5.4) + 0.082*large);
    float f = snoise(p*6.8 + 1.6 + bands*0.02);
    // 在取绝对值之前估计裂缝的屏幕宽度，以免跨过零点时变成断线。
    vec3 faults = vec3(d,e*1.36,f*2.9);
    vec3 width = max(vec3(0.004),fwidth(faults));
    vec3 edges = 1.-smoothstep(vec3(0.006),0.018+0.66*width,abs(faults));
    edges *= 0.032/(0.032+0.34*width);
    float line = max(edges.x,max(edges.y,edges.z));
    float cracks = min(abs(faults.x),min(abs(faults.y),abs(faults.z)));
    float aa = min(pixel*5.,0.06);
    float stain = 1. - smoothstep(0.012,0.102,cracks);
    float rime = 1. - smoothstep(0.,0.016+aa*0.5,abs(cracks-0.028));
    vec4 pits = uRelief ? texture2D(uImpact,vUv+vec2(0.23*uSeed,0.)) : vec4(0.5);
    float pock = europa ? 0.04 : enceladus ? 0.19 : triton ? 0.12 : 0.65;
    vec3 relief = 0.0032*plate + 0.00175*grain + 0.00033*crystals;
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
      vec3 axis = normalize(vec3(-0.3,0.93,0.45));
      float plane = dot(p,axis) + 0.46 + 0.19*d + 0.036*bands;
      float arc = abs(plane);
      float ribbon = 1.-smoothstep(0.004,0.019+aa*0.31,abs(arc-0.025));
      float cliffs = min(1.,ribbon+0.28*stain+0.80*line)*slope;
      col = mix(vec3(0.79,0.78,0.74),vec3(0.45,0.43,0.42),slope*0.8+0.37*large);
      col = mix(col,vec3(0.96,0.96,0.93),cliffs);
      relief -= 0.0016*slope*axis*sign(plane)*sign(arc-0.025)*stepSlope(0.004,0.019+aa*0.31,abs(arc-0.025));
      pock = 0.94;
    } else if (uId == 22.) {
      // 天卫五：暗色旧地形穿插方向各异的卵形冕区，内部带有一层层槽沟。
      vec2 q = vec2(0.85*p.x-0.52*p.z,0.52*p.x+0.85*p.z);
      float coronaA = length(vec2(q.x*1.65,p.y + 0.06)) + 1.8*max(0.,-q.y);
      float coronaB = abs(q.y)*0.89 + abs(p.y+q.y*0.42+0.33)*0.83 + max(0.,-q.x);
      float coronaC = length(q*vec2(1.,1.57)+vec2(0.22,0.14)) + 1.6*max(0.,p.y);
      float shell = min(min(coronaA,coronaB),coronaC);
      float zone = shell + 0.038*large + 0.011*bands;
      float crust = 1.-smoothstep(0.51,0.58,zone);
      float terrace = smoothstep(0.32,0.55,zone) * (1.-smoothstep(0.60,0.72,zone));
      float wave = 92.*zone + 0.83*bands;
      float fade = 1.-smoothstep(0.013,0.042,fwidth(shell));
      float folds = sin(wave)*fade;
      col = mix(vec3(0.49,0.48,0.455),vec3(0.72,0.69,0.63),crust);
      col += 0.19*large + 0.14*terrace*folds - 0.10*line;
      // 每个冕区沿自己的等值线法向隆起。q 是本体绕极轴旋转后的平面坐标。
      vec3 qx = vec3(0.85,0.,-0.52), qy = vec3(0.52,0.,0.85);
      vec3 pole = vec3(0.,1.,0.);
      vec3 radial;
      if (shell == coronaA) {
        radial = (1.65*1.65*q.x*qx + (p.y+0.06)*pole)/max(coronaA,0.1) - 1.8*step(q.y,0.)*qy;
      } else if (shell == coronaB) {
        radial = 0.89*sign(q.y)*qy - step(q.x,0.)*qx + 0.83*sign(p.y+q.y*0.42+0.33)*(pole+0.42*qy);
      } else {
        radial = ((q.x+0.22)*qx + 1.57*(q.y*1.57+0.14)*qy)/max(coronaC,0.1) + 1.6*step(0.,p.y)*pole;
      }
      relief += radial * (0.26*terrace*fade*cos(wave) - 0.006*stepSlope(0.51,0.58,zone));
      pock = 1.18 - 0.86*crust;
    } else if (uId == 23. || uId == 24.) {
      // 天卫一的分支峡谷与天卫三较长的裂谷，沟底较平坦，老地层保留撞击坑。
      bool ariel = uId == 23.;
      vec3 beltAxis = normalize(vec3(0.28,-0.95,0.37));
      vec3 faultAxis = normalize(vec3(-0.71,0.18,0.85));
      vec3 branchAxis = normalize(vec3(0.56,0.69,-0.45));
      float belt = dot(p,beltAxis)+0.19*d+0.043*large+0.016*bands;
      float fault = dot(p,faultAxis)+0.43+0.09*e+0.025*bands;
      float branch = dot(p,branchAxis) + 0.22 + 0.18*d + 0.025*e;
      float distanceToFloor = ariel ? min(abs(belt),min(abs(branch),abs(fault))*1.33) : abs(fault);
      vec3 side = abs(branch) < abs(fault) && ariel ? sign(branch)*branchAxis : sign(fault)*faultAxis;
      if (ariel) side = abs(belt) <= distanceToFloor ? sign(belt)*beltAxis : 1.33*side;
      float erosion = smoothstep(-0.14,0.59,(ariel ? 0.32 + 0.37*p.x : p.z+0.32*p.y) + large*0.51 + 0.18*e);
      float canyon = (1.-smoothstep(0.006,0.029,distanceToFloor))*erosion;
      float edge = (1.-smoothstep(0.,0.017,abs(distanceToFloor-0.030)))*erosion;
      col = ariel ? vec3(0.617,0.613,0.59) : vec3(0.703,0.65,0.605);
      col += 0.143*large + 0.10*edge - 0.076*canyon - 0.032*stain;
      relief += 0.003*erosion*stepSlope(0.006,0.029,distanceToFloor)*side;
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
    vec3 bumps = impactSlope(n,pits.gb)*pock;
    litNormal = normalize(n - worldSlope(n,relief) + bumps);
    col += 0.10*frost + 0.10*bands + 0.060*rime + (pits.r - 0.5)*pock*0.73;
  #elif BODY_TYPE == 10
    // 木卫一：硫磺与二氧化硫的浅色沉积、红色喷发晕和玄武岩质火山口。
    float pixel = pixelSpan(p);
    vec3 base, mantle, grit;
    float land = reliefFbm(p+0.7/4.1,4.1,5,pixel,base);
    float dust = reliefFbm(p+1.55*land/13.,13.,4,pixel,mantle);
    float fine = reliefFbm(p+0.37*dust/66.,66.,3,pixel,grit);
    float caldera = snoise(p*10. + 4.7 + 0.08*fine);
    float vents = smoothstep(0.58,0.80,caldera + 0.18*dust + 0.10*fine);
    float aureole = smoothstep(0.2,0.72,caldera + 0.2*dust);
    float mineral = smoothstep(-0.31,0.33,land + 0.74*dust);
    col = mix(vec3(0.94,0.85,0.62),vec3(0.87,0.61,0.19),mineral);
    col = mix(col,vec3(0.61,0.28,0.13),smoothstep(0.56,1.0,abs(p.y) + 0.21*dust)*0.75 + aureole*0.61);
    col = mix(col,vec3(0.18,0.12,0.09),vents);
    col += 0.16*dust + 0.11*fine;
    vec3 relief = 0.004*base + 0.0022*mantle + 0.00048*grit;
    litNormal = normalize(n-worldSlope(n,relief)*(1.-0.84*vents));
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
    float pixel = pixelSpan(p);
    vec3 ice, ribs, grit;
    float highland = reliefFbm(p,4.3,5,pixel,ice);
    float ridge = reliefFbm(p+highland/19.,19.,4,pixel,ribs);
    float fleck = reliefFbm(p,73.,3,pixel,grit);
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
    vec3 relief = 0.003*ice + 0.002*ribs + 0.00038*grit;
    vec3 slope = 1.1*impactSlope(n,craters.gb) - worldSlope(n,relief);
    litNormal = normalize(n + slope*(1.-heart));
`;
