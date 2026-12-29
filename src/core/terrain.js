// 高程内核：全球 0.1° 真实高程/水深格网（Mapzen/AWS Terrain Tiles 6 级 2.4 km 重采样，含 SRTM/ASTER/ETOPO1/GEBCO）
// + 双三次 Catmull-Rom 插值 + 局部起伏驱动的分形细节噪声
// 陆地/湖泊/冰川类型由 Natural Earth 1:10m 多边形 evenodd 精确判定（1° 网格索引）
// 说明：0.1° 格网（约 11 km 格距，5 m 量化）；测点海拔/水深主值来自真实高程数据。
import { getLandPolygons, getLakePolygons, getIcePolygons } from '../data/coastlines.js';
import { bboxOf, pointInRing } from './polygon.js';
import { DEG, EARTH_RADIUS } from '../data/constants.js';
import { ELEV_W, ELEV_H, ELEV_LAT0, ELEV_LON0, ELEV_DEG } from '../data/elevation.js';

// ---------- 真实高程格网 ----------
// 由 loadElevation()（Worker 异步解码 public/data/elevation.bin）注入；未加载前访问会抛出明确错误
let _grid = null;
const estimatedLevels = new Map();
/** 注入已解码的高程格网（Int16Array，米），同步清空格网派生结果。 */
export function setElevGrid(g) {
  _grid = g;
  reliefRows = [];
  estimatedLevels.clear();
}
export function hasElevGrid() { return !!_grid; }
function grid() {
  if (!_grid) throw new Error('高程数据尚未加载（loadElevation 未完成）');
  return _grid;
}
/** 供批量纹理采样器复用已解码的高程格网（避免重复解码） */
export function elevGrid() { return grid(); }

// 只有高倍地表需要 3×3 邻域高差。按访问过的格点缓存，普通太空视角不分配该数据。
// 高差最多 17635 米，存为高差加一，为尚未访问的格点保留零值。
let reliefRows = [];

function reliefAt(x, y) {
  const row = reliefRows[y] ??= new Uint16Array(ELEV_W);
  if (row[x]) return row[x] - 1;
  const g = grid();
  const left = x ? x - 1 : ELEV_W - 1, right = (x + 1) % ELEV_W;
  const bottom = Math.min(y + 1, ELEV_H - 1);
  let min = Infinity, max = -Infinity;
  for (let j = Math.max(0,y-1); j <= bottom; j++) {
    const i = j * ELEV_W;
    const a = g[i+left], b = g[i+x], c = g[i+right];
    min = Math.min(min,a,b,c);
    max = Math.max(max,a,b,c);
  }
  row[x] = max - min + 1;
  return max - min;
}

function gridColumn(lon) {
  const x = (lon - ELEV_LON0) / ELEV_DEG;
  return x < 0 || x >= ELEV_W ? (x % ELEV_W + ELEV_W) % ELEV_W : x;
}

/** 与高程插值共用跨日界线的格点取法。分帧回退和地形线程始终得到相同的起伏。 */
export function localRelief(lon, lat) {
  const fx = gridColumn(lon);
  const fy = Math.max(0, Math.min(ELEV_H - 1, (lat - ELEV_LAT0) / ELEV_DEG));
  const x = fx | 0, y = fy | 0, tx = fx - x, ty = fy - y;
  const xp = (x + 1) % ELEV_W, yp = Math.min(ELEV_H - 1, y + 1);
  const a = reliefAt(x,y), b = reliefAt(xp,y);
  const c = reliefAt(x,yp), d = reliefAt(xp,yp);
  const top = a + (b-a)*tx, bottom = c + (d-c)*tx;
  return top + (bottom-top)*ty;
}

const CR = (p0, p1, p2, p3, t) =>
  p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)));

