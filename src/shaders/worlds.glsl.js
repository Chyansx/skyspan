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
    if (i>=oct || freq*pixel>=.59) break;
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

// 木卫一。硫与二氧化硫覆盖层在赤道和高纬度的颜色不同。
// 以本体东经、纬度约束显著喷发中心，喷出物和玄武岩流的形状均为模拟。
export const IO_CRUST = /* glsl */`
#if BODY_TYPE == 10
vec3 ioSurface(vec3 p,vec3 n,float pixel,out vec3 normal) {
  vec3 bed,ash,flow,grit,fine;
  float region = reliefFbm(p+2.83,2.69,4,pixel,bed);
  float sulfur = reliefFbm(p+.081*region,8.37,4,pixel,ash);
  float lobes = reliefFbm(p+.023*region,26.,4,pixel,flow);
  float dust = reliefFbm(p,87.,4,pixel,grit);
  float sand = reliefFbm(p,282.,3,pixel,fine);
  float melt = snoise(10.4*p+vec3(.67*region,.41*sulfur,.27*lobes)+1.17);
  float broken = .24*lobes+.14*dust+.11*sand;
  float deposit = region+.68*sulfur+.41*lobes+.17*dust;
  float pole = smoothstep(.331,.936,abs(p.y)+.41*region+.16*lobes);
  float sulfurIce = smoothstep(-.36,.43,-.18*p.y+deposit+.22*abs(melt));
  vec3 gold = mix(vec3(.692,.417,.155),vec3(.961,.791,.29),.48+.72*sulfur+.37*lobes);
  vec3 white = mix(vec3(.873,.736,.468),vec3(.96,.932,.83),.62+.58*region+.32*lobes);
  vec3 color = mix(gold,white,sulfurIce);
  color = mix(color,vec3(.569,.283,.164)+.17*deposit,.88*pole);
  float sulfurField = smoothstep(.18,.67,-region+.34*sulfur+.24*lobes+.13*dust);
  color = mix(color,vec3(.803,.378,.17)+.18*sulfur,.49*sulfurField);

  // 小型火山口与熔岩舌沿裂隙连在一起。暗色平坦熔岩床四周是隆起的坑缘。
  float vein = snoise(vec3(p.x*21.,p.y*41.,p.z*22.)+.51*lobes+region);
  float setting = smoothstep(-.33,.29,region+.37*lobes+.29*vein-.11*p.y);
  float temp = melt+broken+.18*vein-.18*(1.-setting);
  float site = smoothstep(.46,.74,temp);
  float trough = smoothstep(.668,.796,temp+.23*lobes);
  float tongue = (1.-smoothstep(.02,.146+min(.13,pixel*15.),abs(vein+.17*sulfur)))*smoothstep(.29,.64,melt+.27*dust)*setting;
  tongue *= 1.-smoothstep(.006,.023,pixel);
  float aureole = smoothstep(.28,.63,melt+.14*lobes)*(1.-site);
  float satellite = snoise(p*28.+.31*lobes+vec3(.12*region,.24*vein,.25*sulfur));
  float small = smoothstep(.682,.827,satellite+.114*lobes+.12*dust)*smoothstep(-.29,.37,deposit+.34*melt);
  float basalt = max(small,max(trough,tongue));
  color = mix(color,vec3(.713,.339,.142),.32*aureole);
  color = mix(color,vec3(.287,.292,.204),.58*site);
  float rough = smoothstep(.06,.73,abs(sulfur)+.52*abs(region)+.22*lobes);

  // 佩莱周围的红色硫沉积不闭合，旁边叠压较新的皮兰喷发暗斑。
  float rim = province(p,vec2(104.4,-18.7),vec2(20.7,16.5),.39);
  float d = rim+.171*region+.173*sulfur+.118*lobes+.047*dust;
  float downwind = smoothstep(-.29,.14,.27-p.z-.93*p.x+.36*deposit);
  float red = (1.-smoothstep(.069,.413,abs(d-1.)))*(.62+.41*deposit-.39*site)*(.63+.37*downwind);
  float gap = smoothstep(-.26,.09,p.y+.36*p.x+.31+.24*sulfur);
  red *= 1.-.68*gap*smoothstep(-.44,-.11,-p.x);
  float axis = p.y+.32+.37*(p.x+.235)+.047*lobes;
  float pele = (1.-smoothstep(.008,.037,abs(axis)))*(1.-smoothstep(.17,.49,d));
  float pillan = province(p,vec2(116.8,-12.3),vec2(5.9,4.1),-.23)+.25*lobes+.21*dust;
  float black = 1.-smoothstep(.42,1.16,pillan);
  color = mix(color,vec3(.74,.151,.067),clamp(red,0.,.85));
  color = mix(color,vec3(.288,.195,.114),black*.86);
  basalt = max(basalt*(.54+.46*smoothstep(.69,1.47,d)),max(pele,.54*black));

  // 普罗米修斯的白色沉降圈和洛基的弧形熔岩湖。
  float prom = province(p,vec2(-153.9,-1.5),vec2(6.6,5.6),.18)+.16*lobes;
  float plume = 1.-smoothstep(.09,.49,abs(prom-1.));
  color = mix(color,vec3(.945,.934,.843),.81*plume);
  float lake = province(p,vec2(51.2,12.6),vec2(4.2,3.3),-.51)+.18*lobes;
  float island = province(p,vec2(52.3,12.1),vec2(2.8,1.57),-.39)+.16*sulfur;
  float loki = (1.-smoothstep(.81,1.11,lake))*smoothstep(.74,1.14,island);
  basalt = max(basalt,max(loki,1.-smoothstep(.14,.43,prom)));
  color += .096*lobes+.121*dust+.129*sand;
  color = mix(color,vec3(.151,.121,.089)+.073*lobes+.086*dust,basalt*.978);
  vec3 ridge = .0091*bed+.0043*ash+.00203*flow+.00058*grit+.000172*fine;
  ridge += (.0082*ash+.0015*flow)*smoothstep(.18,.48,-sulfur+.28*lobes)*sulfurField;
  vec3 grade = ridge*(.52+.94*rough)-.0056*flow*(2.*smoothstep(-.14,.14,lobes)-1.)*site;
  normal = normalize(n-worldSlope(n,grade)*(1.-.79*basalt));
  return color;
}
#endif
`;
