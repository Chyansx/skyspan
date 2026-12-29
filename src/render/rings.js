import { DataTexture, LinearFilter, LinearMipmapLinearFilter, Vector2 } from 'three';
import { mulberry32 } from '../core/random.js';
import { GIANT_AXES } from '../data/figures.js';

// 以距行星中心的公里数定位主要环和环缝。亮度、光学厚度和密度波是近似值。
// 天王星各窄环和土星 F 环适当加宽，让整环缩到几百像素时仍然可以分辨。
const LIMITS = { saturn: [70000, 141000], uranus: [40400, 51700] };
const NARROW = [
  [41837, 88, .39], [42234, 76, .32], [42571, 79, .38],
  [44718, 124, .68], [45661, 130, .65], [47176, 110, .51],
  [47627, 98, .60], [48300, 134, .63], [50024, 170, .19], [51149, 206, .88]
];

const limit = x => Math.max(0, Math.min(1,x));
const ramp = (a, b, x) => limit((x-a)/(b-a));
const bell = x => Math.exp(-x*x);

function uranian(r) {
  let alpha = 0.014*bell((r-45500)/2900) + 0.045*bell((r-50380)/580);
  for (const [center,width,strength] of NARROW) {
    if (Math.abs(r-center) < 3*width) alpha += strength*bell((r-center)/width);
  }
  return [172,199,214,alpha];
}

function saturnian(r, grain) {
  let alpha, tone, warmth;
  if (r < 74658) { // D 环
    alpha = 0.044*bell((r-72900)/1450);
    tone = 0.42;
    warmth = 0.6;
  } else if (r < 92000) { // 半透明 C 环的台地与狭缝
    const plateau = bell((r-88600)/1970) + 0.66*bell((r-80000)/1200);
    alpha = 0.085 + 0.122*plateau + 0.079*grain;
    alpha *= 1 - .93*bell((r-77870)/164) - .99*bell((r-87190)/140);
    tone = .52 + .12*plateau + .18*grain;
    warmth = .96;
  } else if (r < 117580) { // B 环外段更致密，内侧有成束的暗带
    const inner = 1 - ramp(96600,108500,r);
    const structure = .16*bell((r-97500)/1200) + .13*bell((r-101300)/850)
                    + .09*bell((r-115400)/650);
    alpha = .991 - .21*inner - structure + .13*grain;
    tone = .982 - .14*inner - structure + (.109 + .133*inner)*grain;
    warmth = .55 + .33*inner;
  } else if (r < 122170) { // 卡西尼缝内仍有稀疏环带
    alpha = (.026 + .067*ramp(118500,122170,r) + .052*grain) * ramp(117960,118080,r);
    tone = .55 + .18*grain;
    warmth = .8;
  } else if (r < 136775) { // A 环、恩克缝与基勒缝
    const outer = ramp(125000,134000,r);
    const encke = ramp(157,174,Math.abs(r-133590));
    const keeler = ramp(18,25,Math.abs(r-136530));
    alpha = (.59 - .19*outer + .11*grain) * encke * keeler;
    tone = .89 - .105*outer + .096*grain + .045*bell((r-134100)/290);
    warmth = .29;
  } else {
    alpha = .51*bell((r-140220)/111) + .043*bell((r-139500)/550);
    tone = .91;
    warmth = .22;
  }
  return [255*limit(tone), 255*limit(tone-.094*warmth), 255*limit(tone-.231*warmth), limit(alpha)];
}

export function ringProfile(id) {
  const [inner,outer] = LIMITS[id];
  const width = 4096, data = new Uint8Array(width*4);
  const random = mulberry32(937);
  const variation = new Float32Array(width);
  // 不同尺度的径向密度起伏。变化与环心距离绑定，不随视角或帧号抖动。
  for (let stride=192; stride>=1; stride=Math.floor(stride/3)) {
    let b = random();
    for (let i=0; i<width; i+=stride) {
      const a = b;
      b = random();
      for (let j=0; j<stride && i+j<width; j++) variation[i+j] += a + (b-a)*j/stride - .5;
    }
  }
  for (let i=0; i<width; i++) {
    const r = inner + (outer-inner)*(i+.5)/width;
    const [red,green,blue,alpha] = id === 'saturn' ? saturnian(r, variation[i]) : uranian(r);
    // 预乘后再生成 mip，防止窄缝两侧出现黑边。两端留空，投影落在环外时采到透明。
    if (i === 0 || i === width-1) continue;
    data[4*i] = Math.round(red*alpha);
    data[4*i+1] = Math.round(green*alpha);
    data[4*i+2] = Math.round(blue*alpha);
    data[4*i+3] = Math.round(255*alpha);
  }
  return { inner, outer, data };
}

export function ringUniforms(body) {
  const { inner, outer, data } = ringProfile(body.id);
  const profile = new DataTexture(data, data.length/4, 1);
  profile.generateMipmaps = true;
  profile.minFilter = LinearMipmapLinearFilter;
  profile.magFilter = LinearFilter;
  profile.needsUpdate = true;
  const [a,b] = GIANT_AXES[body.id];
  const km = body.radius / 1000;
  return {
    uRing: { value: profile },
    uRadii: { value: new Vector2(inner/km,outer/km) },
    uAxes: { value: new Vector2(a/km,b/km) }
  };
}