/** 格网双三次插值（Catmull-Rom，米）：格心位于 ELEV_LAT0/ELEV_LON0 + k*ELEV_DEG */
export function realElevation(lon, lat) {
  const g = grid();
  const fx = gridColumn(lon);
  let fy = (lat - ELEV_LAT0) / ELEV_DEG;
  fy = Math.max(0, Math.min(ELEV_H - 1, fy));
  const x0 = fx | 0, y0 = fy | 0;
  const tx = fx - x0, ty = fy - y0;
  const xm = x0 === 0 ? ELEV_W - 1 : x0 - 1, xp = (x0 + 2) % ELEV_W;
  const ym = Math.max(0, y0 - 1), yp = Math.min(ELEV_H - 1, y0 + 2);
  const r0 = ym * ELEV_W, r1 = y0 * ELEV_W, r2 = (y0 + 1 < ELEV_H ? y0 + 1 : y0) * ELEV_W, r3 = yp * ELEV_W;
  const x1 = (x0 + 1) % ELEV_W;
  const c0 = CR(g[r0 + xm], g[r0 + x0], g[r0 + x1], g[r0 + xp], tx);
  const c1 = CR(g[r1 + xm], g[r1 + x0], g[r1 + x1], g[r1 + xp], tx);
  const c2 = CR(g[r2 + xm], g[r2 + x0], g[r2 + x1], g[r2 + xp], tx);
  const c3 = CR(g[r3 + xm], g[r3 + x0], g[r3 + x1], g[r3 + xp], tx);
  return CR(c0, c1, c2, c3, ty);
}

// ---------- 球面细节 ----------
// 三维值噪声直接取样于单位球。经线在极区收敛，±180° 共用同一列地形。
function hash(h) {
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function fade(t) { return t*t*t * (t*(t*6 - 15) + 10); }
function noisePlane(key, u, v) {
  const a = hash(key), b = hash((key + 374761393) | 0);
  const c = hash((key + 668265263) | 0), d = hash((key + 1043026656) | 0);
  return (a + (b-a)*u)*(1-v) + (c + (d-c)*u)*v;
}
export function noise3(x,y,z) {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z);
  const u = fade(x-i), v = fade(y-j), w = fade(z-k);
  const key = (Math.imul(i,374761393) + Math.imul(j,668265263) + Math.imul(k,1442695041)) | 0;
  const a = noisePlane(key,u,v), b = noisePlane((key + 1442695041) | 0,u,v);
  return a + (b-a)*w;
}

// ---------- 陆地/湖泊精确判定（Natural Earth 原始矢量多边形 + 1° 空间网格索引） ----------
const IDX_GX = 360, IDX_GY = 180;
const SEA = { type:0 }, CASPIAN = { type:2, elevation:-28 };
let _geoIdx = null;

function buildCellIndex(polys, type) {
  const cells = new Array(IDX_GX * IDX_GY);
  for (const poly of polys) {
    const [minLon, maxLon, minLat, maxLat] = bboxOf(poly);
    const entry = { poly, type };
    const cy0 = Math.max(0, Math.min(IDX_GY - 1, Math.floor(minLat + 90)));
    const cy1 = Math.max(0, Math.min(IDX_GY - 1, Math.floor(maxLat + 90)));
    for (const s of [-360, 0, 360]) {
      const a = Math.max(-180, minLon + s), b = Math.min(180, maxLon + s);
      if (a >= b) continue;
      const cx0 = Math.max(0, Math.min(IDX_GX - 1, Math.floor(a + 180)));
      const cx1 = Math.max(0, Math.min(IDX_GX - 1, Math.floor(b + 180)));
      for (let cy = cy0; cy <= cy1; cy++) {
        const row = cy * IDX_GX;
        for (let cx = cx0; cx <= cx1; cx++) {
          const k = row + cx;
          const list = cells[k] || (cells[k] = []);
          if (list.length === 0 || list[list.length - 1] !== entry) list.push(entry);
        }
      }
    }
  }
  return cells;
}

