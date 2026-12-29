// 代码生成地球 3D 纹理（等距圆柱投影）：
//   地表：真实海岸线（NE 10m）+ NE 湖泊 + 冰川/冰架 + 0.1° 高程与近似气候设色 + 山体阴影（4096×2048 逐像素采样）
//   夜灯：GeoNames 12000 城真实人口权重 + NE 建成区轮廓 + 程序化聚落分布（供夜面城市灯光着色）
// 运行期用 Canvas 绘制并上传为 WebGL 纹理 —— 无任何外部图片素材。
//
// 性能要点：4096×2048 = 8.4M 像素，因此
//   1) 多边形掩膜改用扫描线光栅化（raster.js），避免 Canvas2D evenodd 大面积路径填充的秒级耗时；
//   2) 双三次插值拆成「经向预重采样 + 纬向 4 抽头」两次可分离计算，逐像素不再做边界判断与 16 抽头插值；
//   3) 海洋不叠细节噪声（海面设色只用真实水深），陆地细节噪声截断到 2 个倍频程（更高倍频程在 0.088°/px 下已欠采样）；
//   4) RG8 纹理在一趟采样里同时提供夜灯和水面覆盖率。
import * as THREE from 'three';
import { getLandPolygons, getLakePolygons, getRivers, decodeNightCities, getIcePolygons, getUrbanPolygons } from '../data/coastlines.js';
import { elevationDetail, elevGrid } from '../core/terrain.js';
import { ELEV_W, ELEV_H, ELEV_LAT0, ELEV_LON0, ELEV_DEG } from '../data/elevation.js';
import { mulberry32 } from '../core/astro.js';
import { rasterTypes } from './raster.js';
import { noiseField } from './weather.js';

const TEX_W = 4096, TEX_H = 2048;

/** 类型图：0 海洋 / 1 陆地 / 2 内陆湖泊 / 3 冰川冰盖 / 4 浮冰架（扫描线 evenodd，含湖泊洞与经度环绕） */
function buildMaskTypes(w, h) {
  const types = new Uint8Array(w * h);
  const ax = w / 360, bx = w / 2, ay = -h / 180, by = h / 2;
  rasterTypes(types, w, h, getLandPolygons(), ax, bx, ay, by, 1, w);
  rasterTypes(types, w, h, getLakePolygons(), ax, bx, ay, by, 2, w);
  rasterTypes(types, w, h, getIcePolygons(), ax, bx, ay, by, (p) => (p.shelf ? 4 : 3), w);
  return types;
}

