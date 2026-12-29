// 真实全球高程/水深格网（构建期由 Mapzen/AWS Terrain Tiles v1.1 6 级瓦片 2.4 km 高程重采样，含 SRTM/ASTER/ETOPO1/GEBCO 等公开数据）
// 分辨率 0.1°×0.1°（3600×1800，赤道约 11.1 km），采样点位于格心：lat = -89.95 + i*0.1，lon = -179.95 + j*0.1
// 极区 |lat|>85° 由 NOAA ETOPO1 0.25° 格网补齐；单位米（5 m 量化，zigzag-delta varint），范围 -10635 ~ 7000 m
// 站点读取 public/data/elevation.bin，单文件版内嵌同一数据，优先由 Worker 解码。
export const ELEV_W = 3600;
export const ELEV_H = 1800;
export const ELEV_LAT0 = -89.95;
export const ELEV_LON0 = -179.95;
export const ELEV_DEG = 0.1;
export const ELEV_QUANT = 5;
export const ELEV_MIN = -10635;
export const ELEV_MAX = 7000;
export const ELEV_DATA_URL = 'data/elevation.bin';

// 附加数值格网同样按南到北、西到东排列。min 为运行时 GPU 编码的零点。
// 文件只含高度差值，以 gzip 保存。原始产品、字节序与采样方法见 scripts/encode-relief.mjs。
// 每份文件先保存全球格网，再按 sites 顺序追加局部格网。局部仍为格心值，
// 三元组依次为中央东经、中央北纬、每度格数。局部只细化坡面，不改变相机或本体坐标。
export const RELIEF = {
  mars: {
    file: 'data/mars.bin', w: 2880, h: 1440, quant: 8, min: -9216, max: 22000,
    // 奥林帕斯山、水手谷中段
    detail: { w: 1536, h: 768, sites: [[-133,18.5,64], [-69,-12,32]] }
  },
  moon: {
    file: 'data/moon.bin', w: 2880, h: 1440, quant: 8, min: -12288, max: 12000,
    // 哥白尼环形山、第谷环形山
    detail: { w: 1024, h: 768, sites: [[-20,10,64], [-11.5,-43.5,64]] }
  },
  mercury: {
    file: 'data/mercury.bin', w: 2880, h: 1440, quant: 4, min: -6144, max: 5400,
    // 卡洛里盆地、北斋撞击坑
    detail: { w: 1024, h: 768, sites: [[162,30.5,16], [16.75,57.75,32]] }
  },
  ceres: {
    file: 'data/ceres.bin', w: 3600, h: 1800, quant: 12, min: -31800, max: 16000,
    // 奥卡托撞击坑、阿胡纳山
    detail: { w: 1024, h: 896, sites: [[-120,20,64], [-44,-10.5,128]], quant: 4, min: 0, max: 16000 }
  },
  vesta: {
    file: 'data/vesta.bin', w: 1440, h: 720, quant: 24, min: -55200, max: 40000,
    // 马尔西娅撞击坑周围、南极盆地
    detail: { w: 896, h: 640, sites: [[-20,10,16], [97,-69,16]] }
  }
};
const EARTH = { w: ELEV_W, h: ELEV_H, min: ELEV_MIN, max: ELEV_MAX, quant: ELEV_QUANT };

/** 解码 zigzag-delta varint 字节流（南→北、西→东）为整米数，范围超过 16 位时使用 32 位。 */
export function decodeElevBytes(bytes, spec = EARTH) {
  const { w, h, detail } = spec;
  let { min, max, quant } = spec;
  const n = w*h + (detail ? detail.w*detail.h*detail.sites.length : 0);
  if (!(bytes instanceof Uint8Array) || bytes.length < n || bytes.length > 2 * n) {
    throw new Error('高程数据长度不符');
  }
  const out = min < -32768 || max > 32767 ? new Int32Array(n) : new Int16Array(n);
  let prev = 0, p = 0;
  for (let k = 0; k < n; k++) {
    if (k === w*h && detail?.quant) ({ min, max, quant } = detail);
    if (p >= bytes.length) throw new Error('高程数据不完整');
    let v = bytes[p++];
    // 各格网相邻样本的差值经 zigzag 编码后至多两个字节。
    if (v & 0x80) {
      const next = bytes[p++];
      if (!next || next > 0x7f) throw new Error('高程差值编码无效');
      v = (v & 0x7f) | (next << 7);
    }
    prev += (v >>> 1) ^ -(v & 1);
    const height = prev*quant;
    if (height < min || height > max) throw new Error('高程值超出格网范围');
    out[k] = height;
  }
  if (p !== bytes.length) throw new Error('高程数据存在多余字节');
  return out;
}

// 站点与单文件、Worker 与主线程用同一解码器。保留实际米制值供数值复测。
export async function decodeHeightGrid(buf, body) {
  const spec = RELIEF[body];
  if (!spec) return decodeElevBytes(new Uint8Array(buf));
  const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
  const data = await new Response(stream).arrayBuffer();
  return decodeElevBytes(new Uint8Array(data), spec);
}

// 双通道线性拆分为高 8 位、低 4 位。插值两通道再相加等价于插值原始高程。
// WebGL 2 的 RG8 支持双线性和 mip 过滤，无需半浮点扩展或预存法线图。
export function encodeHeightPairs(grid, body) {
  const spec = RELIEF[body];
  const { w, h, detail } = spec;
  let { min, quant } = spec;
  const data = new Uint8Array(grid.length*2);
  for (let i=0; i<grid.length; i++) {
    if (i === w*h && detail?.quant) ({ min, quant } = detail);
    const code = (grid[i]-min)/quant;
    data[2*i] = code>>4;
    data[2*i+1] = (code&15)*17;
  }
  return data;
}
