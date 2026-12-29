// 一次性加工公开 PDS 数值测高产品，不在构建或浏览器内下载原始数据。
// node scripts/encode-relief.mjs <原始文件目录> <输出目录> [mars|moon|mercury|ceres|vesta ...]
import { createHash } from 'node:crypto';
import { closeSync, fstatSync, mkdirSync, openSync, readSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { RELIEF } from '../src/data/elevation.js';

// 产品为简单圆柱投影，先北后南。灶神星起点为 -210°，含两条极点行。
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
  },
  ceres: {
    file: 'CE_HAMO_G_00N_180E_EQU_DTM.IMG', ppd: 60, scale: 1, offset: -3000,
    header: 3, missingLastRow: true,
    sha256: 'ea6454880fa48adce97382a0c6c735119a6f6593d03805540dd7a90fedd418b4'
  },
  vesta: {
    file: 'VE_HAMO_G_00N_330E_EQU_DTM.IMG', ppd: 64, little: false, scale: 2,
    start: 3*46080, offset: 255000-262700, west: -210, edgeY: true,
    sha256: '9814d8b377265f8dfc91ca9378ef71ec0899ef0091305e0cfa3b49c4cd552fc2'
  }
};

// 另取更密的数字高程产品。水星和灶神星直接读取原表中相应区域。
// edgeX / edgeY 标记格线配准的方向，这些源的端点各取一半权重。
const mola = { ppd: 64, width: 11520, rows: 5760, west: -180, scale: 1 };
const lamo = { ppd: 256, edgeX: true, edgeY: true, scale: 1, offset: -3000, header: 3 };
const detailed = {
  mars: [
    { ...mola, file: 'megt90n180gb.img', north: 90,
      sha256: '72c9ea46b2e2485718cddfc0041fec76d9024020d93d6ddf985ac727988d7e9a' },
    { ...mola, file: 'megt00n180gb.img', north: 0,
      sha256: '6cec4b2a319dc3f1d699a73cef303e097bcd9cd490ff85c412c725e1d81ae4a3' }
  ],
  moon: { file: 'ldem_64.img', ppd: 64, little: true, scale: .5,
    sha256: '1c4958699d4cffd7e777d51421b6044bba300aa0bef286a544309efb082cdbd6' },
  ceres: [
    { ...lamo, file: 'CE_LAMO_L_OCCATOR_EQU_DTM.IMG', width: 8449, rows: 8449, west: -137, north: 36,
      sha256: 'b28a0ba6c467e8aab961bf051528bbc2f9d806f6b8b0683270e959cd9349281f' },
    { ...lamo, file: 'CE_LAMO_L_AHUNAMONS_EQU_DTM.IMG', width: 3585, rows: 3585, west: -52+1/256, north: -3,
      sha256: '6f8d315810896c2f87629c49357158e78aeef78da5476ace7df24714fd1e444d' }
  ]
};

const checked = new Set();
function checkSource(fd, source, size) {
  if (checked.has(source.file)) return;
  if (size !== fstatSync(fd).size) throw Error('格网尺寸不符 ' + source.file);
  const digest = createHash('sha256');
  const buf = Buffer.allocUnsafe(1<<20);
  for (let i=0; i<size; i+=buf.length) {
    const n = Math.min(size-i,buf.length);
    if (readSync(fd,buf,0,n,i) !== n) throw Error('原始格网不完整');
    digest.update(buf.subarray(0,n));
  }
  if (digest.digest('hex') !== source.sha256) throw Error('源产品与已核对的版本不一致 ' + source.file);
  checked.add(source.file);
}

