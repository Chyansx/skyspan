// 地球近地细节：地球在任何缩放/倾斜下都保持为球体。
// 做法：把 EarthMap 的矢量/高程渲染作为「可见球面覆盖区」的等距圆柱纹理（离屏 Canvas），
// 再用精确球面网格（顶点由经纬度在三维球面上生成）贴回地球球面，配合相机相对渲染保证近地精度。
// 坐标：地固系（ECEF，Three Y-up）经 Earth 定向四元数（IAU 2006/2000B 岁差章动 + GAST + UT1）进入世界系。
// 窗口策略：纹理窗口持久化（按视口足迹 ×1.35 余量），平移时不再重绘；只有足迹越出窗口/缩放比失配/
// 图层或时刻变化时才重建；大块高程补丁优先交给 Worker 计算，主线程只生成首次预览。
import * as THREE from 'three';
import { EarthMap } from './EarthMap.js';
import { DETAIL_VERT, DETAIL_FRAG } from '../shaders/earth.glsl.js';

import { EARTH_RADIUS as EARTH_R, SURFACE_SHELL as SHELL, HALF_FOV as FOV_HALF, DEG } from '../data/constants.js';
export { EARTH_R, SHELL };

const MAX_TEX = 2048;
const WIN_MARGIN = 1.35;                    // 窗口半宽 = 视口足迹半宽 × 余量（平移缓冲）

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
  const { lat, lon } = cov;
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

export function coversFootprint(current, next) {
  if (!current || current.latMax < next.north || current.latMin > next.south) return false;
  const off = Math.abs(((next.cLon - current.cLon + 540) % 360) - 180);
  return current.degLon >= 360 || off + next.longitudeSpan <= current.degLon / 2;
}

function enoughResolution(current, next, moving) {
  const ratio = current.pxPerDeg / next.pxPerDeg;
  return ratio >= (moving ? 0.64 : 0.91) && ratio <= 1.5;
}

