// 固定种子的表面材质，按天体家族分别编译。冰裂隙、沉积物和火山口均为模拟纹理。
export const BUMP = /* glsl */`
#if BODY_TYPE == 0 || BODY_TYPE >= 7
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

#if (BODY_TYPE == 0 && !defined(MEASURED)) || BODY_TYPE == 9 || BODY_TYPE == 12
// 不规则天体沿长轴展开 UV。用 UV 纬度处理极点，避免错把本体 Y 轴当成极轴。
vec3 impactSlope(vec3 n, vec2 encoded) {
  vec3 east = vEast - n*dot(n,vEast);
  east /= max(length(east),1.e-5);
  vec2 slope = (encoded - 128./255.) * (1.-smoothstep(0.92,1.,abs(2.*vUv.y-1.)));
  return east*slope.x + cross(n,east)*slope.y;
}
#endif

#if BODY_TYPE == 0 || (BODY_TYPE >= 7 && BODY_TYPE != 11)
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

#if (BODY_TYPE == 0 && !defined(MEASURED)) || BODY_TYPE == 9 || BODY_TYPE == 12
vec4 impactAt(vec2 uv) {
  vec4 flatGround = vec4(128./255.);
  return uRelief>0. ? mix(flatGround,texture2D(uImpact,uv),uRelief) : flatGround;
}

// 从坑底沿向阳切线检查近处的坑壁，浅入射光下保留被边缘遮住的窄阴影。
float pitShade(vec3 n,float alpha,float pixel) {
  float sun = dot(n,uSunDir);
  if (sun>.59 || sun<0. || pixel>.022 || uRelief<=0.) return 0.;
  vec3 east = normalize(vEast-n*dot(n,vEast));
  vec2 ray = vec2(dot(uSunDir,east),dot(uSunDir,cross(n,east)));
  vec2 stepUV = ray/vec2(2048.*max(.042,cos((vUv.y-.5)*PI)),1024.);
  float level = max(0.,log2(325.95*pixel));
  float slope = 0.;
  float span = 1.8*exp2(level);
  for(int i=0;i<4;i++) {
    float sampleA = textureLod(uImpact,vUv+stepUV*span,level).a;
    float dh = mix(128./255.,sampleA,uRelief)-alpha;
    slope = max(slope,dh*16./span-span*.00153);
    span *= 2.19;
    level += .43;
  }
  return smoothstep(.017,.18,slope-sun)*(1.-smoothstep(.42,.59,sun))*(1.-smoothstep(.008,.022,pixel))
         *(1.-smoothstep(.87,.99,abs(2.*vUv.y-1.)));
}
#endif

#if BODY_TYPE == 0 && !defined(MEASURED)
// 标志性盆地的位置在本体上固定。高频塌陷只在近景中参与坡度和溅射色。
void basinRelief(vec3 p, vec3 n, float large, float rough, inout vec3 col, inout vec3 litNormal) {
  if (uBasin.w<=0.) return;
  vec3 center = normalize(uBasin.xyz);
  vec3 delta = p-center;
  float dist = length(delta);
  float warp = 1.+.049*rough+.067*large;
  float r = dist*warp/uBasin.w;
  float base = 1.-smoothstep(.61,.985,r);
  float rim = smoothstep(.85,.99,r)-smoothstep(.99,1.26,r);
  float peak = 1.-smoothstep(.012,.209,r);
  float wall = smoothstep(.42,.76,r)*(1.-smoothstep(.76,.98,r));
  float ledge = .811+.062*rough+.049*large;
  float px = pixelSpan(p)/uBasin.w;
  vec3 rock;
  float fracture = reliefFbm(delta/uBasin.w,12.,4,px,rock);
  float cut = max(0.,r+fracture*(.047*peak+.02*wall));
  float profile = (basinHeight(cut+.004)-basinHeight(cut-.004))/.008;
  vec3 sun = uSunDir*mat3(modelMatrix)/uRadius;
  vec3 along = sun-p*dot(sun,p);
  float rise = dot(p,sun)/max(.001,length(along));
  float advance = dot(delta,along)/(uBasin.w*max(.001,length(along)));
  float toRim = max(0.,sqrt(max(0.,.96-r*r+advance*advance))-advance);
  float horizon = basinHeight(.99)-basinHeight(r)-toRim*(rise+.5*uBasin.w*toRim);
  float shadow = smoothstep(-.016,.028,horizon)*(1.-smoothstep(.79,.98,r));
  profile += .013*(stepSlope(ledge-.088,ledge,r)-stepSlope(ledge,ledge+.076,r));
  vec3 gradient = delta*(warp*profile/max(dist,1.e-5));
  // 中央峰和内壁上有折断的岩面，坡上明暗跟随太阳而动。
  float talus = .81*wall+.28*base+.94*peak+.43*rim;
  float soft = min(.38,.047+px*29.);
  gradient -= rock*(2.*smoothstep(-soft,soft,fracture)-1.)*talus*.0061;
  float tone = 1.+.14*rim+.15*peak-.13*wall-.027*base;
  tone += (.062-.29*abs(fracture))*talus;
  tone += (.13*wall+.11*peak)*rough;
  tone *= 1.-.58*shadow;
  if (uId==ID_TETHYS) { // 冰壳松弛的奥德修斯与伊萨卡峡谷
    float d = dot(p,center)+.12+large*.06+rough*.009;
    float reach = smoothstep(-.28,.45,p.x+.75*p.z+large*.22);
    float scar = (1.-smoothstep(.006,.032,abs(d)))*reach;
    gradient += center*(.0068*reach*sign(d)*stepSlope(.006,.032,abs(d)));
    tone -= .146*scar;
  } else if (uId==ID_UMBRIEL) {
    float ring = 1.-smoothstep(.053,.19,abs(.59-r+.067*rough));
    col = mix(col*.92,vec3(.95,.94,.92),.91*ring);
    tone -= .21*base;
  } else if (uId==ID_PHOBOS || uId==ID_PROTEUS || uId==ID_AMALTHEA) {
    tone += .18*rim-.10*base+.09*rough*wall;
  }
  float fade = 1.-smoothstep(.028,.16,px);
  gradient = (gradient-p*dot(gradient,p))/length(vPosL);
  litNormal = normalize(n-fade*worldSlope(n,gradient)+(litNormal-n)*(1.-base*.31));
  col *= mix(1.,tone,fade);
}
#endif
`;

