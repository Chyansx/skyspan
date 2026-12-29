// 主控制器：跨尺度连续缩放、地球近地球面细节（始终为球体）、时间系统、交互
import * as THREE from 'three';
import { SolarScene } from '../render/SolarScene.js';
import { EarthDetail, EARTH_R, SHELL, earthFrame, dirEarth } from '../render/EarthDetail.js';
import { UI } from '../ui/UI.js';
import { paintPortraits } from '../ui/bodyRail.js';
import { AU, DEG, HALF_FOV } from '../data/constants.js';
import { BODY_BY_ID } from '../data/bodies.js';
import { figureExtent } from '../data/figures.js';
import { LAYERS, LayerManager } from '../data/layers.js';
import { CITIES, FEATURE_LABELS } from '../data/coastlines.js';
import { julianDate } from './astro.js';
import { lunarPhase } from './ephemeris.js';
import { earthQuat, earthQuatInv } from './orientation.js';
import { elevationAt, elevationLabel } from './terrain.js';

import { MIN_JD, MAX_JD, clampTime, wrapLongitude, wrapAngle, encodeView, readTime, readLayers, overviewLevel, portraitLayout, portraitPose, portraitDiameter } from './viewState.js';
import { LEVELS, SURFACE_RADIUS, MAX_DISTANCE, ENTER_HEIGHT, EXIT_HEIGHT, ZOOM_MIN, ZOOM_MAX,
  EARTH_RANGE, fmtDistance, fmtCoordinates, surfaceHeight, surfaceZoom, advanceZoom, viewSpan } from './scale.js';

// 影响地球二维贴图内容的地表图层：仅这些图层切换时才需重建球面细节窗口
const EARTH_LAYER_IDS = new Set(['coast', 'rivers', 'ice', 'roads', 'urban', 'graticule', 'elevation', 'dayNight']);

