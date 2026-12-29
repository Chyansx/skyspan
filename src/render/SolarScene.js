// Three.js 场景：天体球体（程序化/贴图着色）、轨道线、卫星、小行星带、柯伊伯带、真实亮星背景
// 坐标：Three.js Y-up 赤道坐标系（X 春分点，Y 北天极，Z = -Y_赤道），单位米
import * as THREE from 'three';
import {
  SUN, PLANETS, MOONS, DWARF_PLANETS, MINOR_BODIES, COMETS,
  ASTEROID_BELT, KUIPER_BELT
} from '../data/bodies.js';
import { getStars, bvToRGB } from '../data/stars.js';
import { AU, DEG, J2000 } from '../data/constants.js';
import { orbitPosition, sampleOrbit, mulberry32, raDecToVec, rotationAngle, eclipticToThree } from '../core/astro.js';
import { earthQuat, orientPole } from '../core/orientation.js';
import { ephemeris, moonGeocentric } from '../core/ephemeris.js';
import { iauOrientation, hasIAU } from '../core/rotation.js';
import {
  PLANET_VERT, PLANET_FRAG, GLOW_FRAG,
  RING_VERT, RING_FRAG, STARS_VERT, STARS_FRAG, TAIL_FRAG,
  BELT_VERT, BELT_FRAG
} from '../shaders/planet.glsl.js';
import { buildEarthTextures } from './earthTexture.js';
import { bodySeed } from '../core/random.js';
import { BASINS, BODY_UIDS, FIGURES, GIANT_AXES } from '../data/figures.js';
import { BodyShadow, shadowUniforms } from './bodyShadow.js';
import { bodyGeometry } from './figures.js';
import { ringUniforms } from './rings.js';
import { sampleLunarOrbit } from './lunarOrbit.js';
import { loadHeightGrid } from '../core/elevationLoader.js';
import { RELIEF } from '../data/elevation.js';
import { buildImpactTexture, buildSkyTextures } from './skyTextures.js';
import { HAZE_FRAG } from '../shaders/cloudDecks.glsl.js';
import { EARTH_FRAG, CLOUD_FRAG, ATMOSPHERE_FRAG } from '../shaders/earth.glsl.js';

const UP = new THREE.Vector3(0, 1, 0);
// 云层高度是视觉近似。几何壳与地面向日投影共用半径比。
const CLOUD_RADIUS = 1.002;

// 星空与远景光点的裁剪坐标可达 10^15 米。部分软件光栅器在插值 UV 时
// 会丢失 1/w 的精度，露出三角形边界。先按米保存对数深度，再把齐次
// 坐标的四个分量统一换算成 AU，不改变屏幕位置、透视关系和遮挡。
function projectSkyInAU(shader) {
  const depth = '#include <logdepthbuf_vertex>';
  shader.vertexShader = shader.vertexShader.replace(depth,
    `${depth}\n gl_Position /= ${AU.toFixed(1)};`);
}

// RG8 高位与低位分别插值后再还原为千米。局部格网在一张纹理内自下向上排列。
function heightScale({ quant, min }) {
  return new THREE.Vector3(255*16*quant,15*quant,min).multiplyScalar(.001);
}

function heightTexture(data, width, height, wrap = false) {
  const map = new THREE.DataTexture(data,width,height,THREE.RGFormat);
  if (wrap) map.wrapS = THREE.RepeatWrapping;
  map.generateMipmaps = true;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}

function typeOf(body) {
  if (body.type === 'comet') return 8;
  if (['europa','enceladus','ganymede','dione','miranda','ariel','triton','titania'].includes(body.id)) return 9;
  if (body.id === 'io') return 10;
  if (body.id === 'titan') return 11;
  if (body.id === 'pluto') return 12;
  if (body.id === 'sun') return 4;
  if (body.id === 'earth') return 3;
  if (body.id === 'venus') return 6;
  if (body.id === 'mars') return 7;
  if (['jupiter', 'saturn'].includes(body.id)) return 1;
  if (['uranus', 'neptune'].includes(body.id)) return 2;
  return 0;
}

// 可见霾层的渲染外界和散射色。高度为相对平均半径的视觉近似，外缘逐渐透明。
const HAZES = {
  venus:   [.044, .981,.816,.565],
  mars:    [.036, .721,.405,.246],
  jupiter: [.014, .703,.766,.84],
  saturn:  [.028, .85,.746,.571],
  uranus:  [.028, .501,.743,.811],
  neptune: [.026, .301,.607,.852],
  titan:   [.142, .683,.651,.599],
  pluto:   [.081, .152,.339,.569]
};

export class SolarScene {
  constructor(canvas, context) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({
      canvas, context,
      logarithmicDepthBuffer: true
    });
    this.renderer.setClearColor(0x04060c, 1);
    this._dpr = Math.min(devicePixelRatio || 1, 2);
    this._renderScale = 1;
    this.renderer.setPixelRatio(this._dpr);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(48, 1, 1e-3, 1e14);
    this.startTime = performance.now();