// 两个着色阶段共用坑底、中央峰与边缘的剖面。撞击场的 A 通道单位为 16 个格距。
export const IMPACT_SHAPES = /* glsl */`
#if BODY_TYPE == 0 && !defined(MEASURED)
#define USE_ROCK_OFFSET
uniform vec4 uBasin;

float basinHeight(float r) {
  float rim = smoothstep(.85,.99,r)-smoothstep(.99,1.26,r);
  float peak = 1.-smoothstep(.012,.209,r);
  float bowl = 1.-smoothstep(.61,.985,r);
  return (.029*rim+.067*peak-.109*bowl)*(uId==ID_TETHYS ? .53 : 1.);
}
float iceRidge(vec3 p) {
  return (.82-.46*p.z)*(.38+.62*smoothstep(-.06,.83,p.x-.54*p.z));
}
float rockOffset(vec3 p,vec2 uv) {
  float offset = 0.;
  if (uRelief>0.) {
    float alpha = textureLod(uImpact,uv,1.88).a;
    offset = (alpha-128./255.)*PI/64.*uRelief*(1.-smoothstep(.93,1.,abs(2.*uv.y-1.)));
  }
  if (uBasin.w>0.) {
    float r = length(p-normalize(uBasin.xyz))/uBasin.w;
    offset = mix(offset,.33*offset,smoothstep(.04,.42,1.-r))+uBasin.w*basinHeight(r);
  }
  if (uId==ID_IAPETUS) offset += .018*iceRidge(p)*(1.-smoothstep(.001,.036,abs(p.y)));
  return offset;
}
#endif
`;

