// 行星云顶。涡旋相对本体固定，细云沿纬向缓慢演化。颜色为增强对比的示意色。
export const CLOUD_DECKS = /* glsl */`
#if BODY_TYPE == 1 || BODY_TYPE == 2 || BODY_TYPE == 6 || BODY_TYPE == 11
vec2 spin2(vec2 p, float a) {
  float c = cos(a), s = sin(a);
  return vec2(c*p.x-s*p.y,s*p.x+c*p.y);
}

// 沿噪声等值线的切向搬运云带。球面取样在跨越 180° 经线时连续。
// 大尺度控制旋向，小尺度将邻近的不同颜色卷成细丝。
vec3 advect(vec3 p, float curl, float phase) {
  vec3 g;
  snoise(p*vec3(4.5,7.2,4.5)+phase,g);
  p += curl*0.012*cross(p,g);
  snoise(p*vec3(11.,18.,11.)+3.72-phase,g);
  p += curl*0.0044*cross(p,g);
  snoise(p*vec3(27.,45.,27.)+phase,g);
  return normalize(p + curl*0.0018*cross(p,g));
}

// 卷曲后的流线比原始球面坐标更密。让小于一个像素的云丝在进入色带阈值前退出。
float cloudNoise(vec3 p, float footprint) {
  float total = 0., weight = .5;
  for (int i=0; i<4; i++) {
    total += snoise(p)*weight*(1.-smoothstep(.23,.85,footprint));
    p *= 2.03;
    footprint *= 2.03;
    weight *= .5;
  }
  return total;
}

// 同时表达云墙的半宽、过渡宽度，避免用一条正弦波铺满整个纬圈。
float stripe(float y, float center, float inner, float outer) {
  return 1.-smoothstep(inner,outer,abs(y-center));
}
#endif

#if BODY_TYPE == 1
// 极点附近经度会聚，在极轴的切平面搬运云丝。木星极涡外围北八南五，
// 土星北极急流呈六重波形。旋涡位置、云色和小尺度演变为示意。
vec3 polarClouds(vec3 p, float pixel, vec3 base, bool saturn) {
  float cap = smoothstep(.866,.953,abs(p.y)) * (1.-smoothstep(.008,.029,pixel));
  if (cap<=0.) return base;
  vec2 v = p.xz*vec2(1.,sign(p.y));
  float r = length(v);
  float lon = atan(v.y,v.x);
  float t = .00052*uTime;
  float curl = cloudNoise(vec3(v*24.,2.71+t),pixel*24.);
  float gust = cloudNoise(vec3(v*73.,4.2+.7*curl),pixel*91.);
  float lat = r+.0061*curl+.0024*gust;
  float stream = lat;
  vec2 advected = v;
  float eye = 0., stretch = 0.;
  if (saturn) {
    // 越过急流的气团沿近圆轨道向内卷曲，六个转角不共用一块重复纹理。
    if (p.y>0.) {
      float phase = 6.*lon + .45*curl;
      float crest = .0117*cos(phase)-.00264*cos(2.*phase)+.0009*cos(3.*phase);
      stream += crest*stripe(lat,.216,.018,.095);
    }
    float wind = (1.06-.92*smoothstep(.064,.286,stream))+.093*sin(78.*stream+.21*curl);
    advected = spin2(v,wind+.29*stripe(stream,.211,.004,.041));
  } else {
    float count = p.y>0. ? 8. : 5.;
    float angle = floor(lon*count/(2.*PI)+.5)*2.*PI/count;
    vec2 center = spin2(vec2(.145+.009*sin(3.*angle+1.4),.006*cos(2.*angle)),angle);
    vec2 q = v-center;
    float shape = sin(3.*angle+.49);
    float radius = (p.y>0. ? .038 : .051)*(1.+.135*shape);
    // 不同云团横向剪切不同。卷起的云丝在外侧逐渐汇入极区本身的环流。
    float shear = .14*shape;
    vec2 elliptic = q+vec2(q.y*shear, q.y*.126*sin(angle+1.7));
    float d = max(.0,length(elliptic)+.0059*curl+.0028*gust)/radius;
    float zone = 1.-smoothstep(.54,1.,length(q)/(p.y>0. ? .046 : .067));
    float twist = (4.28+1.24*sin(2.*angle))*exp(-1.68*d*d)*zone;
    vec2 spiral = spin2(q,twist);
    advected += spiral-q;
    stretch = 1.52*abs(d*d*twist) + 1.4*zone;
    float arc = d+.17*spiral.y/radius+.052*curl;
    float wall = stripe(arc,.68,.014,.34)*(.107+.085*shape+.136*gust);
    eye = zone*(wall-(.103-.052*shape)*(1.-smoothstep(.14,.51,d)));
  }
  float inner = max(.0,lat + .0017*gust);
  float center = saturn ? .036 : .053;
  float rho = inner/center;
  advected = spin2(advected,5.3*exp(-.75*rho*rho)+t);
  float shear = pixel*(1.+stretch+2.7*stripe(rho,.94,.36,1.21)+(saturn ? 1.6*stripe(stream,.209,.024,.092) : 0.));
  float eddy = cloudNoise(vec3(advected*23.,1.27+.155*curl),shear*23.);
  float cloud = cloudNoise(vec3(advected*65.,.72*eddy+.3*gust),shear*65.);
  float lace = cloudNoise(vec3(v*202.,1.2*cloud+.67*eddy+.35*gust),pixel*239.);
  float high = smoothstep(.196,.751,.53*gust+.69*cloud+.89*lace+.41*eddy);
  float flow = .158*eddy+.108*cloud+.074*lace+.15*high;
  float border = stream+.0046*eddy+.00167*cloud;
  vec3 col;
  if (saturn) {
    float warm = smoothstep(.195,.222,border)+.18*stripe(border,.224,.002,.012);
    vec3 disk = mix(vec3(.203,.384,.436),vec3(.585,.613,.568),smoothstep(.03,.215,lat));
    col = mix(disk,base+.054,warm*.88);
    col += .106*stripe(border,.203,.001,.006)+.119*stripe(border,.235,.001,.008);
    col -= .082*stripe(border,.214,.002,.006)+.058*stripe(border,.30,.005,.025);
    col += .028*cos(189.*border+.86*eddy)+.016*sin(328.*border+1.12*cloud);
    col += flow*vec3(.93,1.,1.04);
  } else {
    col = mix(base,vec3(.415,.501,.617),.42);
    col += vec3(1.15,.982,.899)*(flow*1.24 + eye+.112*curl+.044*gust);
  }
  float d = rho+.077*eddy+.036*cloud;
  col += vec3(.206,.179,.146)*stripe(d,.811,.046,.476);
  col = mix(col,vec3(.082,.109,.136)+.34*flow,1.-smoothstep(.303,.536,d));
  return mix(base,col,cap);
}

// 位于一条急流上的白色反气旋。绕本体一周为整数个波长，大小和间距受纬向扰动。
vec2 whiteOvals(vec3 p, float lon, float lat, float row, float count, float offset) {
  float drift = snoise(vec3(p.xz*3.7,row*17.));
  float phase = lon*count+offset+drift*1.56;
  vec2 cell = vec2(atan(sin(phase),cos(phase))/count,lat-row-0.013*drift);
  vec2 d = cell / (vec2(0.046,0.022)*(.89+.32*drift));
  float d2 = dot(d,d);
  float eye = (1.-smoothstep(.24,1.26,d2)) * smoothstep(-.49,.32,drift+.28);
  float y = (spin2(d,2.1*exp(-.31*d2)).y-d.y)*.023;
  return vec2(y,eye);
}

vec3 jovian(vec3 p, float pixel) {
  float lon = atan(-p.z,p.x);
  vec2 offset = vec2(atan(sin(lon-.55),cos(lon-.55)),p.y+.355);
  vec2 d = offset / vec2(.149,.078);
  float r = length(d);
  float time = uTime*.0006;
  // 外缘的南赤道带在风暴前方分叉，绕过亮云墙后卷入下游的白色尾流。
  float wake = smoothstep(.12,.32,offset.x)*(1.-smoothstep(.45,1.32,offset.x))
               * stripe(p.y,-.25,.018,.113);
  float bend = (1.-smoothstep(1.2,4.8,r))/max(1.,r*r*.48);
  vec3 flow = p;
  flow.y -= offset.y*bend;
  flow.xz = spin2(flow.xz,-.057*bend*sign(offset.y)*smoothstep(.0,.08,abs(offset.y)));
  vec2 ovals = whiteOvals(p,lon,flow.y,-.57,21.,1.15)+whiteOvals(p,lon,flow.y,.48,16.,-2.1);
  flow.y += ovals.x;
  float edge = smoothstep(.28,.54,abs(flow.y));
  float scale = 1.-smoothstep(.0025,.016,pixel);
  vec3 q = advect(flow,.36+.31*edge+.54*wake+.155*scale,1.23+time);
  float eddy = fbm(q*vec3(6.,14.,6.)+5.13,4);
  q.xz = spin2(q.xz,.069*sin(26.*q.y+eddy*.82)+time);
  float span = length(fwidth(q));
  float curd = cloudNoise(q*vec3(13.,38.,13.)+eddy*.41,span*22.);
  float fibers = cloudNoise(q*vec3(32.,117.,32.)+curd*.65,span*58.)*scale;
  float plume = cloudNoise(p*vec3(39.,84.,39.)+.31*eddy+.23*curd,pixel*62.);
  float froth = cloudNoise(p*vec3(120.,186.,120.)+.34*plume,pixel*166.);
  float y = mix(flow.y,q.y,.61) + .031*eddy + .011*curd + .003*fibers;
  float a = abs(y);
  vec3 warm = vec3(.904,.818,.687);
  vec3 ivory = vec3(.947,.913,.844);
  vec3 slate = vec3(.295,.367,.436);
  vec3 brown = vec3(.545,.302,.188);
  float streak = .46*curd+.32*eddy+.24*fibers;
  float band = sin(y*102.+.85*curd)*.148+sin(y*181.+.8*eddy)*.094;
  float seb = stripe(y,-.236,.045,.103);
  float neb = stripe(y,.211,.044,.092);
  // 南北赤道带之间穿插赭石色条带与蓝灰色的下层气流。
  vec3 zones = mix(ivory,warm,.49 + .38*cos(52.*y) - .39*curd);
  zones = mix(zones,vec3(.84,.62,.391),stripe(y,.018,.012,.08)*(.47+streak));
  vec3 belts = mix(vec3(.831,.618,.42),brown,.65-.14*seb+band-streak*.67);
  zones = mix(zones,belts,max(neb,seb));
  zones = mix(zones,brown,.43*stripe(y,.165,.005,.027)+.56*stripe(y,-.298,.004,.029));
  float plumes = stripe(y,.119+.025*eddy,.003,.046)+.64*stripe(y,-.142,.003,.034);
  zones = mix(zones,slate,plumes*smoothstep(-.37,.23,-curd-eddy*.4)*.93);
  float burst = smoothstep(-.06,.36,streak+.19*plume+.14*froth+.095);
  zones = mix(zones,ivory,.77*wake*burst);
  zones = mix(zones,warm,.27*stripe(y,-.202,.011,.054)*burst);
  float outer = smoothstep(.312,.405,a);
  float temperate = stripe(a,.416,.006,.051)+stripe(a,.529,.013,.055);
  vec3 mid = mix(warm,vec3(.442,.361,.314),.22+.45*temperate-.42*streak+band*.55);
  mid = mix(mid,slate,smoothstep(.56,.916,a)*.74);
  mid += .061*sin(y*154.+curd*2.4+eddy)*scale;
  zones = mix(zones,mid,outer);
  zones += (curd*.098+eddy*.07+fibers*.095+band*.055)*vec3(.89,.98,1.);
  zones = mix(zones,ivory+.084*fibers+.067*plume,ovals.y*.88);
  float convection = smoothstep(.13,.61,plume+.46*curd+.56*froth);
  zones = mix(zones,ivory,convection*(.24+.23*wake+.21*edge));
  if (r < 2.62) {
    // 以连续的流场扭转内眼、半透明红褐旋臂和外围白云。色界同样随局部风向弯曲。
    vec2 spinCoord = d + vec2(.04*plume+.028*eddy,.047*curd+.034*plume);
    float size = length(spinCoord);
    vec2 swirl = spin2(spinCoord,4.6*exp(-.83*size*size)-.52*exp(-.37*size*size)+time);
    vec3 core = vec3(swirl,1.83);
    float width = pixel*9.*(1.+4.9*size*size*exp(-.83*size*size));
    float fold = cloudNoise(core*1.92,width*2.);
    float veil = cloudNoise(core*5.4+vec3(.24*fold,.41*fold,r*1.16),width*5.7);
    float fleck = cloudNoise(vec3(d,fold*.031)*9.8+.24*plume,pixel*100.);
    float swirlR = size + fold*.062 + veil*.046 + fleck*.026;
    float arm = sin(17.*swirlR+swirl.x*2.8+1.8*fold);
    float wall = 1.-smoothstep(1.03,1.53,swirlR+.14*eddy+.13*curd);
    vec3 cuff = mix(ivory,vec3(.76,.598,.432),.22+.16*arm-.56*veil-.42*fold-.26*fleck);
    zones = mix(zones,cuff+.076*plume,wall*.86);
    vec3 storm = mix(vec3(.518,.194,.102),vec3(.966,.536,.323),
                     .35+.32*r-.086*arm+.52*fold+.52*veil);
    storm += vec3(.074,.122,.137)*(veil+.61*fleck+.88*fold);
    storm += .06*plume+.047*froth;
    zones = mix(zones,storm,1.-smoothstep(.823,1.11,swirlR+.018*curd));
  }
  return polarClouds(p,pixel,zones + .043*plume + .047*froth,false);
}

vec3 saturnian(vec3 p, float pixel) {
  vec3 q = advect(p,.19,2.71+.00028*uTime);
  float turb = fbm(q*vec3(7.,18.,7.)+1.1,4);
  float jet = fbm(q*vec3(6.,62.,6.)+.39*turb,4);
  float fine = fbm(q*vec3(19.,142.,19.)+.66*jet,3)*(1.-smoothstep(.002,.012,pixel));
  float y = mix(p.y,q.y,.36) + .009*turb + .004*jet;
  float a = abs(y);
  vec3 cream = vec3(.957,.864,.679);
  vec3 caramel = vec3(.713,.533,.349);
  vec3 dusk = vec3(.437,.507,.552);
  float band = .22 + .26*stripe(y,.262,.028,.127) + .37*stripe(y,-.343,.041,.158)
             + .22*stripe(a,.501,.009,.035)+.18*stripe(a,.636,.021,.076);
  float veil = smoothstep(.04,.44,a);
  vec3 col = mix(cream,caramel,band+veil*.29+.075*sin(63.*y+turb)+.047*sin(131.*y));
  col = mix(col,vec3(.957,.865,.728),.68*stripe(y,.057,.003,.023));
  col = mix(col,dusk,smoothstep(.48,1.,a)*(.65+.12*sin(y*62.)));
  col += .048*turb + .052*jet + .032*fine;
  return polarClouds(p,pixel,col,true);
}
#endif

#if BODY_TYPE == 2
vec3 iceGiant(vec3 p, float pixel) {
  bool neptune = uId == ID_NEPTUNE;
  float lon = atan(p.z,p.x);
  vec2 storm = vec2(atan(sin(lon-.9),cos(lon-.9)),p.y+.32);
  vec2 d = storm/vec2(.212,.089);
  float oval = length(d);
  float curve = neptune ? (1.-smoothstep(1.,3.7,oval))/max(1.,.45*oval*oval) : 0.;
  vec3 flow = p;
  flow.y -= .65*storm.y*curve;
  vec3 q = advect(flow,neptune ? .29 : .13, .003*uTime+7.5);
  float turb = fbm(q*vec3(7.,12.,7.),4);
  float bands = fbm(q*vec3(4.,53.,4.)+turb*.57,4);
  float detail = 1.-smoothstep(.004,.022,pixel);
  float ice = fbm(q*vec3(12.,116.,12.)+.51*bands,3)*detail;
  float lat = mix(flow.y,q.y,.55) + .011*turb + .003*bands;
  float stripeN = .56+.16*sin(lat*18.)+.099*sin(lat*42.+.45*turb)+.055*cos(72.*lat);
  float jets = fbm(q*vec3(3.4,86.,3.4)+.34*turb,3);
  if (!neptune) {
    // 极区的淡色霾盖，近边界一圈更亮，下方的高云只在少数纬度露头。
    float cap = smoothstep(.52,.76,lat);
    vec3 col = mix(vec3(.364,.676,.734),vec3(.605,.826,.838),stripeN+.23*turb+.16*bands);
    col = mix(col,vec3(.77,.881,.846),cap*.78);
    col += .049*stripe(lat,.665,.002,.019)+.022*stripe(lat,-.405,.0,.015);
    float high = stripe(abs(lat),.49,.015,.15)+.28*stripe(lat,-.21,.006,.08);
    float knots = smoothstep(.26,.61,.61*ice+.85*jets+.41*turb);
    col = mix(col,vec3(.938,.975,.963),high*knots*.68);
    return col + .019*ice + .04*bands - .021*stripe(lat,.15,.002,.023);
  }
  // 海王星：回旋的暗涡、迎风侧甲烷冰云与越过风暴的高空条带。
  vec3 col = mix(vec3(.095,.244,.451),vec3(.289,.566,.832),stripeN+.37*turb+.21*bands);
  col += .022*ice+.042*bands+.025*jets;
  float span = max(.001,pixel*9.);
  vec2 spiral = spin2(d,2.7*exp(-.66*oval*oval));
  float vortex = cloudNoise(vec3(spiral*2.23,1.9),span*3.75);
  float coverNoise = cloudNoise(p*vec3(20.,82.,20.)+.58*vortex+.31*turb,pixel*55.);
  float warped = oval+.096*turb+.092*coverNoise+.093*vortex;
  float gds = 1.-smoothstep(.67,1.34,warped);
  col = mix(col,vec3(.055,.158,.321)+.125*vortex+.038*coverNoise,gds*.91);
  float curl = stripe(warped,1.18,.025,.33)*smoothstep(.0,.06,storm.y);
  float wake = stripe(storm.y,.106,.015,.048)*(1.-smoothstep(.17,.48,abs(storm.x-.08)));
  float high = stripe(lat,-.57,.018,.16)+stripe(lat,.315,.023,.105)+.75*stripe(lat,-.115,.01,.068);
  float cover = mix(.44*turb + .55*ice + jets + .29*bands, .32*vortex+1.24*coverNoise+.47*ice, curve);
  float haze = clamp(.36*curl+.34*wake+.16*high,0.,1.);
  float clouds = smoothstep(.53,.92,cover+.33*high+.54*curl+.41*wake-.74*gds);
  col = mix(col,vec3(.61,.796,.949),haze*smoothstep(-.41,.26,cover+.15));
  return mix(col,vec3(.93,.98,1.),(.33+.46*detail)*clouds);
}
#endif

#if BODY_TYPE == 6
vec3 venusian(vec3 p, float pixel) {
  // 在球面上沿纬度差速扭转云顶。赤道的 Y 形云纹延伸到高纬后并入双叶极涡。
  float a = abs(p.y);
  float speed = uTime*.0014;
  vec3 q = p;
  float bend = 1.44*smoothstep(.03,.946,a)+2.8*smoothstep(.826,1.,a);
  q.xz = spin2(q.xz,bend+speed);
  float wave = fbm(q*vec3(3.4,5.1,3.4)+3.1,4);
  q = advect(q,.334,5.9+speed);
  q.xz = spin2(q.xz,.134*wave);
  float shear = fbm(q*vec3(5.5,14.,5.5)+.47*wave,4);
  float lace = fbm(q*vec3(18.,49.,18.)+.54*shear,4);
  float fine = fbm(q*vec3(48.,124.,48.)+.44*lace,3)*(1.-smoothstep(.002,.015,pixel));
  float folds = sin(10.*q.y+2.1*wave+1.14*shear+q.z);
  float y = abs(q.z-.27*q.x+.037*shear+.10*wave);
  float fork = (1.-smoothstep(.013,.196,y))*stripe(a,.39,.15,.533);
  float trough = stripe(a,.64,.026,.158)+.54*stripe(a,.785,.013,.081);
  float cover = .60+.42*wave+.31*shear+.13*lace+.076*folds-.32*fork-.13*trough;
  vec3 col = mix(vec3(.691,.443,.201),vec3(.966,.88,.687),smoothstep(-.16,1.08,cover));
  float stream = smoothstep(-.5,.58,shear+.37*wave+.34*lace);
  col += vec3(.031,.059,.074)*(stream-.5+lace+fine*.68);
  float collar = smoothstep(.725,.97,a);
  float dark = 1.-smoothstep(.04,.168,abs(q.x)-.016*shear);
  col = mix(col,vec3(.909,.794,.594)+.097*shear-.26*dark,.82*collar);
  return col;
}
#endif

#if BODY_TYPE == 11
vec3 titanHaze(vec3 p) {
  // 土卫六可见光下的遮蔽层。只在稀薄的高空带中显出浅色的甲烷云。
  vec3 q = advect(p,.14,3.8);
  float veil = fbm(q*vec3(4.,8.,4.)+3.6,4);
  float stratus = fbm(q*vec3(4.,39.,4.)+.61*veil,4);
  float fringe = fbm(q*vec3(10.,84.,10.)+.48*stratus,3);
  float y = p.y+.031*veil+.006*stratus;
  float cap = smoothstep(.68,.94,y);
  vec3 col = mix(vec3(.934,.681,.353),vec3(.73,.445,.192),smoothstep(-.23,.43,y));
  col = mix(col,vec3(.442,.375,.304),cap*.96);
  col += vec3(.018,.038,.051)*(sin(y*14.+.5*veil)+1.6*veil+1.1*stratus);
  col += .057*stripe(y,.651,.013,.068)+.021*fringe;
  float cloud = smoothstep(.27,.65,fringe+.79*stratus+.23*veil) * stripe(y,-.614,.039,.212);
  return mix(col,vec3(.969,.829,.578),.64*cloud);
}
#endif
`;

