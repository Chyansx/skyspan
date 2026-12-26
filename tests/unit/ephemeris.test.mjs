import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Ephemeris, SPKReader } from '../../src/core/ephemeris.js';
import { BODY_BY_ID } from '../../src/data/bodies.js';

// 两条摘要记录，两个连续子区间。构造地月质心、地球、月球和太阳的相对位置。
// 每段的 X 轴含三个非零系数，分别检验 T0、T1 和 T2 的次数。
function sample(little = true) {
  const dv = new DataView(new ArrayBuffer(6144));
  const str = (off,s) => new Uint8Array(dv.buffer,off,s.length).set(new TextEncoder().encode(s));
  const int = (off,x) => dv.setInt32(off,x,little);
  const real = (off,x) => dv.setFloat64(off,x,little);
  str(0,'DAF/SPK ');
  str(88,little ? 'LTL-IEEE' : 'BIG-IEEE');
  int(8,2); int(12,6); int(76,2); int(80,4);
  real(1024,4); real(1040,2); real(3080,2); real(3088,2);
  const sources = [[10,0,15], [3,0,100], [399,3,-5], [301,3,35]];
  sources.forEach(([target,center,x],i) => {
    const p = (i<2 ? 1024 : 3072) + 24 + 40*(i%2);
    const addr = 641 + 26*i;
    real(p,-100); real(p+8,100);
    [target,center,1,2,addr,addr+25].forEach((v,k) => int(p+16+4*k,v));
    const data = [
      -50,50, x,2,3,  2*x,0,0,  3*x,0,0,
       50,50, x+4,2,3,  2*x,0,0,  3*x,0,0,
      -100,100,11,2
    ];
    data.forEach((v,k) => real((addr-1+k)*8,v));
  });
  return dv;
}

test('SPK 大小端、摘要链、跨段求差和区间终点', () => {
  for (const little of [true,false]) {
    const reader = new SPKReader(sample(little).buffer);
    assert.deepEqual(reader.computeET(399,10,-50), [77,160,240]);
    assert.deepEqual(reader.computeET(399,10,-25), [79.5,160,240]);
    assert.deepEqual(reader.computeET(399,10,0), [85,160,240]);
    assert.deepEqual(reader.computeET(399,10,100), [89,160,240]);
    assert.deepEqual(reader.computeET(301,399,-90), [40,80,120]);
    assert.equal(reader.computeET(399,10,101), null);
    assert.equal(reader.computeET(5,10,0), null);
  }
});

test('坏目录或循环摘要不能替换工作中的星历，覆盖期外使用内置计算', async () => {
  const eph = new Ephemeris();
  const before = eph.positionOf(BODY_BY_ID.earth,2451550);
  await eph.loadDE440(sample().buffer);
  const installed = eph.de440;
  for (const [off,val] of [[1024,2],[1040,26],[5120+25*8,1e9]]) {
    const bad = sample();
    bad.setFloat64(off,val,true);
    await assert.rejects(eph.loadDE440(bad.buffer), /SPK/);
    assert.equal(eph.de440,installed);
  }
  assert.equal(eph.positionOf(BODY_BY_ID.earth,2451545).y,240000);
  assert.deepEqual(eph.positionOf(BODY_BY_ID.earth,2451550),before);
})