// 同一撞击场用于坡影、坑壁遮蔽与溅射层。材料决定新坑能露出多少新鲜冰或碎屑。
export const ROCKY_WORLDS = /* glsl */`
#if BODY_TYPE == 0 && !defined(MEASURED)
#ifndef AXIAL_UV
// 木卫四的大型多环构造在断裂处错开，保留间断的微弱同心陡坎。
float ringBasin(vec3 p,vec3 center,float radius,float breakage,float crag,float pixel,inout vec3 slope) {
  vec3 axis = p-center;
  float r = length(axis)/radius;
  float d = r+.046*breakage+.024*crag;
  float phase = 42.*d+1.4*sin(11.*d);
  float terrace = smoothstep(.19,.45,d)*(1.-smoothstep(.79,1.11,d));
  float gaps = smoothstep(-.41,.17,breakage+.48*crag);
  float fade = 1.-smoothstep(.017,.052,pixel/radius);
  float mask = terrace*gaps*fade;
  slope += mask*axis*(.152*cos(phase)+.079*cos(2.*phase))/max(.001,r*radius);
  return .24*(1.-smoothstep(.055,.26,d))+.083*mask*sin(phase);
}

// 低角度分叉的崖壁和地堑，局部沉积压低坡度。
float chasma(vec3 p,vec3 axis,float offset,float width,float warp,float visible,inout vec3 slope) {
  float d = dot(p,axis)+offset+warp;
  float r = abs(d)/width;
  float trench = 1.-smoothstep(.12,.86,r);
  float rim = smoothstep(.59,.94,r)-smoothstep(.94,1.4,r);
  slope += visible*axis*sign(d)*(.24*stepSlope(.12,.86,r)+.052*(stepSlope(.59,.94,r)-stepSlope(.94,1.4,r)));
  return visible*(.12*rim-.10*trench);
}
#endif

vec3 crateredWorld(vec3 p, vec3 n, float pixel, out vec3 normal) {
  vec3 seed = p+vec3(.731,uSeed*.13,3.1);
  vec3 g1,g2,g3,g4;
  float province = reliefFbm(seed,2.35,4,pixel,g1);
  float strata = reliefFbm(seed+province*.024,11.5,4,pixel,g2);
  float chips = reliefFbm(seed+strata*.003,44.,4,pixel,g3);
  float dust = reliefFbm(seed,166.,4,pixel,g4);
  vec4 field = impactAt(vUv);
  float obstruction = pitShade(n,field.a,pixel);
  if (uBasin.w>0.) {
    float d = distance(p,normalize(uBasin.xyz))/uBasin.w;
    float pitVisibility = .29+.71*smoothstep(.83,1.21,d+.06*strata);
    field = mix(vec4(128./255.),field,pitVisibility);
    obstruction *= pitVisibility;
  }
  float albedo = field.r-128./255.;
  float fresh = max(0.,albedo-.048);
  float paint = province+.45*strata+.23*chips;
  float depth = 1.;
  float scatter = .73;
  float wear = 1.;
  float relief = field.a-128./255.;
  vec3 color = mix(uColor,uColor2,clamp(.14+.48*paint+.16*chips,0.,1.));
  vec3 slope = vec3(0.);
  vec3 fine = vec3(0.), grain;
  float pits = smallPits(p,28.,pixel,fine);
  float reliefTone = .058*strata+.082*chips+.117*dust+pits;
  float fleck = reliefFbm(seed,365.,3,pixel,grain);
  float noise = .079*province + reliefTone + .134*fleck;
  #ifdef AXIAL_UV
    float exposed = smoothstep(-.04,.37,strata+.32*chips+.36*province+relief);
    // 微重力下的暗色积尘与崩落露出的块状岩面。
    wear = .82+1.15*exposed;
    slope += .0035*g1;
    if (uId==ID_PHOBOS) {
      // 绕过斯蒂克尼坑的沟链：同一组槽谷在裸岩上中断。
      vec3 axis = normalize(vec3(.70,-.23,-.69));
      float q = dot(p,axis)+.041*province+.009*strata;
      float a = 161.*q+1.23*sin(19.*q)+.94*cos(32.*q);
      float area = smoothstep(-.38,.06,.24-abs(q)+.46*province+.26*chips);
      float mask = area*smoothstep(-.32,.28,.62*strata+.83*chips+.12)*(1.-smoothstep(.007,.022,pixel));
      float line = (.5+.5*sin(a));
      slope -= mask*axis*(.34*line*line*cos(a));
      color = mix(vec3(.34,.281,.243),vec3(.603,.551,.488),exposed*.33+.45);
      color += vec3(.008,.046,.074)*smoothstep(.54,.94,p.z+.52*strata);
      color -= mask*.068*line*line*line;
      depth = 1.19;
    } else if (uId==ID_DEIMOS) {
      float streak = smoothstep(.09,.61,strata+.36*chips-.26*province+relief);
      color = mix(vec3(.422,.362,.336),vec3(.718,.65,.576),.17+.74*streak);
      depth = .62;
      wear *= .48;
    } else if (uId==ID_AMALTHEA) {
      color = mix(vec3(.315,.153,.119),vec3(.73,.394,.247),clamp(.44+.53*paint+.32*exposed,0.,1.));
      color += vec3(.32,.25,.16)*smoothstep(.52,.79,paint+2.2*relief);
      scatter = .54;
    } else if (uId==ID_HAUMEA) {
      // 椭球赤道附近的小片暗红色区域。
      float spot = 1.-smoothstep(.72,1.17,length((p-vec3(-.89,-.11,.43))*vec3(2.6,3.7,2.12))+.42*paint);
      color = mix(vec3(.818,.835,.845),vec3(.535,.379,.326),spot*.69);
      color -= vec3(.046,.065,.071)*smoothstep(.14,.41,paint);
      depth = .41;
      wear *= .35;
      noise *= .49;
    } else if (uId==ID_PROTEUS) {
      color = mix(vec3(.315,.321,.327),vec3(.539,.496,.453),.29+.45*exposed+.34*province);
      depth = 1.21;
      scatter = .73;
    } else if (uId==ID_PALLAS) {
      color = mix(vec3(.358,.373,.396),vec3(.652,.637,.584),.44+.34*exposed+.41*paint);
      depth = 1.15;
    } else { // 健神星，较暗的碳质表面
      color = mix(vec3(.306,.293,.283),vec3(.468,.492,.514),.51+.51*paint+.23*exposed);
      scatter = .54;
      depth = .85;
    }
  #else
    if (uId==ID_CALLISTO) {
      color = mix(vec3(.194,.152,.136),vec3(.483,.447,.394),clamp(.48+.72*paint+.17*chips,0.,1.));
      float basin = ringBasin(p,normalize(vec3(.54,.257,.80)),.706,province,strata,pixel,slope);
      basin += ringBasin(p,normalize(vec3(-.673,.504,.542)),.48,province,strata,pixel,slope);
      color += vec3(.94,.81,.68)*basin;
      color += vec3(.56,.71,.87)*pow(fresh,.82);
      color += vec3(.68,.77,.86)*smoothstep(.24,.59,chips+.38*dust)*smoothstep(-.08,.53,paint);
      scatter = .64;
      depth = .87;
      noise *= .75;
    } else if (uId==ID_IAPETUS) {
      float frostLine = p.z+.89*abs(p.y)-.26+.45*paint+.17*chips;
      float frost = smoothstep(-.116,.171,frostLine+1.39*relief);
      vec3 soot = mix(vec3(.109,.079,.068),vec3(.393,.262,.193),.49+paint);
      color = mix(soot,vec3(.82,.797,.749)+.063*province,frost);
      float dy = p.y+.003*strata+.0017*chips;
      float mount = iceRidge(p)*(.86+.39*strata+.19*chips);
      slope.y -= .018*mount*sign(dy)*stepSlope(.001,.036,abs(dy));
      color += .121*mount*(1.-smoothstep(.003,.022,abs(dy)));
      scatter = .43+.42*frost;
      noise *= .56+.36*frost;
    } else if (uId==ID_CHARON) {
      // 北极红色沉积、赤道断崖和较年轻的南半球平原。
      float line = p.y+.21*p.x-.053+.068*province+.019*strata;
      float cap = smoothstep(.59,.96,p.y+.17*paint+.032*chips);
      float plain = smoothstep(-.103,.015,-line+.09*paint);
      color = mix(vec3(.602,.579,.556),vec3(.653,.653,.635),plain);
      color = mix(color,vec3(.405,.22,.151)+.118*paint,.92*cap);
      color += chasma(p,vec3(.21,1.,0.),-.053,.036,.068*province+.019*strata,1.,slope);
      color += chasma(p,vec3(.24,.96,-.17),-.08,.017,.062*province+.017*chips,
                      smoothstep(-.7,.09,p.x-.22*p.z+.24*strata),slope);
      depth = 1.-.63*plain;
      scatter = .74-.38*plain;
      wear -= .26*plain;
    } else if (uId==ID_ERIS || uId==ID_MAKEMAKE) {
      // 这两颗矮行星没有全球测绘。用不同覆盖程度的挥发性霜层表现颜色差别。
      bool eris = uId==ID_ERIS;
      float ice = smoothstep(.02,.43,.16+abs(p.y)*.29+.48*paint-1.42*relief);
      vec3 base = eris ? vec3(.69,.674,.639) : vec3(.512,.26,.155);
      vec3 frost = eris ? vec3(.927,.952,.973) : vec3(.817,.578,.395);
      color = mix(base,frost,ice);
      color += vec3(.12,.19,.22)*smoothstep(.71,1.,abs(p.y)+.23*paint);
      noise *= eris ? .41 : .65;
      depth = eris ? .22 : .53;
      wear = (eris ? .43 : .68)*(1.-.53*ice);
      scatter = .39;
    } else if (uId==ID_RHEA) {
      color = mix(vec3(.619,.591,.541),vec3(.864,.857,.828),.36+.52*paint+.17*p.z);
      vec3 side = normalize(vec3(.49,.8,-.11));
      float plane = dot(p,side)+.12*province+.028*strata;
      float mask = smoothstep(-.12,.39,-p.z+.29*paint);
      float filament = 1.-smoothstep(.004,.018+pixel,abs(abs(plane)-.058));
      color += .18*mask*filament+.058*mask*(1.-smoothstep(.01,.14,abs(plane)));
      slope += .0016*mask*side*sign(plane)*stepSlope(.026,.078,abs(plane));
      scatter = 1.05;
    } else if (uId==ID_OBERON) {
      color = mix(vec3(.375,.294,.262),vec3(.622,.591,.56),.48+.49*paint+.14*chips);
      color += vec3(.79,.92,1.)*fresh;
      depth = .87;
    } else if (uId==ID_UMBRIEL) {
      color = vec3(.364,.348,.333)+vec3(.062,.096,.144)*province;
    } else {
      // 土卫一与土卫三浅蓝的赤道带，前者暖色坑底更明显。
      float band = 1.-smoothstep(.04,.37,abs(p.y+.084*province));
      color = mix(uColor,uColor2,.16+.51*paint);
      color -= (uId==ID_MIMAS ? vec3(.112,.091,.05) : vec3(.141,.083,.023))*band;
      color += vec3(.055,.018,-.022)*strata;
      depth = uId==ID_MIMAS ? 1.14 : .91;
      scatter = .78;
    }
  #endif
  slope += wear*(.0039*g2+.00131*g3+.000301*g4+.000115*grain+fine);
  normal = normalize(n+impactSlope(n,field.gb)*(1.65*depth)-worldSlope(n,slope));
  color += noise + albedo*scatter + clamp(relief,-.28,.2)*.12;
  color *= 1.-min(1.,depth)*.67*obstruction;
  basinRelief(p,n,province,strata,color,normal);
  return color;
}
#endif
`;