// 返回实际命中的多边形，避免另按坐标半径猜测是哪座湖。
function findPolygon(cells, lon, lat) {
  const cx = Math.max(0, Math.min(IDX_GX - 1, Math.floor(lon + 180)));
  const cy = Math.max(0, Math.min(IDX_GY - 1, Math.floor(lat + 90)));
  const list = cells[cy * IDX_GX + cx];
  if (!list) return null;
  let fallback = null;
  for (const entry of list) {
    const { poly } = entry;
    const [minLon, maxLon, minLat, maxLat] = bboxOf(poly);
    if (lat < minLat || lat > maxLat) continue;
    for (const s of [-360, 0, 360]) {
      const x = lon + s;
      if (x < minLon || x > maxLon || !pointInRing(x,lat,poly.outer)) continue;
      if (!poly.holes.some(r => pointInRing(x,lat,r))) return entry;
      // 当前陆地数据的三个内环均属于里海。先检查其他陆地，避免遮掉海中岛屿。
      if (entry.type === 1) fallback = CASPIAN;
    }
  }
  return fallback;
}

function surface(lon, lat) {
  if (!(lat >= -90 && lat <= 90)) return SEA;
  _geoIdx ??= {
    land: buildCellIndex(getLandPolygons(),1),
    lakes: buildCellIndex(getLakePolygons(),2),
    ice: buildCellIndex(getIcePolygons(),3)
  };
  const x = ((lon + 540) % 360) - 180;
  return findPolygon(_geoIdx.lakes,x,lat) ?? findPolygon(_geoIdx.land,x,lat) ?? SEA;
}

/** 地表类型：0 海洋，1 陆地，2 湖泊。 */
export function surfaceType(lon, lat) {
  return surface(lon,lat).type;
}

export function inLand(lon, lat) {
  return surfaceType(lon, lat) === 1;
}

// 原仓库主要湖泊的近似湖面海拔（米），用 Natural Earth 的 NE_ID 匹配。
// 连通湖湾在数据里可能是独立的面。湖底水深不能用作水面高度。
const LAKE_LEVELS = new Map([
  [1159106721,156], // 大熊湖
  [1159106729,156], [1159106739,156], // 大奴湖、麦克劳德湾
  [1159106747,217], // 温尼伯湖
  [1159106757,174], // 伊利湖
  [1159106765,74],  // 安大略湖
  [1159106791,32],  // 尼加拉瓜湖
  [1159106843,248], // 马尼托巴湖
  [1159106851,254], // 温尼伯戈西斯湖
  [1159106863,213], // 阿萨巴斯卡湖
  [1159106925,30],  // 内蒂林湖
  [1159112991,183], [1159113039,183], // 苏必利尔湖、怀特菲什湾
  [1159113005,176], // 密歇根湖
  [1159113021,176], [1159113055,176], [1159113071,176], [1159113081,176], // 休伦湖及其湖湾
  [1159113095,5],   // 拉多加湖
  [1159113111,342], // 巴尔喀什湖
  [1159113127,456], // 贝加尔湖
  [1159113145,615], // 艾伯特湖
  [1159113163,474], // 马拉维湖
  [1159113185,773], // 坦噶尼喀湖
  [1159113191,1134], // 维多利亚湖
  [1159113219,280], // 乍得湖
  [1159113251,33],  // 奥涅加湖
  [1159113265,1784], // 塔纳湖
  [1159113279,3812], // 的的喀喀湖
  [1159113405,917], // 姆韦鲁湖
  [1159113531,1060], // 班韦乌卢湖
  [1159114299,793], // 鲁夸湖
  [1159114657,340], // 通巴湖
  [1159117255,300], // 马伊恩东贝湖
  [1159125055,485], // 卡里巴湖
  [1159125095,183], // 纳赛尔湖
  [1159125149,85],  // 沃尔特湖
  [1159126091,-15], [1159126189,-15], // 艾尔湖
  [1159126421,1280], // 大盐湖
  [1159126655,1607], // 伊塞克湖
  [1159126669,360], // 图尔卡纳湖
  [1159126725,3196], // 青海湖
  [1159126761,1275], // 乌尔米耶湖
  [1159126789,347], // 阿拉湖
  [1159126829,1640], // 凡湖
  [1159126951,3686], // 波波湖
  [1729982865,42]   // 北咸海
]);

