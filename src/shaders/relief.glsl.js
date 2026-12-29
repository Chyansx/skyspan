// 测高格网只提供高度。轮廓、东西与南北坡向、局部遮光在场景中实时求取。
export const HEIGHT_FIELD = /* glsl */`
#ifdef MEASURED
uniform sampler2D uHeights;
uniform vec3 uHeightScale;
uniform float uTerrain;
uniform vec2 uResolution;

float heightAt(sampler2D grid, vec3 scale, vec2 uv, float level) {
  return dot(textureLod(grid,uv,level).rg,scale.xy) + scale.z;
}
float heightKm(vec2 uv, float level) {
  return heightAt(uHeights,uHeightScale,uv,level);
}
#endif
`;

// 微坑只在能分辨它的距离出现。每个单元的坑口投到局部切平面，
// 按坑底、环壁的剖面求解析梯度，光源改变时两侧坡面随之明暗互换。
export const CRATER_DETAIL = /* glsl */`
#if BODY_TYPE == 0 || BODY_TYPE == 7 || BODY_TYPE == 8 || BODY_TYPE == 9 || BODY_TYPE == 12
vec3 mineralHash(vec3 c) {
  c = fract(c*vec3(.1031,.11369,.13787));
  c += dot(c,c.yxz+19.19);
  return fract((c.xxy+c.yzz)*c.zyx);
}
float smallPits(vec3 p, float freq, float pixel, inout vec3 slope) {
  float tone = 0.;
  for(int i=0; i<4; i++) {
    if(pixel*freq > .33) break;
    vec3 q = p*freq + vec3(uSeed,1.47*uSeed,41.5+uSeed);
    vec3 rand = mineralHash(floor(q));
    vec3 d = fract(q)-.5-.248*(rand-.5);
    float z = dot(p,d);
    vec3 side = d-p*z;
    float r = length(side);
    float size = .118+.151*rand.z;
    float s = r/size;
    // 影响半径和深度均限制在单元内部，边界处颜色和梯度都回到零。
    float fade = (1.-smoothstep(.046,.177,abs(z)))*(1.-smoothstep(.18,1.18,pixel*freq/size));
    float lip = smoothstep(.64,.93,s) - smoothstep(.93,1.22,s);
    float bowl = 1.-smoothstep(.22,.94,s);
    float gradient = .09*stepSlope(.22,.94,s) + .028*(stepSlope(.64,.93,s)-stepSlope(.93,1.22,s));
    slope += fade*side*gradient/max(.001,r);
    tone += fade*(.055*lip-.076*bowl+.027*rand.x*(1.-smoothstep(1.,1.22,s)));
    freq *= 2.17;
  }
  return tone;
}
#endif
`;

export const PROVINCES = /* glsl */`
#if defined(MEASURED) || BODY_TYPE == 10
// 用本体经纬定义几个低反照率区域的近似范围。经纬从三维方向求得，
// 非测量的颜色与小于格距的起伏始终在同一坐标系随行星自转。
float province(vec3 p, vec2 center, vec2 radii, float angle) {
  vec2 v = radians(center);
  vec3 axis = vec3(cos(v.x)*cos(v.y),sin(v.y),-sin(v.x)*cos(v.y));
  vec3 e = vec3(-sin(v.x),0.,-cos(v.x));
  vec3 north = cross(axis,e);
  vec2 d = vec2(dot(p,e),dot(p,north));
  float c = cos(angle), s = sin(angle);
  vec2 uv = vec2(c*d.x+s*d.y,c*d.y-s*d.x) / sin(radians(radii));
  return length(uv) + 3.*max(0.,.35-dot(axis,p));
}
#endif
`;

