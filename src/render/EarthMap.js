// 地球近地纹理：按球面窗口合成高程、矢量地物、晨昏线与城市照明。
// 数据：Natural Earth 1:10m 陆地/湖泊/河流/冰川/建成区/公路 + 0.1° 全球高程/水深格网（Mapzen/AWS Terrain Tiles 重采样，真实数据内嵌）
// 等距圆柱投影。高程窗口未到达时用相同数据生成预览，晨昏线按时刻缓存。
import { getLandPolygons, getLakePolygons, getRivers, decodeNightCities, getIcePolygons, getUrbanPolygons, getRoads } from '../data/coastlines.js';

import { createPatchWorker } from '../core/workers.js';
import { elevGrid } from '../core/terrain.js';
import { mulberry32, subsolarPoint } from '../core/astro.js';
import { ephemeris, helioPositionOf } from '../core/ephemeris.js';
import { createPatchJob, stepPatchJob } from './patchCore.js';
import { bboxOf } from '../core/polygon.js';

// 这些画布只用于地表纹理合成。频繁读取位图并叠加密集灯光时优先使用
// CPU 后备存储，避免把数千次 screen 合成与 WebGL 场景挤在同一 GPU 队列上。
const MAP_CONTEXT = { willReadFrequently: true };
const DN_W = 1024, DN_H = 512;          // 晨昏线缓存分辨率（0.35°/px，暮光过渡更平滑）
const COAST_DETAIL_ZOOM = 4.2;          // 近景的海岸线与湖岸线使用更细的描边
const nowMsLocal = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

// 晨昏线只随太阳高度改变颜色。一次计算明暗过渡表，后续每帧按太阳高度查色。
const DN_STEPS = 4096;
function twilightColors() {
  const rgba = new Uint8ClampedArray((DN_STEPS + 1) * 4);
  for (let k = 0; k <= DN_STEPS; k++) {
    const cosZ = 2 * k / DN_STEPS - 1;
    const f = Math.min(1, Math.max(0, (0.14 - cosZ) / 0.35));
    const dusk = (cosZ + 0.028) / 0.065;
    const twilight = (cosZ + 0.12) / 0.082;
    const warm = Math.exp(-dusk * dusk);
    const blue = Math.exp(-twilight * twilight);
    rgba[k*4] = 4 + blue * 12 + warm * 68;
    rgba[k*4+1] = 10 + blue * 21 + warm * 22;
    rgba[k*4+2] = 27 + blue * 39 + warm * 9;
    rgba[k*4+3] = 0.77 * f * f * (3 - 2 * f) * 255;
  }
  return new Uint32Array(rgba.buffer);
}

function patchCanvas(job, previous) {
  const canvas = previous ?? document.createElement('canvas');
  const { pw, ph, img } = job;
  if (canvas.width !== pw) canvas.width = pw;
  if (canvas.height !== ph) canvas.height = ph;
  canvas.getContext('2d', MAP_CONTEXT).putImageData(new ImageData(img.data, pw, ph), 0, 0);
  return canvas;
}

