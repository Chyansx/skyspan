// 地表高程视图补丁计算核心（纯计算，无 DOM/Canvas 依赖）：
// 主线程分帧回退（stepPatchJob，budgetMs=7）与 Worker 分段计算共用同一份代码，
// 保证两路输出逐像素一致。
import { getLandPolygons, getIcePolygons, getLakePolygons } from '../data/coastlines.js';
import { elevationColorLUT, realElevation, createReliefSampler, noise3 } from '../core/terrain.js';
import { ELEV_DEG } from '../data/elevation.js';
import { rasterTypes } from './raster.js';
import { DEG, EARTH_RADIUS } from '../data/constants.js';
import { createWaterLight, createShore } from './water.js';
import { dryRegions } from './weather.js';

export const PATCH_MAX_PX = 1800000;

// 雪面同时接收坡度着色与积雪色。高光柔和压缩，保留亮面起伏。
function tone(v) {
  return v < 196 ? v : 196 + 59*(v-196)/(v-137);
}

const clamp01 = v => v < 0 ? 0 : v > 1 ? 1 : v;
function smooth(a, b, v) {
  const t = clamp01((v-a)/(b-a));
  return t*t*(3-2*t);
}

// 干湿分布的最短变化尺度是几度。近景按不超过 0.08° 的间隔插值，
// 让同一片沙漠或湿润低地在整球与地表保持相近的色相。
function climateRow(row, lon, lat, step) {
  const stride = Math.max(1, Math.min(64, Math.floor(0.08/step)));
  const belt = Math.exp(-(((Math.abs(lat)-25)/12)**2));
  const at = x => dryRegions(((lon+(x+0.5-row.length/2)*step+540)%360)-180, lat, belt);
  let a = at(0);
  for (let i = 0; i < row.length; i += stride) {
    const b = at(i+stride);
    for (let k = 0; k < stride && i+k < row.length; k++) row[i+k] = a+(b-a)*k/stride;
    a = b;
  }
}

// 格网可能低于海平面，冰盖没有实测表面高度。只给近景加风吹雪的明暗，
// 冰架和冰盖共用球面取样，与测点、地形坡度、原始高程互相独立。
function snowDrift(mpp) {
  const scales = [];
  for (let l = 560; l > Math.max(0.25, 2*mpp); l *= 0.21) {
    const px = l/mpp;
    const amp = smooth(2,6,px)*(1-smooth(90,330,px));
    if (amp > 0) scales.push({ f:1/l, amp });
  }
  return (x,y,z) => {
    let drift = 0, bend = 0;
    for (let i = 0; i < scales.length; i++) {
      const {f,amp} = scales[i];
      const a = noise3((x+0.48*y)*f*0.62, (0.62*x-y+0.75*z)*f*1.4 + bend, z*f*0.5)-0.5;
      drift += amp*(a + 0.35*(Math.abs(a)-0.16));
      bend = a*0.98;
    }
    return drift;
  };
}

const nowMs = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/** 建立补丁计算任务：扫描线矢量掩膜（快）+ 像素缓冲 */
export function createPatchJob({ lon, lat, zoom, pxPerRad, w, h, q, ice = true }) {
  const t0 = nowMs();
  // 千米以下视野的粗预览若只采真实格网，屏幕会退化成一片纯色。
  // 减少预览像素，仍保留在该分辨率下能辨认的地形频带。
  const near = pxPerRad > 60000;
  // 整幅覆盖失效时先在本帧算一张小图，Worker 继续输出预览和精细图。
  const budget = q === 0 ? (near ? 7200 : 36000)
    : q >= 0.99 ? PATCH_MAX_PX : near ? 48000 : 250000;
  const scale = Math.min(1.05, Math.sqrt(budget / Math.max(1, w * h)));
  const pw = Math.max(4, Math.ceil(w * scale));
  const ph = Math.max(4, Math.ceil(h * scale));

  // 1) 矢量陆海/湖泊/冰面类型图（扫描线光栅化，补丁分辨率；含湖泊洞与经度环绕副本）
  const types = new Uint8Array(pw * ph);
  const s = pxPerRad * Math.PI / 180;      // 屏幕 px / 度
  // 分辨率取整后，按每轴实际像素数重算格心。小预览与大图的地理边界完全重合。
  const ax = s * pw/w, bx = pw/2 - lon*ax;
  const ay = -s * ph/h, by = ph/2 - lat*ay;
  rasterTypes(types, pw, ph, getLandPolygons(), ax, bx, ay, by, 1, 360 * ax);
  rasterTypes(types, pw, ph, getLakePolygons(), ax, bx, ay, by, 2, 360 * ax);
  if (ice) rasterTypes(types, pw, ph, getIcePolygons(), ax, bx, ay, by, (p) => (p.shelf ? 4 : 3), 360 * ax);

  const hs = new Float32Array(pw * ph);
  const latStep = h/(ph*s);
  const coarse = (q < 0.99 && !near) || latStep >= ELEV_DEG;
  // 贴近水面后只用海底低频水深设色，光影细节由表面波纹接替。
  const closeWater = 1 - smooth(0.5, 65, latStep * 111320);
  const relief = coarse ? null : createReliefSampler(latStep, lon - w/(2*s), closeWater < 1);
  const water = types.includes(0) || types.includes(2);
  const shore = water && createShore(types, pw, ph);
  const light = water && createWaterLight(latStep*111320);
  const climate = types.includes(1) && new Float32Array(pw);
  const drift = (types.includes(3) || types.includes(4)) && snowDrift(latStep*111320);
  const columns = (water || drift) && new Float64Array(2*pw);
  if (columns) for (let x = 0; x < pw; x++) {
    const a = (lon + (x + 0.5 - pw/2)*w/(pw*s))*DEG;
    columns[2*x] = Math.cos(a);
    columns[2*x+1] = Math.sin(a);
  }
  return {
    lon, lat, zoom, pxPerRad, w, h, q, pw, ph, types, hs,
    relief, shore, light, columns, closeWater, climate, drift,
    img: { data: new Uint8ClampedArray(pw * ph * 4), width: pw, height: ph },
    phase: 0, row: 0, t0
  };
}

