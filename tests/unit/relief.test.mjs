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
  ceres: [[-120.65,19.85,3468],[-43.75,-10.45,10992],[-179.95,-89.95,-26424],[.35,89.95,-24120]],
  vesta: [[-19.875,-75.875,-42648],[112.125,2.125,1416]]
};

// 每个近景选区有一个中心附近测点和一个偏离中心的测点，防止不同格距混淆。
const regional = {
  mars: [[-132.9921875,18.5078125,18536], [-136.9921875,15.5078125,5872], [-68.984375,-11.984375,-4880], [-76.984375,-17.984375,2752]],
  moon: [[-19.9921875,10.0078125,-3512], [-22.6640625,7.0078125,-952], [-11.4921875,-43.4921875,-3136], [-14.1640625,-46.4921875,704]],
  mercury: [[162.03125,30.53125,-544], [151.34375,18.53125,108], [16.765625,57.765625,-1680], [11.421875,51.765625,-824]],
  ceres: [[-119.9921875,20.0078125,3840], [-122.6640625,16.5078125,6520], [-43.99609375,-10.49609375,11168], [-45.33203125,-12.24609375,6816]],
  vesta: [[-19.96875,10.03125,5112], [-29.34375,0.03125,15312], [97.03125,-68.96875,-26520], [87.65625,-78.96875,-25896]]
};

test('五份全球和十份局部测高格网与原始测点同向同单位，双通道保留高度', async () => {
  for (const [id,checks] of Object.entries(samples)) {
    const spec = RELIEF[id];
    const raw = readFileSync(new URL('../../public/'+spec.file,import.meta.url));
    const grid = await decodeHeightGrid(raw,id);
    const pairs = encodeHeightPairs(grid,id);
    for (const [lon,lat,expected] of checks) {
      const i = Math.floor((lat+90)*spec.h/180)*spec.w + Math.floor((lon+180)*spec.w/360);
      assert.equal(grid[i],expected,id);
    }
    const { w,h,sites } = spec.detail;
    const split = spec.w*spec.h;
    assert.equal(grid.length,split+w*h*sites.length);
    for (const [lon,lat,height] of regional[id]) {
      const tile = sites.findIndex(([x,y,d]) => Math.abs(lon-x)*d<w/2 && Math.abs(lat-y)*d<h/2);
      assert.notEqual(tile,-1,id);
      const [x,y,d] = sites[tile];
      const row = tile*h+Math.floor((lat-y)*d+h/2);
      const col = Math.floor((lon-x)*d+w/2);
      assert.equal(grid[split+row*w+col],height,id+' '+lon+','+lat);
    }
    for (let i=0; i<grid.length; i++) {
      const { min, quant } = i>=split && spec.detail.quant ? spec.detail : spec;
      const metres = min + (pairs[2*i]*16 + pairs[2*i+1]/17)*quant;
      if (metres !== grid[i]) assert.fail(id+' 高度编码失真，样本 '+i);
    }
    await assert.rejects(decodeHeightGrid(raw.subarray(0,128),id));
  }
});