// 对未收录的湖面，只取边界之内、岛屿之外的格心。按湖面缓存中位数，
// 不会随测点靠近高岸而升高。湖中没有独立格心时不返回虚构的海拔。
function lakeLevel({ type, poly, elevation }) {
  if (type !== 2) return null;
  if (!poly) return elevation;
  const [minLon, maxLon, minLat, maxLat] = bboxOf(poly);
  const level = LAKE_LEVELS.get(poly.id);
  if (level !== undefined) return level;
  if (estimatedLevels.has(poly)) return estimatedLevels.get(poly);
  const g = grid(), heights = [];
  const x0 = Math.ceil((minLon-ELEV_LON0)/ELEV_DEG), x1 = Math.floor((maxLon-ELEV_LON0)/ELEV_DEG);
  const y0 = Math.ceil((minLat-ELEV_LAT0)/ELEV_DEG), y1 = Math.floor((maxLat-ELEV_LAT0)/ELEV_DEG);
  for (let y = y0; y <= y1; y++) {
    const lat = ELEV_LAT0 + y*ELEV_DEG;
    for (let x = x0; x <= x1; x++) {
      const lon = ELEV_LON0 + x*ELEV_DEG;
      if (pointInRing(lon,lat,poly.outer) && !poly.holes.some(r => pointInRing(lon,lat,r))) {
        heights.push(g[y*ELEV_W + x]);
      }
    }
  }
  heights.sort((a,b) => a-b);
  const i = heights.length >> 1;
  const value = !heights.length ? null : heights.length % 2 ? heights[i] : (heights[i-1] + heights[i])/2;
  estimatedLevels.set(poly,value);
  return value;
}

export function lakeSurfaceElevation(lon, lat) {
  return lakeLevel(surface(lon,lat));
}

// ---------- 高程接口 ----------
/** 低频起伏在轨道和近地纹理中共用。只对绘图设色生效。 */
export function elevationDetail(lon, lat, land, base, oct = 5) {
  const c = Math.cos(lat * DEG);
  const x = c*Math.cos(lon * DEG), y = Math.sin(lat * DEG), z = c*Math.sin(lon * DEG);
  const shore = land && base <= 0;
  const bands = land && !shore ? oct : Math.min(oct,3);
  let f = (land ? shore ? 0.8 : 1.6 : 0.9) / DEG;
  let h = 0, a = 0.5;
  for (let i = 0; i < bands; i++) {
    h += a * noise3(x*f+7, y*f+13, z*f+23);
    f *= 2.07;
    a *= 0.5;
  }
  if (shore) return h * 36;
  return (h - 0.5) * (land ? 50 + 170 * Math.min(1, base / 3000) : 100);
}

export function landElevation(lon, lat) {
  const base = realElevation(lon, lat);
  return Math.max(0, base + elevationDetail(lon, lat, true, base));
}

export function oceanDepth(lon, lat) {
  const base = realElevation(lon, lat);
  return Math.min(0, base + elevationDetail(lon, lat, false, base));
}

// 每级旋转 60°，相邻频带的格轴错开，六级后回到原坐标。波长固定在球面上。
// 把频率、振幅和滤波权重留在本次窗口中，分帧与整幅绘制使用同一组频带。
function reliefBands(mpp) {
  const bands = [];
  for (let length = 14300, gain = 1; length > Math.max(0.28, mpp * 2); length *= 0.416, gain *= 0.46) {
    const t = Math.min(1, (length / mpp - 2) / 3);
    bands.push({ length, f: EARTH_RADIUS / length, gain: gain * t*t*(3 - 2*t) });
  }
  return bands;
}

function reliefShape(lon, lat, base, land, shape = {}) {
  const range = localRelief(lon,lat);
  shape.weight = 1;
  if (land) {
    const mountain = Math.min(1, Math.max(0, (base-250)/2400));
    const amp = Math.min(1, 0.78*Math.min(1, range/1800) + 0.34*mountain);
    shape.amplitude = base > 0 ? 10 + 460*amp : 0;
    shape.ridge = 0.35 + 0.53*amp;
  } else {
    const amp = Math.min(1, 0.35 + 0.45 * Math.min(1,-base/5000) + range/18000);
    shape.amplitude = base < 0 ? 35 + 136*amp : 0;
    shape.ridge = 0.2;
  }
  return shape;
}