// 断层、裸冰和碎石都用本体坐标取样。双叶彗核的两个分层中心彼此独立。
export const COMET_CRUST = /* glsl */`
#if BODY_TYPE == 8
float rubble(vec3 p,float px,inout vec3 slope) {
  float tone = 0., freq = 17.;
  for (int i=0;i<4;i++) {
    if (px*freq>.39) break;
    vec3 q = p*freq+uSeed;
    vec3 seed = mineralHash(floor(q));
    vec3 d = fract(q)-.5-.204*(seed-.5);
    float sz = .104+.204*seed.z;
    // 碎块露出多个倾角不同的破面，遮蔽集中在接地的一侧。
    vec3 axis = normalize(vec3(.27+seed.x,.49-seed.y,seed.z-.53));
    vec3 side = normalize(cross(axis,vec3(0.,1.,0.)));
    vec3 top = cross(side,axis);
    vec3 corner = vec3(dot(d,axis),dot(d,side),dot(d,top));
    vec3 box = abs(corner)*vec3(1.,1.36,1.15);
    float len = length(d);
    vec3 edge = box.x>box.y ? sign(corner.x)*axis : 1.36*sign(corner.y)*side;
    if (box.z>max(box.x,box.y)) edge = 1.15*sign(corner.z)*top;
    float r = mix(len,max(max(box.x,box.y),box.z),.69)/sz;
    float fade = (1.-smoothstep(.14,1.15,px*freq/sz))*smoothstep(.11,.51,seed.x);
    float face = 1.-smoothstep(.27,.83,r);
    float contact = smoothstep(.39,.83,r)-smoothstep(.83,1.08,r);
    tone += fade*((.076+.106*seed.y)*face-.074*contact);
    slope -= fade*mix(d/max(.001,len),edge,.69)*(.38*stepSlope(.18,.93,r));
    freq *= 2.29;
  }
  return tone;
}
vec3 cometRock(vec3 pos,vec3 n,out vec3 normal) {
  bool binary = uId==ID_67P;
  float pixel = pixelSpan(pos);
  vec3 rock = pos+vec3(uSeed*.083,-2.31,1.);
  vec3 bed,block,scree,grit,grains;
  float mass = reliefFbm(rock,2.37,4,pixel,bed);
  float flake = reliefFbm(rock+.036*mass,9.6,4,pixel,block);
  float stone = reliefFbm(rock+.006*flake,37.,4,pixel,scree);
  float grain = reliefFbm(rock,134.,4,pixel,grit);
  float dust = reliefFbm(rock,422.,3,pixel,grains);
  float neck = binary ? 1.-smoothstep(.069,.28,abs(pos.x-.21+.065*mass)) : 0.;
  float smoothFloor = smoothstep(-.14,.36,.74*neck-.89*mass+.41*flake+.18*stone-.066);
  float cliff = smoothstep(-.23,.19,mass-.48*flake+.22*stone)*(1.-.68*neck);
  // 每套层理从局部中心向外弯曲，断裂处沿不同的坡向剥落。
  vec3 lobe = binary ? mix(vec3(-.455,-.196,0.),vec3(.907,.259,.043),smoothstep(.078,.41,pos.x)) : vec3(.23,.13,-.104);
  vec3 scale = binary ? vec3(.86,1.08,.94) : uId==ID_HALLEY ? vec3(.58,1.,1.) : vec3(1.,.79,1.12);
  vec3 radius = (pos-lobe)*scale;
  vec3 axis = normalize(radius)*scale;
  float layer = length(radius)+.041*mass+.016*flake+.003*stone;
  float a = layer*118.+.71*sin(layer*42.);
  float sharp = 1.-smoothstep(.005,.023,pixel);
  float ledges = sharp*(.49*sin(a)+.33*cos(2.11*a)+.18*sin(3.14*a));
  float edge = sharp*(.49*cos(a)-.69*sin(2.11*a)+.565*cos(3.14*a));
  float fracture = abs(flake-.079*mass+.045*stone);
  float fissure = 1.-smoothstep(.003,.044+pixel*7.,fracture);
  float crack = fissure*(1.-smoothstep(.005,.032,pixel))*cliff*smoothstep(-.16,.26,stone+.53*mass);
  vec3 chip = vec3(0.);
  float rubbleTone = rubble(pos,pixel,chip);
  float talus = .36+.64*smoothstep(-.24,.23,.16*stone+.35*mass+.43*flake);
  float texturePower = .89-.63*smoothFloor+.27*cliff;
  vec3 slope = .027*bed + texturePower*(.0096*block+.0026*scree+.00069*grit+.00021*grains);
  slope -= .0054*block*(2.*smoothstep(-.069,.069,flake)-1.)*cliff;
  slope += .393*cliff*edge*(axis+.041*bed+.016*block) + talus*chip;
  normal = normalize(n-worldSlope(n,slope));
  vec3 shale = uId==ID_ENCKE ? vec3(.355,.302,.267) : vec3(.316,.29,.269);
  vec3 silt = uId==ID_HALLEY ? vec3(.46,.428,.395) : vec3(.559,.529,.488);
  vec3 surface = mix(shale,silt,.29+.65*smoothFloor);
  float exposed = smoothstep(.36,.91,mass+.52*flake+.29*stone+.21*grain)*cliff;
  surface += texturePower*(.118*stone+.134*grain+.161*dust)+.085*flake;
  surface += (.14*ledges+.047)*cliff+talus*rubbleTone;
  surface += (.058*grain+.086*dust)*smoothFloor;
  surface = mix(surface,vec3(.671,.676,.662)+.21*grain,exposed*.75);
  return surface*(1.-.286*crack);
}
#endif
`;

