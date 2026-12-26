import { Vector3 } from 'three';
import { G, DAY } from '../data/constants.js';
import { BODY_BY_ID } from '../data/bodies.js';
import { moonGeocentric } from '../core/ephemeris.js';

const mu = G * (BODY_BY_ID.earth.mass + BODY_BY_ID.moon.mass);

// 由同一套星历的瞬时位置和速度求密切椭圆。轨道是当前时刻的近似，
// 月球受太阳等天体摄动，并不会在未来一个月严格走完这条闭合曲线。
export function sampleLunarOrbit(jd, moon, points) {
  const step = 60;
  const r = new Vector3().copy(moon.vec);
  const v = new Vector3().copy(moonGeocentric(jd + step/DAY).vec)
    .sub(moonGeocentric(jd - step/DAY).vec).multiplyScalar(0.5/step);
  const h = new Vector3().crossVectors(r,v);
  const p = h.lengthSq()/mu;
  const x = r.normalize();
  const y = new Vector3().crossVectors(h,x).normalize();
  const ecc = new Vector3().crossVectors(v,h).multiplyScalar(1/mu).sub(x);
  const ex = ecc.dot(x), ey = ecc.dot(y);
  const point = new Vector3();
  for (let i = 0; i < points.length; i += 3) {
    const angle = 2*Math.PI*i/(points.length-3);
    const c = Math.cos(angle), s = Math.sin(angle);
    const radius = p/(1 + ex*c + ey*s);
    point.copy(x).multiplyScalar(c*radius).addScaledVector(y,s*radius).toArray(points,i);
  }
}
