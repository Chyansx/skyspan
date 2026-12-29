// 用周期值噪声生成随地球转动的云量场。云带、卷云和气旋是合成示意，不对应实时天气。
import { mulberry32 } from '../core/random.js';

const clamp = v => Math.min(1, Math.max(0, v));
const smooth = t => t * t * (3 - 2 * t);

function noiseField(seed) {
  const random = mulberry32(seed);
  const values = Float32Array.from({ length: 256 * 256 }, () => random() * 2 - 1);
  return (x, y, period) => {
    const i = Math.floor(x), j = Math.floor(y);
    const a = i & (period - 1) & 255, b = (i + 1) & (period - 1) & 255;
    const row = (j & 255) << 8, next = ((j + 1) & 255) << 8;
    const u = smooth(x - i), v = smooth(y - j);
    const n0 = values[row + a] * (1 - u) + values[row + b] * u;
    const n1 = values[next + a] * (1 - u) + values[next + b] * u;
    return n0 + (n1 - n0) * v;
  };
}

// 合成气候带，仅作为颜色近似，不参与陆海、海拔或地名的计算。
let climate;
export function dryRegions(lon, lat, belt) {
  climate ??= noiseField(1502);
  const u = (lon + 180) / 360, v = lat / 360;
  const moisture = climate(u*32, v*36, 32) + 0.42*climate(u*128, v*150, 128);
  const x = lon + 2.4*moisture, y = lat + 1.55*moisture;
  // 用有渐变边缘的旱区接合副热带，再加入中亚及北美内陆的温带草原。
  const oval = (cx, cy, rx, ry) => Math.max(0, Math.min(1,
    (1 - ((x - cx)/rx)**2 - ((y - cy)/ry)**2) * 1.68));
  let arid = 0;
  if (x > -28 && x < 90) {
    arid = y > 0
      ? Math.max(oval(12, 23, 40, 16), oval(48, 24, 29, 19), 0.9*oval(66, 32, 20, 13))
      : oval(17,-24,16,14) * 0.89;
  } else if (x > 90) arid = oval(133, -25, 24, 15);
  else if (y > 0) arid = 0.84*oval(-111, 32, 15, 16);
  else arid = oval(-71,-23,5,22);
  const steppe = Math.max(oval(89, 41, 41, 13), oval(57, 45, 28, 13)*0.55,
    oval(-107, 42, 15, 15)*0.51, oval(-68, -46, 9, 16)*0.68);
  const dryness = 0.105 + belt*0.12 + arid*(0.42 + belt*0.54) + steppe*0.78;
  return Math.max(0, Math.min(1, dryness + 0.13*moisture));
}

export async function buildSkyFields(yieldFrame) {
  const clouds = await buildCloudField(yieldFrame);
  const galaxy = await buildGalaxyField(yieldFrame);
  return { clouds, galaxy };
}

async function buildCloudField(yieldFrame) {
  const w = 2048, h = w / 2;
  const field = new Uint8Array(w * h);
  const noise = noiseField(4061);
  const random = mulberry32(427);
  const storms = Array.from({ length: 21 }, (_, i) => ({
    x: random(), y: 0.5 + (i % 2 ? -1 : 1) * (0.065 + random() * 0.28),
    radius: 0.012 + random() * 0.024,
    spin: (i % 2 ? -1 : 1) * (1.5 + random() * 2.5)
  }));
  for (let y = 0; y < h; y++) {
    if (yieldFrame && y % 48 === 0) await yieldFrame();
    const lat = (y + 0.5) / h;
    const fy = lat * 0.5;
    const active = storms.filter(s => Math.abs(lat - s.y) < 2 * s.radius);
    const polar = smooth(clamp((Math.abs(lat - 0.5) - 0.42) * 13));
    for (let x = 0; x < w; x++) {
      const fx = (x + 0.5) / w;
      let u = fx, v = fy;
      // 以局部旋转扭曲锋面，过渡到背景风场时角速度连续归零。
      for (const s of active) {
        let dx = fx - s.x;
        dx -= Math.round(dx);
        const dy = fy - s.y * 0.5;
        const ratio = (dx * dx + dy * dy) / (s.radius * s.radius);
        if (ratio >= 1) continue;
        const a = s.spin * (1 - Math.sqrt(ratio)) ** 2;
        const ca = Math.cos(a) - 1, sa = Math.sin(a);
        u += dx * ca - dy * sa;
        v += dx * sa + dy * ca;
      }
      const wind = noise(u*16, v*25, 16);
      const curl = noise(u*32, v*55, 32);
      const a = u + 0.009 * curl + 0.002 * noise(fx*128,fy*160,128);
      const b = v + 0.012 * wind + 0.0028 * noise(fx*64+3,fy*90,64);
      const humidity = noise(a*8, b*23, 8) * 0.30 + 0.18 * wind;
      let sum = 0, k = 32, amp = 0.45;
      for (let octave = 0; octave < 7; octave++) {
        sum += amp * noise(a*k, b*k*1.55 + 7.1*octave, k);
        k *= 2;
        amp *= 0.795;
      }
      const front = Math.max(0, 1 - Math.abs(curl + wind * 0.5 + sum * 0.2) * 4);
      const cells = noise(fx*512,fy*580,512);
      const density = smooth(clamp((sum + humidity + front * 0.21 + 0.19 + cells*0.13) * 0.98));
      field[y*w+x] = Math.round(255 * (density * (1 - polar) + polar * 0.24));
    }
  }
  return { data:field, width:w, height:h };
}

// 低频星尘层贴在银道坐标球上。亮星位置仍来自星表，星尘只模拟银河弥散光。
async function buildGalaxyField(yieldFrame) {
  const w = 1536, h = 768;
  const pixels = new Uint8Array(w*h*4);
  const noise = noiseField(1871);
  const random = mulberry32(710);
  // 七档权重仅随频率变化，同一幅银河图共用。
  const divisors = Array.from({length:7}, (_,i) => Math.pow(2**i,0.34));
  for (let y = 0; y < h; y++) {
    if (yieldFrame && y % 48 === 0) await yieldFrame();
    const y0 = (y + 0.5) / h - 0.5;
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const v = y0 * 0.5;
      const warp = 0.037 * noise(u*16, v*22, 16) + 0.014 * noise(u*64, v*70, 64);
      const d = Math.abs(y0 + warp);
      let knots = 0;
      for (let i = 0, k = 8; i < 7; i++, k *= 2) knots += noise(u*k, v*k*1.4 + 19,k) / divisors[i];
      const density = (0.55 + clamp(0.5 + knots * 0.23)) * (0.98 + 0.24 * noise(u*4, 1,4));
      const rift = 1 - 0.83 * Math.exp(-Math.abs(y0 + warp * 0.48) * 64);
      const dust = (0.20 * Math.exp(-d*5) + rift * Math.exp(-d*19)) * density;
      const tint = clamp(0.44 + noise(u*8,v*14,8) * 0.8);
      const i = (y * w + x)*4, grain = random() * 1.7;
      pixels[i] = 2 + dust * (10 + 12*tint) + grain;
      pixels[i+1] = 5 + dust * (18 + 4*tint) + grain;
      pixels[i+2] = 11 + dust * (35 - 11*tint) + grain;
      pixels[i+3] = 255;
    }
  }
  return { data:pixels, width:w, height:h };
}