/** 城市灯光使用真实位置与建成区；小光斑沿城市分布，避免连续照亮整片陆地。 */
function buildLightsTexture(types) {
  const c = document.createElement('canvas');
  c.width = TEX_W; c.height = TEX_H;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, TEX_W, TEX_H);
  const rnd = mulberry32(2033511);

  // 两档强度的光斑在同一灰度通道叠加，暖色在着色器中按亮度生成。
  const mkSprite = (stops) => {
    const sp = document.createElement('canvas');
    sp.width = sp.height = 64;
    const sc = sp.getContext('2d', { willReadFrequently: true });
    const g = sc.createRadialGradient(32, 32, 0, 32, 32, 32);
    for (const [t, c] of stops) g.addColorStop(t, c);
    sc.fillStyle = g;
    sc.fillRect(0, 0, 64, 64);
    return sp;
  };
  const bright = mkSprite([[0,'#fff'],[0.2,'#ffffff9c'],[0.48,'#ffffff25'],[1,'#ffffff00']]);
  const dim = mkSprite([[0,'#ffffff96'],[0.32,'#ffffff45'],[1,'#ffffff00']]);
  const dot = (x, y, r, intense) => {
    ctx.drawImage(intense ? bright : dim, x - r, y - r, r * 2, r * 2);
  };

  // 真实城市锚点（GeoNames top 12000，按人口对数权重缩放光斑与亮度）
  const nc = decodeNightCities();
  for (let i = 0; i < nc.length; i += 3) {
    const lon = nc[i], lat = nc[i + 1], pw = nc[i + 2];
    const x = (lon + 180) / 360 * TEX_W;
    const y = (90 - lat) / 180 * TEX_H;
    dot(x, y, 1.1 + pw * 2.95, pw > 0.70);
    const n = Math.floor(pw * 10);
    for (let j = 0; j < n; j++) {
      const a = rnd() * Math.PI * 2, d = rnd() * (2.5 + pw * 3);
      dot(x + Math.cos(a) * d, y + Math.sin(a) * d, 0.60 + rnd(), false);
    }
  }

  // 真实建成区轮廓（NE 10m urban_areas）叠加到灰度灯光图。
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = 'rgba(255,255,255,0.26)';
  for (const poly of getUrbanPolygons()) {
    ctx.beginPath();
    for (const ring of [poly.outer, ...poly.holes]) {
      ring.forEach(([lon, lat], i) => {
        const x = (lon + 180) / 360 * TEX_W, y = (90 - lat) / 180 * TEX_H;
        i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      });
      ctx.closePath();
    }
    ctx.fill('evenodd');
  }
  // 复用扫描线分类。R 是陆上灯光，G 是海洋/湖面。分带读取以免同时持有
  // 第二份全尺寸 RGBA。DataTexture 的第 0 行对应南极，与球体 UV 保持一致。
  const data = new Uint8Array(TEX_W * TEX_H * 2);
  const band = 64;
  for (let y = 0; y < TEX_H; y += band) {
    const rows = Math.min(band, TEX_H - y);
    const pixels = ctx.getImageData(0, y, TEX_W, rows).data;
    for (let j = 0; j < rows; j++) {
      const row = (y+j)*TEX_W;
      let i = ((TEX_H-1)*TEX_W - row)*2;
      for (let x = 0; x < TEX_W; x++) {
        const type = types[row+x];
        data[i++] = type === 1 ? pixels[(j*TEX_W+x)*4] : 0;
        data[i++] = type === 0 || type === 2 ? 255 : 0;
      }
    }
  }
  const lights = new THREE.DataTexture(data, TEX_W, TEX_H, THREE.RGFormat);
  lights.wrapS = THREE.RepeatWrapping;
  lights.generateMipmaps = true;
  lights.minFilter = THREE.LinearMipmapLinearFilter;
  lights.magFilter = THREE.LinearFilter;
  lights.needsUpdate = true;
  return lights;
}

// ---------- 可分离双三次重采样 ----------
const CR = (p0, p1, p2, p3, t) =>
  p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)));

/** 生成一条轴上的 Catmull-Rom 索引与权重表（同 realElevation，经度环绕、纬度夹紧） */
function axisTable(count, toFrac, n, wrap = false) {
  const i0 = new Int32Array(count), im = new Int32Array(count);
  const i1 = new Int32Array(count), ip = new Int32Array(count);
  const t = new Float32Array(count);
  for (let k = 0; k < count; k++) {
    const raw = toFrac(k);
    const f = wrap ? (raw % n + n) % n : Math.min(n-1, Math.max(0, raw));
    const a = Math.floor(f);
    i0[k] = a; t[k] = f - a;
    im[k] = wrap ? (a+n-1)%n : Math.max(0, a-1);
    i1[k] = wrap ? (a+1)%n : Math.min(n-1, a+1);
    ip[k] = wrap ? (a+2)%n : Math.min(n-1, a+2);
  }
  return { i0, im, i1, ip, t };
}

