import { SphereGeometry, Vector3 } from 'three';
import { ImprovedNoise } from 'three/addons/math/ImprovedNoise.js';
import { FIGURES } from '../data/figures.js';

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

export function bodyGeometry(body) {
  const axes = FIGURES[body.id];
  const large = body.type === 'planet' || body.id === 'sun' || body.id === 'moon';
  const cols = body.type === 'comet' ? 192 : large ? 160 : axes ? 128 : 96;
  const geo = new SphereGeometry(1, cols, cols/2);
  if (!axes) return geo;
  const [long, polar, short, relief] = axes;
  const pos = geo.attributes.position;
  const seed = (body.radius / 1003) % 39;
  const p = new Vector3();
  for (let i=0; i<pos.count; i++) {
    p.fromBufferAttribute(pos,i);
    // 令网格纬圈垂直于长轴，保证双叶彗核颈部有足够的横截面。
    const x = p.y, y = -p.x, z = p.z;
    let roughness = 0;
    for (let f = 2; f <= 32; f *= 2) {
      roughness += noise.noise(f*x + seed, f*y, f*z) * 2/f;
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
    }
    let py = y*polar*r*waist + bend;
    // 灶神星南极的大盆地与中央峰。
    if (body.id === 'vesta' && y < -0.4) {
      const d = Math.hypot(x-0.09,z+0.07);
      py += 0.17*bell(d/0.56) - 0.12*bell(d/0.16) - 0.035*bell((d-0.68)/0.11);
    }
    pos.setXYZ(i, x*long*r, py, z*short*r*waist);
  }
  geo.computeVertexNormals();
  joinNormals(geo.attributes.normal, cols, cols/2);
  return geo;
}
