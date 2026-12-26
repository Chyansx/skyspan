// 地球近地细节：地球在任何缩放/倾斜下都保持为球体。
// 做法：把 EarthMap 的矢量/高程渲染作为「可见球面覆盖区」的等距圆柱纹理（离屏 Canvas），
// 再用精确球面网格（顶点由经纬度在三维球面上生成）贴回地球球面，配合相机相对渲染保证近地精度。
// 坐标：地固系（ECEF，Three Y-up）经 Earth 定向四元数（IAU 2006/2000B 岁差章动 + GAST + UT1）进入世界系。
// 窗口策略：纹理窗口持久化（按视口足迹 ×1.35 余量），平移时不再重绘；只有足迹越出窗口/缩放比失配/
// 图层或时刻变化时才重建；高程补丁在 EarthMap 中分帧渐进计算，主线程不阻塞。
import * as THREE from 'three';
import { EarthMap } from './EarthMap.js';

export const EARTH_R = 6371000;
export const SHELL = 20;                    // 细节球壳相对海平面的抬升（米）
const FOV_HALF = 24 * Math.PI / 180;        // 相机半视场角（48° FOV）
const MAX_TEX = 2048;
const WIN_MARGIN = 1.35;                    // 窗口半宽 = 视口足迹半宽 × 余量（平移缓冲）
const DEG = Math.PI / 180;

/** 地理经纬度 -> 地球固连（未自转）单位方向；与 Three.js SphereGeometry 的 UV 约定一致 */
export function dirEarth(lonDeg, latDeg, out = new THREE.Vector3()) {
  const la = latDeg * Math.PI / 180, lo = lonDeg * Math.PI / 180;
  const cl = Math.cos(la);
  return out.set(cl * Math.cos(lo), Math.sin(la), -cl * Math.sin(lo));
}

/** 地球固连方向 -> 世界方向（施加完整地球定向四元数 ECEF→世界） */
export function spinDir(v, quat, out = new THREE.Vector3()) {
  return out.copy(v).applyQuaternion(quat);
}

/** 某地理点的世界坐标局部基（上/东/北），已按地球定向四元数转到世界系 */
export function earthFrame(lonDeg, latDeg, quat, out) {
  const n = dirEarth(lonDeg, latDeg, out.n);
  const north = out.north.set(0, 1, 0).addScaledVector(n, -n.y);
  if (north.lengthSq() < 1e-8) out.north.set(0, 0, -1);
  else out.north.normalize();
  const east = out.east.crossVectors(out.north, n).normalize();
  out.n.applyQuaternion(quat);
  out.east.applyQuaternion(quat);
  out.north.applyQuaternion(quat);
  return out;
}

// 把球面足迹换算为等距圆柱纹理的经纬度边界。跨过任一极点就覆盖全部经度，
// 纬度只须包住这一侧的球冠；在日界线附近使用以当前窗口为中心的经度。
export function surfaceWindow(cov, st) {
  const lat = cov.nadLat, lon = cov.nadLon;
  const latitudeSpan = cov.dLat ?? cov.delta / DEG;
  const cap = Math.abs(lat) + latitudeSpan >= 89.99;
  const longitudeSpan = cap ? 180 : cov.dLon ??
    Math.asin(Math.min(1, Math.sin(cov.delta) / Math.cos(lat * DEG))) / DEG;
  const latMin = Math.max(-90, lat - latitudeSpan * WIN_MARGIN);
  const latMax = Math.min(90, lat + latitudeSpan * WIN_MARGIN);
  const half = Math.min(180, longitudeSpan * WIN_MARGIN);
  const degLon = 2 * half, degLat = latMax - latMin;
  const density = st.h * (EARTH_R + SHELL) * DEG / (2 * st.alt * Math.tan(FOV_HALF));
  const target = Math.min(density * 1.2, MAX_TEX / Math.max(degLon, degLat));
  const tw = Math.min(MAX_TEX, Math.max(2, Math.round(degLon * target)));
  const th = Math.min(MAX_TEX, Math.max(2, Math.round(degLat * target)));
  return {
    lonMin: lon - half, lonMax: lon + half, latMin, latMax, degLon, degLat, tw, th,
    cLon: lon, cLat: (latMin + latMax) / 2, pxPerDeg: Math.min(tw/degLon, th/degLat),
    south: Math.max(-90, lat - latitudeSpan), north: Math.min(90, lat + latitudeSpan), longitudeSpan
  };
}

