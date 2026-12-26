import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector3, Quaternion } from 'three';
import { iauOrientation } from '../../src/core/rotation.js';
import { orientPole, earthQuat } from '../../src/core/orientation.js';
import { moonGeocentric } from '../../src/core/ephemeris.js';

test('在多个朔望周期中月球正面朝地，天平动保持在实际范围内', () => {
  const up = new Vector3(0,1,0);
  const face = new Vector3(1,0,0);
  let maxLibration = 0;
  for (let jd=2451545; jd<2488070; jd+=97.3) {
    const original = earthQuat(jd).clone();
    const pole = iauOrientation('moon',jd);
    const rotation = orientPole(new Quaternion(),pole)
      .multiply(new Quaternion().setFromAxisAngle(up,pole.w));
    const earth = new Vector3().copy(moonGeocentric(jd).vec).negate();
    const angle = face.clone().applyQuaternion(rotation).angleTo(earth) * 180/Math.PI;
    maxLibration = Math.max(maxLibration, angle);
    assert.ok(angle < 11, `JD ${jd} 偏转 ${angle}°`);
    assert.ok(original.equals(earthQuat(jd)));
  }
  assert.ok(maxLibration > 7);
});
