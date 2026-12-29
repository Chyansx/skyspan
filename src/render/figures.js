import { SphereGeometry, Vector3 } from 'three';
import { ImprovedNoise } from 'three/addons/math/ImprovedNoise.js';
import { FIGURES, GIANT_AXES } from '../data/figures.js';
import { RELIEF } from '../data/elevation.js';

const noise = new ImprovedNoise();
const bell = x => Math.exp(-x*x);

// 球面经线两侧以及极点在 UV 中各有一组顶点。形变后统一重合法线，避免接缝发黑。
function joinNormals(normal, cols, rows) {
  const a = new Vector3(), b = new Vector3();
  for (let y = 0; y <= rows; y++) {
    const start = y*(cols+1);
    if (y === 0 || y === rows) {
      a.set(0,0,0);
      for (let x=0; x<=cols; x++) a.add(b.fromBufferAttribute(normal, start+x));
      a.normalize();
      for (let x=0; x<=cols; x++) normal.setXYZ(start+x, a.x, a.y, a.z);
    } else {
      a.fromBufferAttribute(normal, start).add(b.fromBufferAttribute(normal, start+cols)).normalize();
      normal.setXYZ(start, a.x, a.y, a.z);
      normal.setXYZ(start+cols, a.x, a.y, a.z);
    }
  }
}

function deform(body, x, y, z, point) {
  const [long, polar, short, relief] = FIGURES[body.id];
  const seed = (body.radius / 1003) % 39;
  let roughness = 0;
  for (let f = 2; f <= 32; f *= 2) {
    roughness += noise.noise(f*x + seed, f*y, f*z) * 2/f;
  }
  if (body.type === 'comet') {
    // 按成层的硬壳与易剥落的断面切出平台，轮廓与受光投影共用这些顶点。
    const layer = noise.noise(3.3*x+seed,2.6*y,3.8*z);
    const breakage = noise.noise(8*x,8*y+seed,8*z);
    roughness = .65*roughness+.29*Math.tanh(8*layer+1.7*breakage)-.25*Math.abs(breakage);
    if (body.id === '67p') {
      const hollow = Math.hypot(x+.38,y-.31,z+.90) + .093*breakage;
      roughness -= .68*(1-Math.tanh((hollow-.296)*19))*.5;
    }
  }
  const r = 1 + relief * Math.max(-1, Math.min(1, roughness));
  let waist = 1, bend = 0;
  // 以连续截面刻画 67P 的两叶与颈部、哈雷彗核的非对称长轴。
  if (body.id === '67p') {
    waist = (1 - 0.55 * bell((x-0.16)/0.21)) * (1.08 - 0.15*x);
    bend = 0.20 * Math.tanh((x-0.2)*5) + 0.09 * x;
  } else if (body.id === 'halley') {
    waist = 1 - 0.25 * bell((x-0.26)/0.29) - 0.18*x;
    bend = 0.21*(x*x-0.3);
  } else if (body.id === 'encke') {
    waist = 1.02-.13*bell((x+.35)/.44)+.083*z;
    bend = -.108*x*z;
  }
  let py = y*polar*r*waist + bend;
  // 目录的低分辨率轮廓保留灶神星南极凹陷，近景由测高格网直接置换。
  if (body.id === 'vesta' && y < -0.4) {
    const d = Math.hypot(x-0.09,z+0.07);
    py += 0.17*bell(d/0.56) - 0.12*bell(d/0.16) - 0.035*bell((d-0.68)/0.11);
  }
  return point.set(x*long*r, py, z*short*r*waist);
}

// 目录缩略图沿长轴取纵剖面，和场景中的网格共用形变与噪声。
export function figureOutline(body) {
  if (!FIGURES[body.id]) return null;
  return Array.from({length: 96}, (_, i) => {
    const a = i * Math.PI / 48;
    return deform(body, Math.cos(a), Math.sin(a), 0, new Vector3());
  });
}

// 无形变的卫星与矮行星共用高细分球面，近看轮廓更圆滑。
let sphere;
export function bodyGeometry(body) {
  const axes = FIGURES[body.id];
  if (GIANT_AXES[body.id]) {
    const [a,b] = GIANT_AXES[body.id];
    const km = body.radius/1000;
    return new SphereGeometry(1, 224, 112).scale(a/km,b/km,a/km);
  }
  if (RELIEF[body.id]) return new SphereGeometry(1, 320, 160);
  if (!axes) {
    if (body.type === 'planet' || body.id === 'sun') return new SphereGeometry(1, 160, 80);
    return sphere ??= new SphereGeometry(1, 256, 128);
  }
  const cols = body.type === 'comet' ? 256 : 192;
  const geo = new SphereGeometry(1, cols, cols/2);
  const pos = geo.attributes.position;
  const p = new Vector3();
  for (let i=0; i<pos.count; i++) {
    p.fromBufferAttribute(pos,i);
    // 令网格纬圈垂直于长轴，保证双叶彗核颈部有足够的横截面。
    deform(body, p.y, -p.x, p.z, p);
    pos.setXYZ(i, p.x, p.y, p.z);
  }
  geo.computeVertexNormals();
  joinNormals(geo.attributes.normal, cols, cols/2);
  return geo;
}