export function windowCovers(current, next, moving) {
  if (!current || current.latMax < next.north || current.latMin > next.south) return false;
  const off = Math.abs(((next.cLon - current.cLon + 540) % 360) - 180);
  if (current.degLon < 360 && off + next.longitudeSpan > current.degLon / 2) return false;
  const ratio = current.pxPerDeg / next.pxPerDeg;
  return ratio >= (moving ? 0.64 : 0.91) && ratio <= 1.5;
}

export class EarthDetail {
  constructor(layers) {
    this.layers = layers;
    // 固定画布尺寸（窗口绘制在左上子矩形），保证 WebGL 纹理尺寸恒定、内容可逐帧上传
    this.canvas = document.createElement('canvas');
    this.canvas.width = MAX_TEX; this.canvas.height = MAX_TEX;
    this.earth = new EarthMap(this.canvas, layers, { offscreen: true });
    this.earth.opacity = 1;

    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.generateMipmaps = false;
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.wrapS = THREE.ClampToEdgeWrapping;
    this.texture.wrapT = THREE.ClampToEdgeWrapping;

    this.mesh = new THREE.Mesh(
      new THREE.BufferGeometry(),
      new THREE.MeshBasicMaterial({
        map: this.texture, depthTest: true, depthWrite: true,
        polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
        toneMapped: false, transparent: false
      })
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;

    this.group = new THREE.Group();
    this.group.add(this.mesh);
    this.group.visible = false;

    this.win = null;                 // 当前纹理窗口（经纬度范围 + 尺寸）
    this._lastBuild = -1e9;
    this._lastDyn = -1e9;
    this._dirty = true;
    this._dirtyAt = -1e9;
    this.busyState = true;       // 细化状态（供 HUD 指示）
    this._jdb = 0;
    this._basis = { n0: new THREE.Vector3(), east: new THREE.Vector3(), north: new THREE.Vector3() };
    this._qBasis = new THREE.Quaternion();
    this._geo = null;                // 复用的球面网格（仅在细分尺寸变化时重建）
    this._nx = 0; this._ny = 0;
  }

  invalidate() {
    this._dirty = true;
    this._dirtyAt = (typeof performance !== 'undefined' ? performance.now() : Date.now());
  }

  /**
   * 可见球面覆盖半径（弧度）+ 星下点：
   * 以相机位置与取景视锥在球面上的真实交点为依据 —— 近地时窗口≈屏幕足迹（纹理分辨率与屏幕像素匹配），
   * 视线触及地平线时窗口扩展到完整可见球冠，保证球体轮廓/地平线完整无缝。
   * 注意：不再叠加固定最小余量，高倍时窗口收紧到真实足迹（每纹素≈ 0.1 m，与屏幕像素同量级）。
   */
  coverage(st) {
    const alt = Math.max(1, st.alt);
    const R = EARTH_R + SHELL;
    const tilt = st.tilt || 0;
    const heading = st.heading || 0;
    // 固连系：目标点法向与相机偏移方向
    const n = dirEarth(st.lon, st.lat, _n);
    const north = _north.set(0, 1, 0).addScaledVector(n, -n.y);
    if (north.lengthSq() < 1e-8) north.set(0, 0, -1); else north.normalize();
    const east = _east.crossVectors(north, n).normalize();
    // heading=0：相机在目标正南，朝北看
    const gdir = _gdir.copy(north).multiplyScalar(-Math.cos(heading)).addScaledVector(east, Math.sin(heading));
    // 相机相对地心的向量（地球固连系）
    const tanT = Math.tan(tilt);
    const camVec = _cam.copy(n).multiplyScalar(R + alt).addScaledVector(gdir, alt * tanT);
    const dcam = camVec.length();
    const nadir = _nad.copy(camVec).normalize();
    const nadLat = Math.asin(Math.max(-1, Math.min(1, nadir.y))) / DEG;
    const nadLon = Math.atan2(-nadir.z, nadir.x) / DEG;

    const horizon = Math.acos(Math.min(1, R / dcam));
    const lim = Math.asin(Math.min(1, R / dcam));       // 视线与地平线的夹角（自相机天底方向起）
    const halfDiag = Math.atan(Math.tan(FOV_HALF) * Math.hypot(1, st.aspect));
    const axis = halfDiag + tilt;
    let gamma;
    if (axis >= lim - 0.0005) gamma = horizon;
    else gamma = Math.asin(Math.min(1, dcam * Math.sin(axis) / R)) - axis;
    // 几何足迹 ×1.10 + 2e-6 rad（≈13 m）抗锯齿/边缘余量；不再加 0.0015 rad 固定下限
    const delta = Math.max(1e-7, Math.min(1.35, gamma * 1.10 + 2e-6));
    // 视野全部落在地面时，按四条画面边界求足迹，避免手机竖屏或宽屏下
    // 取整个外接圆带来的纹素浪费。掠过地平线、跨极区时保留球冠上界。
    if (axis < lim - 0.005 && Math.abs(nadLat) + delta / DEG < 80) {
      const ct = Math.cos(tilt), stt = Math.sin(tilt);
      const forward = _forward.copy(n).multiplyScalar(-ct).addScaledVector(gdir, -stt);
      const up = _up.copy(n).multiplyScalar(stt).addScaledVector(gdir, -ct);
      const right = _right.crossVectors(n, gdir);
      let latSpan = 0, lonSpan = 0;
      const edge = Math.tan(FOV_HALF);
      for (let i = 0; i < 16; i++) {
        const k = (i % 4) * 0.5 - 1;
        const x = i < 4 ? k : i < 8 ? 1 : i < 12 ? -k : -1;
        const y = i < 4 ? 1 : i < 8 ? -k : i < 12 ? -1 : k;
        const ray = _ray.copy(forward).addScaledVector(up, y*edge).addScaledVector(right, x*edge*st.aspect).normalize();
        const along = -camVec.dot(ray);
        const t = along - Math.sqrt(Math.max(0, along*along - (dcam - R)*(dcam + R)));
        const hit = ray.multiplyScalar(t).add(camVec).normalize();
        const lat = Math.asin(Math.max(-1,Math.min(1,hit.y))) / DEG;
        const lon = Math.atan2(-hit.z, hit.x) / DEG;
        latSpan = Math.max(latSpan, Math.abs(lat - nadLat));
        lonSpan = Math.max(lonSpan, Math.abs(((lon - nadLon + 540) % 360) - 180));
      }
      return { nadLat, nadLon, delta, dLat: latSpan * 1.06, dLon: lonSpan * 1.06 };
    }
    return { delta, nadLat, nadLon };
  }

  update(st) {
    const next = surfaceWindow(this.coverage(st), st);
    const now = performance.now();
    const jdb = this.layers.get('dayNight') ? Math.round(st.jd * 500) : 0;
    const needWindow = this._dirty || !windowCovers(this.win, next, st.busy);
    const em = this.earth;
    em.quality = st.busy ? 0.35 : 1;
    let waiting = needWindow;
    if (needWindow && (!this.win || (now - this._lastBuild >= 48 && now - this._dirtyAt >= 75))) {
      this.win = next;
      this._lastBuild = now;
      this._dirty = false;
      waiting = false;
      em.setWindow(next.cLon, next.cLat, next.tw, next.th, next.pxPerDeg);
      this.buildGeometry();
    }
    const timeMoved = jdb !== this._jdb && now - this._lastDyn >= 150;
    if (!waiting && (needWindow || em.patchReady || timeMoved)) {
      this._lastDyn = now;
      this._jdb = jdb;
      em.render();
      this.texture.needsUpdate = true;
    }
    this.busyState = waiting || em.patchBusy;
    this.place(st.q, st.earthPos);
  }

  /** 生成球面网格：顶点由经纬度在半径 R+SHELL 的球面上精确计算（相对窗口中心锚点的局部 ENU 坐标） */
  buildGeometry() {
    const w = this.win;
    this.buildBasis();
    const n0 = this._basis.n0;
    const east = this._basis.east, north = this._basis.north;
    // 细分按弧长决定（每段约 0.007 rad），小窗口不浪费顶点
    const arcLon = w.degLon * DEG * Math.cos(w.cLat * DEG);
    const arcLat = w.degLat * DEG;
    const nx = Math.max(8, Math.min(192, Math.ceil(arcLon / 0.007) + 2));
    const ny = Math.max(8, Math.min(192, Math.ceil(arcLat / 0.007) + 2));
    const R = EARTH_R + SHELL;
    if (!this._geo || this._nx !== nx || this._ny !== ny) {
      const vc = (nx + 1) * (ny + 1);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(vc * 3), 3));
      geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(vc * 2), 2));
      const idx = new Uint32Array(nx * ny * 6);
      let t = 0;
      for (let j = 0; j < ny; j++) {
        for (let i = 0; i < nx; i++) {
          const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1;
          idx[t++] = a; idx[t++] = c; idx[t++] = b;
          idx[t++] = b; idx[t++] = c; idx[t++] = d;
        }
      }
      geo.setIndex(new THREE.BufferAttribute(idx, 1));
      const old = this.mesh.geometry;
      this.mesh.geometry = geo;
      if (old && old !== geo) old.dispose();
      this._geo = geo; this._nx = nx; this._ny = ny;
    }
    const pos = this._geo.attributes.position.array;
    const uv = this._geo.attributes.uv.array;
    const n = _n;
    let p = 0, q = 0;
    for (let j = 0; j <= ny; j++) {
      const lat = w.latMax - (j / ny) * w.degLat;
      for (let i = 0; i <= nx; i++) {
        const lon = w.lonMin + (i / nx) * w.degLon;
        dirEarth(lon, lat, n);
        const dx = n.x - n0.x, dy = n.y - n0.y, dz = n.z - n0.z;
        pos[p++] = R * (dx * east.x + dy * east.y + dz * east.z);
        pos[p++] = R * (n.dot(n0) - 1);
        // 右手局部基：X=东、Y=天顶、Z=-北（east × n0 = -north），网格绕序 a→c→b 朝外
        pos[p++] = -R * (dx * north.x + dy * north.y + dz * north.z);
        // 窗口只占固定画布左上 tw×th 子矩形：UV 映射到对应子区间（内缩半像素避免相邻窗口串色）
        uv[q++] = (0.5 + (i / nx) * (w.tw - 1)) / MAX_TEX;
        uv[q++] = 1 - (0.5 + (j / ny) * (w.th - 1)) / MAX_TEX;
      }
    }
    this._geo.attributes.position.needsUpdate = true;
    this._geo.attributes.uv.needsUpdate = true;
  }

  /** 窗口中心锚点的固连基（未定向） */
  buildBasis() {
    const n0 = dirEarth(this.win.cLon, this.win.cLat, this._basis.n0);
    const north = this._basis.north.set(0, 1, 0).addScaledVector(n0, -n0.y);
    if (north.lengthSq() < 1e-8) north.set(0, 0, -1);
    else north.normalize();
    this._basis.east.crossVectors(north, n0).normalize();
    _negNorth.copy(north).negate();
    const m = _mat.makeBasis(this._basis.east, n0, _negNorth);
    this._qBasis.setFromRotationMatrix(m);
  }

  /** 每帧把补丁按当前地球定向与地球世界坐标放到球面上 */
  place(quat, earthPos) {
    if (!this.win) return;
    this.group.quaternion.copy(quat).multiply(this._qBasis);
    const n0w = dirEarth(this.win.cLon, this.win.cLat, _tmpV).applyQuaternion(quat);
    this.group.position.copy(earthPos).addScaledVector(n0w, EARTH_R + SHELL);
    this.group.visible = true;
  }

  setVisible(v) { this.group.visible = v; }
}

const _n = new THREE.Vector3();
const _north = new THREE.Vector3();
const _east = new THREE.Vector3();
const _gdir = new THREE.Vector3();
const _forward = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3();
const _ray = new THREE.Vector3();
const _cam = new THREE.Vector3();
const _nad = new THREE.Vector3();
const _tmpV = new THREE.Vector3();
const _mat = new THREE.Matrix4();
const _negNorth = new THREE.Vector3();