/** 推进补丁任务；budgetMs 内尽量多算，全部完成返回 true */
export function stepPatchJob(j, budgetMs = 7) {
  const pnow = nowMs;
  const t0 = pnow();
  const pw = j.pw, ph = j.ph, types = j.types, hs = j.hs, d = j.img.data;
  const s = j.pxPerRad * Math.PI / 180;
  const camLon = j.lon, camLat = j.lat;
  const lonStep = j.w/(pw*s), latStep = j.h/(ph*s);

  // ---- 阶段 0：逐像素真实高程采样（双三次格网 + 细节噪声，按类型分支） ----
  if (j.phase === 0) {
    while (j.row < ph) {
      const y = j.row;
      const lat = camLat - (y + 0.5 - ph/2)*latStep;
      const laOk = Math.max(-89.99, Math.min(89.99, lat));
      if (j.shore) j.shore(y, Math.cos(lat*DEG), 1);
      const base = y * pw;
      for (let x = 0; x < pw; x++) {
        // 使用未折返的经度排列缓存列。高程按 360° 取模，细节按单位球方向取样。
        const lon = camLon + (x + 0.5 - pw/2)*lonStep;
        const tp = types[base + x];
        if (tp === 2 || tp === 4) continue;
        if (j.relief) {
          hs[base+x] = j.relief(lon, laOk, tp);
        } else {
          // 格网尺度的远景和大范围预览只做双三次插值。
          const h = realElevation(lon, laOk);
          hs[base+x] = tp === 0 ? Math.min(0,h) : Math.max(0,h);
        }
      }
      j.row++;
      if (pnow() - t0 >= budgetMs) return false;
    }
    j.phase = 1; j.row = 0;
  }

  // ---- 阶段 1：分层设色 + 山体阴影 + 裸岩/雪线 + 冰川/冰盖 ----
  if (j.phase === 1) {
    const lut = elevationColorLUT();
    const landLut = lut.land, seaLut = lut.sea;
    const latMpp = latStep * 111320;
    const shoreScale = Math.max(1, Math.min(23, 2100/latMpp)) * 8;
    const { closeWater } = j;
    while (j.row < ph) {
      const y = ph-1-j.row;
      const lat = camLat - (y + 0.5 - ph/2)*latStep;
      const cosLat = Math.cos(lat*DEG);
      const rowMpp = lonStep * 111320 * Math.max(0.02, cosLat);
      const distance = j.shore && j.shore(y, cosLat, -1);
      const radius = EARTH_RADIUS * cosLat, north = EARTH_RADIUS * Math.sin(lat*DEG);
      if (j.climate) climateRow(j.climate, camLon, lat, lonStep);
      const exaggeration = 1.87 + 2.5 * Math.min(1, latMpp / 1600);
      const polar = Math.max(0, Math.min(1, (Math.abs(lat) - 66) / 12));
      const absLat = Math.abs(lat);
      // 雪线：低纬约 5500 m，随纬度升高按 110 m/° 下降（46° 约 3200 m、60° 约 1700 m）
      const snowline = absLat <= 25 ? 5500 : Math.max(0, 5500 - (absLat - 25) * 110);
      const base = y * pw;
      for (let x = 0; x < pw; x++) {
        const i = (base + x) * 4;
        const tp = types[base + x];
        let cr, cg, cb; let shade = 1;
        const h = hs[base + x];
        // 地表分类不同的相邻点可能是湖面或冰架，不能用它们的占位高度求坡度。
        const k = base+x;
        const xl = x > 0 && types[k-1] === tp ? hs[k-1] : h;
        const xr = x+1 < pw && types[k+1] === tp ? hs[k+1] : h;
        const yu = y > 0 && types[k-pw] === tp ? hs[k-pw] : h;
        const yd = y+1 < ph && types[k+pw] === tp ? hs[k+pw] : h;
        // 坡度（无量纲，m/m，x 向东、y 向南）
        const gx = (xr - xl) / (2 * rowMpp);
        const gy = (yd - yu) / (2 * latMpp);
        const slope = Math.sqrt(gx * gx + gy * gy);
        if (tp === 0 || tp === 2) {
          if (tp === 2) {
            cr = 20; cg = 79; cb = 114;
          } else {
            const sc = seaLut[h >= 0 ? 0 : h <= -12000 ? 12000 : (-h) | 0];
            cr = (sc >> 16) & 255; cg = (sc >> 8) & 255; cb = sc & 255;
            const seafloor = (gx * 0.72 + gy * 0.55) * exaggeration * 0.55;
            shade = 1 + Math.max(-0.24,Math.min(0.24,seafloor)) * (1 - closeWater);
          }
          const glow = j.light(radius*j.columns[2*x], north, radius*j.columns[2*x+1]);
          const edge = distance ? 1-smooth(0, shoreScale, distance[base+x]) : 0;
          cr += glow*0.94 + edge*30 + closeWater*6;
          cg += glow + edge*55 + closeWater*18;
          cb += glow*0.95 + edge*38 + closeWater*20;
        } else {
          // 地形图按西北向照明。长波坡面和局部曲率分开，阴坡保留冷色天空光。
          const ice = tp === 3 || tp === 4;
          const lc = landLut[h <= 0 ? 0 : h >= 6400 ? 6400 : h | 0];
          cr = (lc >> 16) & 255; cg = (lc >> 8) & 255; cb = lc & 255;
          if (!ice) {
            const dry = j.climate[x];
            const high = clamp01((h-650)/3300);
            const weight = (0.35 + 0.23*dry) * (1 - 0.76*high);
            cr += (50 + dry*166 + high*48 - cr) * weight;
            cg += (77 + dry*95 + high*32 - cg) * weight;
            cb += (48 + dry*67 + high*37 - cb) * weight;
          }
          const rock = smooth(0.45,1.45,slope)*0.6;
          if (rock > 0) {
            cr += (Math.min(194,110 + h*0.015) - cr)*rock;
            cg += (Math.min(187,107 + h*0.013) - cg)*rock;
            cb += (Math.min(178,101 + h*0.011) - cb)*rock;
          }
          const curv = ((xl+xr-2*h)/rowMpp + (yu+yd-2*h)/latMpp)*0.25;
          const illum = (gx*0.8 + gy*0.6) * (exaggeration + 2.4/(1+38*slope));
          const light = illum / Math.sqrt(1+4.8*illum*illum) - Math.max(-0.08,Math.min(0.12,curv*0.9));
          cr *= 1 + light*1.1;
          cg *= 1 + light;
          cb *= 1 + light*0.76;

          // 坡向影响雪线。冰川末端与陡崖透出岩色，平缓积雪的亮部保留微小起伏。
          let cover;
          if (tp === 4) cover = 1;
          else if (tp === 3) {
            cover = Math.max(smooth(60,68,absLat), smooth(1800,3600,h)) * (1-0.5*smooth(1,2.2,slope));
          } else {
            const aspect = Math.max(-1,Math.min(1,gy*3.2)) * (lat >= 0 ? 1 : -1);
            const snowH = snowline + aspect*420;
            cover = smooth(snowH-180,snowH+720,h) * (1-0.72*smooth(0.95,2.2,slope));
            cover = Math.max(cover,polar*0.88);
          }
          if (cover > 0) {
            const drift = ice ? j.drift(radius*j.columns[2*x], north, radius*j.columns[2*x+1]) : 0;
            const sun = clamp01(0.50 + light*0.92 + drift*0.30);
            const crev = smooth(0.55,1.5,slope);
            const iceBlue = tp === 4 ? 1 : 0;
            cr += (111 + 152*sun - 28*crev - 12*iceBlue - cr)*cover;
            cg += (142 + 119*sun - 19*crev - 5*iceBlue - cg)*cover;
            cb += (184 + 84*sun - 9*crev - cb)*cover;
          }
        }
        d[i] = tone(cr * shade);
        d[i + 1] = tone(cg * shade);
        d[i + 2] = tone(cb * shade);
        d[i + 3] = 255;
      }
      j.row++;
      if (pnow() - t0 >= budgetMs) return false;
    }
    return true;
  }
  return true;
}
