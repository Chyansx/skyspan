// 只影响地表贴图的光色。海岸、湖岸和岛洞来自同一份矢量掩膜。
// 岸色渐变、风纹和波面反光都是静态示意，不推算水深或天气。
import { noise3 } from '../core/terrain.js';

const smooth = t => t <= 0 ? 0 : t >= 1 ? 1 : t*t*(3-2*t);

// 近似岸距，南北一步记 8，东西一步按纬度收缩。前向与反向各扫一次，
// 和原有高程、设色两趟合并。窗口以外不设障碍，以免出现矩形亮边。
export function createShore(types, w, h) {
  if (!types.includes(1) && !types.includes(3) && !types.includes(4)) return null;
  const dist = new Uint8Array(w*h);
  return (row, cosLat, direction) => {
    const dx = Math.max(1, Math.round(8*cosLat)), diag = Math.round(Math.hypot(8,dx));
    const first = direction > 0 ? 0 : w-1, last = w-1-first;
    const start = row*w, prev = start - direction*w;
    const hasPrev = prev >= 0 && prev < dist.length;
    for (let x = first; x >= 0 && x < w; x += direction) {
      const i = start+x;
      if (types[i] !== 0 && types[i] !== 2) continue;
      let d = direction > 0 ? 255 : dist[i];
      if (x !== first) d = Math.min(d, dist[i-direction]+dx);
      if (hasPrev) {
        d = Math.min(d, dist[prev+x]+8);
        if (x !== first) d = Math.min(d, dist[prev+x-direction]+diag);
        if (x !== last) d = Math.min(d, dist[prev+x+direction]+diag);
      }
      dist[i] = d;
    }
    return dist;
  };
}

// 长波段只调节底色。把球面三维噪声沿风向拉伸，上一层的波面扰动下一层，
// 各层的方向略有差异。接近像素尺度时平滑退出，避免波峰闪烁。
export function createWaterLight(mpp) {
  const streaks = [];
  for (let length = 26000; length > Math.max(5,mpp*2); length *= 0.19) {
    const px = length / mpp;
    const t = smooth((px-2)/6) * (1 - smooth((px-85)/360));
    if (t > 0) streaks.push({ f:1/length, gain: t * 7.6 });
  }
  const waves = [];
  for (const [length, skew, energy] of [
    [7.14,  0.37, 0.49],
    [2.61, -0.17, 0.64],
    [1.04, -0.39, 0.78],
    [0.49,  0.14, 0.86],
    [0.23,  0.56, 0.58]
  ]) {
    const gain = energy * smooth((length/mpp-1.6)/1.6);
    if (gain > 0) waves.push({ skew, gain, f: 1/length });
  }
  return (x, y, z) => {
    let tint = 0, slope = 0, bend = 0;
    for (let i = 0; i < streaks.length; i++) {
      const {f,gain} = streaks[i];
      tint += gain * (noise3(x*f, y*f*1.8, z*f) - 0.5);
    }
    if (!waves.length) return tint;
    const across = 0.78*x + 0.63*z, along = 0.94*y + 0.21*x - 0.27*z;
    const cross = -0.60*x + 0.34*y + 0.74*z;
    for (let i = 0; i < waves.length; i++) {
      const {skew,f,gain} = waves[i];
      const n = noise3(across*f*0.32 + bend*0.23,
        (along + skew*across)*f*1.52 + bend, cross*f*0.53)*2-1;
      slope += gain * (n + 0.16*(0.32-Math.abs(n)));
      bend = n*1.11;
    }
    const peak = Math.max(0, slope - 0.5);
    return tint + 12*slope + 87*peak*peak;
  };
}