// 可以在任意两个频带间拆分。下一层的强度由上一层山脊决定，随粗层结果一并保存。
function surfaceRelief(lon, lat, bands, shape, start = 0, end = bands.length) {
  if (start === end || !shape.amplitude) return 0;
  const c = Math.cos(lat * DEG);
  let x = c*Math.cos(lon * DEG), y = Math.sin(lat * DEG), z = c*Math.sin(lon * DEG);
  let h = 0, weight = shape.weight;
  for (let i = start - start%6; i < end; i++) {
    if (i >= start) {
      const {f, gain} = bands[i];
      const n = noise3(x*f+17.3, y*f+41.7, z*f+9.1) * 2 - 1;
      const peak = 0.38 - Math.sqrt(n*n + 0.012);
      h += (n + (peak - n)*shape.ridge) * weight * gain;
      weight = 1 + peak * 0.8;
    }
    const u = (2*x - y + 2*z)/3;
    const v = (2*x + 2*y - z)/3;
    z = (-x + 2*y + 2*z)/3;
    x = u;
    y = v;
  }
  shape.weight = weight;
  return h * shape.amplitude;
}

export function landFineDetail(lon, lat, base, mpp) {
  if (base <= 0) return 0;
  return surfaceRelief(lon, lat, reliefBands(mpp), reliefShape(lon, lat, base, true));
}

export function seafloorDetail(lon, lat, base, mpp) {
  if (base >= 0) return 0;
  return surfaceRelief(lon, lat, reliefBands(mpp), reliefShape(lon, lat, base, false));
}

// 绘图专用。低频格距取 0.1° 格网的二等分，世界坐标固定，移动窗口不改变取样点。
// 每种地表只缓存两条格点行。海岸与冰缘分别取样，不会把湖岸的山坡插值到水面。
export function createReliefSampler(latStep, firstLon, seafloor = true) {
  const mpp = latStep * 111320;
  const bands = reliefBands(mpp);
  const spacing = ELEV_DEG * 2 ** Math.floor(Math.log2(Math.min(1/16, 12*latStep / ELEV_DEG)));
  const interpolate = spacing >= 4*latStep;
  let split = interpolate ? 0 : bands.length;
  while (split < bands.length && bands[split].length >= spacing*111320*18) split++;

  function sample(lon, lat, type, shape) {
    const land = type !== 0;
    const base = land ? landElevation(lon,lat) : oceanDepth(lon,lat);
    reliefShape(lon,lat,base,land,shape);
    if (type === 3) shape.amplitude *= 0.28;
    shape.height = base + surfaceRelief(lon,lat,bands,shape,0,split);
    return shape;
  }

  const shape = {};
  if (!interpolate) return (lon, lat, type) => sample(lon,lat,type,shape).height;

  const rows = [];
  const start = Math.floor(firstLon / spacing) - 1;
  function row(type, y) {
    const index = type*2 + (y & 1);
    if (rows[index]?.y !== y) rows[index] = { y, points: [] };
    return rows[index].points;
  }
  function point(row, x, y, type) {
    return row[x-start] ??= sample(x*spacing, Math.max(-90,Math.min(90,y*spacing)), type, {});
  }
  return (lon, lat, type) => {
    const fx = lon / spacing, fy = lat / spacing;
    const x = Math.floor(fx), y = Math.floor(fy), u = fx-x, v = fy-y;
    const bottom = row(type, y), top = row(type, y+1);
    const a = point(bottom,x,y,type), b = point(bottom,x+1,y,type);
    const c = point(top,x,y+1,type), d = point(top,x+1,y+1,type);
    const wa = (1-u)*(1-v), wb = u*(1-v), wc = (1-u)*v, wd = u*v;
    const height = a.height*wa + b.height*wb + c.height*wc + d.height*wd;
    if (type === 0 && !seafloor) return height;
    shape.amplitude = a.amplitude*wa + b.amplitude*wb + c.amplitude*wc + d.amplitude*wd;
    shape.ridge = a.ridge*wa + b.ridge*wb + c.ridge*wc + d.ridge*wd;
    shape.weight = a.weight*wa + b.weight*wb + c.weight*wc + d.weight*wd;
    return height + surfaceRelief(lon,lat,bands,shape,split);
  };
}

