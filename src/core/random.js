/** 确定性伪随机数（mulberry32） */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 用完整标识固定相位，避免同首字母或同长度的天体共用地形。
export function bodySeed(id) {
  return [...id].reduce((n,c) => Math.imul(n,31) + c.charCodeAt(0),0);
}
