import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { BODY_BY_ID } from '../../src/data/bodies.js';
import { FIGURES, figureExtent } from '../../src/data/figures.js';
import { bodyGeometry } from '../../src/render/figures.js';

test('不规则小天体的几何位于缩放安全范围内，法线在极点和缝合经线上连续', () => {
  const v = new Vector3(), other = new Vector3();
  for (const id of Object.keys(FIGURES)) {
    const body = BODY_BY_ID[id];
    const geometry = bodyGeometry(body);
    const {position, normal} = geometry.attributes;
    const stride = geometry.parameters.widthSegments + 1;
    let max = 0;
    for (let i=0; i<position.count; i++) {
      max = Math.max(max,v.fromBufferAttribute(position,i).length());
      assert.ok(Math.abs(v.fromBufferAttribute(normal,i).length() - 1) < 1e-5, id);
      if (i % stride === 0) {
        assert.ok(v.distanceTo(other.fromBufferAttribute(normal,i+stride-1)) < 1e-5,id);
      }
    }
    assert.ok(max < figureExtent(body) * 1.08, id);
    geometry.dispose();
  }
});