export const SMALL_WORLDS = /* glsl */`
  #elif BODY_TYPE == 8
    col = cometRock(vPosL,n,litNormal);
  #elif BODY_TYPE == 9
    // 冰壳卫星。用球面上的扭曲等值线产生多代交叠断裂，不依赖经纬图的极点。
    bool europa = uId == ID_EUROPA;
    bool enceladus = uId == ID_ENCELADUS;
    bool triton = uId == ID_TRITON;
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
    vec4 pits = impactAt(vUv);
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
    } else if (uId == ID_DIONE) {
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
    } else if (uId == ID_MIRANDA) {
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
    } else if (uId == ID_ARIEL || uId == ID_TITANIA) {
      // 天卫一的分支峡谷与天卫三较长的裂谷，沟底较平坦，老地层保留撞击坑。
      bool ariel = uId == ID_ARIEL;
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
    vec4 craters = impactAt(vUv);
    col = mix(vec3(0.70,0.51,0.38),vec3(0.84,0.78,0.72),plain);
    col = mix(col,vec3(0.27,0.135,0.096),dark*0.88);
    col += highland*0.22 + ridge*0.19 + fleck*0.15 + (craters.r-0.5)*0.78;
    col = mix(col,vec3(0.91,0.84,0.76)+0.046*ridge+0.048*fleck,heart);
    vec3 relief = 0.003*ice + 0.002*ribs + 0.00038*grit;
    vec3 slope = 1.1*impactSlope(n,craters.gb) - worldSlope(n,relief);
    litNormal = normalize(n + slope*(1.-heart));
`;
