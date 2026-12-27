// 独立于打包和日常单测。参考点由 jplephem 从 JPL DE440s 取样，见 docs/verification.md。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { astroTime } from '../src/core/astro.js';
import { ephemeris, moonGeocentric } from '../src/core/ephemeris.js';
import { BODY_BY_ID } from '../src/data/bodies.js';

const reference = JSON.parse(readFileSync(new URL('../tests/reference/de440s.json', import.meta.url)));
const { bodies, epochs } = reference;

function compare() {
  return bodies.map((id, index) => {
    let maxKm = 0, maxArcsec = 0;
    for (const {jdUTC, et, km} of epochs) {
      // 两路必须使用同一历元，不能把 UTC 和 TDB 的秒差计入位置算法误差。
      assert.ok(Math.abs(astroTime(jdUTC).tt * 86400 - et) < 1e-6, '历元不匹配 ' + jdUTC);
      const p = id === 'moon' ? moonGeocentric(jdUTC).vec : ephemeris.positionOf(BODY_BY_ID[id], jdUTC);
      // 从场景的 Y 轴朝北、米制右手系还原到 J2000 赤道坐标和千米。
      const x = p.x / 1000, y = -p.z / 1000, z = p.y / 1000;
      const [a,b,c] = km[index];
      const distance = Math.hypot(x-a, y-b, z-c);
      const cross = Math.hypot(y*c-z*b, z*a-x*c, x*b-y*a);
      const angle = Math.atan2(cross, x*a+y*b+z*c) * 648000 / Math.PI;
      maxKm = Math.max(maxKm, distance);
      maxArcsec = Math.max(maxArcsec, angle);
    }
    return { id, maxKm, maxArcsec };
  });
}

const builtin = compare();
const report = {
  reference: reference.source,
  reader: reference.reader,
  epochs: epochs.length,
  vectorsPerRun: epochs.length * bodies.length,
  builtin
};

// 可选地使用同一 BSP 复核解析、段间求差、单位与坐标变换。不会联网下载。
const path = process.argv[2];
if (path) {
  const buffer = readFileSync(path);
  assert.equal(createHash('sha256').update(buffer).digest('hex'), reference.sha256, '需要与参考点对应的 de440s.bsp');
  await ephemeris.loadDE440(buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength));
  report.spk = compare();
}
console.log(JSON.stringify(report, null, 2));
// 样本回归阈值，不是对任意时刻准确性的承诺。
for (const row of builtin) assert.ok(row.maxArcsec < 60, row.id + ' 方向差超出 1 角分');
for (const row of report.spk ?? []) assert.ok(row.maxKm < 1e-5, row.id + ' 同内核位置差超出 1 cm');
