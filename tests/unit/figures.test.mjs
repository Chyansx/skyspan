import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { BODY_BY_ID } from '../../src/data/bodies.js';
import { FIGURES, figureExtent } from '../../src/data/figures.js';
import { bodyGeometry } from '../../src/render/figures.js';
import { buildImpactField } from '../../src/render/impacts.js';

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

test('撞击场在分帧重建后保留同一地貌，环绕接缝的坡度与坑深一致', async () => {
  const { data, width, height } = await buildImpactField('mimas');
  const fallback = await buildImpactField('mimas', () => Promise.resolve());
  assert.deepEqual(data, fallback.data);
  const younger = await buildImpactField('europa');
  let rough = 0, smooth = 0, seam = 0;
  for (let y=height/4; y<3*height/4; ++y) {
    const scale = Math.sin((y+.5)/height*Math.PI);
    for (let x=0; x<width; x+=23) {
      const k = 4*(y*width+x);
      const west = x ? k-4 : k+4*(width-1);
      const east = x<width-1 ? k+4 : k-4*(width-1);
      // A 通道量化为 16/255 个像素。差分前的两端合计至多一个量化步长。
      const dh = (data[east+3]-data[west+3])*16;
      const slope = Math.max(0,Math.min(255,127.5-.32*dh/scale));
      assert.ok(Math.abs(data[k+1]-slope) <= 1+.32*16/scale);
      rough += Math.abs(data[k+1]-128);
      smooth += Math.abs(younger.data[k+1]-128);
      if (!x) seam += Math.abs(data[k+1]-128);
    }
  }
  assert.ok(rough > 4*smooth && seam > 0);
});
