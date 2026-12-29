// 裂带沿球面切过冰壳。多代错动、喷出物和沉积都是示意，不使用影像纹理。
export const ICE_FIELDS = /* glsl */`
#if BODY_TYPE == 9 || BODY_TYPE == 12
// 三维胞元在球面上自然相交，跨经线和极点连续。返回距两块冰之间分界的距离。
float cellEdge(vec3 p,out vec3 edge,out float tone) {
  vec3 base = floor(p);
  vec3 q = fract(p);
  vec3 a = vec3(0.), b = vec3(0.);
  float first = 10., second = 10.;
  tone = 0.;
  for (int k=-1;k<=1;k++) for (int j=-1;j<=1;j++) for (int i=-1;i<=1;i++) {
    vec3 at = vec3(i,j,k);
    vec3 seed = mineralHash(base+at);
    vec3 d = q-(at+.5+.71*(seed-.5));
    float r = dot(d,d);
    if (r<first) {
      second = first; b = a;
      first = r; a = d; tone = seed.z;
    } else if (r<second) { second = r; b = d; }
  }
  float scale = 1./max(.0001,length(b-a));
  edge = (b-a)*scale;
  return .5*(second-first)*scale;
}

// 半宽小于一个像素的裂带按覆盖率淡出，避免拉远时断成虚线。
float iceLine(float d,float width,float px) {
  float w = max(width,.61*px);
  return (1.-smoothstep(.13*w,1.34*w,abs(d)))*width/w;
}
#endif

#if BODY_TYPE == 9
// 一组断裂同时留下色带、沟底和两条隆起的冰脊。
struct Rift {
  float stain;
  float trough;
  float crest;
  vec3 slope;
};
void rake(inout Rift f,vec3 axis,float t,float w,float strength,float px) {
  if (strength<.001 || abs(t)>6.*w+px) return;
  float floorLine = iceLine(t,.53*w,px);
  float rim = iceLine(abs(t)-1.04*w,.49*w,px);
  float stain = iceLine(t,3.62*w,px);
  f.stain = max(f.stain,stain*strength);
  f.trough = max(f.trough,floorLine*strength);
  f.crest = max(f.crest,rim*strength);
  float scale = max(w,.72*px);
  float r = abs(t)/scale;
  float grade = .19*stepSlope(.12,.82,r)+.146*(stepSlope(.59,1.04,r)-stepSlope(1.04,1.68,r));
  f.slope += sign(t)*grade*axis*strength*(w/scale);
}

Rift iceRifts(vec3 p,float land,float fold,float chips,float pixel) {
  Rift f = Rift(0.,0.,0.,vec3(0.));
  bool europa = uId==ID_EUROPA;
  int count = europa ? 15 : uId==ID_ENCELADUS ? 9 : 5;
  // 弧段分散在不同倾角和曲率的断层上。沿线改变年代、长度和含盐量，
  // 局部被另一代冰盖截断。所有相位都锁定在天体上。
  for (int i=0;i<15;i++) {
    if (i>=count) break;
    vec3 family = mineralHash(vec3(i,uId,71.4));
    vec3 axis = normalize(family-.5);
    vec3 side = normalize(cross(axis,vec3(.29,.59,.73)));
    float x = dot(p,axis), y = dot(p,side);
    float curve = .41*(family.x-.43);
    float rate = i<4 ? 2.51 : 5.12+family.z*3.39;
    float warp = .026*land+.008*fold+.0021*chips;
    // 木卫二的长带可由数段相接的弧构成，每段在错动处转折。
    float bend = 13.*y+3.*x+family.x*17.;
    if (europa) warp += .029*family.z*sqrt(.002+abs(sin(bend)));
    float arc = x+y*y*curve+warp*(.24+family.y);
    float q = arc*rate+family.z;
    vec3 segment = mineralHash(vec3(floor(q),float(i)+41.7,uSeed));
    float d = (fract(q)-.5+.52*(segment.x-.5))/rate;
    float width = i<4 ? .0028+.0048*segment.y : .00083+.0029*segment.y;
    width *= clamp(.93+.37*land+.43*fold+.28*chips,.41,1.45);
    if (abs(d)>.196/rate) continue;
    float extent = .24+segment.z*.69;
    float reach = abs(y+.92*(segment.x-.5))-.34*fold-.22*land;
    float strength = (1.-smoothstep(extent-.37,extent,reach))*(1.-smoothstep(.67,.94,abs(x)));
    strength *= (.44+.52*segment.y)*(.92+.23*chips);
    strength *= 1.-smoothstep(.121,.196,abs(d)*rate);
    if (i>=4) strength *= .68;
    rake(f,axis+side*(2.*curve*y),d,width,strength,pixel);
    if (i<4) {
      float spread = (2.37+2.76*land)*width+.009*fold;
      rake(f,axis,d+spread,.53*width,.56*strength,pixel);
    }
  }
  return f;
}

// 条状沟纹在伸展带内部大体平行，在旧冰区边缘终止。
float iceGrooves(vec3 p,vec3 axis,float offset,float width,float warp,float reach,float pixel,inout vec3 slope) {
  float t = dot(p,axis)+offset+warp;
  float area = (1.-smoothstep(.52*width,width,abs(t)))*reach;
  if (area<=0.) return 0.;
  float along = dot(p,axis.zxy);
  float frequency = uId==ID_GANYMEDE ? 65. : 82.;
  float fade = 1.-smoothstep(.15,.46,pixel*frequency);
  vec3 gradient;
  float line = snoise(vec3(t*frequency+.42*sin(9.*along),along*3.32,1.37+offset),gradient);
  float ridges = 1.-abs(line);
  float cracks = snoise(vec3(t*196.-.27*line,along*8.,offset))*(1.-smoothstep(.0008,.0033,pixel));
  float broken = smoothstep(-.56,.33,warp*11.-line*.36+.16*cracks);
  float grade = (2.*smoothstep(-.17,.17,line)-1.)*gradient.x;
  float raised = uId==ID_GANYMEDE ? .088 : .046;
  slope -= axis*area*raised*fade*grade*(.29+.71*broken);
  return area*(.708+.46*fade*(ridges-.68+.37*cracks));
}

float iceValley(vec3 axis,float d,float width,float amount,float pixel,inout vec3 slope) {
  float delta = abs(d);
  float w = max(width,.92*pixel);
  float scar = 1.-smoothstep(.17*w,.91*w,delta);
  float edge = iceLine(delta-.94*w,.31*w,pixel);
  slope += axis*sign(d)*amount*(.27*stepSlope(.21,.83,delta/w)
          +.095*(stepSlope(.73,.93,delta/w)-stepSlope(.93,1.47,delta/w)))*(width/w);
  return amount*(.19*edge-.16*scar);
}

// 海卫一南半球冰面之上的扇形深色风积带；靠近喷口处更窄、更浓。
float darkFans(vec2 pos,float scale,float offset,float px) {
  vec2 q = pos*vec2(3.75,8.4)*scale+offset;
  vec3 seed = mineralHash(vec3(floor(q),offset));
  vec2 d = fract(q)-.5;
  float reach = .24+.53*seed.y;
  float t = (d.x+.408-.21*seed.x)/reach;
  d.y += .38*(seed.x-.5)+d.x*(seed.y-.44)*.48;
  float lengthwise = smoothstep(.0,.079,t)*(1.-smoothstep(.06,.99,t));
  float width = (.093+.13*seed.y)*(.28+1.19*t);
  return lengthwise*iceLine(d.y,max(.01,width),px*8.4*scale)*smoothstep(.48,.84,seed.z);
}

// 天卫五的椭圆状冕区与交错陡坎。三个区域的内侧分别沿不同方向卷曲。
float coronae(vec3 p,float land,float fold,float chips,float pixel,inout vec3 slope,out float resurfaced) {
  vec3 u = vec3(.854,0.,-.52), v = vec3(.52,0.,.854), pole = vec3(0.,1.,0.);
  vec2 q = vec2(dot(p,u),dot(p,v));
  float a = length(vec2(q.x*1.54,p.y+.06))+1.8*max(0.,-q.y);
  float b = abs(q.y)*.83+abs(p.y+.42*q.y+.31)*.73+max(0.,-q.x);
  float c = length(q*vec2(1.,1.46)+vec2(.22,.14))+1.6*max(0.,p.y);
  float shell = min(min(a,b),c);
  vec3 grad;
  if (shell==a) {
    grad = (1.54*1.54*q.x*u+(p.y+.06)*pole)/max(a,.1)-1.8*step(q.y,0.)*v;
  } else if (shell==b) {
    grad = .83*sign(q.y)*v-step(q.x,0.)*u+.73*sign(p.y+.42*q.y+.31)*(pole+.42*v);
  } else {
    grad = ((q.x+.22)*u+1.46*(q.y*1.46+.14)*v)/max(c,.1)+1.6*step(0.,p.y)*pole;
  }
  float zone = shell+.052*land+.016*fold+.004*chips;
  float belt = smoothstep(.22,.39,zone)*(1.-smoothstep(.6,.68,zone));
  float phase = 99.*zone+.85*fold+1.04*sin(21.*zone);
  float fade = 1.-smoothstep(.008,.024,pixel*length(grad));
  float fine = 1.-smoothstep(.0032,.013,pixel*length(grad));
  float terraces = .082*sin(phase)+.05*cos(2.41*phase)*fine;
  belt *= .51+.52*smoothstep(-.36,.12,land+.71*fold+.27*chips);
  slope += grad*(.168*belt*fade*(cos(phase)-.87*sin(2.41*phase)*fine)-.0091*stepSlope(.49,.58,zone));
  resurfaced = 1.-smoothstep(.49,.58,zone);
  float escarpment = iceValley(grad,zone-.58,.030,.61,pixel,slope);
  return .156*resurfaced+terraces*fade*belt+escarpment;
}

vec3 icyMoon(vec3 p,vec3 n,float pixel,out vec3 normal) {
  vec3 field = p+vec3(.113*uSeed,1.23,-.61);
  vec3 plate,vein,rock,grain;
  float land = reliefFbm(field,2.73,4,pixel,plate);
  float fold = reliefFbm(field+land*.016,12.4,4,pixel,vein);
  float chips = reliefFbm(field+.004*fold,53.,4,pixel,rock);
  float frost = reliefFbm(field,192.,4,pixel,grain);
  float stain = land+.49*fold+.27*chips;
  float warp = .036*land+.009*fold+.0029*chips;
  vec4 pits = impactAt(vUv);
  float reflectance = pits.r-128./255.;
  float newIce = max(0.,reflectance-.052);
  float relief = 1.;
  float weather = 1.;
  float scatter = 1.;
  vec3 slope = vec3(0.);
  vec3 color;
  if (uId==ID_EUROPA) {
    Rift f = iceRifts(p,land,fold,chips,pixel);
    float chaos = smoothstep(.093,.495,stain+.19*frost+.32*p.y*p.z);
    float sulfur = smoothstep(-.39,.36,land-.42*fold+.25*chips-.27*p.x);
    vec3 salt = mix(vec3(.884,.883,.815),vec3(.754,.606,.416),sulfur*.89);
    color = salt;
    if (chaos>0.) {
      vec3 edge; float tone;
      float d = cellEdge(48.*p+vec3(fold,.13*chips,land)*.25,edge,tone);
      float plates = smoothstep(.036,.19+pixel*21.,d);
      float scarp = stepSlope(.026,.17,d)*(1.-smoothstep(.003,.015,pixel));
      slope += .026*edge*scarp*chaos;
      vec3 ooze = mix(vec3(.452,.228,.109),vec3(.776,.562,.374),.32+.39*plates+.27*tone);
      color = mix(salt,ooze,.79*chaos);
    }
    float ink = clamp(.81+.39*fold-.36*chaos+.21*land+.14*chips,.18,1.);
    float seep = smoothstep(.29,.62,fold+.37*chips+.21*frost+.19*land);
    color -= vec3(.09,.17,.21)*seep;
    color = mix(color,vec3(.478,.228,.104),.62*f.stain*ink);
    color = mix(color,vec3(.266,.114,.074),min(.95,f.trough*1.31*ink));
    color += vec3(.122,.105,.081)*f.crest+.074*fold+.046*frost;
    slope += f.slope*(.45+.55*ink);
    relief = .48;
    weather = .37+.56*chaos;
  } else if (uId==ID_ENCELADUS) {
    Rift f = iceRifts(p,land,fold,chips,pixel);
    float young = smoothstep(-.46,.65,-p.y+.52*land-.24*p.z);
    float pole = smoothstep(.78,.98,-p.y);
    vec3 axis = vec3(.798,0.,.603), side = vec3(-.603,0.,.798);
    float y = dot(p,side);
    float x = dot(p,axis)+.052*land+.016*fold+.005*chips+.28*y*y;
    float stripe = clamp(floor(x/.137)+.5,-1.5,1.5);
    float t = x-.137*stripe+.011*land*stripe+.008*fold*stripe;
    float limit = abs(y-.041*stripe+.026*fold);
    float reach = (1.-smoothstep(.191,.334,limit))*pole*(.79+.24*fold+.21*chips);
    // 达马斯库斯、巴格达、开罗、亚历山大四条裂谷的间距约为 35 km。
    float tiger = iceValley(axis,t,.013,reach,pixel,slope);
    tiger += iceValley(axis,t-.042+.017*land,.009,.64*reach,pixel,slope);
    float blue = iceLine(t,.024,pixel)*reach;
    float fissures = iceGrooves(p,axis,0.,.27,.51*warp,pole,pixel,slope);
    float older = iceGrooves(p,normalize(vec3(.69,-.35,.35)),.25,.33,1.5*warp,young,pixel,slope);
    color = mix(vec3(.826,.839,.831),vec3(.921,.965,.986),.18+.64*young+.17*fold);
    color -= vec3(.116,.072,.019)*(f.stain+.53*f.trough)*(.54+.71*young);
    color += .097*f.crest+(.112*fissures+.161*older)-.087*(young+pole);
    float east = .36*p.x+.51*p.y+.31*p.z+.69*warp-.02;
    color += iceValley(vec3(.36,.51,.31),east,.008,young*.52,pixel,slope);
    color += tiger-vec3(.435,.264,.106)*blue;
    color += vec3(.037,.035,.027)*stain;
    slope += f.slope*(.39+.91*young);
    relief = 1.06-.91*young;
    weather = .73-.28*young;
  } else if (uId==ID_GANYMEDE) {
    // 古老的暗冰被多代亮色伸展带切开，条带内部保留密集的平行沟纹。
    float old = smoothstep(-.116,.027,land+.23*fold+.057*chips+.16*p.y+.11);
    vec3 fault = normalize(vec3(.36,-.81,.49));
    float a = iceGrooves(p,fault,.11,.217,.68*warp,1.,pixel,slope);
    float b = iceGrooves(p,normalize(vec3(.24,.62,.95)),.35,.121,warp,smoothstep(-.67,.21,-p.x+land),pixel,slope);
    float c = iceGrooves(p,normalize(vec3(-.5,.53,.47)),-.33,.16,.68*warp,smoothstep(-.73,.29,p.y+.21*fold),pixel,slope);
    float d = iceGrooves(p,normalize(vec3(-.27,.91,-.21)),-.17,.078,.61*warp,1.,pixel,slope);
    float grooves = max(max(a,b),max(c,d))*(.74+.26*smoothstep(-.27,.23,stain+.12*frost));
    vec3 dark = mix(vec3(.219,.193,.169),vec3(.427,.396,.356),.51+.44*fold+.29*chips);
    vec3 light = vec3(.627,.596,.543)+.081*stain;
    color = mix(light,dark,.91*old);
    float mark = dot(p,fault)+.11+.68*warp;
    float rift = iceValley(fault,mark-.157,.012,.32+.48*old,pixel,slope);
    rift += iceValley(fault,mark+.095+.019*fold,.009,.42,pixel,slope);
    color = mix(color,vec3(.789,.763,.714),grooves)+rift;
    color += vec3(.046,.038,.017)*stain;
    color += vec3(.46,.68,.86)*newIce;
    float cap = smoothstep(.696,.963,abs(p.y)+.21*stain);
    color = mix(color,vec3(.813,.848,.859),cap*.77);
    relief = .83-.46*grooves+.19*old;
    scatter = .88;
    weather = .84-.42*grooves;
  } else if (uId==ID_TRITON) {
    float cap = 1.-smoothstep(-.332,-.056,p.y+.37*land+.19*fold+.047*chips);
    // 北部网纹地形与南部挥发性霜层。烟羽沉积沿近似一致的风向铺开。
    vec3 edge; float tone;
    float d = cellEdge(p*32.+.17*vec3(land,fold,chips),edge,tone);
    float cells = iceLine(d,.11,pixel*32.);
    float jet = 0.;
    if (p.y<.41) {
      vec2 q = p.xz/max(.59,1.-p.y)+vec2(.051*land,.012*fold+.005*chips);
      jet = darkFans(q,1.,3.05,pixel)+.55*darkFans(q,1.75,16.87,pixel);
      jet *= smoothstep(-.35,.25,-.35*land+.48*fold+.21*chips-.68*p.y-.18);
    }
    vec3 crust = mix(vec3(.357,.37,.382),vec3(.725,.623,.529),.47+.65*stain+.112*tone);
    crust += (.068-.11*land)*cells;
    slope -= edge*.019*stepSlope(.02,.145,d)*(1.-cap)*(1.-smoothstep(.005,.024,pixel));
    vec3 frostCap = mix(vec3(.857,.741,.677),vec3(.899,.884,.842),.41+stain);
    color = mix(crust,frostCap,cap);
    color -= vec3(.11,.048,.006)*iceLine(p.y+.17+.31*stain,.062,pixel);
    color += .052*fold+.045*chips;
    color *= 1.-.51*min(1.,jet)*cap;
    relief = .46;
    weather = .88-.46*cap;
  } else if (uId==ID_DIONE) {
    // 背向公转的一面有成束的冰崖，从古老的暗色地层中露出直射光。
    float trailing = smoothstep(-.44,.52,-p.z+.35*land);
    Rift faint = iceRifts(p,land,fold,chips,pixel);
    Rift cliffs = Rift(0.,0.,0.,vec3(0.));
    vec3 a = normalize(vec3(.37,.84,.22));
    vec3 b = normalize(vec3(.94,.39,-.46));
    vec3 c = normalize(vec3(-.87,.75,.17));
    float fracture = dot(p,a)+.561+.037*land+.011*fold+.088*p.x*p.x;
    float branch = dot(p,b)-.28+.063*land+.012*fold;
    float east = dot(p,c)+.311+.042*land+.013*fold;
    float seam = trailing*smoothstep(-.83,.11,p.x+.32*fold)*(.87-.18*p.y);
    float exposed = smoothstep(-.24,.21,fold+.37*land+.18*chips+.12);
    float edge = .28+.67*exposed;
    rake(cliffs,a,fracture,.0077,trailing*edge*smoothstep(-.65,.29,-p.x+.47*fold),pixel);
    rake(cliffs,a,fracture+.046+.044*land,.004,trailing*edge,pixel);
    rake(cliffs,b,branch,.0096,seam*edge,pixel);
    rake(cliffs,b,branch+.125+.018*fold,.008,seam*edge,pixel);
    rake(cliffs,c,east,.0056,seam*edge*smoothstep(-.62,.53,p.y+.34),pixel);
    float ribbon = min(.91,.25*cliffs.stain+.52*cliffs.crest+.39*cliffs.trough);
    color = mix(vec3(.798,.792,.76),vec3(.447,.425,.408),.86*trailing+.37*stain);
    color = mix(color,vec3(.965,.975,.968),ribbon);
    color += (.24*faint.trough+.086*faint.stain)*(.42+.57*trailing)*edge;
    color += vec3(.29,.33,.36)*newIce;
    slope += .83*cliffs.slope-.43*faint.slope*trailing;
    relief = 1.08-.32*trailing-.39*ribbon;
    scatter = .88;
    weather = .79;
  } else if (uId==ID_MIRANDA) {
    float renewed;
    float corona = coronae(p,land,fold,chips,pixel,slope,renewed);
    vec3 axis = normalize(vec3(-.74,.59,.41));
    float wall = dot(p,axis)-.18+warp;
    float chasm = iceValley(axis,wall,.025,smoothstep(-.24,.56,p.x-p.z+land)*(.73+.36*fold),pixel,slope);
    color = mix(vec3(.45,.42,.383),vec3(.606,.61,.596),.46+.51*stain)+corona+chasm;
    relief = 1.13-.85*renewed;
    weather = .91-.43*renewed;
  } else {
    // 天卫一较浅、反复分支的槽谷与天卫三跨越旧平原的长断崖。
    bool ariel = uId==ID_ARIEL;
    vec3 mainAxis = normalize(vec3(.52,-.74,-.43));
    vec3 second = normalize(vec3(-.46,.71,.51));
    vec3 side = normalize(vec3(.59,.21,.83));
    float line = dot(p,mainAxis)+.16+.057*land+.022*fold+.004*chips;
    float west = dot(p,second)-.476+1.24*warp+.151*p.z;
    float gash = dot(p,side)-.07+.65*warp+.059*land;
    float young = smoothstep(-.51,.34,p.x-.51*p.z+.17*fold);
    float age = smoothstep(-.57,.12,land+fold*.63+.17*chips+.13);
    float width = .025+.012*land+.011*fold;
    float blue = iceValley(mainAxis,line,width,(ariel ? .97 : .47)*age,pixel,slope);
    float trough = iceValley(second,west,.81*width,(ariel ? .59 : .95)*(.29+.71*age),pixel,slope);
    float crack = iceValley(side,gash,.014,.67*young*age,pixel,slope);
    if (ariel) {
      blue += iceValley(mainAxis,line-.057+.09*p.x,.012,young,pixel,slope);
      blue += iceValley(-side,.51-gash-.43*p.x,.019,.76*age,pixel,slope);
      blue += iceValley(second,west-.29-.076*p.z-.41*p.x,.024,.85*(1.-young),pixel,slope);
      color = mix(vec3(.541,.529,.491),vec3(.731,.744,.724),.47+.58*stain);
    } else {
      trough += iceValley(second,west+.041+.073*p.z,.014,.57*age,pixel,slope);
      color = mix(vec3(.431,.352,.304),vec3(.671,.633,.59),.62+.48*stain);
    }
    color += (blue+trough+crack)+vec3(.38,.49,.61)*newIce;
    relief = (ariel ? .91 : 1.11)*(1.-smoothstep(.029,.216,abs(blue)+abs(trough)+abs(crack)));
    weather = ariel ? .89 : 1.;
  }
  vec3 pitsSlope = vec3(0.);
  float tiny = smallPits(p,34.,pixel,pitsSlope);
  float sharpness = weather*relief;
  color += weather*(.079*fold+.088*chips+.113*frost)+scatter*reflectance+tiny*sharpness;
  slope += weather*(.0051*plate+.0031*vein+.00103*rock+.000249*grain)+sharpness*pitsSlope;
  normal = normalize(n-worldSlope(n,slope)+1.53*relief*impactSlope(n,pits.gb));
  return color*(1.-.64*relief*pitShade(n,pits.a,pixel));
}
#endif
`;

