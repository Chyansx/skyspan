// 默认由 astronomy-engine 计算行星和月球。小天体使用各自轨道根数。
// 可在应用启动前提供本地 DE440s，不自动下载外部文件。
import { GeoMoon, HelioVector, Body, RotateVector, Rotation_EQJ_ECL } from 'astronomy-engine';
import { AU, OBLIQUITY } from '../data/constants.js';
import { BODY_BY_ID } from '../data/bodies.js';
import { orbitPosition, astroTime, norm2pi } from './astro.js';
import { SPKReader } from './spk.js';
export { SPKReader };

const ASTRO_BODY = {
  mercury: Body.Mercury, venus: Body.Venus,
  earth: Body.Earth, mars: Body.Mars,
  jupiter: Body.Jupiter, saturn: Body.Saturn,
  uranus: Body.Uranus, neptune: Body.Neptune, pluto: Body.Pluto
};

// 赤道 J2000 → Three.js 右手系（Y 朝北），统一输出米。
function position(x, y, z, scale) {
  return { x: x*scale, y: z*scale, z: -y*scale, r: Math.hypot(x,y,z)*scale };
}

export class Ephemeris {
  constructor() {
    this.de440 = null;
    this.mode = 'astronomy-engine';
  }

  async loadDE440(arrayBuffer) {
    const reader = new SPKReader(arrayBuffer);
    this.de440 = reader;
    this.mode = 'de440';
    return reader.summary();
  }

  helio(body, jd) {
    if (this.de440 && body.naifId) {
      const id = body.naifId;
      // DE440s 给出火星到冥王星各系统的质心，完整内核有行星中心时优先取中心。
      const v = this.de440.compute(id, 10, jd) ??
        (id >= 499 && id <= 999 && id % 100 === 99 ? this.de440.compute(Math.floor(id/100), 10, jd) : null);
      if (v) return position(...v, 1000);
    }
    if (!Object.hasOwn(ASTRO_BODY,body.id)) return null;
    const v = HelioVector(ASTRO_BODY[body.id], astroTime(jd));
    return position(v.x,v.y,v.z,AU);
  }

  positionOf(body, jd) {
    return this.helio(body,jd) ?? orbitPosition(body,jd);
  }
}

export const ephemeris = new Ephemeris();

export function helioPositionOf(id, jd) {
  return Object.hasOwn(BODY_BY_ID,id) ? ephemeris.helio(BODY_BY_ID[id],jd) : null;
}

/** 月球地心位置（米）和 J2000 黄经、黄纬（弧度）。 */
export function moonGeocentric(jd) {
  const t = astroTime(jd);
  const km = ephemeris.de440?.compute(301,399,jd);
  const v = km ? { x: km[0], y: km[1], z: km[2], t } : GeoMoon(t);
  const { r: dist, ...vec } = position(v.x,v.y,v.z, km ? 1000 : AU);
  const e = RotateVector(Rotation_EQJ_ECL(), v);
  return { lon: Math.atan2(e.y,e.x), lat: Math.atan2(e.z,Math.hypot(e.x,e.y)), dist, vec };
}

/** 从地心看到的亮面比例与盈亏，忽略月食遮挡。 */
export function lunarPhase(m, e) {
  // J2000 黄道坐标：地心太阳方向 = -地球日心位置
  const ce = Math.cos(OBLIQUITY), se = Math.sin(OBLIQUITY);
  const yeq = -e.z, zeq = e.y;                 // 赤道坐标分量
  const ye = yeq * ce + zeq * se;              // 黄道 y 分量
  const lonSun = Math.atan2(-ye, -e.x);        // 地心太阳黄经
  const d = norm2pi(m.lon - lonSun);
  // 在月心取指向地球和太阳的夹角。照亮比例为 (1 + cos i) / 2。
  const sx = -e.x-m.vec.x, sy = -e.y-m.vec.y, sz = -e.z-m.vec.z;
  const cosPhase = -(m.vec.x*sx + m.vec.y*sy + m.vec.z*sz) / (m.dist * Math.hypot(sx,sy,sz));
  const k = (1 + Math.max(-1,Math.min(1,cosPhase))) / 2;
  const names = d < Math.PI * 0.125 || d > Math.PI * 1.875 ? '新月'
    : d < Math.PI * 0.375 ? '娥眉月'
    : d < Math.PI * 0.625 ? '上弦月'
    : d < Math.PI * 0.875 ? '盈凸月'
    : d < Math.PI * 1.125 ? '满月'
    : d < Math.PI * 1.375 ? '亏凸月'
    : d < Math.PI * 1.625 ? '下弦月' : '残月';
  return { name: names, fraction: k, waxing: d < Math.PI };
}
