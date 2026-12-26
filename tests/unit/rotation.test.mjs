import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector3, Quaternion } from 'three';
import { sampleLunarOrbit } from '../../src/render/lunarOrbit.js';
import { iauOrientation } from '../../src/core/rotation.js';
import { orientPole, earthQuat } from '../../src/core/orientation.js';
import { lunarPhase, helioPositionOf, moonGeocentric } from '../../src/core/ephemeris.js';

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

test('地心月相按日月相对位置区分朔望和上下弦，独立于近景镜头', () => {
  for (const [utc,name,lit] of [
    ['2024-04-08T18:21Z','新月',0],
    ['2024-04-15T19:13Z','上弦月',0.5],
    ['2024-04-23T23:49Z','满月',1],
    ['2024-05-01T11:27Z','下弦月',0.5]
  ]) {
    const jd = Date.parse(utc)/86400000 + 2440587.5;
    const phase = lunarPhase(moonGeocentric(jd), helioPositionOf('earth', jd));
    assert.equal(phase.name,name);
    assert.ok(Math.abs(phase.fraction-lit)<0.005);
    if (lit === 0.5) assert.equal(phase.waxing,name==='上弦月');
  }
});

test('地心月球轨道线通过当时的月心，闭合且与星历的运动方向一致', () => {
  const points = new Float32Array(129*3);
  for (let jd=2451545; jd<2488070; jd+=137.15) {
    const moon = moonGeocentric(jd);
    sampleLunarOrbit(jd,moon,points);
    const p = i => new Vector3().fromArray(points, i*3);
    const at = p(0);
    assert.ok(at.distanceTo(moon.vec)<40 && at.distanceTo(p(128))<40);
    const direction = new Vector3().copy(moonGeocentric(jd+1/24).vec).sub(at);
    assert.ok(direction.angleTo(p(1).sub(p(127)))<0.03);
    assert.ok(p(64).length()>3e8 && p(64).length()<5e8);
  }
});
