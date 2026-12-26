// 相机取景、时间范围与分享参数。书签和深链复用同一份场景描述。
import { DEG, J2000 } from '../data/constants.js';
import { dateFromJD, julianDate, subsolarPoint, rotationAngle } from './astro.js';
import { hasElevGrid, realElevation } from './terrain.js';
import { LAYERS } from '../data/layers.js';
import { BODY_BY_ID } from '../data/bodies.js';
import { figureExtent } from '../data/figures.js';

export const MIN_JD = J2000 - 0.5; // UTC 2000-01-01 00:00
export const MAX_JD = MIN_JD + 36525;
export const clampTime = jd => Math.min(MAX_JD, Math.max(MIN_JD, jd));
export const wrapLongitude = lon => ((lon % 360 + 540) % 360) - 180;
export const wrapAngle = rad => Math.abs(rad) <= Math.PI ? rad : Math.atan2(Math.sin(rad), Math.cos(rad));

export function readTime(params, fallback) {
  const iso = params.get('t');
  if (iso) {
    const date = new Date(iso);
    if (Number.isFinite(date.valueOf())) return clampTime(julianDate(date));
  }
  const raw = params.get('jd');
  return raw?.trim() && Number.isFinite(+raw) ? clampTime(+raw) : fallback;
}

// 与界面的断点共用一套留白。竖屏给工具和时间轴留空间，矮横屏把工具摆在天体两侧。
export function portraitLayout(w, h) {
  const landscape = h <= 540 && w > h;
  const side = w > 960 && h > 540;
  const phone = w <= 720;
  const top = landscape ? 51 : phone ? 106 : h <= 740 ? 67 : 80;
  const bottom = landscape ? 118 : phone ? (h <= 660 ? 178 : 230) : side ? (h <= 740 ? 151 : 176) : 197;
  return {
    // 竖屏下按较短的水平视场容纳主要轨道。
    overviewScale: Math.max(1, 0.9 * h / w),
    dx: side ? Math.min(156, w * 0.077) : 0,
    dy: (top - bottom) / 2,
    width: w * (side ? 0.556 : landscape ? 0.51 : phone ? 0.87 : 0.78),
    height: Math.max(h * 0.36, Math.min(h * 0.72, h - top - bottom))
  };
}

export function overviewLevel(distance, scale = 1) {
  const d = Math.log10(distance / scale);
  return d >= 13.2 ? 'solar' : d >= 12 ? 'outer' : d >= 10.5 ? 'inner' : null;
}

// 只在初次取景或主动归位时比较晨昏两侧。以高程格网粗估向阳面陆地比例，
// 给画面中央较大的权重；转动时间轴时相机保持原方向，避免突然跳到另一侧。
function earthOffset({ x, y, z }, jd, pitch) {
  const sun = subsolarPoint({ x: -x, y: -y, z: -z }, jd);
  const noon = sun.lat * DEG;
  let best = -Infinity, offset = 48;
  for (const angle of [48, -48, 40, -40, 57, -57]) {
    let total = 0, land = 0;
    for (let lat = -60; lat <= 78; lat += 6) {
      const s = Math.sin(lat * DEG), c = Math.cos(lat * DEG);
      for (let dl = -72; dl <= 72; dl += 6) {
        const mu = s * Math.sin(pitch) + c * Math.cos(pitch) * Math.cos(dl * DEG);
        const light = s * Math.sin(noon) + c * Math.cos(noon) * Math.cos((angle + dl) * DEG);
        if (mu < 0.3 || light <= 0) continue;
        const weight = c * (mu - 0.3) ** 2 * Math.sqrt(light);
        total += weight;
        if (realElevation(wrapLongitude(sun.lon + angle + dl), lat) > 0) land += weight;
      }
    }
    const score = -Math.abs(land / total - 0.42) - Math.abs(Math.abs(angle) - 48) * 0.003;
    if (score > best) { best = score; offset = angle; }
  }
  return offset * DEG;
}