// 合成气候带，仅作为颜色近似，不参与陆海、海拔或地名的计算。
const climate = noiseField(1502);
function dryRegions(lon, lat, belt) {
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

export async function buildEarthTextures(maxAnisotropy, progress) {
  // 1) 4096×2048 地表类型图：扫描线直接由 10m 多边形光栅化，海岸线达像素级；湖泊 = 2
  await progress('正在绘制海岸线', 0.36);
  const landMap = buildMaskTypes(TEX_W, TEX_H);

  // 2) 高程场：经向把高程格点行重采样到 4096 列，纬向再对每行做 4 抽头插值
  await progress('正在处理高程', 0.43);
  const g = elevGrid();
  const xT = axisTable(TEX_W, (x) => (((x + 0.5) / TEX_W * 360 - 180) - ELEV_LON0) / ELEV_DEG, ELEV_W, true);
  const hr = new Float32Array(ELEV_H * TEX_W);
  for (let j = 0; j < ELEV_H; j++) {
    const grow = j * ELEV_W, out = j * TEX_W;
    for (let x = 0; x < TEX_W; x++) {
      hr[out + x] = CR(
        g[grow + xT.im[x]], g[grow + xT.i0[x]], g[grow + xT.i1[x]], g[grow + xT.ip[x]], xT.t[x]
      );
    }
  }
  const yT = axisTable(TEX_H, (y) => (((90 - (y + 0.5) / TEX_H * 180) - ELEV_LAT0) / ELEV_DEG), ELEV_H);
  const lonRow = new Float32Array(TEX_W);
  for (let x = 0; x < TEX_W; x++) lonRow[x] = (x + 0.5) / TEX_W * 360 - 180;
  const random = mulberry32(31209);

  // 某一行像素的最终高程（真实基础高程 + 细节噪声，按陆海夹紧）
  const evalRow = (y) => {
    const lat = 90 - (y + 0.5) / TEX_H * 180;
    const rym = yT.im[y] * TEX_W, ry0 = yT.i0[y] * TEX_W, ry1 = yT.i1[y] * TEX_W, ryp = yT.ip[y] * TEX_W;
    const ty = yT.t[y];
    const base = new Float32Array(TEX_W);
    for (let x = 0; x < TEX_W; x++) {
      base[x] = CR(hr[rym + x], hr[ry0 + x], hr[ry1 + x], hr[ryp + x], ty);
    }
    const rowOff = y * TEX_W;
    const out = new Float32Array(TEX_W);
    for (let x = 0; x < TEX_W; x++) {
      const b = base[x];
      const t = landMap[rowOff + x];
      if (t === 2 || t === 4) { out[x] = 0; continue; }  // 湖面 / 浮冰架：海平面平坦面
      if (t === 0) { out[x] = b < 0 ? b : 0; continue; }  // 海洋：不叠细节噪声（海面设色只用真实水深）
      const ice = t === 3;
      const h = b + elevationDetail(lonRow[x], lat, true, b, 2) * (ice ? 0.3 : 1);
      out[x] = h > 0 ? h : 0;
    }
    return out;
  };

  const tex = document.createElement('canvas');
  tex.width = TEX_W; tex.height = TEX_H;
  const tctx = tex.getContext('2d', { willReadFrequently: true });
  const img = tctx.createImageData(TEX_W, TEX_H);
  const d = img.data;
  let rCur = evalRow(0);
  let rPrev = rCur;
  let rNext = evalRow(1);
  for (let y = 0; y < TEX_H; y++) {
    const lat = 90 - (y + 0.5) / TEX_H * 180;
    if (y % 128 === 0) await progress('正在绘制地表', 0.49 + 0.32*y/TEX_H);
    const absLat = Math.abs(lat);
    const polar = Math.max(0, Math.min(1, (absLat - 70) / 13));
    const aridBelt = Math.exp(-(((absLat - 25) / 12) ** 2));
    const rowOff = y * TEX_W;
    const upOff = (y > 0 ? y - 1 : 0) * TEX_W;
    const dnOff = (y < TEX_H - 1 ? y + 1 : TEX_H - 1) * TEX_W;
    for (let x = 0; x < TEX_W; x++) {
      const i = (rowOff + x) * 4;
      const h = rCur[x];
      const type = landMap[rowOff + x];
      const land = type === 1;
      const xm = x > 0 ? x - 1 : TEX_W - 1;
      const xp = x < TEX_W - 1 ? x + 1 : 0;
      let r, gr, b, shade = 1;
      if (type === 2) {
        r = 20; gr = 71; b = 101;
      } else if (type === 3 || type === 4) {
        // 冰面：冰川/冰盖亮白微蓝，浮冰架偏蓝灰；用相邻高程差做弱阴影
        const b0 = type === 4 ? [212, 232, 244] : [230, 242, 251];
        const ddy = (rPrev[x] - rNext[x]);
        shade = 1 + ((rCur[xm] - rCur[xp]) + ddy) * 0.0009;
        if (shade < 0.74) shade = 0.74; else if (shade > 1.2) shade = 1.2;
        r = b0[0]; gr = b0[1]; b = b0[2];
        // 1px 冰缘描边：与陆地/海洋交界处轻微压暗
        if (landMap[rowOff + xm] !== type || landMap[rowOff + xp] !== type ||
            landMap[upOff + x] !== type || landMap[dnOff + x] !== type) {
          r = r * 0.82 + 180 * 0.18; gr = gr * 0.82 + 204 * 0.18; b = b * 0.82 + 226 * 0.18;
        }
      } else if (land) {
        // 轨道视角按纬度、海拔与干旱带近似自然色。地表量测保留原始高程和分层设色。
        const lon = lonRow[x];
        const dryness = dryRegions(lon, lat, aridBelt);
        const high = Math.min(1, Math.max(0, (h - 650) / 3300));
        const snow = Math.max(polar, Math.min(1, Math.max(0, (h + absLat * 45 - 5160) / 1150)));
        const grain = (random() - 0.5) * 15;
        r = 50 + dryness * 166 + high * 48 + grain;
        gr = 77 + dryness * 95 + high * 32 + grain;
        b = 48 + dryness * 67 + high * 37 + grain;
        r += (232 - r) * snow; gr += (241 - gr) * snow; b += (249 - b) * snow;
        const slope = rCur[xm] - rCur[xp] + rPrev[x] - rNext[x];
        shade = Math.min(1.34, Math.max(0.58, 1 + slope * 0.00063));
      } else {
        const depth = Math.min(1, Math.max(0, -h / 5500));
        const reef = Math.max(0, 1 + h / 240);
        r = 13 - 5 * depth + reef * 6;
        gr = 65 - 36 * depth + reef * 46;
        b = 106 - 44 * depth + reef * 18;
      }
      d[i] = r * shade > 255 ? 255 : r * shade;
      d[i + 1] = gr * shade > 255 ? 255 : gr * shade;
      d[i + 2] = b * shade > 255 ? 255 : b * shade;
      d[i + 3] = 255;
    }
    if (y + 1 < TEX_H) {
      rPrev = rCur;
      rCur = rNext;
      rNext = y + 2 < TEX_H ? evalRow(y + 2) : rNext;
    }
  }
  tctx.putImageData(img, 0, 0);

  // 河流只保留干流的细微色差，近地矢量层提供完整线网。
  // 3b) 真实河流（NE 1:10m 中心线）绘入 3D 贴图：大江大河在近地视角可见
  tctx.save();
  tctx.lineJoin = 'round';
  tctx.lineCap = 'round';
  tctx.strokeStyle = 'rgba(42,76,82,0.30)';
  for (const rv of getRivers()) {
    if (rv.rank > 4) continue;
    tctx.lineWidth = rv.rank <= 1 ? 1.45 : 0.85;
    for (const off of [-TEX_W, 0, TEX_W]) {
      if (rv.maxLon + 360 * (off / TEX_W) < -180 || rv.minLon + 360 * (off / TEX_W) > 180) continue;
      tctx.beginPath();
      const pts = rv.pts, n = pts.length >> 1;
      for (let k = 0; k < n; k++) {
        const x = (pts[k * 2] + 180) / 360 * TEX_W + off;
        const y = (90 - pts[k * 2 + 1]) / 180 * TEX_H;
        k ? tctx.lineTo(x, y) : tctx.moveTo(x, y);
      }
      tctx.stroke();
    }
  }
  tctx.restore();

  const map = new THREE.CanvasTexture(tex);
  // 自定义着色器直接按显示色调色，纹理以原始通道值采样。
  map.colorSpace = THREE.NoColorSpace;
  map.anisotropy = maxAnisotropy;
  map.wrapS = THREE.RepeatWrapping;
  map.needsUpdate = true;

  await progress('正在绘制城市灯光', 0.83);
  const lights = buildLightsTexture(landMap);
  lights.anisotropy = Math.min(maxAnisotropy, 4);
  return { map, lights };
}