/**
 * 地表探针只读取格网或湖面估值，绘图所用的程序化纹理不改变读数。
 */
export function elevationAt(lon, lat) {
  // 归一化经度到 [-180, 180)，避免窗口跨日界线时高程格网被夹到边缘
  lon = ((lon + 540) % 360) - 180;
  lat = Math.max(-89.999, Math.min(89.999, lat));
  const hit = surface(lon, lat);
  if (hit.type === 2) return { elevation: lakeLevel(hit), land: false, lake: true };
  const h = realElevation(lon, lat);
  // 冰区格网可为负值。保留原始正负号，避免把冰下格网解释为冰面海拔。
  if (findPolygon(_geoIdx.ice, lon, lat)) return { elevation: h, land: hit.type === 1, ice: true };
  if (hit.type === 0) return { elevation: Math.min(0, h), land: false };
  return { elevation: h, land: true };
}

// 分层设色色标（海拔 m → rgb）
const LAND_STOPS = [
  [0,     [75, 111, 100]],
  [250,   [98, 131, 103]],
  [800,   [143, 157, 116]],
  [1500,  [174, 156, 121]],
  [2500,  [169, 141, 113]],
  [3800,  [143, 123, 109]],
  [5000,  [166, 153, 142]],
  [6200,  [208, 214, 221]]
];

function gradient(stops, v) {
  if (v <= stops[0][0]) return stops[0][1];
  for (let i = 1; i < stops.length; i++) {
    if (v <= stops[i][0]) {
      const [h0, c0] = stops[i - 1], [h1, c1] = stops[i];
      const t = (v - h0) / (h1 - h0 || 1);
      return [0, 1, 2].map(k => Math.round(c0[k] + (c1[k] - c0[k]) * t));
    }
  }
  return stops[stops.length - 1][1];
}

/** 海拔 -> 平滑分层设色（Hypsometric tint） */
export function elevationColor(h, land) {
  if (!land) {
    const d = Math.min(1, Math.max(0, -h / 5800));
    return gradient([
      [0,   [54, 124, 154]],   // 浅海
      [0.35,[22, 72, 110]],
      [1,   [6, 24, 53]]      // 深海
    ], d);
  }
  return gradient(LAND_STOPS, h);
}

/**
 * 分层设色查表（1 m 分辨率，打包为 0xRRGGBB）：
 * 3D 纹理逐像素设色用查表替代函数调用 + 数组分配，显著降低 GC 压力。
 */
let _lut = null;
export function elevationColorLUT() {
  if (_lut) return _lut;
  const land = new Uint32Array(6401);
  for (let h = 0; h <= 6400; h++) {
    const c = elevationColor(h, true);
    land[h] = (c[0] << 16) | (c[1] << 8) | c[2];
  }
  const sea = new Uint32Array(12001);
  for (let d = 0; d <= 12000; d++) {
    const c = elevationColor(-d, false);
    sea[d] = (c[0] << 16) | (c[1] << 8) | c[2];
  }
  _lut = { land, sea };
  return _lut;
}

export function elevationLabel(h, lake = false, land = h >= 0, ice = false) {
  if (ice) return `冰区格网高程约 ${Math.round(h)} m`;
  if (lake && h == null) return '湖面高程未收录';
  const label = lake ? '湖面海拔' : land ? '海拔' : '水深';
  const value = lake || land ? h : -h;
  return `${label}约 ${Math.round(value)} m`;
}