    this.bodies = new Map();       // id -> rec
    this.impactCache = new Set();
    this.impactPending = 0;
    this.orbitLines = [];          // { line, body, base }
    this.moonOrbitLines = [];      // { line, body, base }
    this.focusOrbit = 'sun';       // 当前聚焦天体：其轨道线平滑高亮
    // 近地相机相对渲染：场景整体平移 -cameraWorldPos，使近地顶点坐标保持在小量级（float32 精度）
    this.sceneShift = null;
    this._tmp = new THREE.Vector3();
    this._tmpQ = new THREE.Quaternion();
    this._tmpV = new THREE.Vector3();
    this._tailBasis = new THREE.Matrix4();
    this._tailSide = new THREE.Vector3();
    this._tailNormal = new THREE.Vector3();
  }

  async init(progress) {
    await progress('正在生成云层和星空', 0.16);
    const [{ weather, dust }, { map, lights }] = await Promise.all([
      buildSkyTextures(),
      buildEarthTextures(this.renderer.capabilities.getMaxAnisotropy(), progress)
    ]);
    this._glowTex = this.makeGlowTexture();
    this.earthTex = map;
    this.earthLights = lights;
    this.weather = weather;

    await progress('正在定位天体', 0.91);
    this.buildStars(dust);
    this.buildBodies();
    this.buildMoons();
    for (const rec of this.bodies.values()) {
      const haze = HAZES[rec.body.id];
      if (haze) rec.atmosphere = this.buildShell(rec, 1 + haze[0], HAZE_FRAG, true);
    }
    this.buildBelts();
    this.buildOrbits();
    this.resize();
  }

  /** 生成径向渐变光晕贴图（远处小天体在星空中更易辨认） */
  makeGlowTexture() {
    const c = document.createElement('canvas');
    c.width = 64; c.height = 64;
    const g = c.getContext('2d');
    const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grd.addColorStop(0, 'rgba(255,255,255,1)');
    grd.addColorStop(0.16, 'rgba(255,255,255,1)');
    grd.addColorStop(0.24, 'rgba(255,255,255,.42)');
    grd.addColorStop(0.5, 'rgba(255,255,255,.18)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 64, 64);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  /** 星空：真实亮星（Hipparcos/YBSC 星表）+ 程序化暗星 + 银河带 */
  buildStars(galaxy) {
    const pos = [], col = [], size = [], twk = [];
    const R = 1e12;

    // 1) 真实恒星（Yale BSC5 全表 9096 颗，J2000 赤经/赤纬/星等/B-V 色指数）
    const cat = getStars();
    for (let i = 0; i < cat.length; i += 4) {
      const ra = cat[i], dec = cat[i + 1], mag = cat[i + 2], bv = cat[i + 3];
      const v = raDecToVec(ra, dec);
      pos.push(v.x * R, v.y * R, v.z * R);
      const rgb = bvToRGB(bv);
      const b = Math.max(0.02, Math.min(1, (6.6 - mag) / 8.0));
      const lum = 0.16 + 0.84 * Math.pow(b, 0.85);
      col.push(rgb[0] * lum, rgb[1] * lum, rgb[2] * lum);
      size.push(1.95 + b * b * 7.2);
      twk.push(mag < 2.2 ? 0.05 : 0.22);
    }

    // 2) 程序化暗星（按光谱色分布）
    const rnd = mulberry32(424242);
    const palette = [
      [0.72, 0.82, 1.0], [0.95, 0.95, 1.0], [1.0, 0.95, 0.82],
      [1.0, 0.82, 0.62], [1.0, 0.70, 0.50], [0.80, 0.86, 0.98]
    ];
    const N = 23000;
    for (let i = 0; i < N; i++) {
      const u = rnd() * 2 - 1, th = rnd() * Math.PI * 2;
      const s = Math.sqrt(1 - u * u);
      pos.push(R * s * Math.cos(th), R * u, R * s * Math.sin(th));
      const p = palette[(rnd() * palette.length) | 0];
      const b = 0.25 + Math.pow(rnd(), 3) * 0.75;
      col.push(p[0] * b, p[1] * b, p[2] * b);
      size.push(1.45 + Math.pow(rnd(), 5) * 2.35);
      twk.push(0.5 + rnd() * 0.5);
    }

    // 3) 银河带：沿银道面聚集的暗星
    const gp = raDecToVec(12.86, 27.13);                    // 银河北极
    const e1 = new THREE.Vector3().crossVectors(gp, UP).normalize();
    const e2 = new THREE.Vector3().crossVectors(gp, e1).normalize();
    const NB = 14000;
    for (let i = 0; i < NB; i++) {
      const l = rnd() * Math.PI * 2;
      const b = (rnd() + rnd() + rnd() - 1.5) * 0.22;        // ±19° 高斯近似
      const cb = Math.cos(b), sb = Math.sin(b);
      const x = cb * (Math.cos(l) * e1.x + Math.sin(l) * e2.x) + sb * gp.x;
      const y = cb * (Math.cos(l) * e1.y + Math.sin(l) * e2.y) + sb * gp.y;
      const z = cb * (Math.cos(l) * e1.z + Math.sin(l) * e2.z) + sb * gp.z;
      pos.push(x * R, y * R, z * R);
      const b2 = 0.14 + rnd() * 0.28;
      col.push(0.82 * b2, 0.86 * b2, 1.0 * b2);
      size.push(1.2 + rnd() * 1.1);
      twk.push(0.3 + rnd() * 0.5);
    }

    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aColor', new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute('aSize', new THREE.Float32BufferAttribute(size, 1));
    g.setAttribute('aTwinkle', new THREE.Float32BufferAttribute(twk, 1));
    const m = new THREE.ShaderMaterial({
      vertexShader: STARS_VERT,
      fragmentShader: STARS_FRAG,
      uniforms: { uTime: { value: 0 }, uRatio: { value: this._dpr } },
      // 不设 transparent：归入不透明队列并借 renderOrder=-10 最先绘制，随后天体的不透明片元覆盖星空
      transparent: false,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending
    });
    this.stars = new THREE.Points(g, m);
    this.stars.renderOrder = -10;        // 星空最先绘制（不参与对数深度缓冲，避免被天体遮挡错误）
    this.stars.frustumCulled = false;
    const dust = new THREE.Mesh(
      new THREE.SphereGeometry(R, 64, 32),
      new THREE.MeshBasicMaterial({
        map: galaxy, side: THREE.BackSide, depthTest: false, depthWrite: false
      })
    );
    dust.material.onBeforeCompile = projectSkyInAU;
    dust.renderOrder = -11;
    dust.quaternion.setFromUnitVectors(UP, new THREE.Vector3(gp.x, gp.y, gp.z));
    this.stars.add(dust);
    this.scene.add(this.stars);
  }

  makeMaterial(body) {
    const isEarth = body.id === 'earth';
    const type = typeOf(body);
    const c = new THREE.Color(body.color ?? 0x999999);
    const c2 = c.clone().offsetHSL(0.02, -0.06, type === 1 ? 0.20 : 0.12);
    if (type === 0) { c.convertLinearToSRGB(); c2.convertLinearToSRGB(); }
    const uniforms = {
      uSunDir: { value: new THREE.Vector3() },
      uTime: { value: 0 },
      uRadius: { value: body.radius }
    };
    const spec = RELIEF[body.id];
    if (spec) {
      const { detail } = spec;
      uniforms.uHeights = { value: null };
      uniforms.uHeightScale = { value: heightScale(spec) };
      uniforms.uResolution = { value: new THREE.Vector2(spec.w,spec.h) };
      uniforms.uDetail = { value: null };
      uniforms.uDetailScale = { value: heightScale(detail.quant ? detail : spec) };
      uniforms.uSites = { value: detail.sites.map(([lon,lat,ppd]) =>
        new THREE.Vector4(lon/360+.5,lat/180+.5,360*ppd/detail.w,180*ppd/detail.h)) };
      uniforms.uTerrain = { value: 0 };
    }
    const irregular = !spec && !!FIGURES[body.id];
    if (irregular) Object.assign(uniforms,shadowUniforms());
    const dawn = body.id === 'ceres' || body.id === 'vesta';
    if ([0,9,12].includes(type) && !dawn) Object.assign(uniforms, {uImpact: {value: null}, uRelief: {value: 0}});
    if (type === 0 && !spec) uniforms.uBasin = { value: new THREE.Vector4(...(BASINS[body.id] || [0,0,0,0])) };
    if (isEarth) Object.assign(uniforms, {
      uMap: { value: this.earthTex }, uLights: { value: this.earthLights },
      uWeather: { value: this.weather }, uClouds: { value: true },
      uCloudRadius: { value: CLOUD_RADIUS }, uUrban: { value: true },
      uDayNight: { value: true }, uFade: { value: 1 }
    });
    else Object.assign(uniforms, {
      uColor: { value: c }, uColor2: { value: c2 },
      uAtmo: { value: new THREE.Color().fromArray(HAZES[body.id] ?? [0,0,0,0], 1) },
      uPole: { value: UP.clone() },
      uSeed: { value: 100 * mulberry32(bodySeed(body.id))() },
      uId: { value: BODY_UIDS[body.id] }
    });
    if (HAZES[body.id]) {
      const axes = GIANT_AXES[body.id];
      uniforms.uAxes = { value: axes ? new THREE.Vector2(...axes).multiplyScalar(1000/body.radius) : new THREE.Vector2(1,1) };
      uniforms.uDetached = { value: body.id === 'titan' };
    }
    return new THREE.ShaderMaterial({
      name: isEarth ? 'Earth' : 'Planet' + type,
      vertexShader: PLANET_VERT, fragmentShader: isEarth ? EARTH_FRAG : PLANET_FRAG,
      defines: {
        BODY_TYPE: type, MEASURED: !!spec, SITES: spec?.detail.sites.length ?? false,
        DAWN: dawn, RINGED: !!body.ring, AXIAL_UV: irregular
      }, uniforms
    });
  }

  buildShell(rec, scale, fragmentShader, glow = false) {
    const mat = new THREE.ShaderMaterial({
      vertexShader: PLANET_VERT, fragmentShader,
      uniforms: { ...rec.mat.uniforms, uShell: { value: scale } },
      transparent: true, depthWrite: false,
      side: glow ? THREE.BackSide : THREE.FrontSide,
      blending: glow ? THREE.AdditiveBlending : THREE.NormalBlending
    });
    const mesh = new THREE.Mesh(rec.mesh.geometry, mat);
    mesh.scale.setScalar(rec.body.radius * scale);
    mesh.renderOrder = glow ? 2 : 1;
    rec.mesh.parent.add(mesh);
    return mesh;
  }

  buildBodies() {
    const all = [SUN, ...PLANETS, ...DWARF_PLANETS, ...MINOR_BODIES, ...COMETS];
    for (const body of all) {
      const root = new THREE.Group();
      const rec = { body, root };
      // 转轴倾角：有 IAU 模型的天体由 tilt 四元数指向真实极轴；地球用完整 IAU 2006/2000B 定向
      const tilt = new THREE.Group();
      const iau = hasIAU(body.id) || body.id === 'earth';
      if (!iau) tilt.rotation.z = (body.tilt || 0) * DEG;
      root.add(tilt);

      const mat = this.makeMaterial(body);
      const mesh = new THREE.Mesh(bodyGeometry(body), mat);
      mesh.scale.setScalar(body.radius);
      mesh.userData.body = body;
      tilt.add(mesh);
      Object.assign(rec, { tilt, mesh, mat, iau });

      // 远处光晕：行星在太阳系全景中只有几个像素，柔和光晕让它们可辨且不抢戏
      {
        const sm = new THREE.SpriteMaterial({
          map: this._glowTex,
          color: new THREE.Color(body.color ?? 0xffffff).lerp(new THREE.Color(0xffffff), 0.12),
          transparent: true, opacity: 0.5, depthWrite: false,
          blending: THREE.AdditiveBlending
        });
        sm.onBeforeCompile = projectSkyInAU;
        const glow = new THREE.Sprite(sm);
        glow.scale.setScalar(body.radius * 6.2);
        glow.renderOrder = 2;
        root.add(glow);
        rec.glow = glow;
      }

      if (body.id === 'earth') {
        rec.clouds = this.buildShell(rec, CLOUD_RADIUS, CLOUD_FRAG);
        rec.atmosphere = this.buildShell(rec, 1.14, ATMOSPHERE_FRAG, true);
        // 云和大气并不随基础球一起隐去；切换地表时保留云带的实际位置与漂移。
        rec.clouds.material.uniforms.uFade = { value: 1 };
        rec.atmosphere.material.uniforms.uFade = { value: 1 };
        rec.clouds.renderOrder = 6;
      }

      // 行星环（程序化条带 + 缝隙）
      if (body.ring) {
        const rings = ringUniforms(body);
        Object.assign(mat.uniforms, rings);
        const ringMat = new THREE.ShaderMaterial({
          vertexShader: RING_VERT,
          fragmentShader: RING_FRAG,
          uniforms: {
            ...rings, uAxes: mat.uniforms.uAxes, uSunDir: mat.uniforms.uSunDir, uPole: mat.uniforms.uPole,
            uPlanetR: mat.uniforms.uRadius
          },
          transparent: true, side: THREE.DoubleSide, depthWrite: false, forceSinglePass: true
        });
        const { x, y } = rings.uRadii.value;
        const ring = new THREE.Mesh(new THREE.RingGeometry(x*body.radius, y*body.radius, 384), ringMat);
        ring.rotation.x = -Math.PI / 2;
        ring.renderOrder = 3; // 前景环遮住盘面边缘的薄霾，背面由行星的深度遮挡。
        tilt.add(ring);
        rec.ring = ring;
        rec.ringMat = ringMat;
      }

      if (body.id === 'sun') rec.atmosphere = this.buildShell(rec, 3.2, GLOW_FRAG, true);

      // 以反太阳方向为长轴，用收窄的截面承载渐隐的尘埃和离子尾。
      if (body.type === 'comet') {
        const geo = new THREE.PlaneGeometry(1, 1, 1, 48);
        const pos = geo.attributes.position;
        for (let i=0; i<pos.count; i++) {
          const t = (0.5 - pos.getY(i)) ** 3;
          pos.setXYZ(i, pos.getX(i)*(0.004 + Math.sqrt(t)), -t, 0);
        }
        const tailMat = new THREE.ShaderMaterial({
          vertexShader: PLANET_VERT,
          fragmentShader: TAIL_FRAG,
          uniforms: {
            uOpacity: { value: 0 },
            uTime: { value: 0 }
          },
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending
        });
        const tail = new THREE.Mesh(geo, tailMat);
        tail.visible = false;
        root.add(tail);
        rec.tail = tail;
      }

      this.scene.add(root);
      this.bodies.set(body.id, rec);
    }
  }

  buildMoons() {
    const poleFor = (id) => {
      const o = iauOrientation(id, J2000);
      return o ? new THREE.Vector3(o.x, o.y, o.z) : new THREE.Vector3(0, 1, 0);
    };
    for (const moon of MOONS) {
      const mat = this.makeMaterial({ ...moon, type: 'moon' });
      const root = new THREE.Group();
      const mesh = new THREE.Mesh(bodyGeometry(moon), mat);
      mesh.scale.setScalar(moon.radius);
      mesh.userData.body = moon;
      root.add(mesh);
      this.scene.add(root);

      // 卫星轨道面：取母星 J2000 赤道面（真实 IAU 极轴），倾角 i 相对母星赤道
      const pole = poleFor(moon.parent);
      const helper = Math.abs(pole.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
      const e1 = new THREE.Vector3().crossVectors(pole, helper).normalize();
      const e2 = new THREE.Vector3().crossVectors(pole, e1).normalize();
      // 初始位置沿 e1，卫星的本初子午线指向母星。极轴与含倾角的轨道面垂直。
      const inc = (moon.i || 0) * DEG;
      const eOrbit = e2.clone().multiplyScalar(Math.cos(inc)).addScaledVector(pole, Math.sin(inc));
      const north = new THREE.Vector3().crossVectors(e1, eOrbit);
      const poleQ = new THREE.Quaternion().setFromRotationMatrix(
        new THREE.Matrix4().makeBasis(e1.clone().negate(), north, eOrbit)
      );
      const rec = { body: moon, root, mesh, mat, isMoon: true, basis: { e1, eOrbit }, poleQ };
      this.bodies.set(moon.id, rec);

      // 普通卫星用圆轨道，月球在打开图层时从当前星历更新。
      const N = 128;
      const pts = new Float32Array((N + 1) * 3);
      const v = new THREE.Vector3();
      for (let k = 0; k <= N; k++) {
        const th = (k / N) * Math.PI * 2;
        const ct = Math.cos(th), st = Math.sin(th);
        v.set(0, 0, 0)
          .addScaledVector(e1, moon.a * ct)
          .addScaledVector(eOrbit, moon.a * st);
        pts[k * 3] = v.x; pts[k * 3 + 1] = v.y; pts[k * 3 + 2] = v.z;
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pts, 3));
      const line = new THREE.Line(g, new THREE.LineBasicMaterial({
        color: moon.color, transparent: true, opacity: 0.36,
        blending: THREE.AdditiveBlending, depthWrite: false
      }));
      line.visible = false;
      this.scene.add(line);
      this.moonOrbitLines.push({ line, body: moon, base: 0.36 });
    }
  }

  buildBelts() {
    for (const belt of [ASTEROID_BELT, KUIPER_BELT]) {
      const N = belt.count;
      const pos = new Float32Array(N * 3);
      const size = new Float32Array(N);
      const omega = new Float32Array(N);   // rad / 仿真日（开普勒）
      const rnd = mulberry32(belt.seed);
      for (let i = 0; i < N; i++) {
        const r = belt.inner + (belt.outer - belt.inner) * Math.pow(rnd(), 0.7);
        const th = rnd() * Math.PI * 2;
        const inc = (rnd() - 0.5) * belt.inclination;
        const xe = r * Math.cos(th);
        const ye = r * Math.sin(th) * Math.cos(inc);
        const ze = r * Math.sin(th) * Math.sin(inc);
        const v = eclipticToThree(xe, ye, ze);
        pos[i * 3] = v.x; pos[i * 3 + 1] = v.y; pos[i * 3 + 2] = v.z;
        // 开普勒角速度：P(天) = 365.25 · a(AU)^1.5
        const aAU = r / AU;
        omega[i] = Math.PI * 2 / (365.25 * Math.pow(aAU, 1.5));
        size[i] = belt === ASTEROID_BELT ? 1.0 : 0.6;
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('aOmega', new THREE.BufferAttribute(omega, 1));
      g.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
      const m = new THREE.ShaderMaterial({
        vertexShader: BELT_VERT,
        fragmentShader: BELT_FRAG,
        uniforms: {
          uPhi: { value: 0 },
          uColor: { value: new THREE.Color(belt === ASTEROID_BELT ? 0x9c9182 : 0x7a8ba8) },
          uOpacity: { value: belt === ASTEROID_BELT ? 0.16 : 0.05 }
        },
        transparent: true,
        depthWrite: false
      });
      const pts = new THREE.Points(g, m);
      pts.frustumCulled = false;
      pts.visible = false;
      this.scene.add(pts);
      if (belt === ASTEROID_BELT) this.asteroids = pts; else this.kuiper = pts;
    }
  }

  buildOrbits() {
    const all = [...PLANETS, ...DWARF_PLANETS, ...MINOR_BODIES, ...COMETS];
    for (const body of all) {
      const N = body.type === 'comet' ? 720 : 360;
      const pts = sampleOrbit(body, N);
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pts, 3));
      const base = body.type === 'planet' ? 0.58 : body.type === 'comet' ? 0.32 : 0.26;
      const line = new THREE.Line(g, new THREE.LineBasicMaterial({
        color: body.color, transparent: true,
        opacity: base, blending: THREE.AdditiveBlending, depthWrite: false
      }));
      line.userData.bodyId = body.id;
      line.userData.kind = body.type;
      this.scene.add(line);
      this.orbitLines.push({ line, body, base });
      const rec = this.bodies.get(body.id);
      if (rec) rec.orbitLine = line;
    }
  }

  // 先解算本帧天体位置，再更新相机。暂停时复用结果；跳转、倒放和高速播放共用一次解算。
  updatePositions(jd) {
    if (this._positionJD === jd && this._ephemeris === ephemeris.de440) return;
    this._positionJD = jd;
    this._ephemeris = ephemeris.de440;
    const tmpQ = this._tmpQ, tmpV = this._tmpV;
    for (const [id, rec] of this.bodies) {
      const { root, body, mesh } = rec;
      if (rec.isMoon) {
        const parent = this.bodies.get(body.parent);
        if (parent) {
          if (body.id === 'moon') {
            // 月球与地球位置使用同一套星历。
            const m = moonGeocentric(jd);
            root.position.set(
              parent.root.position.x + m.vec.x,
              parent.root.position.y + m.vec.y,
              parent.root.position.z + m.vec.z
            );
            rec.moonData = m;
            // IAU WGCCRE 2015 月球定向：真实极轴 + 含 E1–E13 天平动项的本初子午线角
            const o = iauOrientation('moon', jd);
            orientPole(mesh.quaternion, o).multiply(tmpQ.setFromAxisAngle(UP, o.w));
          } else {
            // 轨道基向量已包含倾角（如海卫一的逆行），周期取正值。
            const th = ((jd - J2000) / body.period) * Math.PI * 2 + (body.phase || 0);
            const ct = Math.cos(th), st = Math.sin(th);
            const { e1, eOrbit } = rec.basis;
            tmpV.copy(parent.root.position)
              .addScaledVector(e1, body.a * ct)
              .addScaledVector(eOrbit, body.a * st);
            root.position.copy(tmpV);
            rec.mesh.quaternion.copy(rec.poleQ).multiply(tmpQ.setFromAxisAngle(UP, th));
          }
        }
      } else if (id === 'sun') {
        root.position.set(0, 0, 0);
        const o = iauOrientation('sun', jd);
        if (o) {
          orientPole(rec.tilt.quaternion, o);
          mesh.rotation.y = o.w;
        } else {
          mesh.rotation.y = rotationAngle(body, jd);
        }
        rec.atmosphere.quaternion.copy(mesh.quaternion);
      } else {
        const v = ephemeris.positionOf(body, jd);
        root.position.set(v.x, v.y, v.z);
        if (rec.iau) {
          if (id === 'earth') {
            // 地球：IAU 2006/2000B 岁差章动 + 真恒星时（含 UT1-UTC），与地表模式/太阳下点完全一致
            rec.tilt.quaternion.copy(earthQuat(jd));
            mesh.rotation.y = 0;
          } else {
            // 行星/冥王星：IAU 真实极轴指向 + 本初子午线角 W（含逆向自转）
            const o = iauOrientation(id, jd);
            orientPole(rec.tilt.quaternion, o);
            mesh.rotation.y = o.w;
          }
        } else {
          mesh.rotation.y = rotationAngle(body, jd);
        }
        if (rec.tail) {
          const rAU = Math.max(0.2, v.r / AU);
          rec.activity = (1 - THREE.MathUtils.smoothstep(rAU, 1.4, 4.7)) * Math.min(1, 1.4/rAU);
          const len = AU * 0.32 * Math.min(1.9, 1.6 / rAU);
          rec.tail.scale.set(len * 0.34, len, 1);
        }
      }
    }
  }

  // 选定后在镜头飞行期间开始解码。其他天体到可分辨范围才加载。
  async loadRelief(rec) {
    const id = rec.body.id;
    const { w,h,detail } = RELIEF[id];
    const data = await loadHeightGrid(id);
    const split = 2*w*h;
    rec.mat.uniforms.uHeights.value = heightTexture(data.subarray(0,split),w,h,true);
    rec.mat.uniforms.uDetail.value = heightTexture(data.subarray(split),detail.w,detail.h*detail.sites.length);
  }

  async loadImpacts(rec) {
    const uniforms = rec.mat.uniforms;
    this.impactPending++;
    try {
      uniforms.uImpact.value = await buildImpactTexture(rec.body.id);
      if (!uniforms.uHeights) this.impactCache.add(rec);
    } finally {
      this.impactPending--;
    }
  }

  // 单张 RGBA 撞击场为 8 MiB。保留最近四张，当前近景和飞行目的地始终留驻。
  // 月球和水星的双通道沉积场与测高格网配套，不在此缓存内。
  trimImpacts(now) {
    while (this.impactCache.size > 4) {
      let oldest;
      for (const item of this.impactCache) {
        if (item.lastImpactUse < (oldest?.lastImpactUse ?? now)) oldest = item;
      }
      if (!oldest) break;
      const u = oldest.mat.uniforms;
      u.uImpact.value.dispose();
      u.uImpact.value = null;
      u.uRelief.value = 0;
      oldest.impactTask = null;
      this.impactCache.delete(oldest);
    }
  }

  /** 按当前相机更新光照与动态材质 */
  update(jd, cameraPos, dt = 1 / 60) {
    const t = (performance.now() - this.startTime) / 1000;
    const easeK = 1 - Math.exp(-dt * 7.5);
    const eye = this.sceneShift || cameraPos;
    const focusId = this.focusOrbit;
    const focusParent = this.bodies.get(focusId);
    const focalDist = eye.distanceTo(focusParent.root.position);
    const pixels = innerHeight / (2 * Math.tan(this.camera.fov * DEG / 2));
    for (const rec of this.bodies.values()) {
      const { root, mat } = rec;
      if (mat.uniforms.uTime) mat.uniforms.uTime.value = t;
      mat.uniforms.uSunDir.value.copy(root.position).normalize().negate();
      if (rec.ringMat) mat.uniforms.uPole.value.copy(UP).applyQuaternion(rec.tilt.quaternion);

      // 角半径小于一个像素时只画标记，避免对不可分辨的天体编译并执行昂贵的程序化材质。
      const dist = Math.max(1, eye.distanceTo(root.position));
      if (rec.tail) {
        const { tail, activity } = rec;
        const sun = mat.uniforms.uSunDir.value;
        const view = this._tmp.copy(eye).sub(root.position).normalize();
        const side = this._tailSide.crossVectors(sun, view);
        const aspect = side.length();
        const opacity = activity * THREE.MathUtils.smoothstep(dist / rec.body.radius, 28, 1400)
          * THREE.MathUtils.smoothstep(aspect, 0.02, 0.35);
        tail.visible = opacity > 0.002;
        if (tail.visible) {
          const normal = this._tailNormal.crossVectors(side.normalize(), sun);
          tail.quaternion.setFromRotationMatrix(this._tailBasis.makeBasis(side, sun, normal));
          tail.material.uniforms.uTime.value = t;
          tail.material.uniforms.uOpacity.value = opacity;
        }
      }
      const r = rec.body.radius * pixels / dist;
      const resolved = r > 0.85;
      const visible = resolved && (mat.uniforms.uFade?.value ?? 1) > 0;
      if (focusId === rec.body.id || (visible && root.visible && r > 10)) {
        const u = mat.uniforms;
        if (u.uHeights) {
          rec.heightTask ??= this.loadRelief(rec).catch(error => {
            console.warn(rec.body.name + '测高格网不可用，保留程序纹理',error);
          });
          if (u.uHeights.value) u.uTerrain.value = Math.min(1,u.uTerrain.value + dt*6);
        }
        if (u.uImpact) {
          rec.lastImpactUse = t;
          if (!rec.impactTask && this.impactPending < 2) {
            rec.impactTask = this.loadImpacts(rec).catch(error => {
              console.warn(rec.body.name + '撞击地形不可用',error);
            });
          }
          if (u.uImpact.value) u.uRelief.value = Math.min(1,u.uRelief.value + dt*6);
        }
      }
      rec.mesh.visible = visible;
      if (mat.uniforms.uCast) {
        mat.uniforms.uCast.value = focusId===rec.body.id && visible && root.visible
          ? THREE.MathUtils.smoothstep(r,32,101) : 0;
      }
      if (rec.ring) rec.ring.visible = visible;
      if (rec.clouds) {
        const altitude = dist - rec.body.radius;
        const mapClouds = 0.60 * THREE.MathUtils.smoothstep(altitude, 1e6, 8.5e6);
        const cloud = THREE.MathUtils.lerp(mapClouds, 1, mat.uniforms.uFade.value);
        const air = THREE.MathUtils.smoothstep(altitude, 3e5, 9e5);
        rec.clouds.visible = resolved && cloud > 0.005 && mat.uniforms.uClouds.value;
        rec.clouds.material.uniforms.uFade.value = cloud;
        rec.atmosphere.visible = resolved && air > 0.005;
        rec.atmosphere.material.uniforms.uFade.value = air;
      } else if (rec.atmosphere) rec.atmosphere.visible = visible;
      if (rec.glow) {
        const sun = rec.body.type === 'star';
        const tiny = rec.body.type !== 'planet' && !sun;
        rec.glow.visible = r < 12 && !this.sceneShift && (focalDist >= 4e9 || sun);
        if (rec.glow.visible) {
          rec.glow.scale.setScalar(Math.max(sun ? 48 : tiny ? 13 : 21, r * 5) * dist / pixels);
          rec.glow.material.opacity = (sun ? 1 : tiny ? 0.70 : 1) * Math.min(1, (12 - r) * 0.1);
        }
      }
    }

    this.trimImpacts(t);

    // 星带差速旋转
    const phiDays = jd - J2000;
    if (this.asteroids) this.asteroids.material.uniforms.uPhi.value = phiDays;
    if (this.kuiper) this.kuiper.material.uniforms.uPhi.value = phiDays;
    this.stars.material.uniforms.uTime.value = t;
    this.stars.material.uniforms.uRatio.value = this.renderer.getPixelRatio();

    // 卫星轨道线跟随母星
    for (const { line, body } of this.moonOrbitLines) {
      const parent = this.bodies.get(body.parent);
      if (parent) line.position.copy(parent.root.position);
      if (line.visible && body.id === 'moon') {
        const moon = this.bodies.get('moon').moonData;
        if (this._lunarArc !== moon) {
          const pos = line.geometry.attributes.position;
          sampleLunarOrbit(jd, moon, pos.array);
          pos.needsUpdate = true;
          line.geometry.computeBoundingSphere();
          this._lunarArc = moon;
        }
      }
    }

    // 聚焦高亮：当前聚焦天体轨道线平滑提亮，其余轨道线略压暗
    const focusParentId = focusParent && focusParent.isMoon ? focusParent.body.parent : focusId;
    // 小视场时行星轨道只是穿过近景的直线；在全景层级渐显。
    const orbitFade = THREE.MathUtils.smoothstep(focalDist, 4e9, 4e10);
    for (const { line, body, base } of this.orbitLines) {
      const target = body.id === focusParentId ? Math.min(0.95, base * 2.1) : base * 0.82;
      const cur = line.material.opacity;
      line.material.colorWrite = orbitFade > 0;
      line.material.opacity = orbitFade ? cur + (target * orbitFade - cur) * easeK : 0;
    }
    for (const { line, body, base } of this.moonOrbitLines) {
      const target = (body.id === focusId || body.parent === focusId) ? Math.min(0.95, base * 2.2) : base * 0.85;
      const cur = line.material.opacity;
      line.material.opacity = cur + (target - cur) * easeK;
    }

    // 星空球跟随相机（视差无穷远），并按远平面动态缩放：
    // 近地模式下星空落在远平面内可见天空；远景模式下星空位于所有可见天体之后，避免叠加遮挡
    this.stars.position.copy(this.sceneShift || cameraPos);
    const starR = this.camera.far * 0.82;
    this.stars.scale.setScalar(starR / 1e12);
  }

  /** 设置聚焦天体（用于轨道线高亮动画），须为场景中存在的 id */
  setFocus(id) { this.focusOrbit = id; }

  /** 取天体世界坐标 */
  getWorldPosition(id, target = new THREE.Vector3()) {
    const rec = this.bodies.get(id);
    if (rec) return target.copy(rec.root.position);
    return target.set(0, 0, 0);
  }

  /** 场景平移：v 为相机世界坐标（近地模式传相机位置，常规模式传 null 复位） */
  setSceneShift(v) {
    this.sceneShift = v ? this.sceneShift ? this.sceneShift.copy(v) : v.clone() : null;
    if (v) this.scene.position.set(-v.x, -v.y, -v.z);
    else this.scene.position.set(0, 0, 0);
    // renderer.render 在同一帧统一更新世界矩阵。
  }

  resize(w = innerWidth, h = innerHeight) {
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this._dpr = Math.min(devicePixelRatio || 1, 2);
    this.renderer.setDrawingBufferSize(w, h, this._dpr * this._renderScale);
  }

  /** 交互时调整内部分辨率，CSS 尺寸和屏幕拾取坐标不变。 */
  setRenderScale(k) {
    if (this._renderScale === k) return;
    this._renderScale = k;
    this.renderer.setPixelRatio(this._dpr * k);
  }

  // 同步取样后立即恢复投影和画布，浏览器在后台编码 PNG。
  // 桌面小窗口最多按 2 倍渲染，地表沿用用户选定的中心点和朝向。
  capture(callback) {
    const { camera, renderer } = this;
    const offset = camera.view?.enabled;
    const ratio = renderer.getPixelRatio();
    const target = Math.max(this._dpr, Math.min(2, 1920 / Math.max(innerWidth, innerHeight)));
    const starSize = this.stars.material.uniforms.uRatio;
    try {
      if (offset) camera.clearViewOffset();
      if (target !== ratio) renderer.setPixelRatio(target);
      starSize.value = target;
      this.render();
      this.canvas.toBlob(callback, 'image/png');
    } finally {
      if (offset) {
        camera.view.enabled = true;
        camera.updateProjectionMatrix();
      }
      if (target !== ratio) renderer.setPixelRatio(ratio);
      starSize.value = ratio;
      if (offset || target !== ratio) this.render();
    }
  }

  render() {
    const focus = this.bodies.get(this.focusOrbit);
    if (focus?.mat.uniforms.uCast?.value) {
      this.shadow ??= new BodyShadow(this.renderer);
      this.shadow.update(focus);
    }
    this.renderer.render(this.scene, this.camera);
  }
}
