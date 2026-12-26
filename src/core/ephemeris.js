// 默认由 astronomy-engine 计算行星和月球。小天体使用各自轨道根数。
// 可在应用启动前提供本地 DE440s，不自动下载外部文件。
import { GeoMoon, HelioVector, Body, RotateVector, Rotation_EQJ_ECL } from 'astronomy-engine';
import { AU } from '../data/constants.js';
import { BODY_BY_ID } from '../data/bodies.js';
import { orbitPosition, astroTime } from './astro.js';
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