// 先从格心和角宽求窗口左上角。取整以前要求它和源格网精确接续。
// 全球格网可在 0/360 度处换行，区域性产品不能回绕。
function resample(fd, source, spec, site) {
  const { quant, min, max } = site && spec.detail.quant ? spec.detail : spec;
  const { w,h } = site ? spec.detail : spec;
  const { little, scale, offset=0, west=0, north=90, ppd } = source;
  const width = source.width || 360*ppd;
  const ex = Number(!!source.edgeX), ey = Number(!!source.edgeY);
  const rows = source.rows || width/2+ey;
  const stride = width*2;
  const start = source.start ?? (source.header || 0)*stride;
  checkSource(fd,source,start+rows*stride);
  const step = site ? ppd/site[2] : width/w;
  const x0 = site ? (site[0]-west)*ppd-w*step/2 : -(180+west)*width/360;
  const y0 = site ? (north-site[1])*ppd-h*step/2 : 0;
  const repeat = !source.rows && !ex;
  if (![x0,y0,step].every(Number.isInteger) || step < 1 || y0 < 0 || y0+h*step+ey > rows ||
      (!repeat && (x0<0 || x0+w*step+ex > width))) throw Error('选区与源产品没有对齐 ' + source.file);

  const block = Buffer.allocUnsafe(stride*(step+ey));
  const samples = new DataView(block.buffer,block.byteOffset,block.length);
  const grid = new Int16Array(w*h);
  let lo = Infinity, hi = -Infinity;
  for (let y=0; y<h; y++) {
    const pos = start+(y0+y*step)*stride;
    if (readSync(fd,block,0,block.length,pos) !== block.length) throw Error('不完整的数据行');
    // 谷神星 HAMO 产品最后一整行标为 -32768，末排格心只平均有效的五行。
    const last = !!source.missingLastRow && y===h-1;
    const count = step-Number(last);
    if (last) for (let i=0; i<width; i++) {
      if (samples.getInt16(2*(count*width+i),little)!==-32768) throw Error('极区缺测标识变化');
    }
    for (let x=0; x<w; x++) {
      const base = (x0+x*step+width)%width;
      let sum = 0;
      for (let row=0; row<count+ey; row++) {
        let line = 0;
        for (let col=0; col<step+ex; col++) {
          const z = samples.getInt16(2*(row*width+(base+col)%width),little);
          if (z === -32768) throw Error('选区含缺测值 ' + source.file);
          line += ex && (col===0 || col===step) ? z*.5 : z;
        }
        sum += ey && (row===0 || row===step) ? line*.5 : line;
      }
      const value = Math.round((sum*scale/(step*count)+offset)/quant);
      const metres = value*quant;
      if (!Number.isFinite(metres) || metres<min || metres>max) throw Error('高程越界 ' + metres);
      lo = Math.min(metres,lo);
      hi = Math.max(metres,hi);
      grid[(h-y-1)*w+x] = value;
    }
  }
  console.log(source.file,site || 'global',lo,hi,'m',w*h,'samples');
  return grid;
}

function pack(grids) {
  const bytes = new Uint8Array(grids.reduce((n,a)=>n+2*a.length,0));
  let n = 0, last = 0;
  for (const grid of grids) for (const v of grid) {
    const diff = v-last;
    const d = (diff<<1) ^ (diff>>31);
    if (d >= 16384) throw Error('高差超出编码范围');
    if (d >= 128) bytes[n++] = (d&127)|128;
    bytes[n++] = d >= 128 ? d>>7 : d;
    last = v;
  }
  return gzipSync(bytes.subarray(0,n),{level:9});
}

const [input,output,...targets] = process.argv.slice(2);
if (!input || !output) throw Error('需要指定原始文件目录与输出目录');
mkdirSync(output,{recursive:true});
for (const id of targets.length ? targets : Object.keys(sources)) {
  if (!Object.hasOwn(sources,id)) throw Error('不支持的天体 ' + id);
  const spec = RELIEF[id];
  const read = (source,site) => {
    const fd = openSync(join(input,source.file),'r');
    try { return resample(fd,source,spec,site); }
    finally { closeSync(fd); }
  };
  const near = detailed[id] || sources[id];
  const grids = [read(sources[id]), ...spec.detail.sites.map((site,i) => read(Array.isArray(near) ? near[i] : near,site))];
  const packed = pack(grids);
  const path = join(output,basename(spec.file));
  writeFileSync(path,packed,{flag:'wx'});
  console.log(path,packed.length,'bytes');
}
