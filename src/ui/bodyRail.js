import { PLANETS, SUN, BODY_BY_ID } from '../data/bodies.js';
import { helioPositionOf, lunarPhase, moonGeocentric } from '../core/ephemeris.js';
import { readTime } from '../core/viewState.js';
import { paintPortrait } from './portraits.js';
import { ICONS, phasePath } from './icons.js';

const ORDER = [SUN, ...PLANETS.slice(0,3), BODY_BY_ID.moon, ...PLANETS.slice(3)];
// 导航的选中圈按含环外径留白，资料页和目录保留原图比例。
const DIAMETERS = [30, 16, 23, 25, 16, 20, 34, 18, 20, 23];

export function bodyRail() {
  const items = ORDER.map((b,i) => `
    <button type="button" class="body-choice" data-body="${b.id}" aria-pressed="false" title="聚焦${b.name}">
      <span class="portrait"><canvas width="128" height="96" data-portrait="${b.id}" data-size="${DIAMETERS[i]}" aria-hidden="true"></canvas></span>
      <span>${b.name}</span>
    </button>`).join('');
  return `<nav id="body-rail" aria-label="快速选择天体">
    <button type="button" id="overview" class="body-choice" data-level="solar" title="太阳系全景 (R)">
      <span class="portrait">${ICONS.orbit}</span><span>全景</span>
    </button>
    <div id="rail-scroll">${items}</div>
    <div id="map-controls" role="group" aria-label="地表图层">
      <button type="button" id="north-up" title="正北俯视 (F)" aria-label="正北俯视">
        <svg viewBox="0 0 28 28" aria-hidden="true" fill="none" stroke="currentColor">
          <circle cx="14" cy="14" r="12.5" opacity=".56"/>
          <path d="M14 4 10 16 14 14 18 16Z" fill="currentColor"/><path d="M14 24 10 16 14 14 18 16Z"/>
        </svg>北
      </button>
      <div id="map-scale" title="画面中心的水平距离"></div>
      ${[['elevation','地形'],['cities','城市'],['places','地名'],['roads','公路'],['dayNight','昼夜']].map(([id,name]) =>
        `<button type="button" class="map-toggle" data-map="${id}"><span class="map-check">${ICONS.check}</span>${name}</button>`).join('')}
    </div>
    <button type="button" id="all-bodies" class="body-choice" aria-controls="explore-panel" title="浏览全部天体">
      <span class="portrait">${ICONS.menu}</span><span>目录</span>
    </button>
  </nav>`;
}

// 缩略图仅用于辨认天体或地理位置，不保存用户画面。
export function bodyThumbnail(id, date = null) {
  if (!Object.hasOwn(BODY_BY_ID, id)) return ICONS.orbit;
  const phase = id === 'moon' && Number.isFinite(date) ? ` data-phase="${date}"` : '';
  return `<canvas width="96" height="72" data-portrait="${id}"${phase} aria-hidden="true"></canvas>`;
}

export function regionThumbnail({lon, lat}) {
  if (!Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lon) > 180 || Math.abs(lat) > 90) return ICONS.terrain;
  return `<canvas width="144" height="96" data-lon="${lon}" data-lat="${lat}" aria-hidden="true"></canvas>`;
}

export function viewThumbnail(params) {
  if (params.get('view') === 'surface') {
    if (!params.has('lon') || !params.has('lat')) return ICONS.terrain;
    return regionThumbnail({lon: +params.get('lon'), lat: +params.get('lat')});
  }
  if (['earth','sun'].includes(params.get('focus')) && ['inner','outer','solar'].includes(params.get('view'))) return ICONS.orbit;
  const moonDate = params.get('from') === 'earth' ? readTime(params, null) : null;
  return bodyThumbnail(params.get('focus'), moonDate);
}

// 复用已绘制的等距圆柱投影底图。按纬度校正东西跨度，日期变更线两侧接续取样。
let atlas;
function drawRegion(canvas) {
  const { width: w, height: h } = canvas;
  const lon = +canvas.dataset.lon, lat = +canvas.dataset.lat;
  const x = atlas.width * (lon + 180) / 360;
  const y = atlas.height * (90 - lat) / 180;
  const height = atlas.height * 9 / 180;
  const width = height * w / h / Math.max(.28, Math.cos(lat * Math.PI / 180));
  const top = Math.max(0, Math.min(atlas.height - height, y - height / 2));
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  const left = x - width / 2;
  ctx.drawImage(atlas, left, top, width, height, 0, 0, w, h);
  if (left < 0 || left + width > atlas.width) {
    const offset = left < 0 ? atlas.width : -atlas.width;
    ctx.drawImage(atlas, left + offset, top, width, height, 0, 0, w, h);
  }
  ctx.beginPath();
  ctx.arc(w / 2, (y - top) * h / height, 5.4, 0, 2*Math.PI);
  ctx.strokeStyle = '#09111db3';
  ctx.lineWidth = 5;
  ctx.stroke();
  ctx.fillStyle = '#fbfbf4';
  ctx.fill();
}

// 同一天体的目录、资料与导航复用一张小图；不额外创建 WebGL 上下文。
const portraits = new Map();
export function drawPortraits(root) {
  if (atlas) for (const canvas of root.querySelectorAll('canvas[data-lon]')) drawRegion(canvas);
  for (const canvas of root.querySelectorAll('[data-portrait]')) {
    const source = portraits.get(canvas.dataset.portrait);
    if (!source) continue;
    const scale = canvas.dataset.size ? +canvas.dataset.size / source.radius : 0.75;
    const w = source.canvas.width * scale, h = source.canvas.height * scale;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(source.canvas, (canvas.width-w)/2, (canvas.height-h)/2, w, h);
    if (canvas.dataset.phase) {
      const jd = +canvas.dataset.phase;
      const phase = lunarPhase(moonGeocentric(jd), helioPositionOf('earth', jd));
      const shadow = new Path2D(phasePath(phase));
      shadow.moveTo(38,20);
      shadow.arc(20,20,18,0,2*Math.PI);
      ctx.save();
      ctx.translate(canvas.width/2, canvas.height/2);
      ctx.scale(source.radius*scale/18, source.radius*scale/18);
      ctx.translate(-20,-20);
      ctx.fillStyle = '#101926d9';
      ctx.fill(shadow,'evenodd');
      ctx.restore();
    }
  }
}

export function paintPortraits(earthMap, weather) {
  atlas = earthMap;
  const preview = document.createElement('canvas');
  preview.width = 256;
  preview.height = 128;
  const p = preview.getContext('2d', { willReadFrequently: true });
  p.drawImage(earthMap, 0, 0, 256, 128);
  const pixels = p.getImageData(0, 0, 256, 128).data;
  for (const body of Object.values(BODY_BY_ID)) {
    portraits.set(body.id, paintPortrait(body,pixels,weather));
  }
  drawPortraits(document);
}