export const MEASURED_ROCKS = /* glsl */`
#ifdef MEASURED
// 视场小于格距时用四次双线性读取完成三次 B 样条插值。全球和局部使用
// 同一套坡向与遮蔽求法，中心高程和相邻四个采样点共享相同的采样尺度。
uniform sampler2D uDetail;
uniform vec3 uDetailScale;
uniform vec4 uSites[SITES];

float smoothKm(sampler2D grid, vec3 scale, vec2 res, vec2 uv, float level, float zoom) {
  float km = heightAt(grid,scale,uv,level);
  if (zoom<=0.) return km;
  vec2 q = uv*res-.5;
  vec2 f = fract(q), g = 1.-f;
  vec2 a = g*g*g/6., d = f*f*f/6.;
  vec2 b = (4.-6.*f*f+3.*f*f*f)/6.;
  vec2 c = (4.-6.*g*g+3.*g*g*g)/6.;
  vec2 lo = (floor(q)-.5+b/(a+b))/res;
  vec2 hi = (floor(q)+1.5+d/(c+d))/res;
  vec2 w = c+d;
  float row0 = mix(heightAt(grid,scale,lo,0.),heightAt(grid,scale,vec2(hi.x,lo.y),0.),w.x);
  float row1 = mix(heightAt(grid,scale,vec2(lo.x,hi.y),0.),heightAt(grid,scale,hi,0.),w.x);
  return mix(km,mix(row0,row1,w.y),zoom*.77);
}

struct Landform {
  float km;
  float edge;
  float local;
  float slope;
  float shadow;
  vec3 gradient;
};
Landform slopes(sampler2D grid, vec3 scale, vec2 res, vec2 uv, float cell, float margin,
                float pixel, float cosLat, vec3 east, vec3 north, float sun) {
  float level = max(0.,log2(max(1.,pixel/cell))-.4*smoothstep(.25,.99,cell*uResolution.x/(2.*PI)));
  float near = 1.-smoothstep(.25,.87,pixel/cell);
  float stride = (.83-.24*near)*exp2(level);
  float interval = cell*stride;
  float km = uRadius*.001*interval;
  vec2 inc = stride/(res*vec2(cosLat,1.));
  float h = smoothKm(grid,scale,res,uv,level,near);
  float e = smoothKm(grid,scale,res,uv+vec2(inc.x,0.),level,near);
  float w = smoothKm(grid,scale,res,uv-vec2(inc.x,0.),level,near);
  float y = smoothKm(grid,scale,res,uv+vec2(0.,inc.y),level,near);
  float s = smoothKm(grid,scale,res,uv-vec2(0.,inc.y),level,near);
  vec3 g = .5*((e-w)*east+(y-s)*north)/km;
  float edge = clamp((4.*h-e-w-y-s)/km,-.48,.48);
  float shadow = 0.;
  // 朝向太阳的离散地平线。由近及远增加步长，逐步扣除球面曲率带来的落差。
  // 到局部格网边缘前结束，连同该层 mip 的过滤范围一起预留。
  if (sun<.52 && sun>-.055 && cosLat>.06) {
    vec2 toSun = normalize(vec2(dot(east,uSunDir),dot(north,uSunDir)));
    float highest = -.08, dist = 1.27;
    for (int i=0; i<8; ++i) {
      float lod = level+max(0.,float(i)-3.)*.44;
      float reach = stride*dist+2.*exp2(lod);
      if (reach>margin) break;
      float hill = heightAt(grid,scale,uv+inc*dist*toSun,lod);
      float grade = (hill-h-.045)/(km*dist) - .5*interval*dist;
      highest = max(highest,mix(-.08,grade,smoothstep(reach,reach*1.39,margin)));
      dist *= 1.78;
    }
    float elevation = sun/sqrt(max(.01,1.-sun*sun));
    shadow = smoothstep(-.014,.043,highest-elevation)*smoothstep(.06,.18,cosLat)*(1.-smoothstep(.36,.52,sun));
  }
  return Landform(h,edge,0.,0.,shadow,g);
}

Landform landform(vec3 p, vec3 n, float pixel) {
  if (uTerrain<=0.) return Landform(0.,0.,0.,0.,0.,vec3(0.));
  vec3 east = normalize(vEast-n*dot(n,vEast));
  vec3 north = cross(n,east);
  float cosLat = max(.032,length(p.xz));
  float sun = dot(n,uSunDir);
  float stepAngle = 2.*PI/uResolution.x;
  Landform f = slopes(uHeights,uHeightScale,uResolution,vUv,stepAngle,1.e6,pixel,cosLat,east,north,sun);
  float weight = 1.-smoothstep(.44,1.16,pixel/stepAngle);
  if (weight>0.) {
    vec2 size = vec2(textureSize(uDetail,0));
    vec2 extent = size/vec2(1.,float(SITES));
    for(int i=0; i<SITES; i++) {
      vec4 site = uSites[i];
      vec2 delta = vUv-site.xy;
      delta.x -= floor(delta.x+.5);
      vec2 q = delta*site.zw;
      vec2 room = (.5-abs(q))*extent*vec2(cosLat,1.);
      float margin = min(room.x,room.y);
      float cell = 2.*PI/(site.z*extent.x);
      float guard = 4.+2.5*pixel/cell;
      if (margin<=guard) continue;
      // 按球面距离衔接两种格距。经线在日期变更线处接续，坡度在混合后再求模。
      vec2 uv = (q+vec2(.5,.5+float(i)))*extent/size;
      vec2 d2 = 4.*q*q;
      float feather = 1.-smoothstep(.32,1.,dot(d2,d2));
      float a = weight*smoothstep(guard,guard+.165*extent.y,margin)*feather;
      if (a<=0.) continue;
      Landform local = slopes(uDetail,uDetailScale,size,uv,cell,margin,pixel,cosLat,east,north,sun);
      f.km = mix(f.km,local.km,a);
      f.gradient = mix(f.gradient,local.gradient,a);
      f.edge = mix(f.edge,local.edge,a);
      f.shadow = mix(f.shadow,local.shadow,a);
    }
  }
  // 用同一全球基准区分低谷和山脊，避免近景切换时高原误变成深色平地。
  f.local = (f.km-heightKm(vUv,max(4.3,log2(max(1.,pixel/stepAngle))+.7)))*uTerrain;
  f.km *= uTerrain;
  f.gradient *= uTerrain;
  f.slope = length(f.gradient);
  f.edge *= uTerrain;
  f.shadow *= uTerrain;
  return f;
}

#if BODY_TYPE == 7
vec3 martian(vec3 p, vec3 n, Landform f, float pixel, out vec3 normal) {
  vec3 high, grit, dust;
  float large = fbm(p*3.7+4.31,5);
  float desert = fbm(p*8.2+vec3(.47*large,-.29*large,3.1),4);
  float outcrop = reliefFbm(p+desert*.008,23.,4,pixel,high);
  float sand = reliefFbm(p+.012*large,94.,4,pixel,grit);
  float grain = reliefFbm(p,303.,3,pixel,dust);
  vec3 q = normalize(p+vec3(desert,large,outcrop)*.093);
  // 大瑟提斯、阿西达利亚平原、南半球玄武岩带和地狱盆地的浅色沉积。
  float syrtis = min(province(q,vec2(69.,8.),vec2(13.,22.),.16),
                     province(q,vec2(57.,-10.),vec2(25.,13.),.07));
  float acidalia = min(province(q,vec2(-25.,45.),vec2(24.,20.),-.42),
                       province(q,vec2(-18.,23.),vec2(10.,17.),.31));
  float mare = min(province(q,vec2(-14.,-25.),vec2(42.,16.),.25),
                   province(q,vec2(-117.,-39.),vec2(49.,18.),.04));
  mare = min(mare,province(q,vec2(141.,-20.),vec2(43.,19.),-.25));
  float hellas = 1.-smoothstep(.8,1.15,province(q,vec2(69.,-42.),vec2(26.,19.),-.13));
  float basalt = min(min(syrtis,acidalia),mare)+.18*desert+.094*outcrop+.037*sand;
  float dark = (1.-smoothstep(.41,1.14,basalt))*(1.-hellas);
  float valley = smoothstep(.48,2.7,-f.local-.14*desert);
  float crest = smoothstep(.26,2.26,f.local);
  float floor = smoothstep(-4.6,-.6,f.km);
  float summit = smoothstep(3.,12.,f.km);
  float rough = smoothstep(.017,.168,f.slope);
  float rock = dark*.81 + .092*rough + .145*summit+.68*valley;
  vec3 col = mix(vec3(.657,.315,.161),vec3(.946,.653,.398),
                 .465+.35*desert+.39*large+.37*hellas-.175*floor+.21*crest);
  col = mix(col,vec3(.326,.245,.203)+vec3(.084,.053,.03)*large,clamp(rock,0.,.96));
  float strata = sin(2.73*f.km+1.87*outcrop+2.1*desert+1.34*sand);
  col += .078*outcrop+.066*sand+.05*grain+.012*rough*strata;
  // 水手谷的谷壁和火山山麓周围保留风化后较暗的沟槽。
  col *= clamp(1.+.54*f.edge-.068*rough+.047*desert,.64,1.29);
  float spiral = atan(p.z,p.x) + 14.*length(p.xz)+desert*.59;
  float r = length(p.xz)+.045*desert+.014*outcrop+.025*p.x;
  float limit = p.y > 0. ? .238 : .202;
  float cap = 1.-smoothstep(limit-.037,limit+.026,r);
  float ridge = .5+.5*sin(spiral*8.+3.*outcrop);
  float frost = cap*(.93-.38*ridge*smoothstep(.07,.28,r)+.138*sand);
  col = mix(col,vec3(.952,.945,.904)+f.edge*.36,clamp(frost,0.,1.));
  vec3 pits = vec3(0.);
  float wear = (.13+.32*floor+.36*smoothstep(-.27,.52,-p.y))*(1.-.97*cap)*(1.-.61*summit);
  float pitsMask = (1.-.76*rough)*(1.-.85*valley);
  col += smallPits(p,133.,pixel,pits)*wear*pitsMask;
  vec3 fine = (high*.00152+grit*.00052+dust*.000111)*(.66+rough)+pits*pitsMask;
  normal = normalize(n - f.gradient*(1.86+.83*(1.-rough)) - worldSlope(n,fine)*wear);
  // 稀薄冰云以地形高处和两极为主，饱和度略低于扬尘。
  float breeze = fbm(p*vec3(7.,34.,7.)+vec3(.41*desert,.77*large,.44*outcrop),4);
  float cloud = smoothstep(.115,.647,.46*desert+breeze+.24*outcrop+.12*sand);
  return mix(col,vec3(.919,.847,.793),cloud*(.093+.224*summit+.23*cap));
}
#elif defined(DAWN)
// Dawn 数值产品包含星体扁率和整体起伏。高低地的颜色取本地相对高差，
// 不能把高于参考球的赤道地区一概当作山脊。
vec3 dawnSurface(vec3 p, vec3 n, Landform f, float pixel, out vec3 normal) {
  bool ceres = uId == ID_CERES;
  vec3 crust, chips, grain, pits=vec3(0.);
  float provinceN = fbm(p*3.72+uSeed,4);
  float ejecta = reliefFbm(p+provinceN*.019,17.,5,pixel,crust);
  float veins = reliefFbm(p+.005*ejecta,71.,4,pixel,chips);
  float sand = reliefFbm(p,292.,3,pixel,grain);
  float pit = smallPits(p,58.,pixel,pits);
  float ridge = clamp(f.local*(ceres ? 1.24 : .57),-1.,1.);
  float slope = smoothstep(.11,.44,f.slope);
  float breccia = .66*ejecta+.56*provinceN+.33*veins;
  vec3 ash;
  float fresh = 0.;
  if(ceres) {
    ash = mix(vec3(.327,.31,.302),vec3(.594,.576,.531),.55+breccia*.61);
    // 奥卡托坑的两处盐斑。底部起伏和环壁直接来自半径格网，亮度与边界为近似。
    float cerealia = province(p,vec2(-120.7,19.8),vec2(1.58,1.36),.34);
    float vinalia = province(p,vec2(-117.4,19.5),vec2(.78,1.31),-.4);
    float salt = min(cerealia,vinalia+.183) + ejecta*.49+veins*.39+sand*.18;
    fresh = (1.-smoothstep(.39,.98,salt))*(.92+.27*veins+.23*sand);
    fresh += .36*(1.-smoothstep(.84,1.75,salt)) * smoothstep(.05,.36,sand-veins);
    float rim = smoothstep(.19,.81,breccia+.21*ridge)*smoothstep(.04,.24,f.slope);
    ash += vec3(.18,.192,.218)*rim;
    ash += vec3(.061,.071,.088)*(1.-smoothstep(.67,1.21,province(p,vec2(-120.7,19.8),vec2(5.5,5.5),0.)));
  } else {
    // 灶神星南部瑞亚希尔维亚盆地较明亮，古老的玄武岩壳有深浅相间的挖掘物。
    float south = smoothstep(.36,.91,-p.y+.14*provinceN);
    float dark = smoothstep(.07,.63,breccia-.19*ridge);
    ash = mix(vec3(.676,.626,.554),vec3(.362,.331,.322),dark*.87);
    ash += vec3(.079,.092,.117)*south;
    ash += vec3(.126,.086,.049)*(1.-south)*provinceN;
    ash = mix(ash,vec3(.832,.814,.758),smoothstep(.376,.82,-breccia+.41*ridge)*.72);
  }
  float wear = (.62+.44*slope)*(1.-.66*fresh);
  ash += (.096*veins+.103*sand+.111*ejecta+pit)*wear+.067*ridge+.16*f.edge;
  normal = normalize(n-f.gradient*(ceres ? 1.24 : .92)
                   -worldSlope(n,.00225*crust+.00061*chips+.000131*grain+pits)*wear);
  return mix(ash,vec3(.988,.987,.972)+.14*veins,clamp(fresh*1.22,0.,1.));
}
#else
vec3 airless(vec3 p, vec3 n, Landform f, float pixel, out vec3 normal) {
  vec3 bed, chips, regolith;
  float broad = fbm(p*3.27+uSeed,5);
  float mineral = fbm(p*11.3+vec3(.42*broad,2.,1.),4);
  float crag = reliefFbm(p+mineral*.011,37.,4,pixel,bed);
  float fine = reliefFbm(p,118.,4,pixel,chips);
  float grains = reliefFbm(p,391.,3,pixel,regolith);
  float rough = smoothstep(.014,.162,f.slope);
  float rugged = smoothstep(.006,.086,f.slope+.13*abs(f.edge));
  vec3 pits = vec3(0.);
  float pit = smallPits(p,53.,pixel,pits);
  vec2 deposit = vec2(0.);
  if (uRelief>0.) {
    vec2 bend = vec2(broad+.21*crag,mineral-.35*crag)*vec2(.015,.033);
    vec2 spray = vec2(.0012*mineral+.00036*crag,.0017*broad+.00067*fine);
    float rays = mix(texture2D(uImpact,vUv).g,texture2D(uImpact,vUv+spray).g,.54);
    deposit = uRelief*vec2(texture2D(uImpact,vUv+bend).r,rays);
  }
  float stain = mineral+.63*broad+.33*crag;
  float scatter = clamp(deposit.g*(1.+.53*fine+.45*crag+.37*grains+.26*mineral),0.,1.);
  float terrain = clamp(.99+.57*f.edge+.066*rough+.047*clamp(f.local,-1.5,1.5),.71,1.29);
  vec3 col;
  float wear;
  if(uId == ID_MOON) {
    // 月海由盆地范围、实际低平地形与细小的玄武岩沉积分布共同限定。
    float plain = (1.-smoothstep(-2.67,-.65,f.km))*(1.-.81*rugged);
    float basalt = deposit.r + .32*stain + .25*plain - .25*rugged;
    float sea = smoothstep(.19,1.06,basalt) * (.77+.17*plain);
    vec3 highland = vec3(.697,.686,.666)+.092*broad+.058*mineral;
    vec3 lava = mix(vec3(.329,.338,.353),vec3(.493,.458,.411),.57+stain*.61);
    col = mix(highland,lava,sea);
    wear = (.42+.62*rugged)*(1.-.59*sea);
    col += vec3(.309,.302,.293)*scatter;
    col *= .985+.031*f.km/3.;
  } else {
    // 水星卡洛里盆地的暖色平原和偏蓝的暗物质，以微弱增强色区别于月海。
    float basin = province(p,vec2(162.,30.5),vec2(19.1,18.3),-.12);
    float caloris = 1.-smoothstep(.75,1.2,basin+.09*stain);
    float plains = smoothstep(.13,.68,p.y+.37*broad-.23*rough);
    float dark = smoothstep(.02,.69,-stain+.32*rough+.21*mineral);
    vec3 crust = mix(vec3(.567,.544,.503),vec3(.744,.593,.461),plains*.48+.51*caloris);
    col = mix(crust,vec3(.298,.319,.383),dark*.61);
    col += vec3(.358,.392,.443)*scatter + vec3(.109,.082,.053)*caloris;
    col += .023*f.km + .076*broad + vec3(.029,.042,.051)*clamp(-f.local,-.4,.96);
    wear = .65+.41*rugged-.26*caloris;
  }
  col += (.093*crag+.083*fine+.073*grains+pit)*wear;
  vec3 rock = bed*.00111 + chips*.00041 + regolith*.000143 + pits;
  normal = normalize(n-f.gradient*(uId == ID_MOON ? 1.46 : 2.46) - worldSlope(n,rock)*wear);
  return col*terrain;
}
#endif
#endif
`;