// 只画球面轮廓以外的散射。把视线变换到等压面的单位球坐标求切点，
// 这样不同扁率、日照、视角下的薄层都紧贴临边，不使用屏幕空间光晕。
export const HAZE_FRAG = /* glsl */`
#include <common>
#include <logdepthbuf_pars_fragment>
uniform mat4 modelMatrix;
uniform vec3 uSunDir;
uniform vec3 uAtmo;
uniform vec2 uAxes;
uniform float uShell;
uniform bool uDetached;
varying vec3 vPosL;
varying vec3 vToEye;
void main(){
  #include <logdepthbuf_fragment>
  vec3 axes = uAxes.xyx;
  vec3 v = normalize((normalize(vToEye)*mat3(modelMatrix))/axes);
  vec3 p = normalize(vPosL/axes);
  vec3 tangent = p - v*dot(p,v);
  float h = max(0.,length(tangent)*uShell-1.)/(uShell-1.);
  vec3 n = normalize(mat3(modelMatrix)*(tangent/axes));
  float mu = dot(n,uSunDir);
  float sun = smoothstep(-.24,.31,mu)*(.56+.44*max(mu,0.));
  vec3 light = .74*uAtmo*exp(-h*5.83);
  if(uDetached){
    // 土卫六的蓝色分离霾层与下方橙色主层之间留出较暗的间隔。
    light = vec3(.87,.51,.193)*exp(-h*7.3);
    light += vec3(.164,.307,.446)*(.60*exp(-h*2.4)+.28*exp(-abs(h-.52)*16.));
  }
  gl_FragColor = vec4(light*sun*(1.-smoothstep(.84,1.,h)),1.);
}
`;