const REDUCE_MOTION = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export class App {
  static async create(canvas, context, progress) {
    const solar = new SolarScene(canvas, context);
    await solar.init(progress);
    const app = new App(solar);
    // 在首帧前提交跨尺度主路径的着色器，避免靠近时才同步编译。
    // 只准备太阳、地球和球面窗口，其他天体继续按需创建。
    for (const object of [solar.bodies.get('sun').root, solar.bodies.get('earth').root, app.detail.mesh]) {
      solar.renderer.compile(object, solar.camera, solar.scene);
    }
    await progress('正在渲染视图', 0.97);
    app.loop();
    return app;
  }

  constructor(solar) {
    this.sceneCanvas = solar.canvas;

    this.layers = new LayerManager((id, on) => this.onLayerChange(id, on));
    this.solar = solar;
    // 地球近地细节：EarthMap 渲染到离屏 Canvas 作为球面纹理，始终以球体呈现
    this._nadTmp = new THREE.Vector3();
    this.detail = new EarthDetail(this.layers, solar.bodies.get('earth').mat.uniforms);
    this.solar.scene.add(this.detail.group);
    this.earth = this.detail.earth;

    // distance 是轨道相机距天体中心的距离，distTarget 是缩放目标（见 zoomMeters）。
    this.cam = { target: new THREE.Vector3(0, 0, 0), distance: LEVELS.solar.distance, yaw: 0.55, pitch: 0.45, distTarget: null };
    this.camTrace = null;     // 3D 平滑飞行动画状态
    this.focusId = 'sun';
    this.jd = julianDate(new Date());
    this.playing = false;
    this.speed = 86400;       // 默认 1 天/秒
    this.earthBlend = 0;      // 近地目标状态：0=轨道 1=近地球面（两者都是球体）
    this.surfBlend = 0;       // 连续过渡系数：随时间向 earthBlend 缓动，驱动相机/基础球/云层/补丁的连续淡入淡出
    // 只有指定目的地的飞行需要混合两套位姿。滚轮越界时两侧的眼点已对齐，只需混合材质。
    this.blendFlight = false;
    this.surf = { lon: 108, lat: 30, zoom: 2.8, anchorX: null, anchorY: null, tilt: 0, heading: 0, trace: null };
    this.lastTime = performance.now();
    this._renderScale = 1;
    this._ftAvg = 16;
    this._adaptMs = 0;
    this._nextIdleFrame = 0;
    this._lastMotion = this.lastTime;
    this.keys = new Set();
    this.pointer = { down: false, x: 0, y: 0, moved: 0, button: 0, shift: false, id: -1, pointerType: 'mouse', multi: false };
    this.activePointers = new Set();
    this.pointerHoverX = -1e4; this.pointerHoverY = -1e4;
    this.hoverOnCanvas = false;
    this.panVel = { x: 0, y: 0, t: 0 };
    this.probe = null;        // 近地地表光标探针读数
    this.probePin = null;     // 单击时固定地理位置，移动镜头后重新投影
    this._pendingCity = null; // 搜索城市/地名：先飞到地球近景再落入目标
    this.reduceMotion = REDUCE_MOTION;
    this._probeTimer = 0;
    this._probeDir = new THREE.Vector3();
    this._probeC = new THREE.Vector3();
    this._probeHit = new THREE.Vector3();
    // 复用临时向量
    this._frame = { n: new THREE.Vector3(), east: new THREE.Vector3(), north: new THREE.Vector3() };
    this._gdir = new THREE.Vector3(); this._offset = new THREE.Vector3();
    this._target = new THREE.Vector3(); this._camPos = new THREE.Vector3(); this._look = new THREE.Vector3();
    this._earthPos = new THREE.Vector3(); this._tmpPos = new THREE.Vector3();
    // 过渡插值用：轨道/近地两套相机位姿
    this._northAxis = new THREE.Vector3(0,1,0);
    this._p1 = new THREE.Vector3(); this._d1 = new THREE.Vector3(); this._u1 = new THREE.Vector3();
    this._p2 = new THREE.Vector3(); this._d2 = new THREE.Vector3(); this._u2 = new THREE.Vector3();
    this._n1 = 1; this._f1 = 1; this._n2 = 1; this._f2 = 1;
    this._lv = new THREE.Vector3(); this._ltmp = new THREE.Vector3();

    this.ui = new UI({
      bodies: this.solar.bodies,
      onLevel: (k) => this.gotoLevel(k),
      onMoonView: () => this.toggleMoonView(),
      onZoom: factor => this.zoom(1 / factor),
      onZoomTo: metres => this.zoomTo(metres),
      onRecenter: () => this.recenter(),
      onCapture: () => this.saveImage(),
      getViewName: () => this.earthBlend
        ? '地表 · ' + document.getElementById('h-geo').textContent.split(' · ')[0]
        : document.getElementById('ic-name').textContent,
      getViewQuery: () => this.stableView(),
      onRestoreView: (params, message = '已返回收藏的视角') => {
        this.setPlaying(false);
        this.setReverse(false, true);
        this.applyDeepLink(params);
        this.ui.toast(message);
      },
      onTimeScrub: (v) => this.scrubTime(v),
      onPlay: (on) => this.setPlaying(on),
      onSpeed: (s) => { this.speed = s; },
      onSearch: (item) => this.searchTo(item),
      onLayer: (id, on) => this.layers.set(id, on),
      onLayersPreset: (mode) => this.applyLayerPreset(mode),
      onExitSurface: () => this.returnToOrbit(),
      onLabelClick: (id) => this.focus(id),
      onNow: () => this.jumpToNow(),
      onShare: () => this.shareView(),
      onTimeJump: (v) => this.jumpToDate(v),
      onStepDays: (d) => this.stepDays(d),
      onReverse: (on) => this.setReverse(on)
    });
    paintPortraits(this.solar.earthTex.image, this.solar.weather.image);
    this.ui.setSpeedActive(this.speed);
    this.ui.setPlaying(false);
    this.applyAllLayers();

    this.bindInput();
    this.resize();
    window.addEventListener('resize', () => this.resize());

    this.applyDeepLink(new URLSearchParams(location.search));
    this.updateCamera();
    this.lastTime = performance.now();
  }

  /** 一次性还原场景：直接打开、收藏与分享走同一条路径，不穿插自动飞行或修改时间。 */
  applyDeepLink(params) {
    const num = (key, fallback) => {
      const raw = params.get(key);
      return raw?.trim() && Number.isFinite(+raw) ? +raw : fallback;
    };
    this.jd = readTime(params, this.jd);
    this.solar.updatePositions(this.jd);
    this.cancelMotion();
    this.probePin = this.probe = null;
    this.ui.setProbe(null);
    this.earthBlend = this.surfBlend = 0;
    this.blendFlight = false;
    const view = params.get('view');
    const level = Object.hasOwn(LEVELS, view) ? LEVELS[view] : null;
    const focus = params.get('focus');
    const fallback = level?.focus || (params.has('dist') ? 'sun' : 'earth');
    const id = view === 'surface' ? 'earth' : this.solar.bodies.has(focus) ? focus : fallback;
    const rec = this.solar.bodies.get(id);
    const state = readLayers(params);
    // 新开的地球视角提供地形细节。旧链接和保存的图层组合保持原样。
    if (!focus && (!view || view === 'solar') && !params.has('dist') && !params.has('off')) state.elevation = true;
    const layer = this.bodyLayer(rec);
    // 旧式 ?focus=moon 自动启用卫星；显式 off 则按保存时的状态还原。
    if (layer && !(params.get('off') || '').split(',').includes(layer)) state[layer] = true;
    for (const [key, on] of Object.entries(state)) this.layers.set(key, on);
    this.selectBody(rec);
    const overview = level?.distance && (id === 'sun' || (id === level.focus && (!focus || params.has('dist') || params.has('fit'))));
    const pose = overview
      ? this.overviewPose(view, id)
      : portraitPose(rec.body, rec.root.position, innerWidth, innerHeight, this.jd);
    this.cam.target.copy(rec.root.position);
    const { min, max } = this.zoomLimits();
    if ((!params.has('dist') || params.get('fit') === '1') && view !== 'surface') {
      this.fitView = overview ? view : 'body';
    }
    // 旧链接自动取景的最小中心距是 10 km。仅保留这个初始构图，
    // 用户手动缩放后按原样保存距离，用彗核自身的轮廓限制镜头。
    const d = this.fitView ? Math.max(1e4,pose.distance) : num('dist', pose.distance);
    this.cam.distance = Math.max(min, Math.min(max, d > 0 ? d : pose.distance));
    this.cam.yaw = wrapAngle(num('yaw', pose.yaw));
    this.cam.pitch = this.clampPitch(num('pitch', pose.pitch));
    this.cam.fromEarth = id === 'moon' && params.get('from') === 'earth';
    if (this.cam.fromEarth) this.alignMoonView(this.cam);
    if (view === 'surface') {
      const city = CITIES.find(x => x.name === params.get('city'));
      Object.assign(this.surf, {
        lon: wrapLongitude(num('lon', city?.lon ?? 108)),
        lat: Math.max(-85, Math.min(85, num('lat', city?.lat ?? 30))),
        zoom: Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, num('zoom', 20))),
        tilt: Math.max(0, Math.min(1.2, num('tilt', 0))),
        heading: wrapAngle(num('heading', 0))
      });
      this.earthBlend = this.surfBlend = 1;
      this.detail.invalidate();
    }
    this.updateHUD();
  }

  stableView() {
    return this.camTrace || this.cam.distTarget != null || this.surf.trace || this.earthBlend !== this.surfBlend
      ? null : encodeView(this).toString();
  }

  buildShareURL() {
    const url = new URL(location.href);
    url.hash = '';
    url.search = encodeView(this).toString();
    return url.href;
  }

  shareView() {
    const query = this.stableView();
    if (!query) { this.ui.toast('镜头到达后就可以分享'); return; }
    if (location.protocol === 'file:') {
      // 单文件可以改名或发给他人。分享码不包含本机文件路径。
      const code = 'SkySpan?' + query;
      this.ui.copyText(code, '视角已复制，粘贴到 SkySpan 搜索框即可打开');
      return code;
    }
    const url = this.buildShareURL();
    // 即使浏览器拒绝剪贴板，地址栏和手动复制框中的链接也必须是当前视角。
    try { history.replaceState(null, '', url); } catch { /* 本地文件可能限制历史记录 */ }
    this.ui.copyText(url, '已复制当前视角链接');
    return url;
  }

  /** 跳转到 UTC 日期时间（datetime-local 字符串按 UTC 解释） */
  jumpToDate(v) {
    const str = /Z|[+-]\d\d:?\d\d$/.test(v) ? v : `${v}Z`;
    const d = new Date(str);
    if (isNaN(d.getTime())) { this.ui.toast('无效的日期时间'); return false; }
    const jd = julianDate(d);
    if (jd < MIN_JD || jd > MAX_JD) { this.ui.toast('时间范围：2000-01-01 至 2100-01-01 UTC'); return false; }
    this.jd = jd;
    this.ui.closeTimePop();
    this.ui.toast(`已跳转：${v.replace('T', ' ')} UTC`);
    return true;
  }

  stepDays(days) {
    this.jd = clampTime(this.jd + days);
    this.ui.toast(days > 0 ? '时间 +1 天' : '时间 −1 天');
  }

  setReverse(on, silent = false) {
    this.reverse = !!on;
    this.ui.setReverse(!!on);
    if (on && !this.playing) this.setPlaying(true);
    if (!silent) this.ui.toast(on ? '时间倒放' : '时间正放');
  }

  recenter() {
    if (this.earthBlend > 0.5) {
      this.cancelMotion();
      this.surf.tilt = this.surf.heading = 0;
      this.ui.toast('已朝北俯视');
    } else this.focus(this.focusId);
  }

  // 在渲染的同一任务内读取画布，无需常驻 preserveDrawingBuffer，也不会把浮层写进图片。
  saveImage() {
    if (this.solar.renderer.getContext().isContextLost()) {
      this.ui.toast('画面恢复后再试');
      return;
    }
    const body = this.earthBlend ? 'surface' : this.focusId;
    const stamp = encodeView(this).get('t').slice(0,19).replaceAll(':','-');
    this.solar.capture(blob => {
      if (!blob) { this.ui.toast('未能生成图片'); return; }
      const link = document.createElement('a');
      link.download = 'SkySpan-' + body + '-' + stamp + '.png';
      link.href = URL.createObjectURL(blob);
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
      this.ui.toast('图片已生成');
    });
  }

  resize() {
    const w = innerWidth, h = innerHeight;
    this._lastMotion = performance.now();
    this.solar.resize(w, h);
    this.frame = portraitLayout(w, h);
    if (this.fitView && !this.earthBlend) {
      const rec = this.solar.bodies.get(this.focusId);
      const pose = this.fitView === 'body'
        ? portraitPose(rec.body, rec.root.position, w, h)
        : this.overviewPose(this.fitView);
      if (this.camTrace) this.camTrace.to.distance = pose.distance;
      else this.cam.distance = pose.distance;
    }
    this.detail.invalidate();
  }

  // ---------- 图层 ----------
  applyAllLayers() {
    for (const l of LAYERS) {
      if (l.id.startsWith('ui')) continue;
      this.onLayerChange(l.id, this.layers.get(l.id));
    }
  }

  applyLayerPreset(mode) {
    if (mode === 'all') this.layers.all(true);
    else this.layers.reset();
    for (const l of LAYERS) this.ui.setLayerChecked(l.id, this.layers.get(l.id));
  }

  updateOrbitVisibility() {
    const orbitsOn = this.layers.get('orbits');
    for (const { line, body } of this.solar.orbitLines) {
      const layer = this.bodyLayer(this.solar.bodies.get(body.id));
      line.visible = orbitsOn && this.layers.get(layer);
    }
    const moonsOn = this.layers.get('moons') && this.layers.get('moonOrbits');
    for (const { line } of this.solar.moonOrbitLines) line.visible = moonsOn;
  }

  bodyLayer(rec) {
    return rec.isMoon ? 'moons' : { planet: 'planets', dwarf: 'dwarfs', minor: 'minor', comet: 'comets' }[rec.body.type];
  }

  onLayerChange(id, on) {
    const s = this.solar;
    switch (id) {
      case 'urban': s.bodies.get('earth').mat.uniforms.uUrban.value = on; break;
      case 'clouds': s.bodies.get('earth').mat.uniforms.uClouds.value = on; break;
      case 'dayNight': s.bodies.get('earth').mat.uniforms.uDayNight.value = on; break;
      case 'stars':      s.stars.visible = on; break;
      case 'asteroids':  if (s.asteroids) s.asteroids.visible = on; break;
      case 'kuiper':     if (s.kuiper) s.kuiper.visible = on; break;
      case 'orbits':
      case 'moonOrbits': this.updateOrbitVisibility(); break;
      case 'planets':
      case 'dwarfs':
      case 'minor':
      case 'moons':
      case 'comets':
        for (const rec of s.bodies.values()) {
          if (this.bodyLayer(rec) === id) rec.root.visible = on;
        }
        this.updateOrbitVisibility();
        break;
    }
    if (id.startsWith('ui')) this.ui.setUiVisible(id, on);
    else if (EARTH_LAYER_IDS.has(id)) this.detail.invalidate();
    this.ui.setLayerChecked(id, on);
  }

  // ---------- 输入 ----------
  isCanvasTarget(e) {
    return e.target === this.sceneCanvas || e.target === document.getElementById('app');
  }

  bindInput() {
    const app = document.getElementById('app');

    app.addEventListener('wheel', (e) => {
      // 光标悬停在天体标签上时也允许滚轮缩放（标签仅拦截点击聚焦）
      if (!this.isCanvasTarget(e) && !(e.target && e.target.closest && e.target.closest('.label'))) return;
      e.preventDefault();
      // 归一化不同 deltaMode（行/页滚轮），触控板与鼠标滚轮手感一致
      const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * innerHeight : e.deltaY;
      const f = Math.exp(Math.max(-320, Math.min(320, dy)) * 0.0012);
      this.zoom(f, e.clientX, e.clientY);
    }, { passive: false });

    // 双击：地表模式下以光标为锚点平滑放大；轨道模式下聚焦命中天体，未命中则拉近
    app.addEventListener('dblclick', (e) => {
      if (!this.isCanvasTarget(e)) return;
      e.preventDefault();
      if (this.earthBlend > 0.5) {
        this.zoom(1 / 2.4, e.clientX, e.clientY);
      } else if (!this.camTrace && this.bodyAt(e.clientX, e.clientY) === this.focusId) {
        this.zoom(0.64);
      } else if (!this.camTrace && !this.pickAt(e.clientX, e.clientY)) {
        this.zoom(0.55);
      }
    });

    app.addEventListener('contextmenu', (e) => { if (this.earthBlend > 0.5) e.preventDefault(); });

    app.addEventListener('pointerleave', () => { this.hoverOnCanvas = false; });
    app.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch') this.hoverOnCanvas = false;
      if (!this.isCanvasTarget(e)) return;
      this.activePointers.add(e.pointerId);
      if (this.activePointers.size > 1) {
        // 多指手势（双指缩放/倾斜）：取消单指拖拽与点击
        this.pointer.down = false;
        this.pointer.multi = true;
        this.pointer.x = e.clientX; this.pointer.y = e.clientY;
        this.panVel.x = 0; this.panVel.y = 0;
        app.classList.remove('dragging');
        return;
      }
      this.pointer = {
        down: true, x: e.clientX, y: e.clientY, moved: 0, button: e.button, shift: e.shiftKey,
        lastT: performance.now(), pointerType: e.pointerType || 'mouse', id: e.pointerId, multi: false
      };
      this.panVel.x = 0; this.panVel.y = 0; this.panVel.mode = null;
      if (this.earthBlend > 0.5) {
        // 新的按压解除上一次钉点，拖拽/单击后重新决定
        if (this.probePin) { this.probePin = null; this.ui.setProbe(null); }
      }
      app.classList.add('dragging');
      try { app.setPointerCapture(e.pointerId); } catch { /* 合成事件无捕获 */ }
    });

    app.addEventListener('pointermove', (e) => {
      if (this.activePointers.size > 1) return;
      this.pointerHoverX = e.clientX; this.pointerHoverY = e.clientY;
      this.hoverOnCanvas = e.pointerType !== 'touch' && this.isCanvasTarget(e);
      if (!this.pointer.down || e.pointerId !== this.pointer.id) return;
      const dx = e.clientX - this.pointer.x, dy = e.clientY - this.pointer.y;
      this.pointer.moved += Math.abs(dx) + Math.abs(dy);
      const now = performance.now();
      const dtm = Math.max(1, now - (this.pointer.lastT || now));
      this.pointer.lastT = now;
      this.pointer.x = e.clientX; this.pointer.y = e.clientY;
      // 记录拖拽速度（像素/毫秒）供松手后惯性衰减
      const vx = Math.max(-4, Math.min(4, dx / dtm)), vy = Math.max(-4, Math.min(4, dy / dtm));
      this.panVel.x += (vx - this.panVel.x) * 0.45;
      this.panVel.y += (vy - this.panVel.y) * 0.45;
      this.panVel.t = now;
      if (this.earthBlend > 0.5) {
        if (this.pointer.button === 2 || this.pointer.shift) {
          // 右键 / Shift 拖拽：绕目标点旋转并倾斜视角（可看到球面地平线弧度）
          this.panVel.mode = 'globeRotate';
          this.surf.heading -= dx * 0.004;
          this.surf.tilt = Math.max(0, Math.min(1.2, this.surf.tilt + dy * 0.004));
        } else {
          this.panVel.mode = 'panGlobe';
          this.panGlobe(dx, dy);
        }
      } else {
        this.panVel.mode = 'orbit';
        this.rotateOrbit(-dx * 0.005, dy * 0.005);
        this.cam.distTarget = this.afterZoom = null;
      }
    });

    app.addEventListener('pointerup', (e) => {
      this.activePointers.delete(e.pointerId);
      if (this.pointer.multi) {
        if (this.activePointers.size === 0) this.pointer.multi = false;
        this.pointer.down = false;
        this.panVel.x = 0; this.panVel.y = 0;
        app.classList.remove('dragging');
        return;
      }
      if (!this.pointer.down || (e.pointerId != null && this.pointer.id != null && e.pointerId !== this.pointer.id)) return;
      const wasClick = this.pointer.button === 0 && this.pointer.moved < 6;
      const idle = performance.now() - (this.panVel.t || 0);
      if (this.pointer.moved < 6 || idle > 90) { this.panVel.x = 0; this.panVel.y = 0; }
      this.pointer.down = false;
      app.classList.remove('dragging');
      if (wasClick) {
        if (this.earthBlend > 0.5) this.pinProbeAt(e.clientX, e.clientY);
        else this.pickAt(e.clientX, e.clientY);
      }
    });
    app.addEventListener('pointercancel', (e) => {
      this.activePointers.delete(e.pointerId);
      this.pointer.down = false;
      this.pointer.multi = false;
      this.panVel.x = 0; this.panVel.y = 0;
      app.classList.remove('dragging');
    });

    // 双指手势：捏合缩放（锚定中点）+ 双指拖动倾斜/旋转（移动端可看到地平线）
    let pinch = null;
    app.addEventListener('touchstart', (e) => {
      if (e.touches.length === 2 && this.isCanvasTarget(e)) {
        const [a, b] = e.touches;
        pinch = {
          d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) || 1,
          mx: (a.clientX + b.clientX) / 2, my: (a.clientY + b.clientY) / 2
        };
        this.pointer.multi = true;
        this.pointer.down = false;
        app.classList.remove('dragging');
      } else if (e.touches.length < 2) pinch = null;
    }, { passive: true });
    app.addEventListener('touchmove', (e) => {
      if (e.touches.length !== 2 || !pinch) return;
      const [a, b] = e.touches;
      const d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) || 1;
      const mx = (a.clientX + b.clientX) / 2, my = (a.clientY + b.clientY) / 2;
      const f = d / pinch.d;
      const dmx = mx - pinch.mx, dmy = my - pinch.my;
      pinch.d = d; pinch.mx = mx; pinch.my = my;
      if (Math.abs(f - 1) > 0.002) this.zoom(1 / f, mx, my);
      if (this.earthBlend > 0.5) {
        if (Math.abs(dmx) > 0.2) this.surf.heading -= dmx * 0.0045;
        if (Math.abs(dmy) > 0.2) this.surf.tilt = Math.max(0, Math.min(1.2, this.surf.tilt + dmy * 0.0045));
        this.panVel.x = 0; this.panVel.y = 0;
      } else {
        if (Math.hypot(dmx,dmy) > 0.2) this.rotateOrbit(-dmx * 0.004, dmy * 0.004);
      }
    }, { passive: true });
    const stopPinch = () => { pinch = null; };
    app.addEventListener('touchend', stopPinch, { passive: true });
    app.addEventListener('touchcancel', stopPinch, { passive: true });

    window.addEventListener('keydown', (e) => {
      if (e.defaultPrevented || e.isComposing || e.altKey || e.ctrlKey || e.metaKey || document.querySelector('dialog[open]')) return;
      const tag = e.target?.tagName;
      const k = e.key.toLowerCase();
      if (e.key === 'Escape') {
        if (this.ui.immersive) { this.ui.setImmersive(false); e.preventDefault(); return; }
        // 先关闭浮层面板/搜索建议；否则返回上一层
        if (this.ui.closeTopPanel && this.ui.closeTopPanel()) { e.preventDefault(); return; }
        if (this.earthBlend > 0.5) this.returnToOrbit(); else this.gotoLevel('solar');
        return;
      }
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag) || e.target?.isContentEditable) return;
      if (tag === 'BUTTON' && (k === 'enter' || k === ' ')) return;
      if (this.ui.activePanel && !['j','u'].includes(k)) return;
      if (e.repeat && [' ','u','f','r','j','c','t','enter'].includes(k)) return;
      this.keys.add(k);
      if (e.key === ' ') { e.preventDefault(); this.setPlaying(!this.playing); }
      else if (k === 'f') this.recenter();
      else if (k === 'p' && !e.repeat) this.saveImage();
      else if (k === 'r') { this.resetView(); }
      else if (k === '+' || k === '=') this.zoom(0.8);
      else if (k === '-') this.zoom(1.25);
      else if (k === 't') this.jumpToNow();
      else if (k === 'j') { e.preventDefault(); this.ui.openTimePop && this.ui.openTimePop(); }
      else if (k === 'u') { this.shareView(); }
      else if (k === 'enter') {
        e.preventDefault();
        if (this.earthBlend > 0.5) this.ui.restoreInfo();
        else this.focusCenter();
      }
      else if (k === 'c') {
        this.gotoLevel('surface');
      } else if (/^[0-9]$/.test(k)) this.focusByDigit(k);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()));
    const release = () => {
      this.keys.clear();
      this.activePointers.clear();
      this.pointer.down = this.pointer.multi = false;
      this.panVel.x = this.panVel.y = 0;
      this.hoverOnCanvas = false;
      app.classList.remove('dragging');
      pinch = null;
    };
    window.addEventListener('blur', release);
    document.addEventListener('visibilitychange', () => {
      this.lastTime = performance.now();
      if (document.hidden) release();
    });
  }

  /** 重置视角到全景并恢复默认朝向（先退出地表/层级过渡，再写入默认朝向，避免被 exitSurface 覆盖） */
  resetView() {
    this.panVel.x = 0; this.panVel.y = 0;
    this._pendingCity = null;
    this.gotoLevel('solar');
  }

  /** 当前聚焦天体的缩放上下限（米） */
  zoomLimits() {
    const rec = this.solar.bodies.get(this.focusId);
    // 给最远的轮廓点预留余量，三颗彗星也按各自尺寸决定最近距离。
    const min = rec ? rec.body.radius * Math.max(
      this.focusId === 'sun' ? 1.35 : 1.25, figureExtent(rec.body) * 1.08
    ) : 1e6;
    return { min, max: MAX_DISTANCE };
  }

  // 地球从全景到地表共享同一把尺，其他天体保留各自的安全近限。
  zoomMeters() {
    if (this.focusId !== 'earth') return this.cam.distance;
    return this.earthBlend ? surfaceHeight(this.surf.zoom) : this.cam.distance - SURFACE_RADIUS;
  }

  zoom(factor, px, py) {
    this.zoomTo((this.cam.distTarget ?? this.zoomMeters()) * factor, px, py);
  }

  zoomTo(metres, px = null, py = null) {
    if (!Number.isFinite(metres)) return;
    const earth = this.focusId === 'earth';
    const { min, max } = earth ? EARTH_RANGE : this.zoomLimits();
    const target = Math.max(min, Math.min(max, metres));
    this.fitView = this.camTrace = this._pendingCity = this.surf.trace = null;
    this.panVel.x = this.panVel.y = 0;
    this.cam.distTarget = target;
    this.afterZoom = null;
    if (this.cam.fromEarth && target > 2e8) this.cam.fromEarth = false;
    this.surf.anchorX = this.earthBlend ? px : null;
    this.surf.anchorY = this.earthBlend ? py : null;
  }

  updateZoomInertia(dt) {
    const target = this.cam.distTarget;
    if (target == null) return;
    const current = this.zoomMeters();
    const next = advanceZoom(current, target, dt);
    const c = this.surf;
    if (this.focusId !== 'earth') {
      this.cam.distance = next;
    } else if (this.earthBlend) {
      // 斜视放远时逐步回正，在进入轨道前对齐，不在交界处突然翻转北向。
      if (next > current) {
        const remaining = h => Math.min(1, Math.max(0, Math.log(EXIT_HEIGHT / h) / Math.log(8)));
        const ratio = remaining(next) / (remaining(current) || 1);
        c.tilt *= ratio;
        c.heading = wrapAngle(c.heading) * ratio;
      }
      if (next >= EXIT_HEIGHT && next > current) {
        this.exitSurface(next);
      } else {
        this.setSurfaceHeight(current, next);
      }
    } else {
      this.cam.distance = next + SURFACE_RADIUS;
      if (next <= ENTER_HEIGHT && next < current) this.enterSurface();
    }
    // 进出地表会取消旧飞行，剩余的滚轮或捏合路程仍属于本次缩放。
    this.cam.distTarget = next === target ? null : target;
    if (this.cam.distTarget == null && this.afterZoom) {
      const follow = this.afterZoom;
      this.afterZoom = null;
      follow();
    }
  }

  setSurfaceHeight(current, next) {
    const c = this.surf;
    if (c.anchorX != null && c.anchorY != null) {
      // 在屏幕中心的切平面上补偿锚点，比例取到网格的高度，扣除 20 m 球壳。
      const scale = 1 - next / current;
      this.shiftGround((innerWidth / 2 - c.anchorX) * scale, (innerHeight / 2 - c.anchorY) * scale, current);
      this.clampSurf();
    }
    c.zoom = surfaceZoom(next);
  }

  clampSurf() {
    const c = this.surf;
    c.lat = Math.max(-85, Math.min(85, c.lat));
    c.lon = wrapLongitude(c.lon);
  }

  /** 近地球面平移：按屏幕像素换算到当地地面米数（球面切向） */
  panGlobe(dx, dy) {
    const c = this.surf;
    this.cam.distTarget = this.afterZoom = null;
    const alt = surfaceHeight(c.zoom);
    this.shiftGround(dx, dy, alt);
    this.clampSurf();
    c.trace = null;
  }

  surfaceMetresPerPixel(alt = surfaceHeight(this.surf.zoom)) {
    return 2 * alt * Math.tan(HALF_FOV) / (innerHeight * Math.cos(this.surf.tilt));
  }

  // 在屏幕中心的地面切平面上换算拖拽量，与相机 heading、tilt 共用东西/南北基向量。
  shiftGround(dx, dy, alt) {
    const c = this.surf;
    const ct = Math.cos(c.tilt);
    const mpp = this.surfaceMetresPerPixel(alt);
    const dxm = -dx * mpp, dym = dy * mpp / ct;
    const ca = Math.cos(c.heading), sa = Math.sin(c.heading);
    const metersPerDeg = DEG * (EARTH_R + SHELL);
    c.lon += (dxm * ca - dym * sa) / (metersPerDeg * Math.cos(c.lat * DEG));
    c.lat += (dxm * sa + dym * ca) / metersPerDeg;
  }

  /** 近地飞行：经纬最短路径 + 缩放对数插值（含大跨度缩放时的拉远弧线） */
  surfFlyTo(lon, lat, zoom, dur = 1.15) {
    if (this.reduceMotion) dur *= 0.4;
    const c = this.surf;
    let d = lon - c.lon;
    while (d > 180) d -= 360;
    while (d < -180) d += 360;
    const z0 = c.zoom;
    this.cam.distTarget = this.afterZoom = null;
    const l0 = Math.log(z0), l1 = Math.log(zoom);
    // 从最小缩放（已是最远全景）放大时不再先拉远，避免中途跌出 ZOOM_MIN；其余大跨度放大带拉远弧线
    const arc = (l1 > l0 && l0 > Math.log(3.0)) ? -Math.min(1.7, Math.abs(l1 - l0) * 0.34 + 0.16) : 0;
    c.trace = {
      from: { lon: c.lon, lat: c.lat, zoom: z0, logZoom: l0 },
      to: { lon: c.lon + d, lat, zoom, logZoom: l1 },
      arc, t: 0, dur
    };
  }

  updateSurfTrace(dt) {
    const c = this.surf, tr = c.trace;
    if (!tr) return;
    tr.t += dt / tr.dur;
    const t = Math.min(1, tr.t);
    // Quintic ease-in-out：起步/收尾更柔和
    const e = t < 0.5 ? 16 * t * t * t * t * t : 1 - Math.pow(-2 * t + 2, 5) / 2;
    const { from, to } = tr;
    c.lon = ((from.lon + (to.lon - from.lon) * e + 540) % 360) - 180;
    c.lat = from.lat + (to.lat - from.lat) * e;
    const logZ = from.logZoom + (to.logZoom - from.logZoom) * e + (tr.arc || 0) * Math.sin(Math.PI * t);
    c.zoom = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, Math.exp(logZ)));
    if (t >= 1) {
      c.trace = null;
      c.lon = ((to.lon + 540) % 360) - 180;
      c.lat = to.lat;
      c.zoom = to.zoom;
    }
  }

  // 目标跨度大于当前视野时先拉远，再跨越两地。端点附近目标位移随视距缩小，
  // 避免地月/行星间跳转时近景已飞走、下一个天体还没有进入视野。
  flyToCam(target, pose, dur, followId) {
    const from = { ...this.cam, target: this.cam.target.clone() };
    // 正在播放时起点也要跟随原天体；若中途改道，则从当下镜头继续。
    const source = [...this.solar.bodies.values()].find(b => b.root.position.equals(from.target));
    this.camTrace = {
      from, to: pose, followId, source, t: 0, dur: this.reduceMotion ? 0.12 : dur,
      span: from.target.distanceTo(target)
    };
  }

  updateCamTrace(dt) {
    const tr = this.camTrace;
    if (!tr) return;
    const { from, to, followId } = tr;
    tr.t = Math.min(1, tr.t + dt / tr.dur);
    const t = tr.t;
    const e = t * t * (3 - 2 * t);
    const dest = this.solar.bodies.get(followId).root.position;
    if (tr.source) from.target.copy(tr.source.root.position);
    const span = tr.source ? from.target.distanceTo(dest) : tr.span;
    const peak = Math.max(from.distance, to.distance, span * 1.65);
    const a = Math.log(peak / from.distance);
    const b = Math.log(peak / to.distance);
    const split = a / (a + b || 1);
    let distance, travel;
    if (e < split) {
      const u = e / split;
      distance = from.distance * Math.exp(a * u);
      travel = e * distance / peak;
    } else {
      const u = split === 1 ? 1 : (e - split) / (1 - split);
      distance = peak * Math.exp(-b * u);
      travel = 1 - (1 - e) * distance / peak;
    }
    this.cam.target.lerpVectors(from.target, dest, travel);
    this.cam.distance = t === 1 ? to.distance : distance;
    this.cam.yaw = from.yaw + wrapAngle(to.yaw - from.yaw) * e;
    this.cam.pitch = from.pitch + (to.pitch - from.pitch) * e;
    if (t === 1) {
      this.camTrace = null;
      this.cam.yaw = to.yaw;
    }
  }

  /** 当前轨道相机对应的星下点 + 等价 zoom */
  orbitNadir() {
    const cp = Math.cos(this.cam.pitch);
    // 相机相对地心的世界方向（MIN_JD 赤道）→ 地球固连系（完整岁差章动 + 恒星时）
    const wd = this._nadTmp.set(cp * Math.sin(this.cam.yaw), Math.sin(this.cam.pitch), cp * Math.cos(this.cam.yaw));
    wd.applyQuaternion(earthQuatInv(this.jd));
    const lat = Math.asin(Math.max(-1, Math.min(1, wd.y))) / DEG;
    let lon = Math.atan2(-wd.z, wd.x) / DEG;
    lon = ((lon + 540) % 360) - 180;
    const zoom = THREE.MathUtils.clamp(surfaceZoom(this.cam.distance - SURFACE_RADIUS), ZOOM_MIN, ZOOM_MAX);
    return { lon, lat: Math.max(-85, Math.min(85, lat)), zoom };
  }

  enterSurface(lon = null, lat = null, zoom = null) {
    this.cancelMotion();
    const wasOrbit = this.earthBlend < 0.5;
    this.earthBlend = 1;
    this.focusId = 'earth';
    this.blendFlight = zoom != null;
    const nad = this.orbitNadir();
    if (lon == null || lat == null) { lon = nad.lon; lat = nad.lat; }
    lat = Math.max(-85, Math.min(85, lat));
    if (zoom === null) zoom = nad.zoom;
    this.surf.tilt = 0; this.surf.heading = 0;
    if (wasOrbit) {
      // 从轨道视角进入：先把近地相机放到当前星下点，再飞向目标（保持球体且视觉连续）
      this.surf.lon = nad.lon; this.surf.lat = nad.lat; this.surf.zoom = nad.zoom; this.surf.trace = null;
      if (lon !== nad.lon || lat !== nad.lat || Math.abs(zoom - nad.zoom) > 0.01) this.surfFlyTo(lon, lat, zoom);
    } else {
      this.surfFlyTo(lon, lat, zoom);
    }
    this.ui.setInfo(BODY_BY_ID.earth);
    this.ui.setActiveLevel('surface');
    this.probePin = null; this.probe = null; this.ui.setProbe(null);
  }

  // 离开地表时先沿原路径拉远，再交给跨天体飞行。用户的新输入可以随时接管。
  returnToOrbit(follow) {
    const earth = this.solar.bodies.get('earth');
    const home = portraitPose(earth.body, earth.root.position, innerWidth, innerHeight);
    this.zoomTo(home.distance - SURFACE_RADIUS);
    this.afterZoom = follow ?? (() => { this.fitView = 'body'; });
  }

  exitSurface(height) {
    this.blendFlight = false;
    this.earthBlend = 0;
    const earthPos = this.solar.getWorldPosition('earth', this._tmpPos);
    const c = this.surf;
    // 轨道相机对准当前星下点，进出无缝衔接（地固经纬度经完整地球定向转到世界方向）
    const wd = dirEarth(c.lon, c.lat, this._nadTmp).applyQuaternion(earthQuat(this.jd));
    this.cam.target.copy(earthPos);
    this.cam.distance = SURFACE_RADIUS + height;
    this.cam.yaw = Math.atan2(wd.x, wd.z);
    this.cam.pitch = Math.atan2(wd.y, Math.hypot(wd.x, wd.z));
    this.surf.tilt = this.surf.heading = 0;
    this.probePin = null; this.probe = null; this.ui.setProbe(null);
    this._pendingCity = null;
    this.ui.setActiveLevel('earth');
    this.ui.setInfo(BODY_BY_ID.earth);
  }

  /** 同一拾取规则用于鼠标、触摸与键盘，不让被图层隐藏或相机背后的天体拦截操作。 */
  bodyAt(px, py, tolerance = 22, exact = true) {
    if (this.surfBlend > 0.002) return null;
    const cam = this.solar.camera;
    const p = this._ltmp;
    const meshes = [];
    let best = null, bestD = tolerance;
    for (const [id, rec] of this.solar.bodies) {
      if (!rec.root.visible || (!rec.mesh.visible && !rec.glow?.visible && !this.ui.labelVisible(id))) continue;
      p.copy(rec.root.position).project(cam);
      if (p.z > 1 || p.z < -1 || Math.abs(p.x) > 1 || Math.abs(p.y) > 1) continue;
      if (exact && rec.mesh.visible) meshes.push(rec.mesh);
      const x = (p.x * 0.5 + 0.5) * innerWidth;
      const y = (-p.y * 0.5 + 0.5) * innerHeight;
      const d = Math.hypot(x - px, y - py);
      if (d < bestD) { bestD = d; best = id; }
    }
    if (meshes.length) {
      const ray = new THREE.Raycaster();
      ray.setFromCamera({x: px / innerWidth * 2 - 1, y: 1 - py / innerHeight * 2}, cam);
      const hit = ray.intersectObjects(meshes, false)[0];
      if (hit) return hit.object.userData.body.id;
    }
    return best;
  }

  pickAt(px, py) {
    const id = this.bodyAt(px, py);
    if (!id) return false;
    if (id !== this.focusId || this.cam.distance / BODY_BY_ID[id].radius > 20) this.focus(id);
    return true;
  }

  // 地表允许到南北纬 85°。在 J2000 坐标里按同一个纬度限制旋转，
  // 这样拉远、分享和再次靠近时不会把极区位置截到 1.45 弧度（83.1°）。
  clampPitch(pitch) {
    if (this.focusId !== 'earth') return THREE.MathUtils.clamp(pitch, -1.45, 1.45);
    const axis = this._nadTmp.copy(this._northAxis).applyQuaternion(earthQuat(this.jd));
    // sin(纬度) = dot(相机方向, 真北) = k sin(pitch + offset)。
    const horizontal = axis.x * Math.sin(this.cam.yaw) + axis.z * Math.cos(this.cam.yaw);
    const offset = Math.atan2(horizontal, axis.y);
    const limit = Math.asin(Math.min(1, Math.sin(85 * DEG) / Math.hypot(horizontal, axis.y)));
    return THREE.MathUtils.clamp(pitch, -limit - offset, limit - offset);
  }

  // 键盘、鼠标和触屏手动旋转都会接管当前镜头，不与飞行动画或向地跟随争用角度。
  rotateOrbit(yaw, pitch) {
    if (this.camTrace) this.fitView = null;
    this.camTrace = this._pendingCity = null;
    this.cam.fromEarth = false;
    this.cam.yaw += yaw;
    this.cam.pitch = this.clampPitch(this.cam.pitch + pitch);
  }

  // 保持近景距离，光轴与地心至月心的方向平行。上方指向赤道北极的投影。
  alignMoonView(pose) {
    const v = this.solar.bodies.get('moon').moonData.vec;
    pose.yaw = Math.atan2(-v.x,-v.z);
    pose.pitch = Math.atan2(-v.y,Math.hypot(v.x,v.z));
  }

  toggleMoonView() {
    if (this.focusId !== 'moon') return;
    if (this.cam.fromEarth) {
      this.cam.fromEarth = false;
      this.ui.toast('已恢复自由视角');
      return;
    }
    this.cancelMotion();
    const rec = this.solar.bodies.get('moon');
    const pose = portraitPose(rec.body,rec.root.position,innerWidth,innerHeight,this.jd);
    this.cam.fromEarth = true;
    this.fitView = 'body';
    this.alignMoonView(pose);
    this.flyToCam(rec.root.position,pose,0.72,'moon');
    this.ui.toast('已对准地球一侧，拖动可自由旋转');
  }

  cancelMotion() {
    this.cam.fromEarth = false;
    this.panVel.x = this.panVel.y = 0;
    this.camTrace = this.cam.distTarget = this.afterZoom = this._pendingCity = null;
    this.surf.trace = null;
    this.surf.anchorX = this.surf.anchorY = null;
    this.fitView = null;
  }

  selectBody(rec) {
    const { body, isMoon } = rec;
    this.focusId = body.id;
    this.solar.setFocus(body.id);
    this.ui.setInfo(isMoon ? { ...body, type: 'moon' } : body, {
      parentName: BODY_BY_ID[body.parent]?.name
    });
  }

  focus(id) {
    const rec = this.solar.bodies.get(id);
    if (!rec) return;
    if (this.earthBlend > 0.5) return this.returnToOrbit(() => this.focus(id));
    this.cancelMotion();
    const layer = this.bodyLayer(rec);
    if (layer) this.layers.set(layer, true);
    this.selectBody(rec);
    const pose = portraitPose(rec.body, rec.root.position, innerWidth, innerHeight, this.jd);
    this.fitView = 'body';
    this.flyToCam(rec.root.position, pose, 1.45, id);
  }

  overviewPose(key, id = this.focusId) {
    const distance = LEVELS[key].distance * this.frame.overviewScale;
    if (id === 'earth') {
      const earth = this.solar.bodies.get('earth');
      const { yaw, pitch } = portraitPose(earth.body, earth.root.position, innerWidth, innerHeight, this.jd);
      return { distance, yaw, pitch };
    }
    return { distance, yaw: 0.55, pitch: 0.36 };
  }

  gotoLevel(key) {
    if (key === 'surface') {
      if (this.earthBlend > 0.5) return;
      this.layers.set('planets', true);
      this.layers.set('elevation', true);
      this.layers.set('places', true);
      if (this.focusId === 'earth' && !this.camTrace && this.cam.distance < 5e7) {
        const nad = this.orbitNadir();
        this.enterSurface(nad.lon, nad.lat, 9);
      } else {
        this.flyToSurface({ zoom: 9 });
      }
      return;
    }
    if (key === 'earth') { this.focus('earth'); return; }
    if (!Object.hasOwn(LEVELS, key)) return;
    if (this.earthBlend > 0.5) return this.returnToOrbit(() => this.gotoLevel(key));
    this.cancelMotion();
    const id = LEVELS[key].focus;
    if (id === 'earth') this.layers.set('planets', true);
    const rec = this.solar.bodies.get(id);
    this.selectBody(rec);
    this.fitView = key;
    this.flyToCam(rec.root.position, this.overviewPose(key), 1.45, id);
  }

  flyToSurface(destination) {
    this.cancelMotion();
    this.layers.set('planets', true);
    if (this.earthBlend > 0.5) {
      this.enterSurface(destination.lon, destination.lat, destination.zoom);
      return;
    }
    const rec = this.solar.bodies.get('earth');
    this.selectBody(rec);
    this._pendingCity = destination;
    const pose = portraitPose(rec.body, rec.root.position, innerWidth, innerHeight, this.jd);
    if (destination.lon != null && destination.lat != null) {
      const dir = dirEarth(destination.lon, destination.lat).applyQuaternion(earthQuat(this.jd));
      pose.yaw = Math.atan2(dir.x, dir.z);
      pose.pitch = Math.asin(dir.y);
    }
    this.flyToCam(rec.root.position, pose, 1.12, 'earth');
  }

  /** 时间跳回当前时刻 */
  jumpToNow() {
    this.jd = julianDate(new Date());
    this.ui.toast('已回到当前时刻');
  }

  searchTo(item) {
    if (item.kind === 'body') this.focus(item.data.id);
    else {
      const { lon, lat } = item.data;
      this.layers.set(item.kind === 'place' ? 'places' : 'cities', true);
      this.layers.set('elevation', true);
      this.flyToSurface({ lon, lat, zoom: item.kind === 'place' ? 60 : 120 });
    }
  }

  // ---------- 时间 ----------
  setPlaying(on) {
    this.playing = on;
    this.ui.setPlaying(on);
  }

  scrubTime(v) {
    this.jd = MIN_JD + v * (MAX_JD - MIN_JD);
  }

  // ---------- 每帧 ----------
  // 时间暂停后仍有缓慢的云层和星光。仅在镜头停稳、地形就绪后降低刷新率。
  shouldRender(now) {
    const moving = this.playing || this.pointer.down || this.keys.size ||
      this.camTrace || this.cam.distTarget != null || this.panVel.x || this.panVel.y ||
      this.surfBlend !== this.earthBlend || this.surf.trace ||
      (this.surfBlend && this.detail.busyState);
    if (moving) this._lastMotion = now;
    if (now - this._lastMotion < 360) {
      const wasIdle = this._nextIdleFrame !== 0;
      this._nextIdleFrame = 0;
      // 跳过有意等待的时间和切回前台的第一帧。
      if (!wasIdle && moving) this.adaptResolution(now - this.lastTime);
      this.solar.setRenderScale(this._renderScale);
      return true;
    }
    if (now + 1 < this._nextIdleFrame) return false;
    const interval = 1000 / (this.surfBlend || this.reduceMotion ? 12 : 24);
    this._nextIdleFrame = Math.max(this._nextIdleFrame + interval, now + interval * 0.5);
    this.solar.setRenderScale(1);
    return true;
  }

  adaptResolution(ms) {
    if (ms <= 0) return;
    // 单次着色器编译和加载不应决定分辨率。持续慢帧仍能累积到降档阈值。
    ms = Math.min(75, ms);
    this._ftAvg += (ms - this._ftAvg) * 0.07;
    const slow = this._ftAvg > 32;
    const fast = this._ftAvg < 21;
    if ((!slow && !fast) || (slow && this._adaptMs > 0) || (fast && this._adaptMs < 0)) {
      this._adaptMs = 0;
    }
    if (slow) this._adaptMs -= ms;
    if (fast) this._adaptMs += ms;
    if (this._adaptMs < -950 || this._adaptMs > 1800) {
      this._renderScale = slow ? Math.max(0.6, this._renderScale * 0.84) : Math.min(1, this._renderScale * 1.12);
      this._adaptMs = 0;
    }
  }

  loop() {
    const now = performance.now();
    // 页面隐藏：暂停时间推进/渲染（rAF 本身也会被节流），回到前台后时间不跳变
    requestAnimationFrame(() => this.loop());
    if (document.hidden || this.contextLost) {
      this.lastTime = now;
      this._nextIdleFrame = now;
      return;
    }
    if (!this.shouldRender(now)) return;
    const rawDt = Math.max(0.1, now - this.lastTime);
    const dt = Math.min(0.05, rawDt / 1000);
    this.lastTime = now;
    const elapsed = Math.min(rawDt / 1000, 1);
    if (this.playing) {
      this.jd += ((this.reverse ? -this.speed : this.speed) * elapsed) / 86400;
      if (this.jd > MAX_JD) this.jd = this.reverse ? MAX_JD : MIN_JD;
      if (this.jd < MIN_JD) this.jd = this.reverse ? MIN_JD : MAX_JD;
    }

    this.solar.updatePositions(this.jd);

    // 惯性：拖拽松手后的滑行 + 键盘轨道导航
    this.updatePanInertia(dt);
    if (this.earthBlend < 0.5) {
      const yaw = Number(this.keys.has('arrowright') || this.keys.has('d')) - Number(this.keys.has('arrowleft') || this.keys.has('a'));
      const pitch = Number(this.keys.has('arrowup') || this.keys.has('w')) - Number(this.keys.has('arrowdown') || this.keys.has('s'));
      if (yaw || pitch) this.rotateOrbit(yaw * dt * 0.9, pitch * dt * 0.9);
    } else {
      // 地表模式键盘导航：方向键/WASD 平移地表，Q/E 调整倾斜视角
      let px = 0, py = 0;
      if (this.keys.has('arrowleft') || this.keys.has('a')) px += dt * 460;
      if (this.keys.has('arrowright') || this.keys.has('d')) px -= dt * 460;
      if (this.keys.has('arrowup') || this.keys.has('w')) py += dt * 460;
      if (this.keys.has('arrowdown') || this.keys.has('s')) py -= dt * 460;
      if (px || py) this.panGlobe(px, py);
      if (this.keys.has('q')) this.surf.tilt = Math.max(0, this.surf.tilt - dt * 0.75);
      if (this.keys.has('e')) this.surf.tilt = Math.min(1.2, this.surf.tilt + dt * 0.75);
    }

    this.updateZoomInertia(dt);
    const flightDt = Math.min(0.3, elapsed);
    if (this.cam.fromEarth) this.alignMoonView(this.camTrace?.to || this.cam);
    this.updateCamTrace(flightDt);
    // 搜索城市/地名：先到地球近景，飞行结束后再进入地表
    if (this._pendingCity && this.earthBlend < 0.5 && !this.camTrace) {
      const pc = this._pendingCity;
      this._pendingCity = null;
      this.enterSurface(pc.lon, pc.lat, pc.zoom);
    }
    // 相机按帧推进，避免纹理首次上传或后台切回时跳过整段降落。仿真时钟仍按实际时间走。
    this.updateSurfBlend(dt);
    if (this.earthBlend > 0.5) this.updateSurfTrace(dt);
    if (this.earthBlend < 0.5 && !this.camTrace) {
      this.cam.target.copy(this.solar.bodies.get(this.focusId).root.position);
    }
    this.updateCamera();
    this.solar.setFocus(this.focusId);
    this.solar.update(this.jd, this.solar.camera.position, dt);
    this.earth.jd = this.jd;
    // 高程补丁异步分帧推进（每帧 ≤ ~7 ms，避免高倍重建阻塞主线程）
    this.earth.stepPatch(7);

    this._hoverTimer = (this._hoverTimer || 0) + dt;
    if (this._hoverTimer > 0.08) { this._hoverTimer = 0; this.updateHover(); }
    this.updateProbe(dt);

    // 从轨道降落时只预取目的地的高程。中途画面使用现有的地球球体，
    // 不为镜头掠过的每一个缩放级别绘制、上传一张新地图。
    const visible = this.detail.mesh.material.uniforms.uFade.value > 0;
    if (this.earthBlend || visible) {
      const target = this.surfBlend < 1 && this.surf.trace ? this.surf.trace.to : this.surf;
      const alt = surfaceHeight(target.zoom);
      this.detail.update({
        lon: wrapLongitude(target.lon), lat: target.lat, alt, visible,
        tilt: this.surf.tilt, heading: this.surf.heading,
        aspect: innerWidth / innerHeight, w: innerWidth, h: innerHeight,
        jd: this.jd, q: earthQuat(this.jd),
        earthPos: this.solar.getWorldPosition('earth', this._earthPos),
        busy: this.pointer.down || !!this.surf.trace || !!this.camTrace || this.cam.distTarget != null ||
              (this.surfBlend > 0.002 && this.surfBlend < 0.998)
      });
    } else if (this.detail.group.visible) {
      this.detail.group.visible = false;
    }
    this.solar.render();

    this.updateHUD();
    this.updateLabels();
  }

  /** 拖拽松手后的惯性滑行（轨道旋转 / 地表平移 / 地表倾斜），指数衰减 */
  updatePanInertia(dt) {
    if (this.pointer.down) return;
    const v = this.panVel;
    const sp = Math.hypot(v.x, v.y);
    if (sp < 0.02 || !v.mode) { if (sp < 0.02) { v.x = 0; v.y = 0; } return; }
    const dx = v.x * dt * 1000, dy = v.y * dt * 1000;
    if (v.mode === 'panGlobe' && this.earthBlend > 0.5) {
      this.panGlobe(dx, dy);
    } else if (v.mode === 'globeRotate' && this.earthBlend > 0.5) {
      this.surf.heading -= dx * 0.004;
      this.surf.tilt = Math.max(0, Math.min(1.2, this.surf.tilt + dy * 0.004));
    } else if (v.mode === 'orbit' && this.earthBlend < 0.5) {
      this.rotateOrbit(-dx * 0.005, dy * 0.005);
      this.cam.distTarget = this.afterZoom = null;
    } else {
      v.x = 0; v.y = 0; return;
    }
    const decay = Math.exp(-dt * 5.2);
    v.x *= decay; v.y *= decay;
  }

  /** 单击地表固定球面交点。再次单击可以重新选点。 */
  pinProbeAt(px, py) {
    if (this.earthBlend < 0.5) return;
    this.probePin = this.sampleSurface(px, py);
    this.pointerHoverX = px; this.pointerHoverY = py;
    this.hoverOnCanvas = true;
    // 下一帧同时投影读数和地名，轻点时也不必等到空闲刷新间隔结束。
    this._probeTimer = 1;
    this._nextIdleFrame = 0;
  }

  updateProbe(dt) {
    this._probeTimer += dt;
    if (!this.probePin && this._probeTimer < 0.066) return;
    this._probeTimer = 0;
    const clear = () => {
      if (this.probe) { this.probe = null; this.ui.setProbe(null); }
    };
    if (!this.earthBlend || this.surfBlend < 0.9 || this.pointer.down) return clear();
    const pin = this.probePin;
    let x = this.pointerHoverX, y = this.pointerHoverY;
    if (pin) {
      const center = this._probeC.copy(this.solar.bodies.get('earth').root.position).sub(this.solar.sceneShift);
      const p = this.projectSurface(pin, center, earthQuat(this.jd));
      if (!p) return clear();
      x = (1 + p.x) * innerWidth / 2;
      y = (1 - p.y) * innerHeight / 2;
    } else if (!this.hoverOnCanvas || !this.ui.canHoverMap(x, y)) return clear();
    const sample = pin || this.sampleSurface(x, y);
    if (!sample) return clear();
    const { lon, lat, elevation, lake, land, ice } = sample;
    const coords = fmtCoordinates(lon, lat, this.surfaceMetresPerPixel());
    const text = `${elevationLabel(elevation, lake, land, ice)} · ${coords}`;
    this.probe = { ...sample, pinned: !!pin };
    this.ui.setProbe({ text, x, y, pinned: !!pin });
  }

  // 对同一地表球壳求交。首次点击后沿用这一位置，缩放时不会重新测到别处。
  sampleSurface(px, py) {
    if (!this.solar.sceneShift || px < 0 || px >= innerWidth || py < 0 || py >= innerHeight) return null;
    const cam = this.solar.camera;
    const dir = this._probeDir.set(
      (px / innerWidth) * 2 - 1,
      -(py / innerHeight) * 2 + 1,
      0.5
    ).unproject(cam).sub(cam.position).normalize();
    // 相机在相机相对渲染坐标系的原点；地心 = 地球世界坐标 - 场景平移量
    const c = this._probeC.copy(this.solar.bodies.get('earth').root.position).sub(this.solar.sceneShift);
    const R = SURFACE_RADIUS;
    // 射线 origin=0：|t·dir - c|² = R²
    const b = -dir.dot(c);
    const cc = c.lengthSq() - R * R;
    const disc = b * b - cc;
    if (disc <= 0) return null;
    const t = -b - Math.sqrt(disc);
    if (t <= 0) return null;
    const hit = this._probeHit.copy(dir).multiplyScalar(t).sub(c).normalize();
    // 世界方向 -> 地球固连（逆地球定向：IAU 2006/2000B + 恒星时）-> 地理经纬度
    hit.applyQuaternion(earthQuatInv(this.jd));
    const lat = Math.asin(Math.max(-1, Math.min(1, hit.y))) / DEG;
    const lon = wrapLongitude(Math.atan2(-hit.z, hit.x) / DEG);
    return { lon, lat, ...elevationAt(lon, lat) };
  }

  // 地名与固定测点共用同一可见性规则，剔除球背和视口之外的点。
  projectSurface(point, center, q) {
    const p = dirEarth(point.lon, point.lat, this._lv).applyQuaternion(q);
    if (p.dot(center) > -SURFACE_RADIUS) return null;
    p.multiplyScalar(SURFACE_RADIUS).add(center).project(this.solar.camera);
    return Math.abs(p.x) <= 1 && Math.abs(p.y) <= 1 && Math.abs(p.z) <= 1 ? p : null;
  }

  /** 轨道相机位姿（结果写入 _p1/_d1/_u1/_n1/_f1，不直接应用） */
  orbitPose() {
    const { distance, yaw, pitch, target } = this.cam;
    const cp = Math.cos(pitch);
    this._p1.set(
      target.x + distance * cp * Math.sin(yaw),
      target.y + distance * Math.sin(pitch),
      target.z + distance * cp * Math.cos(yaw)
    );
    this._d1.set(target.x - this._p1.x, target.y - this._p1.y, target.z - this._p1.z).normalize();
    this._u1.copy(this._northAxis);
    if (this.focusId === 'earth') {
      // 靠近地球时预先对齐当日真极轴。J2000 北极与它有岁差，直接切换会让地图旋转。
      const mix = THREE.MathUtils.smoothstep(distance - SURFACE_RADIUS, EXIT_HEIGHT, 2 * EXIT_HEIGHT);
      if (mix < 1) this._u1.applyQuaternion(earthQuat(this.jd)).lerp(this._northAxis, mix);
    }
    this._n1 = Math.max(0.05, distance * 1e-5);
    this._f1 = Math.max(distance * 60, 2e12);
  }

  updateOrbitCamera() {
    this.solar.setSceneShift(null);
    this.orbitPose();
    const c = this.solar.camera;
    c.fov = 48;
    c.position.copy(this._p1);
    c.up.copy(this._u1);
    c.lookAt(this.cam.target);
    c.near = this._n1;
    c.far = this._f1;
    c.updateProjectionMatrix();
  }

  /** 近地相机位姿（结果写入 _p2/_d2/_u2/_n2/_f2 与 _camPos/_target/_gdir，不直接应用） */
  globePose() {
    const earthPos = this.solar.getWorldPosition('earth', this._earthPos);
    const frame = earthFrame(this.surf.lon, this.surf.lat, earthQuat(this.jd), this._frame);
    const alt = surfaceHeight(this.surf.zoom);
    const tilt = this.surf.tilt, heading = this.surf.heading;
    const ct = Math.cos(tilt), st = Math.sin(tilt);
    // 相机所在的地面方位（heading=0：相机位于目标正南，朝北看）
    this._gdir.copy(frame.north).multiplyScalar(-Math.cos(heading)).addScaledVector(frame.east, Math.sin(heading));
    this._offset.copy(frame.n).multiplyScalar(ct).addScaledVector(this._gdir, st);
    const d = alt / Math.max(0.22, ct);
    this._target.copy(earthPos).addScaledVector(frame.n, EARTH_R + SHELL);
    this._camPos.copy(this._target).addScaledVector(this._offset, d);
    this._p2.copy(this._camPos);
    this._d2.copy(this._target).sub(this._camPos);
    this._u2.copy(this._gdir).multiplyScalar(-1);
    const horizonDist = Math.sqrt(Math.max(1, (EARTH_R + alt) * (EARTH_R + alt) - EARTH_R * EARTH_R));
    this._n2 = Math.max(0.12, Math.min(50, alt * 0.004));
    this._f2 = Math.max(1e6, horizonDist * 3);
  }

  applyGlobePose() {
    this.solar.setSceneShift(this._camPos);
    const c = this.solar.camera;
    c.fov = 48;
    c.position.set(0, 0, 0);
    c.up.copy(this._u2);
    this._look.copy(this._d2);
    c.lookAt(this._look);
    c.near = this._n2;
    c.far = this._f2;
    c.updateProjectionMatrix();
  }

  /** 近地球面相机：以球面目标点为锚，按高度/倾角/方位放置相机，场景整体相机相对化 */
  updateGlobeCamera() {
    this.globePose();
    this.applyGlobePose();
  }

  /**
   * 轨道↔近地连续过渡：两套相机位姿按 surfBlend 插值（位置/朝向线性、near/far 对数），
   * 基础球淡出，球面细节补丁淡入。
   */
  updateBlendCamera(b) {
    this.orbitPose();
    this.globePose();
    const e = THREE.MathUtils.smootherstep(b, 0, 0.7);
    const p = this._camPos.copy(this._p1).lerp(this._p2, e);
    const dir = this._d1.lerp(this._d2.normalize(), e).normalize();
    const up = this._u1.lerp(this._u2, e).normalize();
    const near = Math.exp(Math.log(this._n1) + (Math.log(this._n2) - Math.log(this._n1)) * e);
    const far = Math.exp(Math.log(this._f1) + (Math.log(this._f2) - Math.log(this._f1)) * e);
    this.solar.setSceneShift(p);
    const c = this.solar.camera;
    c.fov = 48;
    c.position.set(0, 0, 0);
    c.up.copy(up);
    c.lookAt(dir);
    c.near = near;
    c.far = far;
    c.updateProjectionMatrix();
  }

  updateCamera() {
    const b = this.surfBlend;
    const pose = this.blendFlight ? b : this.earthBlend;
    if (pose >= 0.999) this.updateGlobeCamera();
    else if (pose <= 0.001) this.updateOrbitCamera();
    else this.updateBlendCamera(pose);
    // 镜头抵达地表相机后再叠加地图，避免途中露出局部纹理的矩形边缘。
    const fade = THREE.MathUtils.smoothstep(b, 0.7, 1);
    // 快速反向滚动时按实际视距收回网格，避免已超出窗口仍遮住底球。
    const extent = this.earthBlend || this.blendFlight ? 1 :
      1 - THREE.MathUtils.smoothstep(this.cam.distance - SURFACE_RADIUS, EXIT_HEIGHT, 2 * EXIT_HEIGHT);
    // 长距离缩放可能在定时淡入结束前已接近山脉。按实际高度提前显露矢量地表，
    // 避免低分辨率的整球纹理一直放大到百米视野。跨目标飞行仍等镜头对齐。
    const byHeight = this.earthBlend && !this.blendFlight
      ? 1 - THREE.MathUtils.smoothstep(this.zoomMeters(), 1.2e6, 3.6e6) : 0;
    this.applyEarthFade(Math.max(fade, byHeight) * extent);

    // 保持镜头光轴指向天体，通过偏轴投影为上下两侧的导航控件留白。
    // 全景按视野大小逐渐留出导航区，地表恢复居中投影。
    const c = this.solar.camera;
    const w = innerWidth, h = innerHeight;
    const ratio = this.cam.distance / BODY_BY_ID[this.focusId].radius;
    const framing = (this.earthBlend ? 0 : 1 - b) * (1 - THREE.MathUtils.smoothstep(ratio, 10, 45))
                  * THREE.MathUtils.smoothstep(ratio, this.focusId === 'earth' ? 2.55 : 1.45, 3.2);
    const wide = (1 - b) * THREE.MathUtils.smoothstep(this.cam.distance, 1e10, 1e11);
    const dy = this.ui.immersive || !this.layers.get('uiLevels') ? 0 : (framing + wide) * this.frame.dy;
    if (dy) {
      const v = c.view;
      if (!v?.enabled || v.offsetY !== -dy || v.width !== w || v.height !== h) {
        c.setViewOffset(w, h, 0, -dy, w, h);
      }
    } else if (c.view?.enabled) c.clearViewOffset();
    c.updateMatrixWorld();
  }

  // 底球保持实色，地图在上层渐显。两层同时半透明会在过渡中露出星空。
  applyEarthFade(b) {
    const earth = this.solar.bodies.get('earth').mat;
    earth.uniforms.uFade.value = 1 - b;
    // 过渡时也由底球写入深度，挡住背面大气。地图本身覆盖在球体上。
    const patch = this.detail.mesh.material;
    patch.transparent = b < 1;
    patch.depthTest = b === 1;
    patch.uniforms.uFade.value = b;
  }

  updateSurfBlend(dt) {
    if (this.surfBlend === this.earthBlend) return;
    const duration = this.surf.trace?.dur ?? (this.reduceMotion ? 0.22 : 0.74);
    const step = dt / duration;
    this.surfBlend = this.earthBlend
      ? Math.min(1, this.surfBlend + step)
      : Math.max(0, this.surfBlend - step);
  }

  updateHUD() {
    const d = this.cam.distance;
    const fov = 2 * d * Math.tan(HALF_FOV) * innerWidth / innerHeight;
    const metres = this.zoomMeters();
    const span = viewSpan(metres / (this.earthBlend ? Math.cos(this.surf.tilt) : 1), innerWidth, innerHeight);
    const surface = this.blendFlight ? this.surfBlend > 0.5 : !!this.earthBlend;

    const levelKey = surface ? 'surface' :
      overviewLevel(d, this.frame.overviewScale) || (this.focusId === 'earth' ? 'earth' : null);

    let levelName;
    if (surface) levelName = metres >= 1e5 ? '近地空间' : metres >= 1e4 ? '高空' : '地表';
    else if (levelKey === 'earth') levelName = metres > 1e8 ? '地月空间' : '地球近景';
    else if (levelKey) levelName = LEVELS[levelKey].name;
    else levelName = this.solar.bodies.get(this.focusId)?.isMoon ? '卫星近景' : this.focusId === 'sun' ? '恒星近景' : '天体近景';

    let geo = '', solar = '';
    if (surface) {
      const c = this.surf;
      const mpp = this.surfaceMetresPerPixel();
      this.ui.setMapScale(mpp, c.heading);
      const lonNorm = wrapLongitude(c.lon);
      const mppTxt = mpp >= 1000 ? `${(mpp / 1000).toFixed(mpp >= 10000 ? 0 : 1)} km/px`
        : `${mpp.toFixed(mpp >= 10 ? 0 : mpp >= 1 ? 1 : 2)} m/px`;
      // 当地视太阳时 + 太阳高度角（真实时刻）
      if (this.jd != null) {
        const ss = this.earth.solarState(this.jd);
        if (ss) {
          let dh = ((lonNorm - ss.lon) / 15 + 12) % 24;
          if (dh < 0) dh += 24;
          const hh = Math.floor(dh), mm = Math.floor((dh - hh) * 60);
          const la = c.lat * Math.PI / 180, dec = ss.lat * Math.PI / 180;
          const dLon = (lonNorm - ss.lon) * Math.PI / 180;
          const sunAlt = Math.asin(Math.max(-1, Math.min(1, Math.sin(la) * Math.sin(dec) + Math.cos(la) * Math.cos(dec) * Math.cos(dLon))));
          solar = `视太阳时 ${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')} · ☀ ${(sunAlt * 180 / Math.PI).toFixed(0)}°`;
        }
      }
      geo = `${fmtCoordinates(lonNorm, c.lat, mpp)} · ${mppTxt}`;
    }

    const body = BODY_BY_ID[this.focusId];
    this.ui.setHUD({
      level: levelName,
      fov: fmtDistance(span),
      target: body ? body.name : this.focusId,
      // 盘面超出默认取景范围时只给界面边缘加深底色，不影响场景、照片和分享参数。
      closeUp: !surface && !!body && 2 * body.radius * innerWidth > fov * portraitDiameter(body, this.frame),
      geo, solar,
      metres, zoomTarget: this.cam.distTarget, range: this.focusId === 'earth' ? EARTH_RANGE : this.zoomLimits(),
      frame: this.frame, body,
      surface
    });
    this.ui.setActiveLevel(levelKey);
    this.ui.setTime(this.jd);
    this.ui.setRefine(surface && this.detail.busyState);

    // 只在资料展开时更新轨道小图和实时读数。
    const rec = this.solar.bodies.get(this.focusId);
    if (this.ui.activePanel?.id === 'detail-panel' && rec) {
      const p = rec.root.position;
      const earth = this.solar.bodies.get('earth').root.position;
      const sun = this.focusId === 'sun';
      const parent = rec.isMoon ? this.solar.bodies.get(rec.body.parent) : null;
      const solar = ((sun ? earth.length() : p.length()) / AU).toFixed(3) + ' AU';
      const live = sun ? '距地球 ' + solar : '距太阳 ' + solar +
        (this.focusId !== 'earth' ? ' · 距地球 ' + fmtDistance(p.distanceTo(earth)) : '');
      const phase = rec.moonData ? lunarPhase(rec.moonData, earth) : null;
      const parentDist = parent ? '距' + parent.body.name + ' ' + fmtDistance(p.distanceTo(parent.root.position)) + ' · ' : '';
      this.ui.setInfoLive(parentDist + live, this.jd, phase, this.cam.fromEarth);
    }
  }

  // 细节网格上的文字会在倾斜或高纬度时变形。标注直接投影到屏幕，
  // 以地平线剔除背面，按距视野中心的距离避让，并复用天体标签的键盘与指针事件。
  updateSurfaceLabels() {
    const cities = this.layers.get('cities'), places = this.layers.get('places');
    if (!cities && !places) { this.ui.updateLabels([]); return; }
    const { camera, sceneShift } = this.solar;
    const center = this._ltmp.copy(this.solar.bodies.get('earth').root.position).sub(sceneShift);
    const q = earthQuat(this.jd);
    const items = [];
    for (const group of [CITIES, FEATURE_LABELS]) {
      const city = group === CITIES;
      if (city ? !cities : !places) continue;
      for (const point of group) {
        const p = this.projectSurface(point, center, q);
        if (!p) continue;
        const x = (1 + p.x) * innerWidth / 2;
        const y = (1 - p.y) * innerHeight / 2;
        items.push({
          id: (city ? 'city:' : 'place:') + point.name, name: point.name, x, y,
          distance: Math.hypot(p.x * camera.aspect, p.y),
          cls: city ? 'city' : 'geography', point: true
        });
      }
    }
    items.sort((a,b) => a.distance - b.distance);
    this.ui.updateLabels(items);
  }

  updateLabels() {
    if (this.surfBlend > 0.995 && this.earthBlend) { this.updateSurfaceLabels(); return; }
    if (this.surfBlend > 0.002 || this.earthBlend > 0.5 || !this.layers.get('bodyLabels')) { this.ui.updateLabels([]); return; }
    const cam = this.solar.camera;
    const items = [];
    const logD = Math.log10(this.cam.distance);
    const p = this._lv;
    const camSpace = this._ltmp;

    for (const [id, rec] of this.solar.bodies) {
      const t = rec.body.type;
      if (this.cam.distance < BODY_BY_ID[this.focusId].radius * 18 && id !== this.focusId && !rec.mesh.visible) continue;
      if (this.cam.distance < 4e9 && id !== this.focusId && rec.body.parent !== this.focusId) continue;
      const isMoon = !!rec.isMoon;
      if (isMoon) {
        if (!this.layers.get('moons') || logD > 9.4) continue;
      } else if (t === 'planet') { if (!this.layers.get('planets')) continue; }
      else if (t === 'dwarf') { if (!this.layers.get('dwarfs')) continue; }
      else if (t === 'minor') { if (!this.layers.get('minor')) continue; }
      else if (t === 'comet') { if (!this.layers.get('comets')) continue; }

      p.copy(rec.root.position);
      camSpace.copy(p).applyMatrix4(cam.matrixWorldInverse);
      if (camSpace.z >= 0) continue;      // 相机后方
      const v = p.project(cam);
      if (v.z > 1) continue;
      if (v.x < -1.1 || v.x > 1.1 || v.y < -1.1 || v.y > 1.1) continue;
      const isFocus = id === this.focusId;
      // 近景图像本身就是目标。去掉球面中央的重复文字和从行星背面穿出的标注。
      const focused = this.solar.bodies.get(this.focusId);
      const radius = focused.body.radius;
      if (!this.camTrace && this.cam.distance < radius * 28) {
        if (isFocus) continue;
        const limb = radius / Math.sqrt(this.cam.distance ** 2 - radius ** 2) / Math.tan(HALF_FOV);
        const ox = cam.view?.enabled ? 2 * cam.view.offsetX / innerWidth : 0;
        const oy = cam.view?.enabled ? 2 * cam.view.offsetY / innerHeight : 0;
        if (Math.hypot((v.x + ox) * cam.aspect, v.y - oy) <= limb && -camSpace.z > this.cam.distance) continue;
      }
      const x = (v.x * 0.5 + 0.5) * innerWidth;
      const y = (-v.y * 0.5 + 0.5) * innerHeight;
      items.push({
        id,
        name: rec.body.name, x, y,
        opacity: isFocus ? 1 : (isMoon ? 0.82 : 0.92),
        cls: isMoon ? 'moon' : id === 'earth' ? 'earth' : id === 'sun' ? 'sun' : t === 'dwarf' ? 'dwarf' : t === 'minor' ? 'minor' : t === 'comet' ? 'comet' : ''
      });
    }
    // 内行星挤在日面光斑里时，中央亮点标注太阳。独立分辨后恢复目标优先。
    const star = items.find(item => item.id === 'sun');
    const focus = items.find(item => item.id === this.focusId);
    const unresolved = star && focus && Math.hypot(focus.x-star.x,focus.y-star.y) < 21;
    const first = unresolved ? 'sun' : this.focusId;
    items.sort((a,b) => Number(b.id === first) - Number(a.id === first));
    this.ui.updateLabels(items);
  }

  /** 键盘 Enter：聚焦画面中心附近最近的天体（120 px 内） */
  focusCenter() {
    const id = this.bodyAt(innerWidth/2, innerHeight/2, 120);
    if (id) this.focus(id);
  }

  /** 数字键快捷聚焦：0 太阳 1-8 行星（水金地火木土天海） 9 地球 */
  focusByDigit(d) {
    const order = ['sun', 'mercury', 'venus', 'earth', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'earth'];
    const id = order[+d];
    if (this.solar.bodies.has(id)) this.focus(id);
  }

  /** 悬停天体：最近投影点容差 24px，显示名称提示 + pointer 光标 */
  updateHover() {
    if (this.earthBlend > 0.5) {
      this.ui.setHover(null);
      this.sceneCanvas.style.cursor = this.pointer.down ? 'grabbing' : 'crosshair';
      return;
    }
    if (this.pointer.down) { this.ui.setHover(null); this.sceneCanvas.style.cursor = 'grabbing'; return; }
    const id = this.hoverOnCanvas && !this.camTrace && !this.ui.activePanel
      ? this.bodyAt(this.pointerHoverX, this.pointerHoverY, 22, false) : null;
    const show = id && (id !== this.focusId || this.cam.distance > BODY_BY_ID[id].radius * 20);
    this.sceneCanvas.style.cursor = show ? 'pointer' : '';
    this.ui.setHover(show ? { name: BODY_BY_ID[id].name, x: this.pointerHoverX, y: this.pointerHoverY } : null);
  }

  getTime() { return this.jd; }
}
