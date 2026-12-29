import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RELIEF, decodeHeightGrid, encodeHeightPairs } from '../../src/data/elevation.js';

// 格心值来自独立读取原始 PDS 数据块后取均值。两半球与日期线两侧均参与，
// 可检出经度错开半周、南北翻转、大小端和半米单位遗漏。
const samples = {
  mars: [[-133.0625,17.3125,21160],[62.1875,-32.8125,-8136],[72.0625,-41.9375,-6272]],
  moon: [[60.0625,17.0625,-3536],[-172.4375,-70.3125,-8728],[-158.6875,5.4375,10552]],
  mercury: [[57.0625,27.6875,-5364],[61.3125,-8.8125,4424],[-119.9375,-24.9375,464]],
  ceres: [[-120.65,19.82,3528],[-43.8,-10.45,11064]],
  vesta: [[-19.875,-75.875,-42648],[112.125,2.125,1416]]
};

test('五颗天体的 PDS 测点与离线格网同向同单位，双通道上传前后保持高度', async () => {
  for (const [id,checks] of Object.entries(samples)) {
    const spec = RELIEF[id];
    const raw = readFileSync(new URL('../../public/'+spec.file,import.meta.url));
    const grid = await decodeHeightGrid(raw,id);
    const pairs = encodeHeightPairs(grid,id);
    for (const [lon,lat,expected] of checks) {
      const i = Math.floor((lat+90)*spec.h/180)*spec.w + Math.floor((lon+180)*spec.w/360);
      assert.equal(grid[i],expected,id);
    }
    for (let i=0; i<grid.length; i++) {
      const metres = spec.min + (pairs[2*i]*16 + pairs[2*i+1]/17)*spec.quant;
      if (metres !== grid[i]) assert.fail(id+' 高度编码失真，样本 '+i);
    }
    await assert.rejects(decodeHeightGrid(raw.subarray(0,128),id));
  }
});
