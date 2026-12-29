// 仅用于复验或更新内嵌数值。传入本地解压的 Natural Earth 5.0.0 ne_10m_lakes 目录。
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { pointInRing } from '../src/core/polygon.js';

const directory = process.argv[2];
if (!directory || directory.startsWith('--')) throw new Error('用法：node scripts/encode-lakes.mjs <数据目录> [--write]');
function source(ext, sha256) {
  const data = readFileSync(join(directory, 'ne_10m_lakes.' + ext));
  assert.equal(createHash('sha256').update(data).digest('hex'), sha256, ext + ' 与参考版本不符');
  return data;
}
const shp = source('shp', '11064fa55ed91b56a0d86733643c1a5bfcc137fdf044e83f471978a5b86617e1');
const dbf = source('dbf', '0edaa87f76c2221c986f0796ce0b54b1c418e9032afba46f8e302edc41193495');
const header = dbf.readUInt16LE(8);
const width = dbf.readUInt16LE(10);
const fields = {};
for (let pos = 32, off = 1; pos < header - 1; pos += 32) {
  const key = dbf.toString('ascii', pos, pos+11).split('\0')[0].toLowerCase();
  const len = dbf[pos+16], start = off;
  fields[key] = row => Number(dbf.toString('ascii', row + start, row + start + len));
  off += len;
}

// Shapefile 外环顺时针。先在原始双精度坐标中判断方向及包含关系。
// 坐标量化后极小三角形可能塌成一条线，不能把它们当作新的外环或湖中岛。
function area(ring) {
  let sum = 0;
  for (let i = 0, j = ring.length-1; i < ring.length; j = i++) {
    sum += ring[j][0]*ring[i][1] - ring[i][0]*ring[j][1];
  }
  return sum / 2;
}
function quantize(ring) {
  const points = [];
  for (const [lon,lat] of ring) {
    const x = Math.round(lon*1000), y = Math.round(lat*1000);
    if (x !== points.at(-1)?.[0] || y !== points.at(-1)?.[1]) points.push([x,y]);
  }
  if (points.length && points[0][0] === points.at(-1)[0] && points[0][1] === points.at(-1)[1]) points.pop();
  return points;
}

const polygons = [];
let skipped = 0;
for (let pos = 100; pos < shp.length;) {
  const row = header + (shp.readInt32BE(pos) - 1) * width;
  const record = pos + 8;
  pos = record + 2 * shp.readInt32BE(pos+4);
  if (fields.scalerank(row) > 8) continue;
  const id = fields.ne_id(row);
  assert.equal(shp.readInt32LE(record), 5);
  const parts = shp.readUInt32LE(record+36);
  const count = shp.readUInt32LE(record+40);
  const start = record + 44 + parts*4;
  const outers = [], holes = [];
  for (let i = 0; i < parts; i++) {
    const offset = record + 44 + 4*i;
    const end = i+1 === parts ? count : shp.readUInt32LE(offset+4);
    const ring = [];
    for (let j = shp.readUInt32LE(offset); j < end; j++) {
      const p = start + 16*j;
      ring.push([shp.readDoubleLE(p),shp.readDoubleLE(p+8)]);
    }
    const signed = area(ring);
    const points = quantize(ring);
    if (points.length < 3 || area(points)*signed <= 0) { skipped++; continue; }
    if (signed < 0) outers.push({ ring, id, rings:[points] });
    else holes.push({ ring, points });
  }
  for (const {ring, points} of holes) {
    const parents = outers.filter(o => pointInRing(...ring[0],o.ring));
    assert.equal(parents.length, 1, '无法确定内环归属 ' + id);
    parents[0].rings.push(points);
  }
  polygons.push(...outers);
}

const bytes = [];
function unsigned(n) {
  while (n >= 128) { bytes.push((n & 127) | 128); n >>>= 7; }
  bytes.push(n);
}
function delta(d) { unsigned(d < 0 ? -2*d - 1 : 2*d); }
let px = 0, py = 0, vertices = 0, holes = 0;
unsigned(polygons.length);
for (const {id,rings} of polygons) {
  unsigned(id);
  unsigned(rings.length);
  holes += rings.length - 1;
  for (const ring of rings) {
    unsigned(ring.length);
    vertices += ring.length;
    for (const [x,y] of ring) {
      delta(x-px); delta(y-py);
      px = x; py = y;
    }
  }
}
const file = new URL('../src/data/lake_data.js',import.meta.url);
const text = readFileSync(file,'utf8');
const marker = /const CODE = '[A-Za-z0-9+/=]+';/;
assert.match(text,marker);
const output = text.replace(marker,"const CODE = '" + Buffer.from(bytes).toString('base64') + "';");
if (process.argv.includes('--write')) writeFileSync(file,output);
else assert.ok(output === text, '内嵌湖泊数据与原始数据不符');
console.log({polygons:polygons.length, holes, vertices, skipped, bytes:bytes.length});
