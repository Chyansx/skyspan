// 滚轮、双指、键盘和尺度尺共享一个对数坐标。轨道相机的 distance 始终是距
// 目标中心的米数。对地球，缩放量取相对球面网格的高度，停在地表仍有精度。
import { AU, EARTH_RADIUS, SURFACE_SHELL, HALF_FOV } from '../data/constants.js';

export const SURFACE_RADIUS = EARTH_RADIUS + SURFACE_SHELL;
export const MAX_DISTANCE = 1.2e14;
export const LEVELS = {
  solar: { name:'太阳系', distance: 2.2e13, focus:'earth' },
  outer: { name:'外行星', distance: 1.2e13, focus:'sun' },
  inner: { name:'内行星', distance: 7.5e11, focus:'sun' },
  earth: { name:'地球近景', focus:'earth' }
};

// zoom 的换算保留旧版深链。两道阈值间留有回差，避免触控板轻微往复触发多次进出。
const GLOBE_K = 2.32e7;
export const ZOOM_MIN = 2.3;
export const ZOOM_MAX = 220000;
export const surfaceHeight = zoom => GLOBE_K / zoom - SURFACE_SHELL;
export const surfaceZoom = height => GLOBE_K / (height + SURFACE_SHELL);
export const ENTER_HEIGHT = 1.55e7 - SURFACE_RADIUS;
export const EXIT_HEIGHT = surfaceHeight(2.4);
export const MIN_HEIGHT = surfaceHeight(ZOOM_MAX);

// 每帧的上限同时适用于连续滚动、手势和一次拖过整条尺度尺。
// 在慢帧时保留剩余路程，避免一次跳过整个天体或地表交界。
export function advanceZoom(current, target, dt) {
  const gap = Math.log(target / current);
  const step = Math.min(0.32, 18 * dt, Math.abs(gap) * -Math.expm1(-13 * dt));
  if (Math.abs(gap) - step < 0.001) return target;
  return current * Math.exp(Math.sign(gap) * step);
}

// 以画面短边计算视场，横竖屏使用同一口径。地表取中央切平面，倾斜时
// 水平方向每像素的实长由眼点至中心的斜距决定。
export function viewSpan(distance, w, h) {
  return 2 * distance * Math.tan(HALF_FOV) * Math.min(1, w / h);
}

const kilometres = new Intl.NumberFormat('en-US', { maximumFractionDigits:0 });

export function fmtDistance(m) {
  if (m >= 0.05 * AU) return `${(m / AU).toFixed(m > 10 * AU ? 0 : 2)} AU`;
  const km = m / 1000;
  if (km >= 1e6) return `${(km / 1e4).toFixed(0)} 万 km`;
  if (km >= 100) return kilometres.format(km) + ' km';
  if (km >= 1) return `${km.toFixed(1)} km`;
  return `${m.toFixed(0)} m`;
}

// 位置取自球面交点，保留足以分辨约十个屏幕像素的小数位。
// 位数只随视距变化，海拔始终来自同一份 0.1° 格网。
export function fmtCoordinates(lon, lat, metresPerPixel) {
  const digits = Math.min(5, Math.max(2, 4 - Math.floor(Math.log10(metresPerPixel))));
  return `${Math.abs(lat).toFixed(digits)}°${lat >= 0 ? 'N' : 'S'} ${Math.abs(lon).toFixed(digits)}°${lon >= 0 ? 'E' : 'W'}`;
}

export const EARTH_RANGE = { min: MIN_HEIGHT, max: MAX_DISTANCE - SURFACE_RADIUS };
// 大值在上（移动端在左），每个数量级占相同长度。
export const scaleFraction = (m, range) => Math.log(range.max / m) / Math.log(range.max / range.min);
export const metresAt = (t, range) => range.max * Math.pow(range.min / range.max, t);