export class EarthDetail {
  constructor(layers, { uSunDir, uDayNight, uLights }) {
    this.layers = layers;
    // 固定画布尺寸（窗口绘制在左上子矩形），保证 WebGL 纹理尺寸恒定、内容可逐帧上传
    this.canvas = document.createElement('canvas');
    this.canvas.width = MAX_TEX; this.canvas.height = MAX_TEX;
    this.earth = new EarthMap(this.canvas, layers);

    this.texture = new THREE.CanvasTexture(this.canvas);
    // 与轨道地球一样，着色器直接使用画布的显示色值。
    this.texture.colorSpace = THREE.NoColorSpace;
    this.texture.generateMipmaps = false;
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.wrapS = THREE.ClampToEdgeWrapping;
    this.texture.wrapT = THREE.ClampToEdgeWrapping;

    this.mesh = new THREE.Mesh(
      new THREE.BufferGeometry(),
      new THREE.ShaderMaterial({
        name: 'EarthDetail', vertexShader: DETAIL_VERT, fragmentShader: DETAIL_FRAG,
        uniforms: {
          uSunDir, uDayNight, uLights, uFade: { value: 1 },
          uLightUV: { value: new THREE.Vector4() }, uLightWeight: { value: 0 },
          uMap: { value: this.texture }, uRadius: { value: EARTH_R + SHELL }
        },
        depthTest: true, depthWrite: true,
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

  // 按画面边缘反投影地表范围。倾斜时，镜头的星下点可能在视野之外，
  // 用可见范围的中点铺设纹理，避免把细节分给镜头背后的地面。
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

    // 相机前向与屏幕平面正交。屏幕上的点从中心沿 v 走 k 倍时，
    // 射线方向为 forward + k*v，求与球面的最近交点时无需归一化。
    const ct = Math.cos(tilt), stt = Math.sin(tilt);
    const forward = _forward.copy(n).multiplyScalar(-ct).addScaledVector(gdir, -stt);
    const up = _up.copy(n).multiplyScalar(stt).addScaledVector(gdir, -ct);
    const right = _right.crossVectors(n, gdir);
    const edge = Math.tan(FOV_HALF);
    const tangentSq = (dcam - R) * (dcam + R);
    const center = -camVec.dot(forward);
    const c = center * center - tangentSq;
    // 上角的射线离天底最远。截到地平线时弧段变化快，提高边缘采样密度和余量。
    const top = center - R * stt * edge;
    const seesSky = top <= Math.sqrt(tangentSq * (1 + edge*edge * (1 + st.aspect*st.aspect)));
    const steps = seesSky ? 64 : 8;
    const margin = seesSky ? 1.10 : 1.06;
    let minLat = 90, maxLat = -90, minLon = 180, maxLon = -180;
    let minDot = 1;
    for (let i = 0; i < 4 * steps; i++) {
      const u = (i % steps) * 2 / steps - 1;
      const x = i < steps ? u : i < 2*steps ? 1 : i < 3*steps ? -u : -1;
      const y = i < steps ? 1 : i < 2*steps ? -u : i < 3*steps ? -1 : u;
      const v = _ray.copy(up).multiplyScalar(y*edge).addScaledVector(right, x*edge*st.aspect);
      const along = -camVec.dot(v);
      const lenSq = v.lengthSq();
      const depth = center + along;
      const disc = depth * depth - tangentSq * (1 + lenSq);
      let k = 1, t;
      if (disc >= 0 && depth > 0) {
        t = tangentSq / (depth + Math.sqrt(disc));
      } else {
        // 屏幕边缘已经是天空。沿同一方向求判别式 a*k² + 2*b*k + c = 0
        // 的第一个正根，只保留实际能看到的地平线弧段。
        const a = along * along - tangentSq * lenSq;
        const b = center * along;
        k = c / (Math.sqrt(Math.max(0, b*b - a*c)) - b);
        t = (center + k * along) / (1 + k*k*lenSq);
      }
      const hit = v.multiplyScalar(k).add(forward).multiplyScalar(t).add(camVec).normalize();
      minDot = Math.min(minDot, nadir.dot(hit));
      const lat = Math.asin(Math.max(-1, Math.min(1, hit.y))) / DEG;
      const lon = Math.atan2(-hit.z, hit.x) / DEG;
      const rel = ((lon - nadLon + 540) % 360) - 180;
      minLat = Math.min(minLat, lat);
      maxLat = Math.max(maxLat, lat);
      minLon = Math.min(minLon, rel);
      maxLon = Math.max(maxLon, rel);
    }
    // 接近极点时，采样点的经度可能跳过一整段经线，改用包住可见区域的球冠。
    const delta = Math.acos(minDot) * margin;
    if (Math.abs(nadLat) + delta / DEG >= 89.9) return { lat: nadLat, lon: nadLon, delta };
    return {
      lat: (minLat + maxLat) / 2,
      lon: ((nadLon + (minLon + maxLon) / 2 + 540) % 360) - 180,
      dLat: (maxLat - minLat) * margin / 2,
      dLon: (maxLon - minLon) * margin / 2
    };
  }

  update(st) {
    const next = surfaceWindow(this.coverage(st), st);
    const now = performance.now();
    const jdb = this.layers.get('dayNight') ? Math.round(st.jd * 500) : 0;
    // 允许暂时放大已有纹理，但不能让镜头看到网格边缘之外的空白。
    const uncovered = !coversFootprint(this.win, next);
    const needWindow = this._dirty || uncovered || !enoughResolution(this.win, next, st.busy);
    const em = this.earth;
    em.quality = st.busy ? 0.35 : 1;
    let waiting = needWindow;
    const due = now - this._lastBuild >= 48 && now - this._dirtyAt >= 75;
    if (needWindow && (!this.win || (uncovered && st.visible) || due)) {
      this.win = next;
      this._lastBuild = now;
      this._dirty = false;
      waiting = false;
      em.setWindow(next.cLon, next.cLat, next.tw, next.th, next.pxPerDeg);
      this.buildGeometry();
    }
    if (!st.visible) {
      // 在线程中提前准备预览，等镜头到达再合成一次地图。
      this.group.visible = false;
      if (!waiting && em.patchNeedsUpgrade()) em.startJob();
      this.busyState = true;
      return;
    }
    const timeMoved = jdb !== this._jdb && now - this._lastDyn >= 150;
    if (!waiting && (!this.group.visible || needWindow || em.patchReady || timeMoved || em.solarSourceChanged)) {
      this._lastDyn = now;
      this._jdb = jdb;
      em.render();
      this.mesh.material.uniforms.uLightWeight.value = em.orbitalLights;
      this.texture.needsUpdate = true;
    }
    this.busyState = waiting || em.patchBusy;
    this.place(st.q, st.earthPos);
  }

  /** 生成球面网格：顶点由经纬度在半径 R+SHELL 的球面上精确计算（相对窗口中心锚点的局部 ENU 坐标） */
  buildGeometry() {
    const w = this.win;
    // 子窗口 UV 内缩了半个像素。逆变换到全球经纬度纹理，跨日界线由 RepeatWrapping 处理。
    const u = w.degLon / (360 * (w.tw - 1)), v = w.degLat / (180 * (w.th - 1));
    this.mesh.material.uniforms.uLightUV.value.set(
      MAX_TEX * u, MAX_TEX * v, 0.5 + w.lonMin / 360 - 0.5*u, 0.5 + w.latMax / 180 - (MAX_TEX - 0.5)*v
    );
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
