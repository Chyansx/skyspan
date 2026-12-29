import { NOISE_GLSL } from './noise.glsl.js';

// 光球、色球和日冕采用增强色。活动区固定在太阳本体坐标；
// 细尺度演化只作视觉示意，黑子和日珥均不代表某个真实观测日。
export const SOLAR_SURFACE = /* glsl */`
#if BODY_TYPE == 4
vec3 solarHash(vec3 p) {
  p = fract(p * vec3(.1031,.1030,.0973));
  p += dot(p,p.yxz + 33.33);
  return fract((p.xxy+p.yxx)*p.zyx);
}
// Voronoi 的第一与第二近邻间距。亮的热流中心之间保留纤细的下沉暗沟。
float granulation(vec3 p, float pixel) {
  float fade = 1.-smoothstep(.23,.98,pixel);
  if (fade<.001) return 0.;
  vec3 cell = floor(p), f = fract(p);
  float a = 4., b = 4.;
  for(int z=-1; z<=1; z++) {
    for(int y=-1; y<=1; y++) {
      for(int x=-1; x<=1; x++) {
        vec3 d = vec3(float(x),float(y),float(z));
        vec3 v = d+.5+.83*(solarHash(cell+d)-.5)-f;
        float r = dot(v,v);
        b = min(b,max(a,r));
        a = min(a,r);
      }
    }
  }
  return fade*(.45-exp(-5.*(b-a)));
}

vec3 solarAxis(float lon, float lat) {
  vec2 dir = radians(vec2(lon,lat));
  return vec3(cos(dir.x)*cos(dir.y),sin(dir.y),-sin(dir.x)*cos(dir.y));
}
void activePatch(vec3 p, vec3 axis, float size, inout vec4 nearest) {
  vec3 delta = (p-axis)/size;
  float r = dot(delta,delta);
  if (r < nearest.w) {
    vec3 east = normalize(vec3(axis.z,0.,-axis.x));
    nearest = vec4(dot(delta,east),dot(delta,cross(axis,east)),size,r);
  }
}

vec3 photosphere(vec3 p, float mu, float pixel) {
  float cycle = uTime*.019;
  float network = fbm(p*5.23+vec3(1.3,8.7,3.3),4);
  float churn = fbm(p*17.+.62*network+vec3(.23*cycle,2.3,0.),4);
  vec3 g;
  float field = snoise(p*6.15+.48*network+1.5,g);
  vec3 q = normalize(p+.011*cross(g,p));
  float filament = fbm(q*vec3(24.,42.,24.)+.52*churn+.1*cycle,4);
  float detail = 1.-smoothstep(.002,.009,pixel);
  float fiber = snoise(q*101.+vec3(.26*cycle,.46*churn,filament))*detail;
  float pulse = snoise(p*66.+vec3(0.,cycle*.5,2.1));
  float cells = granulation(p*264.+vec3(.21*churn,.34*pulse,.39*filament)+cycle,pixel*264.);
  float fine = snoise(416.*p+cycle+.39*pulse)*(1.-smoothstep(.00064,.00215,pixel));

  // 磁活动带上有少量成组的黑子。相近经度的先行与后随黑子相伴出现。
  vec4 activeRegion = vec4(1.,1.,1.,100.);
  activePatch(p,solarAxis(108.,23.),1.04,activeRegion);
  activePatch(p,solarAxis(146.,-11.),.72,activeRegion);
  activePatch(p,solarAxis(69.,-6.),.64,activeRegion);
  activePatch(p,solarAxis(42.,31.),.49,activeRegion);
  activePatch(p,solarAxis(-17.,-19.),.87,activeRegion);
  activePatch(p,solarAxis(-75.,12.),.58,activeRegion);
  activePatch(p,solarAxis(-119.,26.),.84,activeRegion);
  activePatch(p,solarAxis(-155.,-8.),.62,activeRegion);
  float fieldWeight = exp(-activeRegion.w*39.);
  vec2 v = activeRegion.xy;
  float tilt = sin(34.52*activeRegion.z);
  float split = cos(activeRegion.z*17.8);
  v.y += v.x*(.17*sign(p.y)+.33*tilt);
  float flux = exp(-34.*abs(field+.23*churn+.064*filament));
  float arch = smoothstep(.15,.52,abs(network)+.18*filament);
  float dark = flux*arch*(.21+.24*detail);
  float ridge = 1.-smoothstep(.017,.15,abs(churn+.37*filament+.087*fiber));
  float plage = smoothstep(.035,.48,.72*filament+.35*churn+.22*fiber+.24*network);
  float heat = .528+.224*network+.286*churn+.254*filament+.098*fiber+.182*cells+.068*fine;
  heat += (.065+.15*fieldWeight)*ridge + (.134+.27*fieldWeight)*plage - dark;
  heat = clamp(heat,0.,1.);
  vec3 deep = vec3(.607,.147,.032);
  vec3 gold = vec3(.973,.631,.219);
  vec3 high = vec3(1.,.926,.657);
  vec3 col = mix(deep,gold,smoothstep(-.28,.54,heat));
  col = mix(col,high,smoothstep(.406,1.21,heat));
  col += vec3(0.,.104,.159)*fieldWeight*plage;
  if (activeRegion.w < .052) {
    vec2 pt = v + vec2(filament*.82+.32*churn,pulse*.51+churn)*.0088;
    vec2 lead = pt*vec2(.962,1.26);
    vec2 trail = (pt-vec2(.077+.027*split,.009+.018*tilt))*vec2(1.62-.44*tilt,1.71+.47*split);
    vec2 bridge = (pt-vec2(.042,-.019+.016*split))*vec2(2.5,2.86);
    if (tilt < -.05 && dot(bridge,bridge)<dot(trail,trail)) trail = bridge;
    vec2 local = dot(lead,lead)<dot(trail,trail) ? lead : trail;
    float r = length(local);
    vec2 dir = local/max(r,.0003);
    float lines = snoise(vec3(11.*dir,r*65.))*(1.-smoothstep(.0015,.004,pixel));
    float distortion = .004*fiber+.0028*fine+.004*lines;
    float width = .004+pixel/activeRegion.z;
    float penumbra = 1.-smoothstep(.027-width,.039+width,r+.91*distortion);
    float umbra = 1.-smoothstep(.012-width,.016+width,r+.49*distortion);
    float pores = min(length(pt-vec2(.029+.019*split,-.012)),length(pt-vec2(-.025,.038+.012*tilt)));
    pores = 1.-smoothstep(.001,.01+.5*width,pores+distortion);
    vec3 edge = mix(vec3(.475,.194,.055),vec3(.823,.478,.156),smoothstep(.013,.034,r));
    edge += .179*lines+.082*filament+.067*cells;
    col = mix(col,edge,penumbra*.92);
    col = mix(col,vec3(.117,.039,.015)+.044*churn,max(umbra,.89*pores));
  }
  // 临边昏暗在短波段更明显。米粒随视角逐渐压缩，色球保留一圈暖色发射。
  col *= mix(vec3(.69,.34,.149),vec3(1.,1.,.996),pow(mu,.72));
  col += vec3(.42,.276,.142)*exp(-34.*mu);
  return min(col,vec3(.992,.975,.893));
}
#endif
`;