// 冥王星的明暗分区以新视野号所见的大尺度形态为参照，边界和细节均由程序生成。
export const PLUTO_ICE = /* glsl */`
#if BODY_TYPE == 12
vec3 plutoSurface(vec3 p,vec3 n,float pixel,out vec3 normal) {
  vec3 plateau,bed,block,scree,grain;
  float land = reliefFbm(p+.71,3.26,5,pixel,plateau);
  float hills = reliefFbm(p+.011*land,13.1,4,pixel,bed);
  float ridges = reliefFbm(p+.005*hills,41.7,4,pixel,block);
  float gravel = reliefFbm(p,146.,4,pixel,scree);
  float fleck = reliefFbm(p,393.,3,pixel,grain);
  float broken = hills+.42*ridges+.17*gravel;
  float mantle = land+.44*broken;
  vec4 pits = impactAt(vUv);
  float drift = clamp(.69*land+.81*broken+.28*gravel,-1.,1.);
  float basinColor = snoise(p*1.81+vec3(.37*land,.11*hills,.024*ridges));
  // 汤博区西半部的低地南端逐渐收窄，东半部被侵蚀成孤立的山峰和浅色高原。
  vec2 q = p.zy+vec2(.048*land+.039*broken,.063*land-.032*broken);
  q.x += .054*q.y;
  float taper = smoothstep(-.38,.42,q.y);
  float west = length(vec2((q.x+.046+.137*taper)/(.088+.186*taper),(q.y-.141)/.489));
  float east = length(vec2((q.x-.016-.251*taper)/(.151+.149*taper),(q.y-.133)/.442));
  float near = smoothstep(.27,.56,-p.x);
  float basin = west+.116*broken+.043*gravel;
  float plain = (1.-smoothstep(.916,1.025,basin))*near;
  float eastEdge = east+.177*mantle+.128*ridges+.062*gravel;
  float ice = (1.-smoothstep(.87,1.089,eastEdge))*near;
  float rim = iceLine(basin-1.063,.151,pixel*3.)*near*(.49+.61*smoothstep(-.18,.27,.12-q.y-.73*q.x+.79*drift));
  // 深色有机沉积主要聚集在赤道，向两极过渡到带状的赭色高地。
  float y = p.y+.073+.143*land+.086*broken;
  float dark = (1.-smoothstep(.138,.323,abs(y)))*smoothstep(-.39,.33,.34-p.z+.19*p.x+drift*.47);
  float flank = (1.-smoothstep(.25,.57,abs(y-.098)))*(.83+.17*drift);
  float polar = smoothstep(.19,.81,abs(p.y)+.18*mantle);
  float belt = smoothstep(.52,.94,p.y+.19*broken);
  vec3 rust = mix(vec3(.591,.373,.255),vec3(.827,.698,.553),.46+.56*mantle);
  vec3 high = mix(vec3(.481,.417,.367),vec3(.811,.766,.69),.52+.34*drift+.41*basinColor);
  vec3 crust = mix(rust,high,polar);
  crust = mix(crust,vec3(.763,.572,.37)+.096*drift,.62*belt);
  crust = mix(crust,vec3(.56,.338,.198)+.146*drift,.69*flank);
  vec3 carbon = mix(vec3(.223,.123,.097),vec3(.561,.316,.209),.5+drift*.79);
  crust = mix(crust,carbon,.96*dark);
  float glacial = smoothstep(.09,.41,.52*basinColor+.68*mantle-.081*gravel);
  crust = mix(crust,vec3(.803,.783,.734)+.081*drift,.61*glacial*polar);
  crust = mix(crust,vec3(.924,.861,.795)+.112*drift,.89*ice);
  vec3 fine = vec3(0.);
  float wear = smallPits(p,41.,pixel,fine);
  float pock = (1.-.57*ice)*(1.-.71*rim);
  crust += (pits.r-128./255.+wear)*pock*.81+.051*hills+.081*ridges+.119*gravel+.11*fleck;
  crust += vec3(.126,.123,.121)*rim*(.19+1.26*abs(ridges));
  float rough = .76+1.29*rim+.19*ice-.21*glacial;
  vec3 slope = (.0043*plateau+.00335*bed+.00157*block+.00038*scree+.000137*grain)*rough;
  slope += fine*pock-.0047*block*rim*(2.*smoothstep(-.13,.13,ridges)-1.);
  // 高纬谷地从覆霜台地之间穿过，低地深色条带仅在局部连通。
  vec3 axis = normalize(vec3(.405,.217,-.842));
  float trough = dot(p,axis)-.21+.072*land+.021*hills+.004*gravel;
  float cuts = smoothstep(.39,.85,p.y+.32*broken)*(.71+.26*land);
  slope += axis*(.0038*cuts*sign(trough)*stepSlope(.004,.029,abs(trough)));
  crust += (.085*iceLine(abs(trough)-.026,.005,pixel)-.131*iceLine(trough,.015,pixel))*cuts;
  vec3 grade = worldSlope(n,slope)-1.58*pock*impactSlope(n,pits.gb);
  crust *= 1.-.57*pock*pitShade(n,pits.a,pixel);
  if (plain>0.) {
    // 斯普特尼克平原的氮冰对流单元呈数十公里宽的多边形，沟边有暗色夹杂物。
    vec3 wall; float tone;
    float d = cellEdge(p*46.+vec3(.43*hills,.39*land,.24*ridges),wall,tone);
    float seam = iceLine(d,.061,pixel*46.);
    float groove = .0062*stepSlope(.013,.135,d)*(1.-smoothstep(.003,.012,pixel));
    float dirt = smoothstep(.19,.89,.88*land+.54*hills+.32*gravel+.27*q.y);
    vec3 sheet = mix(vec3(.896,.847,.778),vec3(.676,.536,.433),dirt);
    sheet += .025*(tone-.5)+.046*hills+.041*gravel+.029*fleck-.045*seam;
    vec3 flatSlope = groove*wall+.0005*bed+.00013*block+.000036*scree;
    grade = mix(grade,worldSlope(n,flatSlope),plain);
    crust = mix(crust,sheet,plain);
  }
  normal = normalize(n-grade);
  return crust;
}
#endif
`;