export class EarthMap {
  constructor(canvas, layers) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', MAP_CONTEXT);
    this.layers = layers;
    this.cam = { lon: 105, lat: 30, zoom: 1.5 };
    this.jd = null;              // 当前仿真时刻（App 每帧注入）
    this._dnJd = null;           // 晨昏线缓存对应的时刻
    this.w = 300; this.h = 150;
    this._nc = null;                 // decodeNightCities 缓存（避免每次绘制重复解码）
    this._ssJd = NaN; this._ss = null; // 当前帧太阳下点缓存
    // ---- 当前窗口高程补丁：异步分帧任务（draft 0.35 档 / full 1 档），主线程每帧 ≤ ~7 ms ----
    this.quality = 1;                // 期望档位（EarthDetail 每帧注入：交互 0.35 / 静止 1）
    this._job = null;                // 正在分帧计算的补丁任务
    this._elevPatch = null;          // 当前显示的补丁画布
    this._elevMeta = null;           // 最近一次完成的异步窗口及其精度
    this._patchAlt = null;           // 备用画布（后台绘制，完成后交换）
    this._patchDirty = false;        // 新补丁完成通知（EarthDetail 合成窗口纹理后清除）
    // 补丁 Worker 不可用或失败时回退主线程分帧。
    this._worker = null; this._workerBroken = false;
    this._wjob = null; this._wseq = 0;
  }

  /** 当前时刻太阳下点缓存（同一 jd 多次图层绘制只算一次星历） */
  solarState(jd) {
    if (this._ssJd === jd && this._ssSource === ephemeris.de440) return this._ss;
    this._ssSource = ephemeris.de440;
    const e = helioPositionOf('earth', jd);
    const ss = subsolarPoint({ x: -e.x, y: -e.y, z: -e.z }, jd);
    const latR = ss.lat * Math.PI / 180;
    this._ssJd = jd;
    this._ss = {
      lon: ss.lon, lat: ss.lat,
      lonS: ss.lon * Math.PI / 180, latS: latR,
      sl: Math.sin(latR), cl: Math.cos(latR)
    };
    return this._ss;
  }

  layer(id) { return !this.layers || this.layers.get(id); }

  /**
   * 球面细节窗口：中心经纬度 + 像素尺寸 + 每度像素数（等距圆柱，各向同性）。
   * 注意：离屏画布保持固定 MAX 尺寸，只把窗口绘制在上/左子矩形（tw×th），
   * 避免 Canvas 改尺寸导致 WebGL 纹理不可变存储无法刷新（纹理内容更新失效）。
   */
  setWindow(cLon, cLat, tw, th, pxPerDeg) {
    this.w = tw; this.h = th;
    this.cam.lon = cLon; this.cam.lat = cLat;
    this.cam.zoom = pxPerDeg * 360 / Math.min(tw, th);
    // 移动到另一个窗口时，不让几秒钟的精细绘制挡住新位置的首帧预览。
    const job = this._wjob;
    if (job?.q === 1 && job.baseKey !== this.patchBaseKey()) {
      this._worker.postMessage({ cancel: job.id });
      this._wjob = null;
    }
  }

  /** 每弧度多少屏幕像素 */
  get pxPerRad() { return Math.min(this.w, this.h) / (Math.PI * 2) * this.cam.zoom; }

  /** 纹理中心的东西向像素间距，单位为米。 */
  get metersPerPixel() {
    return 111320 * Math.max(0.02, Math.cos(this.cam.lat * Math.PI / 180)) / (this.pxPerRad * Math.PI / 180);
  }

  /** 经纬度 -> 屏幕像素（经度差按 ±180° 归一，跨日界线窗口内城市/标注/灯光不丢失） */
  project(lon, lat) {
    const s = this.pxPerRad * Math.PI / 180;
    let dLon = lon - this.cam.lon;
    dLon = ((dLon + 540) % 360) - 180;
    return [
      this.w / 2 + dLon * s,
      this.h / 2 - (lat - this.cam.lat) * s
    ];
  }

  get solarSourceChanged() {
    return this.layer('dayNight') && this._dnSource !== ephemeris.de440;
  }

  /**
   * 昼夜晨昏线世界缓存：按太阳下点计算每像素太阳高度角，夜面压暗。
   * 仿真时刻变化超过 ~7 分钟才重算（jd 播放时每帧变化，缓存按需刷新）。
   */
  buildDayNightWorld(jd) {
    if (this._dnWorld && !this.solarSourceChanged && Math.abs(jd - this._dnJd) < 0.005) return this._dnWorld;
    this._dnSource = ephemeris.de440;
    // 时间推演的重绘间隔由 EarthDetail 统一控制，停在最后一帧时不漏更新。
    const w = DN_W, h = DN_H;
    const st = this.solarState(jd);
    const lonS = st.lonS, sl = st.sl, cl = st.cl;

    if (!this._dnWorld) {
      const world = this._dnWorld = document.createElement('canvas');
      world.width = w; world.height = h;
      this._dnColors = twilightColors();
      this._dnCos = new Float64Array(w);
      this._dnImage = world.getContext('2d', MAP_CONTEXT).createImageData(w, h);
    }
    const world = this._dnWorld;
    const c = world.getContext('2d', MAP_CONTEXT);
    const img = this._dnImage;
    const d = new Uint32Array(img.data.buffer);
    // 每列的时角与纬度无关，每行的太阳高度只差一个乘加。
    const hour = this._dnCos;
    for (let x = 0; x < w; x++) {
      hour[x] = cl * Math.cos((x + 0.5) / w * 2 * Math.PI - Math.PI - lonS);
    }
    for (let y = 0; y < h; y++) {
      const lat = (0.5 - (y + 0.5) / h) * Math.PI;
      const base = sl * Math.sin(lat), cosLat = Math.cos(lat);
      for (let x = 0; x < w; x++) {
        const cosZ = base + cosLat * hour[x];
        d[y*w+x] = this._dnColors[Math.round((cosZ + 1) * (DN_STEPS / 2))];
      }
    }
    c.putImageData(img, 0, 0);
    this._dnJd = jd;
    return world;
  }

  lightSprite() {
    if (this._glowSprite) return this._glowSprite;
    const sprite = document.createElement('canvas');
    sprite.width = sprite.height = 64;
    const ctx = sprite.getContext('2d', MAP_CONTEXT);
    const g = ctx.createRadialGradient(32,32,0,32,32,32);
    g.addColorStop(0, 'rgba(255,238,190,1)');
    g.addColorStop(0.14, 'rgba(255,204,129,0.75)');
    g.addColorStop(0.40, 'rgba(255,155,65,0.28)');
    g.addColorStop(1, 'rgba(245,116,30,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0,0,64,64);
    return this._glowSprite = sprite;
  }

  // 远处直接采整球灯光，数千座城市无需在每次缩放时重新混合光斑。
  // 当纹理密度超过全球原图的 4096 / 360 px/度，逐步改用局部绘制。
  get orbitalLights() {
    if (!this.layer('urban') || !this.layer('dayNight')) return 0;
    const t = Math.min(1, Math.max(0, (this.pxPerRad * Math.PI / 180 - 12) / 24));
    return 1 - t*t*(3 - 2*t);
  }

  /** 以 GeoNames 的人口权重绘制聚居点，近景同时保留中心与向外衰减的散射光。 */
  drawNightLights(ctx) {
    const weight = 1 - this.orbitalLights;
    if (!weight) return;
    const { lonS, sl, cl } = this.solarState(this.jd);
    const px = this.pxPerRad * Math.PI / 180;
    const spread = Math.min(115, 5 + px * 0.25);
    const sp = this.lightSprite();
    const nc = this._nc || (this._nc = decodeNightCities());
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    for (let i = 0; i < nc.length; i += 3) {
      const lon = nc[i], lat = nc[i + 1], pw = nc[i + 2];
      const [x, y] = this.project(lon, lat);
      if (x < -spread || x > this.w + spread || y < -spread || y > this.h + spread) continue;
      const night = this.nightAt(lon, lat, lonS, sl, cl);
      if (night <= 0.02) continue;
      const halo = spread * (0.14 + 0.86 * pw * pw);
      const r = (1.5 + 5.2*pw) * Math.min(1, 0.38 + px / 72);
      ctx.globalAlpha = weight * night * (0.07 + 0.23 * pw);
      ctx.drawImage(sp, x-halo, y-halo, 2*halo, 2*halo);
      ctx.globalAlpha = weight * night * (0.22 + 0.51*pw);
      ctx.drawImage(sp, x-r, y-r, 2*r, 2*r);
    }
    ctx.restore();
  }

  // 只在真实建成区轮廓内叠加示意灯光。两级密度交替淡入，与经纬度固定，移动和跨日界线时不漂移。
  urbanLights(ctx, span) {
    if (!this._urbanTile) {
      const tile = document.createElement('canvas');
      tile.width = tile.height = 512;
      const c = tile.getContext('2d', MAP_CONTEXT);
      const rng = mulberry32(1279);
      const sp = this.lightSprite();
      c.globalCompositeOperation = 'lighter';
      // 沿两条局部街区方向布置灯点，保留明暗不同的街巷和少量零散光源。
      // 这里只生成灯光的疏密纹理，实际路网使用独立的公路数据。
      for (let i = 0; i < 490; i++) {
        const x = rng()*512, y = rng()*512;
        const angle = rng() * Math.PI;
        const a = Math.cos(angle), b = Math.sin(angle);
        const count = 5 + rng()*21;
        const gain = 0.25 + rng()*0.7;
        for (let j = 0; j < count; j++) {
          const along = (rng() - 0.5) * 38;
          const across = Math.round((rng() - 0.5) * 3) * 5 + rng() - 0.5;
          const u = (x + along*a - across*b + 512) % 512;
          const v = (y + along*b + across*a + 512) % 512;
          const r = 1.4 + rng()*3.7;
          c.globalAlpha = gain * (0.4 + rng()*0.6);
          c.drawImage(sp, u-r, v-r, r*2, r*2);
        }
      }
      this._urbanTile = tile;
      this._urbanPatterns = new Map();
    }
    if (!this._urbanPatterns.has(span)) this._urbanPatterns.set(span, ctx.createPattern(this._urbanTile,'repeat'));
    const pattern = this._urbanPatterns.get(span);
    const px = this.pxPerRad * Math.PI / 180;
    const size = span*px;
    pattern.setTransform(new DOMMatrix([
      size/512, 0, 0, size/512,
      (this.w/2 - this.cam.lon*px) % size, (this.h/2 + this.cam.lat*px) % size
    ]));
    return pattern;
  }

  // 在小画布上汇集建成区的散射光，放大时自然过渡。保留全分辨率的灯点，
  // 轮廓内的小块街区不会被一起模糊，夜景也不会露出整块矢量填色的硬边。
  urbanGlow(s) {
    const size = Math.max(5, Math.min(28, s * 0.052));
    const c = this._urbanGlow ??= document.createElement('canvas').getContext('2d', MAP_CONTEXT);
    const w = Math.ceil(this.w / size), h = Math.ceil(this.h / size);
    if (c.canvas.width !== w || c.canvas.height !== h) {
      c.canvas.width = w;
      c.canvas.height = h;
    }
    c.setTransform(w / this.w, 0, 0, h / this.h, 0, 0);
    c.clearRect(0, 0, this.w, this.h);
    c.fillStyle = '#ffae55';
    return c;
  }

  drawWorldLayer(ctx, img, alpha) {
    const s = this.pxPerRad * Math.PI / 180;      // px / deg
    const widthPx = 360 * s, heightPx = 180 * s;
    const yTop = this.h / 2 - (90 - this.cam.lat) * s;
    const k0 = Math.floor((this.cam.lon - 180) / 360);
    ctx.globalAlpha = alpha;
    for (let k = k0 - 1; k <= k0 + 2; k++) {
      const xLeft = (this.w / 2 + (-180 + 360 * k - this.cam.lon) * s);
      if (xLeft > this.w || xLeft + widthPx < 0) continue;
      ctx.drawImage(img, xLeft, yTop, widthPx, heightPx);
    }
    ctx.globalAlpha = 1;
  }

  // ---------- 主渲染 ----------

  render() {
    this._patchDirty = false;
    const ctx = this.ctx;
    ctx.resetTransform();
    ctx.clearRect(0, 0, this.w, this.h);
    ctx.globalAlpha = 1;

    // 海洋底色（随纬度略有明暗）
    const bg = ctx.createLinearGradient(0, 0, 0, this.h);
    bg.addColorStop(0, '#08172b');
    bg.addColorStop(0.5, '#0a2138');
    bg.addColorStop(1, '#08172b');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, this.w, this.h);

    const draft = this.patchEnabled && this.drawElevationView(ctx);
    // 首帧预览里已有海陆、水体和冰盖。广域窗口先显示这些轮廓，等同一块的
    // 异步预览就绪再补投影线条，避免滑过大洲时反复描画数十万个顶点。
    const broadDraft = draft && this.cam.zoom < 16;
    if (this.layer('graticule')) this.drawGraticule(ctx);
    if (!broadDraft && this.layer('coast')) this.drawLand(ctx);
    // 河流与冰面绘制在陆地填色之后，否则关闭海拔图层时会被不透明陆地色覆盖
    if (!broadDraft && this.layer('rivers')) this.drawRivers(ctx);
    if (this.layer('ice')) this.drawIce(ctx);
    if (this.layer('dayNight') && this.jd != null) {
      this.drawWorldLayer(ctx, this.buildDayNightWorld(this.jd), 1);
    }
    // 人造地物（路网/建成区）绘制在晨昏线遮罩之后：夜面以自发光色呈现，昼面呈自然色
    if (this.layer('urban')) {
      if (!broadDraft) this.drawUrban(ctx);
      if (this.layer('dayNight') && this.jd != null) this.drawNightLights(ctx);
    }
    if (!broadDraft && this.layer('roads')) this.drawRoads(ctx);

    ctx.globalAlpha = 1;
  }

  // ---------- 视图自适应高程渲染（异步分帧） ----------
  /** 当前补丁对应的相机/窗口键（固定窗口中心，因此平移不会触发重建） */
  patchBaseKey() {
    return `${this.cam.lon.toFixed(5)}|${this.cam.lat.toFixed(5)}|${this.cam.zoom.toFixed(5)}|${this.w}x${this.h}|${+this.layer('ice')}`;
  }

  get patchEnabled() {
    return this.layer('elevation');
  }

  // 一次只计算一个窗口。平移过程中不向 Worker 堆积过期任务；
  // 上一块结束后直接取最新位置，关闭高程后不再申请补丁。
  patchNeedsUpgrade() {
    if (!this.patchEnabled || this._job || this._wjob) return false;
    const meta = this._elevMeta;
    return !meta || meta.baseKey !== this.patchBaseKey() || meta.q < this.quality;
  }

  get patchReady() {
    return this._patchDirty || this.patchNeedsUpgrade();
  }

  get patchBusy() {
    return this.patchEnabled && !!(this._job || this._wjob || this.patchReady);
  }

  patchRequest(baseKey, q) {
    return {
      baseKey, q, lon: this.cam.lon, lat: this.cam.lat, zoom: this.cam.zoom,
      pxPerRad: this.pxPerRad, w: this.w, h: this.h, ice: this.layer('ice')
    };
  }

  startJob() {
    const baseKey = this.patchBaseKey();
    const q = this._elevMeta?.baseKey === baseKey ? this.quality : 0.35;
    const job = this.patchRequest(baseKey, q);
    if (!this._workerBroken && typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined' && typeof ImageBitmap !== 'undefined') {
      try {
        if (!this._worker) {
          const w = this._worker = createPatchWorker();
          w.onerror = w.onmessageerror = () => this.workerFailed();
          w.onmessage = ({ data }) => {
            const current = this._wjob;
            // 任务可能在取消消息到达前刚好完成，旧结果不影响正在工作的线程。
            if (data.id !== current?.id) {
              data.bitmap?.close();
              return;
            }
            if (!data.ok) return this.workerFailed();
            this._wjob = null;
            this.finishPatch(current, data.bitmap, data.ms);
          };
          // 共享已经验证过的同一版格网，离线或网络中断时也无需第二次请求。
          const grid = elevGrid().slice();
          w.postMessage({ grid }, [grid.buffer]);
        }
        this._wjob = { ...job, id: ++this._wseq };
        this._worker.postMessage(this._wjob);
        return;
      } catch { this.workerFailed(); }
    }
    this._job = { ...createPatchJob(job), baseKey, ice: job.ice };
  }

  workerFailed() {
    this._worker?.terminate();
    this._worker = this._wjob = null;
    this._workerBroken = true;
  }

  finishPatch(job, image, ms) {
    if (!this.patchEnabled || this.patchBaseKey() !== job.baseKey) {
      image.close?.();
      return;
    }
    const old = this._elevPatch;
    if (old?.close) old.close();
    else this._patchAlt = old;
    this._elevPatch = image;
    const {baseKey, q, lon, lat, zoom, pxPerRad, w, h, ice} = job;
    this._elevMeta = {baseKey, q, lon, lat, zoom, pxPerRad, w, h, ice, ms};
    this._patchDirty = true;
  }

  /** 返回 true 表示当前画布使用了同步小图，下一次异步合成会补齐细节。 */
  drawElevationView(ctx) {
    if (this.patchNeedsUpgrade()) this.startJob();
    const m = this._elevMeta;
    const key = this.patchBaseKey();
    ctx.imageSmoothingEnabled = true;
    // 预览图只需双线性放大，完整窗口缩小时再用高质量过滤。
    ctx.imageSmoothingQuality = this.quality < 1 ? 'low' : 'high';
    if (m?.baseKey === key) {
      ctx.drawImage(this._elevPatch, 0, 0, this.w, this.h);
      return false;
    }

    // 只复用完整覆盖新视野的旧图。局部叠加在颜色不同的轨道底图上会留下矩形接缝。
    if (m && m.ice === this.layer('ice')) {
      const ratio = this.pxPerRad / m.pxPerRad;
      const s = this.pxPerRad * Math.PI / 180;
      const w = m.w * ratio, h = m.h * ratio;
      const x = ((m.lon - this.cam.lon + 540) % 360 - 180) * s + (this.w - w) / 2;
      const y = (this.cam.lat - m.lat) * s + (this.h - h) / 2;
      if (ratio <= 2.5 && x <= 0 && y <= 0 && x+w >= this.w && y+h >= this.h) {
        ctx.drawImage(this._elevPatch, x, y, w, h);
        return false;
      }
    }
    // 快速拖动或拉远时同步生成一幅低分辨率底图，沿用同一格网、海岸和高程色带。
    if (this._draftKey !== key) {
      const draft = createPatchJob(this.patchRequest(key, 0));
      stepPatchJob(draft, Infinity);
      this._draft = patchCanvas(draft, this._draft);
      this._draftKey = key;
    }
    ctx.drawImage(this._draft, 0, 0, this.w, this.h);
    return true;
  }

  /** 无 Worker 时按帧推进同一套计算，目标已改变则立刻放弃过期行。 */
  stepPatch(budgetMs = 7) {
    const j = this._job;
    if (!j) return;
    if (!this.patchEnabled || this.patchBaseKey() !== j.baseKey) { this._job = null; return; }
    if (!stepPatchJob(j, budgetMs)) return;
    const cv = patchCanvas(j, this._patchAlt);
    this._job = null;
    this.finishPatch(j, cv, nowMsLocal() - j.t0);
  }

  drawRivers(ctx) {
    const z = this.cam.zoom;
    const s = this.pxPerRad * Math.PI / 180;
    const halfLon = (this.w / 2) / s + 1;
    const latTop = this.cam.lat + (this.h / 2) / s + 1;
    const latBot = this.cam.lat - (this.h / 2) / s - 1;
    const a = Math.min(0.60, 0.22 + Math.log10(Math.max(1, z)) * 0.13);
    const baseW = z < 3 ? 0.55 : z < 15 ? 0.8 : z < 120 ? 1.05 : 1.35;
    const minPx = z > 60 ? 0.3 : z > 12 ? 0.6 : 1.0;
    const rivers = getRivers();
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = `rgba(100,166,218,${a})`;
    for (let r = 0; r < rivers.length; r++) {
      const rv = rivers[r];
      if (rv.maxLat < latBot || rv.minLat > latTop) continue;
      const rank = rv.rank;
      ctx.lineWidth = baseW * (rank <= 1 ? 1.35 : rank <= 3 ? 1.0 : rank <= 5 ? 0.85 : rank <= 7 ? 0.70 : 0.58);
      ctx.beginPath();
      let any = false;
      for (let off = -360; off <= 360; off += 360) {
        if (rv.maxLon + off < this.cam.lon - halfLon || rv.minLon + off > this.cam.lon + halfLon) continue;
        any = true;
        const pts = rv.pts, n = pts.length >> 1;
        let lx = 0, ly = 0;
        for (let k = 0; k < n; k++) {
          const x = (pts[k * 2] + off - this.cam.lon) * s + this.w / 2;
          const y = this.h / 2 - (pts[k * 2 + 1] - this.cam.lat) * s;
          if (k === 0) { ctx.moveTo(x, y); lx = x; ly = y; }
          else if (Math.abs(x - lx) + Math.abs(y - ly) >= minPx || k === n - 1) { ctx.lineTo(x, y); lx = x; ly = y; }
        }
      }
      if (any) ctx.stroke();
    }
    ctx.restore();
  }

  /** 冰川 / 冰盖 / 冰架矢量覆盖（关闭海拔图层时使用；开启时由高程补丁按坡度绘制冰面） */
  drawIce(ctx) {
    if (this.layer('elevation')) return;
    const z = this.cam.zoom;
    const s = this.pxPerRad * Math.PI / 180;
    const halfLon = (this.w / 2) / s + 0.5;
    const latTop = this.cam.lat + (this.h / 2) / s + 0.5;
    const latBot = this.cam.lat - (this.h / 2) / s - 0.5;
    const minScr = z < 4 ? 0.6 : 0.25;
    ctx.save();
    ctx.globalAlpha = 1;
    for (const ice of getIcePolygons()) {
      const bb = bboxOf(ice);
      if (bb[3] < latBot || bb[2] > latTop) continue;
      if ((bb[1] - bb[0]) * s < minScr && (bb[3] - bb[2]) * s < minScr) continue;
      for (let off = -360; off <= 360; off += 360) {
        if (bb[1] + off < this.cam.lon - halfLon || bb[0] + off > this.cam.lon + halfLon) continue;
        ctx.beginPath();
        for (const ring of [ice.outer, ...ice.holes]) {
          ring.forEach(([lon, lat], i) => {
            const x = (lon + off - this.cam.lon) * s + this.w / 2;
            const y = this.h / 2 - (lat - this.cam.lat) * s;
            i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
          });
          ctx.closePath();
        }
        ctx.fillStyle = ice.shelf ? 'rgba(198,224,241,0.82)' : 'rgba(230,242,251,0.90)';
        ctx.fill('evenodd');
      }
    }
    ctx.restore();
  }

  /** 太阳高度角余弦 -> 夜面因子（0 昼 / 1 深夜），供人造地物着色 */
  nightAt(lon, lat, lonS, sl, cl) {
    const d2r = Math.PI / 180;
    const cosZ = sl * Math.sin(lat * d2r) + cl * Math.cos(lat * d2r) * Math.cos(lon * d2r - lonS);
    return Math.max(0, Math.min(1, (-cosZ) / 0.12));
  }

  /** 主要公路网（Natural Earth 1:10m）：昼面浅灰黄、夜面暗琥珀色；按缩放自适应线宽 */
  drawRoads(ctx) {
    const z = this.cam.zoom;
    if (z < 10) return;
    const s = this.pxPerRad * Math.PI / 180;
    const halfLon = (this.w / 2) / s + 1;
    const latTop = this.cam.lat + (this.h / 2) / s + 1;
    const latBot = this.cam.lat - (this.h / 2) / s - 1;
    const dnOn = this.layer('dayNight') && this.jd != null;
    let sl = 0, cl = 0, lonS = 0;
    if (dnOn) {
      const st = this.solarState(this.jd);
      lonS = st.lonS; sl = st.sl; cl = st.cl;
    }
    const fade = Math.min(1, (z - 10) / 14);
    const baseW = Math.min(1.62, 0.6 + Math.sqrt(z)*0.061);
    const minPx = z > 80 ? 0.6 : 1.4;
    const roads = getRoads();
    ctx.save();
    ctx.globalAlpha = 1;
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    // 四趟：次级/主干 × 昼/夜（同一路径内样式一致，避免逐线切换样式）
    for (let major = 0; major <= 1; major++) {
      for (let nightPass = 0; nightPass <= 1; nightPass++) {
        if (nightPass && !dnOn) break;
        ctx.strokeStyle = major
          ? (nightPass ? `rgba(255,196,128,${0.31 * fade})` : `rgba(238,226,198,${0.44 * fade})`)
          : (nightPass ? `rgba(255,180,105,${0.18 * fade})` : `rgba(214,206,188,${0.26 * fade})`);
        ctx.lineWidth = baseW * (major ? 1.5 : 0.82) * (nightPass ? 0.7 : 1);
        ctx.beginPath();
        let any = false;
        for (let i = 0; i < roads.length; i++) {
          const rd = roads[i];
          if ((rd.cls === 1) !== (major === 1)) continue;
          if (rd.maxLat < latBot || rd.minLat > latTop) continue;
          const nfac = dnOn ? this.nightAt((rd.minLon + rd.maxLon) / 2, (rd.minLat + rd.maxLat) / 2, lonS, sl, cl) : 0;
          if ((nfac >= 0.5) !== (nightPass === 1)) continue;
          for (let off = -360; off <= 360; off += 360) {
            if (rd.maxLon + off < this.cam.lon - halfLon || rd.minLon + off > this.cam.lon + halfLon) continue;
            any = true;
            const pts = rd.pts, n = pts.length >> 1;
            let lx = 0, ly = 0;
            for (let k = 0; k < n; k++) {
              const x = (pts[k * 2] + off - this.cam.lon) * s + this.w / 2;
              const y = this.h / 2 - (pts[k * 2 + 1] - this.cam.lat) * s;
              if (k === 0) { ctx.moveTo(x, y); lx = x; ly = y; }
              else if (Math.abs(x - lx) + Math.abs(y - ly) >= minPx || k === n - 1) { ctx.lineTo(x, y); lx = x; ly = y; }
            }
          }
        }
        if (any) {
          if (nightPass) {
            ctx.save();
            ctx.lineWidth *= 4;
            ctx.strokeStyle = 'rgba(255,159,65,0.07)';
            ctx.globalAlpha = fade;
            ctx.stroke();
            ctx.restore();
          }
          ctx.stroke();
        }
      }
    }
    ctx.restore();
  }

  /** 城市建成区（Natural Earth 1:10m）：夜面暖色灯光面，昼面浅灰建成区覆盖；随缩放淡入 */
  drawUrban(ctx) {
    const z = this.cam.zoom;
    if (z <= 5) return;
    const s = this.pxPerRad * Math.PI / 180;
    const halfLon = (this.w / 2) / s + 0.5;
    const latTop = this.cam.lat + (this.h / 2) / s + 0.5;
    const latBot = this.cam.lat - (this.h / 2) / s - 0.5;
    const dnOn = this.layer('dayNight') && this.jd != null;
    let sl = 0, cl = 0, lonS = 0;
    if (dnOn) {
      const st = this.solarState(this.jd);
      lonS = st.lonS; sl = st.sl; cl = st.cl;
    }
    const fade = Math.min(1, (z - 5) / 5);
    const minPx = 1.8 / fade;
    const minSeg = z > 60 ? 0.5 : 1.2;
    const grain = Math.min(1, Math.max(0,(s-24)/76), 1200/s);
    const fine = Math.min(1, Math.max(0,(s-165)/285));
    // 白天或视野中没有建成区时，无需生成街灯纹理。
    let glow, lights, blocks;
    ctx.save();
    ctx.globalAlpha = 1;
    for (const poly of getUrbanPolygons()) {
      const bb = bboxOf(poly);
      if (bb[3] < latBot || bb[2] > latTop) continue;
      const wpx = (bb[1] - bb[0]) * s, hpx = (bb[3] - bb[2]) * s;
      if (wpx < minPx && hpx < minPx) continue;
      for (let off = -360; off <= 360; off += 360) {
        if (bb[1] + off < this.cam.lon - halfLon || bb[0] + off > this.cam.lon + halfLon) continue;
        const night = dnOn ? this.nightAt((bb[0] + bb[1]) / 2, (bb[2] + bb[3]) / 2, lonS, sl, cl) : 0;
        const strength = fade * Math.min(1, 0.48 + Math.sqrt(wpx * hpx) / 24);
        const path = new Path2D();
        for (const ring of [poly.outer, ...poly.holes]) {
          let lx = 1e9, ly = 1e9;
          for (let k = 0; k < ring.length; k++) {
            const x = (ring[k][0] + off - this.cam.lon) * s + this.w / 2;
            const y = this.h / 2 - (ring[k][1] - this.cam.lat) * s;
            if (k === 0) { path.moveTo(x, y); lx = x; ly = y; }
            else if (Math.abs(x - lx) + Math.abs(y - ly) >= minSeg || k === ring.length - 1) { path.lineTo(x, y); lx = x; ly = y; }
          }
          path.closePath();
        }
        if (night < 1) {
          ctx.fillStyle = '#c6b8a5';
          ctx.globalAlpha = 0.25 * strength * (1 - night);
          ctx.fill(path, 'evenodd');
        }
        if (night > 0.02) {
          glow ??= this.urbanGlow(s);
          glow.globalAlpha = strength * night;
          glow.fill(path, 'evenodd');
          if (grain > 0.05 && fine < 1) {
            lights ??= this.urbanLights(ctx, 2);
            ctx.fillStyle = lights;
            ctx.globalAlpha = grain * strength * night * (1 - 0.84*fine);
            ctx.fill(path, 'evenodd');
          }
          if (grain > 0.05 && fine > 0) {
            blocks ??= this.urbanLights(ctx, 0.6);
            ctx.fillStyle = blocks;
            ctx.globalAlpha = grain * strength * night * fine;
            ctx.fill(path, 'evenodd');
          }
        }
      }
    }
    if (glow) {
      ctx.globalCompositeOperation = 'screen';
      ctx.globalAlpha = 0.22 - 0.105 * grain;
      ctx.drawImage(glow.canvas, 0, 0, this.w, this.h);
    }
    ctx.restore();
  }

  drawGraticule(ctx) {
    const z = this.cam.zoom;
    const s = this.pxPerRad * Math.PI / 180;
    // 高倍时继续采用 1、2、5 的十进制经纬间隔，避免百米视野只剩单根格线。
    const target = 165/s;
    const unit = 10 ** Math.floor(Math.log10(target));
    const fine = unit * (target/unit < 1.5 ? 1 : target/unit < 3.5 ? 2 : target/unit < 7.5 ? 5 : 10);
    const step = z < 2.5 ? 30 : z < 8 ? 10 : z < 30 ? 5 : z < 120 ? 1 : z < 600 ? 0.25 : Math.min(0.05, fine);
    const lonMin = this.cam.lon - (this.w / 2) / s - step;
    const lonMax = this.cam.lon + (this.w / 2) / s + step;
    const latMin = this.cam.lat - (this.h / 2) / s - step;
    const latMax = this.cam.lat + (this.h / 2) / s + step;

    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(120,170,220,0.12)';
    ctx.beginPath();
    const lonStart = Math.ceil(lonMin / step) * step;
    const lonEnd = lonMax;
    for (let lon = lonStart; lon <= lonEnd; lon += step) {
      const [x] = this.project(lon, 0);
      ctx.moveTo(x, 0); ctx.lineTo(x, this.h);
    }
    const latStart = Math.max(-85, Math.ceil(latMin / step) * step);
    const latEnd = Math.min(85, latMax);
    for (let lat = latStart; lat <= latEnd; lat += step) {
      const [, y] = this.project(0, lat);
      ctx.moveTo(0, y); ctx.lineTo(this.w, y);
    }
    ctx.stroke();

    // 赤道与回归线
    ctx.strokeStyle = 'rgba(255,196,100,0.30)';
    ctx.beginPath();
    const [, eqY] = this.project(0, 0);
    if (eqY > -5 && eqY < this.h + 5) { ctx.moveTo(0, eqY); ctx.lineTo(this.w, eqY); }
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,196,100,0.10)';
    ctx.beginPath();
    for (const lat of [23.44, -23.44, 66.56, -66.56]) {
      const [, y] = this.project(0, lat);
      if (y < -5 || y > this.h + 5) continue;
      ctx.moveTo(0, y); ctx.lineTo(this.w, y);
    }
    ctx.stroke();
  }

  drawLand(ctx) {
    const z = this.cam.zoom;
    const s = this.pxPerRad * Math.PI / 180;
    const halfLon = (this.w / 2) / s + 0.5;
    const latTop = this.cam.lat + (this.h / 2) / s + 0.5;
    const latBot = this.cam.lat - (this.h / 2) / s - 0.5;
    const polys = getLandPolygons();
    for (const land of polys) {
      const bb = bboxOf(land);
      if (bb[3] < latBot || bb[2] > latTop) continue;
      // 小于约 0.45 屏幕像素的微型岛屿在低倍下跳过（高倍时自然显现），节省路径成本
      const wpx = (bb[1] - bb[0]) * s, hpx = (bb[3] - bb[2]) * s;
      if (wpx < 0.45 && hpx < 0.45) continue;
      for (let off = -360; off <= 360; off += 360) {
        // 多边形按 ±360° 环形副本判断与可视经度带是否相交
        if (bb[1] + off < this.cam.lon - halfLon || bb[0] + off > this.cam.lon + halfLon) continue;
        this.drawLandmass(ctx, land, off, z);
      }
    }
    // 地形补丁已经绘制水面。纯矢量模式才需要在陆地填色上补画湖面。
    const elevOn = this.layer('elevation');
    const hiDetail = elevOn && z >= COAST_DETAIL_ZOOM;
    for (const lake of getLakePolygons()) {
      const lbb = bboxOf(lake);
      if (lbb[3] < latBot || lbb[2] > latTop) continue;
      if ((lbb[1] - lbb[0]) * s < 0.35 && (lbb[3] - lbb[2]) * s < 0.35) continue;
      for (let off = -360; off <= 360; off += 360) {
        if (lbb[1] + off < this.cam.lon - halfLon || lbb[0] + off > this.cam.lon + halfLon) continue;
        ctx.beginPath();
        for (const ring of [lake.outer, ...lake.holes]) {
          let lx = 1e9, ly = 1e9;
          let pen = false;
          for (let k = 0; k < ring.length; k++) {
            const x = (ring[k][0] + off - this.cam.lon) * s + this.w / 2;
            const y = this.h / 2 - (ring[k][1] - this.cam.lat) * s;
            if (!pen) { ctx.moveTo(x, y); lx = x; ly = y; pen = true; }
            else if (Math.abs(x - lx) + Math.abs(y - ly) >= 0.6 || k === ring.length - 1) {
              ctx.lineTo(x, y); lx = x; ly = y;
            }
          }
          ctx.closePath();
        }
        if (!elevOn) {
          ctx.fillStyle = 'rgba(22,66,96,0.92)';
          ctx.fill('evenodd');
        }
        ctx.lineWidth = hiDetail ? 0.8 : (z < 10 ? 0.9 : 1.3);
        ctx.strokeStyle = hiDetail ? 'rgba(130,186,222,0.42)' : 'rgba(120,190,230,0.72)';
        ctx.stroke();
      }
    }
  }

  drawLandmass(ctx, land, off, z) {
    // 按屏幕像素抽稀：视场远时跳过投影距离 < 0.9px 的点（直接写入路径，避免逐环分配数组）
    const s = this.pxPerRad * Math.PI / 180;
    const minPx = z > 60 ? 0.25 : z > 12 ? 0.5 : 0.9;
    ctx.beginPath();
    for (const ring of [land.outer, ...land.holes]) {
      let lx = 1e9, ly = 1e9, pen = false;
      for (let i = 0; i < ring.length; i++) {
        const lon = ring[i][0], lat = ring[i][1];
        const x = (lon + off - this.cam.lon) * s + this.w / 2;
        const y = this.h / 2 - (lat - this.cam.lat) * s;
        if (!pen) { ctx.moveTo(x, y); lx = x; ly = y; pen = true; }
        else if (Math.abs(x - lx) + Math.abs(y - ly) >= minPx || i === ring.length - 1) {
          ctx.lineTo(x, y); lx = x; ly = y;
        }
      }
      ctx.closePath();
    }
    const elevOn = this.layer('elevation');
    const hiDetail = elevOn && z >= COAST_DETAIL_ZOOM;
    if (!hiDetail) {
      ctx.fillStyle = elevOn ? 'rgba(40,78,62,0.10)' : (z < 3 ? 'rgba(38,74,62,0.88)' : 'rgba(32,64,54,0.92)');
      ctx.fill('evenodd');
    }
    ctx.lineJoin = 'round';
    ctx.lineWidth = hiDetail ? 1.0 : (z < 10 ? 1.1 : 1.4);
    ctx.strokeStyle = hiDetail ? 'rgba(150,214,192,0.50)' : 'rgba(126,210,174,0.86)';
    ctx.stroke();
  }
}