export const CORONA = /* glsl */`
#include <common>
#include <logdepthbuf_pars_fragment>
uniform float uTime;
uniform float uShell;
uniform mat4 modelMatrix;
varying vec3 vPosL;
varying vec3 vToEye;
${NOISE_GLSL}

// 在随太阳自转的弧面内估算多层磁拱。射线掠过拱顶和底部时亮度不同。
float arcade(vec3 radial, float h, vec3 axis, float span, float twist, float motion, float width) {
  float side = dot(radial,normalize(axis.yzx));
  float x = dot(radial,normalize(axis)) + h*twist+.036*side;
  span *= .61+.42*smoothstep(-.48,.6,side);
  vec2 q = vec2(x,h+.012);
  float d = length(q);
  float tube = d-span + .003*motion;
  float inside = exp(-abs(tube)*104.);
  float core = exp(-abs(tube)/(width+.0018))*.002/(.0018+width);
  float thread = exp(-abs(tube*.95+.012+.002*motion)/(width+.0012));
  return (.46*inside+core+.43*thread)*(.69+.47*motion+.33*side)*exp(-h*4.2);
}
void main(){
  #include <logdepthbuf_fragment>
  vec3 v = normalize(normalize(vToEye)*mat3(modelMatrix));
  vec3 n = normalize(vPosL);
  vec3 tangent = n-v*dot(n,v);
  float h = uShell*length(tangent)-1.;
  float width = max(.0001,.5*fwidth(h));
  if (h<-.005) discard;
  h = max(0.,h);
  vec3 radial = normalize(tangent);
  float time = .012*uTime;
  vec3 stream = radial + h*vec3(.034,-.053,.009);
  float sheet = fbm(stream*3.74+1.412,4);
  float streak = fbm(stream*34.+.77*sheet+time,3);
  float curtain = 1.-smoothstep(.0,.78,abs(sheet-.1+.47*streak));
  float point = .52+.51*sheet+.45*streak;
  vec3 glow = vec3(.172,.091,.048)*exp(-h*4.21)*(.32+.43*curtain);
  glow += vec3(.67,.223,.047)*exp(-h*14.1)*max(.1,point);
  if(h < .36) {
    float taper = 1.-smoothstep(.16,.36,h);
    float detail = 1.-smoothstep(.0018,.013,width);
    float comb = snoise(stream*141.+.73*streak+time*2.3)*detail;
    float jet = smoothstep(-.43,.86,comb+.48*streak+.45*sheet);
    float tongue = exp(-h/(.005+.016*jet));
    float motion = snoise(radial*21.+vec3(-h*9.,h*13.+time*3.7,streak*.62));
    float arches = arcade(radial,h,vec3(.34,.96,-.39),.106,.326,motion,width)
                 + arcade(radial,h,vec3(.48,-.61,-.75),.073,-.43,motion,width)
                 + arcade(radial,h,vec3(.89,.39,.77),.045,.518,motion,width);
    float plasma = (.7+.21*sheet+.46*comb+.43*streak+.44*motion);
    float knots = pow(max(.02,plasma),2.)*tongue;
    glow += vec3(.98,.317,.061)*(.88*knots + 1.72*arches*max(.19,plasma))*taper;
    glow += vec3(.85,.491,.163)*exp(-h*111.)*(.82+.4*jet);
  }
  gl_FragColor = vec4(1.-exp(-glow*1.34),1.);
}
`;
