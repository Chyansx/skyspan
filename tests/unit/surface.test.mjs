import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { EarthDetail, surfaceWindow, windowCovers } from '../../src/render/EarthDetail.js';
import { createPatchJob, stepPatchJob } from '../../src/render/patchCore.js';
import { decodeElevBytes } from '../../src/data/elevation.js';
import { setElevGrid, elevationAt, realElevation } from '../../src/core/terrain.js';

const footprint = (lat, lon, alt, aspect, tilt = 0, heading = 0) => {
  const st = {lat, lon, alt, aspect, tilt, heading, h: 900, w: 900*aspect};
  return surfaceWindow(EarthDetail.prototype.coverage(st), st);
};

test('极区、倾斜和近地窗口均覆盖自身，同一块纹理能跨日界线复用', () => {
  for (const lat of [-85,-73,0,68,85]) {
    for (const alt of [85, 25000, 180000, 2600000, 9450000]) {
      for (const aspect of [0.47,1,2.1]) {
        for (const tilt of [0,0.31,1.2]) {
          const w = footprint(lat, 179.99, alt, aspect, tilt, 0.4);
          assert.ok(w.tw <= 2048 && w.th <= 2048 && w.pxPerDeg > 0);
          assert.ok(windowCovers(w,w,false), JSON.stringify(w));
          assert.ok(w.latMin >= -90 && w.latMax <= 90);
        }
      }
    }
  }
  const west = footprint(12, -179.97, 250000, 1.65);
  const east = footprint(12, 179.97, 250000, 1.65);
  assert.ok(windowCovers(west, east, false));
  assert.ok(!windowCovers(west, footprint(12, 170, 250000, 1.65), false));
  assert.ok(!windowCovers(west, footprint(12, 179.97, 5000, 1.65), false));
});

test('相同地表的整块与分帧高程计算一致，探针读数不叠加绘图起伏', () => {
  setElevGrid(decodeElevBytes(readFileSync(new URL('../../public/data/elevation.bin',import.meta.url))));
  assert.ok(Math.abs(realElevation(180, 20) - realElevation(-180, 20)) < 1e-6);
  const point = {lon:86.925,lat:27.988};
  const args = {...point, zoom:60, pxPerRad:16000, w:103, h:71, q:1};
  const a = createPatchJob(args);
  const b = createPatchJob(args);
  assert.ok(stepPatchJob(a,Infinity));
  let steps = 0;
  while (!stepPatchJob(b,0)) assert.ok(++steps <= 2*b.ph);
  assert.deepEqual(a.img.data, b.img.data);
  assert.ok(a.hs.some(h => h > 5000));
  const height = elevationAt(point.lon, point.lat).elevation;
  assert.ok(Math.abs(height - realElevation(point.lon,point.lat)) < 1e-6);
});
