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

/** 解码 zigzag-delta varint 字节流（3600×1800，南→北、西→东；乘 5 得米）为 Int16Array（米） */
export function decodeElevBytes(bytes) {
  const n = ELEV_W * ELEV_H;
  if (!(bytes instanceof Uint8Array) || bytes.length < n || bytes.length > 2 * n) {
    throw new Error('高程数据长度不符');
  }
  const out = new Int16Array(n);
  let prev = 0, p = 0;
  for (let k = 0; k < n; k++) {
    if (p >= bytes.length) throw new Error('高程数据不完整');
    let v = bytes[p++];
    // 从最深海沟到最高山地的量化差值经 zigzag 编码后也只需两个字节。
    if (v & 0x80) {
      const next = bytes[p++];
      if (!next || next > 0x7f) throw new Error('高程差值编码无效');
      v = (v & 0x7f) | (next << 7);
    }
    prev += ((v >>> 1) ^ -(v & 1)) * ELEV_QUANT;
    if (prev < ELEV_MIN || prev > ELEV_MAX) throw new Error('高程值超出格网范围');
    out[k] = prev;
  }
  if (p !== bytes.length) throw new Error('高程数据存在多余字节');
  return out;
}