// 目标由真实星历决定。改变拍摄角度使日夜交界和行星环可见，不旋转光源。
// 球的投影半径为 R / sqrt(d² - R²)，竖屏另按环外径和屏宽约束取景。
export function portraitPose(body, position, width, height, jd) {
  const { x, y, z } = position;
  const sunYaw = Math.atan2(-x, -z);
  const sunPitch = Math.atan2(-y, Math.hypot(x, z));
  let yaw = sunYaw + 48 * DEG;
  let pitch = 0.18 + sunPitch * 0.3;
  const frame = portraitLayout(width, height);
  if (body.id === 'earth' && Number.isFinite(jd) && hasElevGrid()) {
    pitch = 0.268 + sunPitch * 0.38;
    yaw = sunYaw + earthOffset(position, jd, pitch);
  }
  if (body.id === 'sun') { yaw = 0.55; pitch = 0.19; }
  if (body.id === 'saturn') pitch = sunPitch < -0.15 ? -0.44 : 0.46;
  if (body.id === 'uranus') pitch = 0.36;
  const extent = body.ring ? 2.43 : figureExtent(body);
  if (extent > 1 && !body.ring && Number.isFinite(jd) && body.rotation) {
    // 细长彗核从侧面更容易辨认。不修改天体的实际自转角。
    const spin = rotationAngle(body, jd);
    const other = sunYaw - 48 * DEG;
    if (Math.abs(Math.sin(other-spin)) < Math.abs(Math.sin(yaw-spin))) yaw = other;
  }
  const vertical = body.ring ? 0.65 : 1 / Math.max(1, 0.73 * extent);
  const fill = Math.min(frame.width / extent, frame.height * vertical) / height;
  const distance = body.radius * Math.hypot(1, 1 / (fill * Math.tan(24 * DEG)));
  return { yaw: wrapAngle(yaw), pitch, distance };
}

export function encodeView({ jd, layers, earthBlend, surf, cam, focusId, fitView, frame }) {
  const p = new URLSearchParams();
  p.set('t', dateFromJD(jd).toISOString().replace(/\.000Z$/, 'Z'));
  if (earthBlend > 0.5) {
    p.set('view', 'surface');
    p.set('lon', wrapLongitude(surf.lon).toFixed(8));
    p.set('lat', surf.lat.toFixed(8));
    p.set('zoom', String(surf.zoom));
    if (surf.tilt) p.set('tilt', String(surf.tilt));
    if (surf.heading) p.set('heading', String(wrapAngle(surf.heading)));
  } else {
    p.set('focus', focusId);
    if (focusId === 'moon' && cam.fromEarth) p.set('from', 'earth');
    if (fitView) p.set('fit', '1');  // 新设备按屏幕尺寸重新取景，旧链接仍按 dist 还原
    const shortDist = cam.distance.toExponential(5);
    p.set('dist', +shortDist === cam.distance ? shortDist : String(cam.distance));
    p.set('yaw', String(cam.yaw));
    p.set('pitch', String(cam.pitch));
    const level = overviewLevel(cam.distance, frame?.overviewScale);
    if (level) p.set('view', level);
  }
  for (const on of [true, false]) {
    const ids = LAYERS.filter(l => l.default !== on && layers.get(l.id) === on).map(l => l.id);
    if (ids.length) p.set(on ? 'on' : 'off', ids.join(','));
  }
  return p;
}

// 分享码与链接都只读取场景参数。粘贴时不访问来源地址，也不执行任何跳转。
export function readSharedView(text) {
  if (!text || text.length > 4096 || !/^(?:skyspan\?|https?:\/\/|\?)/i.test(text)) return null;
  const index = text.indexOf('?');
  if (index < 0) return null;
  const params = new URLSearchParams(text.slice(index + 1).split('#')[0]);
  const focus = params.get('focus');
  const view = params.get('view');
  if (focus && !Object.hasOwn(BODY_BY_ID, focus)) return null;
  if (!focus && !['surface', 'earth', 'inner', 'outer', 'solar'].includes(view)) return null;
  return params;
}

// 仅接受已登记的图层；旧链接的 elevation=1 仍然优先。
export function readLayers(params) {
  const enabled = new Set((params.get('on') || '').split(','));
  const disabled = new Set((params.get('off') || '').split(','));
  return Object.fromEntries(LAYERS.map(l => [
    l.id, l.id === 'elevation' && params.get('elevation') === '1'
      ? true : disabled.has(l.id) ? false : enabled.has(l.id) || l.default
  ]));
}
