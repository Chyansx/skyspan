// 一次性加工公开 PDS 数值测高产品，不在构建或浏览器内下载原始数据。
// node scripts/encode-relief.mjs <原始文件目录> <输出目录> [mars|moon|mercury ...]
import { createHash } from 'node:crypto';
import { closeSync, fstatSync, mkdirSync, openSync, readSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { RELIEF } from '../src/data/elevation.js';

// 产品均为简单圆柱投影，格心配准，东经 0° 起算，先北后南。
// 同名 .lbl 的 PRODUCT_ID、缩放和基准见 THIRD-PARTY.md。
const sources = {
  mars: {
    file: 'megt90n000eb.img', ppd: 16, little: false, scale: 1,
    sha256: 'd18d9b9ab8c5516d02e157dd2cde0f1d0d160c21940e953ba22391269a545e7b'
  },
  moon: {
    file: 'ldem_16.img', ppd: 16, little: true, scale: .5,
    sha256: 'a511e40d7a3ea3275945b4da2a1df377133264fab0be94b7434b1cf8907254cb'
  },
  mercury: {
    file: 'MSGR_DEM_USG_SC_I_V02.IMG', ppd: 64, little: true, scale: .5,
    sha256: 'b1bb587a9414ff542a74337866582eb7b1b16e325f90a6367116f9f4cc9cdf30'
  }
};

function resample(fd, source, spec) {
  const { w, h, min, max, quant } = spec;
  const { ppd, scale, little } = source;
  const width = 360*ppd, step = width/w;
  if (!Number.isInteger(step) || width*width !== fstatSync(fd).size) throw Error('格网尺寸不符');
  const digest = createHash('sha256');
  const block = Buffer.alloc(2*width*step);
  const samples = new DataView(block.buffer,block.byteOffset,block.length);
  const grid = new Int16Array(w*h);
  let lo = Infinity, hi = -Infinity;
  for (let y=0; y<h; y++) {
    if (readSync(fd, block) !== block.length) throw Error('原始格网不完整');
    digest.update(block);
    for (let x=0; x<w; x++) {
      let sum = 0;
      for (let row=0; row<step; row++) {
        const start = width*row + x*step;
        for (let j=0; j<step; j++) sum += samples.getInt16(2*(start+j),little);
      }
      const value = Math.round(sum * scale / (step*step*quant));
      const metres = value * quant;
      if (metres<min || metres>max) throw Error('高程越界 ' + metres);
      lo = Math.min(metres,lo);
      hi = Math.max(metres,hi);
      grid[(h-y-1)*w + (x+w/2)%w] = value;
    }
  }
  if (digest.digest('hex') !== source.sha256) throw Error('源产品与已核对的版本不一致');
  const bytes = new Uint8Array(grid.length*2);
  let n = 0, last = 0;
  for (const v of grid) {
    const diff = v - last;
    const d = (diff<<1) ^ (diff>>31);
    if (d >= 16384) throw Error('高差超出编码范围');
    if (d >= 128) bytes[n++] = (d&127)|128;
    bytes[n++] = d >= 128 ? d>>7 : d;
    last = v;
  }
  console.log(source.file, lo, hi, 'm', w*h, 'samples');
  return gzipSync(bytes.subarray(0,n), { level: 9 });
}

const [input,output,...targets] = process.argv.slice(2);
if (!input || !output) throw Error('需要指定原始文件目录与输出目录');
mkdirSync(output,{recursive:true});
for (const id of targets.length ? targets : Object.keys(sources)) {
  if (!Object.hasOwn(sources,id)) throw Error('不支持的天体 ' + id);
  const source = sources[id], spec = RELIEF[id];
  const fd = openSync(join(input,source.file),'r');
  try {
    const packed = resample(fd,source,spec);
    const path = join(output,basename(spec.file));
    writeFileSync(path,packed,{flag:'wx'});
    console.log(path,packed.length,'bytes');
  } finally {
    closeSync(fd);
  }
}
