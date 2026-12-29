// 地表高程视图补丁计算核心（纯计算，无 DOM/Canvas 依赖）：
// 主线程分帧回退（stepPatchJob，budgetMs=7）与 Worker 分段计算共用同一份代码，
// 保证两路输出逐像素一致。
import { getLandPolygons, getIcePolygons, getLakePolygons } from '../data/coastlines.js';
import { elevationColorLUT, realElevation, createReliefSampler } from '../core/terrain.js';
import { ELEV_DEG } from '../data/elevation.js';
import { rasterTypes } from './raster.js';
import { DEG, EARTH_RADIUS } from '../data/constants.js';
import { createWaterLight, createShore } from './water.js';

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
  const columns = water && new Float64Array(2*pw);
  if (water) for (let x = 0; x < pw; x++) {
    const a = (lon + (x + 0.5 - pw/2)*w/(pw*s))*DEG;
    columns[2*x] = Math.cos(a);
    columns[2*x+1] = Math.sin(a);
  }
  return {
    lon, lat, zoom, pxPerRad, w, h, q, near, pw, ph, types, hs, relief, shore, light, columns, closeWater,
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
      const exaggeration = 1.45 + 3.25 * Math.min(1, latMpp / 1600);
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
        const xm = x > 0 ? x - 1 : 0, xp = x < pw - 1 ? x + 1 : pw - 1;
        const ym = y > 0 ? y - 1 : 0, yp = y < ph - 1 ? y + 1 : ph - 1;
        const xl = hs[base + xm], xr = hs[base + xp];
        const yu = hs[ym * pw + x], yd = hs[yp * pw + x];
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
        } else if (tp === 3 || tp === 4) {
          const curv = (xl + xr + yu + yd - 4 * h) / (4 * rowMpp);
          const sun = clamp01(0.5 + (gx + gy) * 1.8 + curv * 0.95);
          const sr = 158 + 97 * sun, sg = 180 + 74 * sun, sb = 214 + 38 * sun;
          if (tp === 4) {
            // 浮冰架：偏蓝灰的平坦冰面，陡坎处透出淡蓝冰裂隙
            shade = 1 + Math.max(-0.2, Math.min(0.22, (gx + gy) * 0.34)) + Math.max(-0.08, Math.min(0.07, curv * 0.3));
            shade = Math.max(0.74, Math.min(1.2, shade));
            const crev = smooth(0.25, 1.1, slope) * 0.45;
            cr = 212 + (150 - 212) * crev; cg = 232 + (196 - 232) * crev; cb = 244 + (229 - 244) * crev;
          } else {
            // 冰川/冰盖：按真实高程与坡度决定冰雪覆盖——高纬冰盖与极高海拔为冰雪，
            // 冰川末端、冰缘与陡崖露出裸岩；冰雪面按坡度做强烈明暗（受光暖白、背阴冷蓝）
            const lc = landLut[h <= 0 ? 0 : h >= 6400 ? 6400 : h | 0];
            let lr = (lc >> 16) & 255, lg = (lc >> 8) & 255, lb = lc & 255;
            const rock = smooth(0.58, 1.6, slope) * 0.58;
            if (rock > 0.01) {
              lr += (Math.min(206, 116 + h * 0.016) - lr) * rock;
              lg += (Math.min(196, 108 + h * 0.014) - lg) * rock;
              lb += (Math.min(186, 98 + h * 0.012) - lb) * rock;
            }
            const cover = Math.max(smooth(60, 68, absLat), smooth(1800, 3600, h)) * (1 - 0.5 * smooth(1.0, 2.2, slope));
            const crev = smooth(0.55, 1.5, slope) * 0.35;
            const ir = sr + (150 - sr) * crev, ig = sg + (196 - sg) * crev, ib = sb + (229 - sb) * crev;
            cr = lr + (ir - lr) * cover; cg = lg + (ig - lg) * cover; cb = lb + (ib - lb) * cover;
            shade = 1 + Math.max(-0.34, Math.min(0.36, (gx + gy) * 0.85)) + Math.max(-0.1, Math.min(0.09, curv * 0.6));
            shade = Math.max(0.62, Math.min(1.3, shade));
          }
        } else if (tp === 1) {
          const lc = landLut[h <= 0 ? 0 : h >= 6400 ? 6400 : h | 0];
          cr = (lc >> 16) & 255; cg = (lc >> 8) & 255; cb = lc & 255;
          // 西北向照明 + 沟谷环境遮蔽（凹处压暗、山脊提亮）
          // 图像 y 轴向南。东、南两侧抬高时，受光坡面朝向西北。
          const illum = (gx * 0.8 + gy * 0.6) * exaggeration;
          const curv = (xl + xr + yu + yd - 4 * h) / (4 * rowMpp);
          // 用归一化法向压缩陡坡高光。凹点的平均邻高更大，应压暗。
          shade = 1 + illum / Math.sqrt(1 + 5 * illum * illum)
            - Math.max(-0.09, Math.min(0.13, curv * 0.78));
          // 裸岩：很陡的坡面（约 30° 以上）植被难以附着，向岩灰色轻微过渡
          const rock = smooth(0.58, 1.6, slope) * 0.58;
          if (rock > 0.01) {
            const rr = Math.min(206, 116 + h * 0.016);
            const rg = Math.min(196, 108 + h * 0.014);
            const rb = Math.min(186, 98 + h * 0.012);
            cr += (rr - cr) * rock; cg += (rg - cg) * rock; cb += (rb - cb) * rock;
          }
          // 雪线：只覆盖雪线以上的山脊与平缓面；阴坡（冬半球偏北坡）雪线更低，阳坡更高
          const aspect = Math.max(-1, Math.min(1, -gy * 3.2)) * (lat >= 0 ? -1 : 1);
          const snowH = snowline + aspect * 420;
          if (h > snowH - 180) {
            // 宽过渡带（约 900 m）+ 坡度抑制，避免细部起伏把雪线撕成锯齿状噪点
            const snow = smooth(snowH - 180, snowH + 720, h) * (1 - 0.72 * smooth(0.95, 2.2, slope));
            if (snow > 0.01) {
              // 积雪自身的光照响应：受光暖白、背阴冷蓝（雪面高反照率，明暗对比强于裸地）
              const sun = clamp01(0.5 + (gx + gy) * 1.9 + curv * 0.95);
              const sr = 158 + 97 * sun, sg = 180 + 74 * sun, sb = 214 + 38 * sun;
              const sw = snow * 0.94;
              cr += (sr - cr) * sw; cg += (sg - cg) * sw; cb += (sb - cb) * sw;
            }
          }
          if (polar > 0) {
            const w = polar * 0.88;
            cr += (238 - cr) * w; cg += (243 - cg) * w; cb += (250 - cb) * w;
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
