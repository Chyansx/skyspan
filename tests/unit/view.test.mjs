import test from 'node:test';
import assert from 'node:assert/strict';
import { LEVELS, MIN_HEIGHT, ENTER_HEIGHT, EXIT_HEIGHT, SURFACE_RADIUS, EARTH_RANGE, scaleFraction, metresAt, advanceZoom, viewSpan, surfaceZoom, surfaceHeight } from '../../src/core/scale.js';
import { OBLIQUITY, AU } from '../../src/data/constants.js';
import { LayerManager } from '../../src/data/layers.js';
import { BODY_BY_ID } from '../../src/data/bodies.js';
import { ringProfile } from '../../src/render/rings.js';
import { readFileSync } from 'node:fs';
import { Vector3 } from 'three';
import { julianDate, subsolarPoint } from '../../src/core/astro.js';
import { helioPositionOf } from '../../src/core/ephemeris.js';
import { realElevation, setElevGrid } from '../../src/core/terrain.js';
import { decodeElevBytes } from '../../src/data/elevation.js';
import { encodeView, readLayers, readTime, readSharedView, portraitLayout, overviewLevel, portraitPose, MIN_JD, MAX_JD } from '../../src/core/viewState.js';

test('还原跨日期变更线的高倍率地表，保留毫秒、图层开关与微小倾角', () => {
  const layers = new LayerManager();
  layers.set('orbits', false);
  layers.set('uiInfo', false);
  layers.set('elevation', true);
  layers.set('cities', true);
  const jd = julianDate(new Date('2026-12-23T23:59:59.999Z'));
  const surf = { lon: -900.12345678, lat: 39.91123456, zoom: 210337.754, tilt: 0.001, heading: Math.PI * 2 + 0.0002 };
  const params = encodeView({ jd, layers, surf, earthBlend: 1 });
  assert.equal(params.get('view'), 'surface');
  assert.ok(Math.abs(+params.get('lon') - 179.87654322) < 1e-8);
  assert.equal(+params.get('lat'), surf.lat);
  assert.equal(+params.get('zoom'), surf.zoom);
  assert.equal(+params.get('tilt'), surf.tilt);
  assert.ok(Math.abs(+params.get('heading') - 0.0002) < 1e-10);
  assert.equal(readTime(params, MIN_JD), jd);
  assert.deepEqual(readLayers(params), layers.snapshot());
});

test('UTC 时间范围使用午夜，异常参数只影响各自的字段', () => {
  assert.equal(readTime(new URLSearchParams('t=2000-01-01T00:00Z'), MAX_JD), MIN_JD);
  assert.equal(readTime(new URLSearchParams('t=2100-01-01T00:00Z'), MIN_JD), MAX_JD);
  const p = new URLSearchParams('t=nope&jd=Infinity&on=roads,constructor&off=roads,stars&elevation=1');
  assert.equal(readTime(p, 2453000), 2453000);
  const flags = readLayers(p);
  assert.equal(flags.stars, false);
  assert.equal(flags.roads, false);
  assert.equal(flags.elevation, true);
  assert.ok(!Object.hasOwn(flags, 'constructor'));
});

test('横屏和竖屏都能完整容纳地球、土星环和天王星环，并保留轨道相机参数', () => {
  for (const [w,h] of [[360,800], [1440,900], [844,390]]) {
    for (const id of ['saturn','uranus','earth']) {
      const body = BODY_BY_ID[id];
      const pose = portraitPose(body, { x: 1e11, y: 1e10, z: -1e10 }, w, h);
      const radius = body.ring ? ringProfile(body.id).outer * 1000 : body.radius;
      const size = h * radius / Math.sqrt(pose.distance ** 2 - radius ** 2) / Math.tan(Math.PI * 24 / 180);
      assert.ok(size < w && pose.distance > body.radius);
      const params = encodeView({ jd: MIN_JD, focusId: id, cam: pose, layers: new LayerManager() });
      assert.equal(params.get('focus'), id);
      assert.equal(+params.get('dist'), pose.distance);
      assert.equal(+params.get('yaw'), pose.yaw);
      assert.equal(+params.get('pitch'), pose.pitch);
    }
  }
});

test('分季节取景时地球中央有日照和海陆交界，时间变化不改变投影大小', () => {
  const bytes = readFileSync(new URL('../../public/data/elevation.bin', import.meta.url));
  setElevGrid(decodeElevBytes(bytes));
  const distance = new Set();
  for (const day of ['03-20', '06-21', '09-22', '12-21']) {
    for (let hour = 0; hour < 24; hour += 2) {
      const jd = julianDate(new Date('2026-' + day + 'T00:00Z')) + hour/24;
      const pos = helioPositionOf('earth', jd);
      const pose = portraitPose(BODY_BY_ID.earth, pos, 1440, 900, jd);
      distance.add(pose.distance);
      const eye = new Vector3().setFromSphericalCoords(1, Math.PI/2 - pose.pitch, pose.yaw);
      const sun = new Vector3().copy(pos).normalize().negate();
      const phase = eye.angleTo(sun) * 180 / Math.PI;
      assert.ok(phase >= 32 && phase <= 68, `相位角 ${phase}`);
      const { lon, lat } = subsolarPoint(eye, jd);
      assert.ok(Math.abs(eye.y * Math.cos(OBLIQUITY) + eye.z * Math.sin(OBLIQUITY)) >= 0.28);
      assert.ok(realElevation(lon, lat) > 0, `${day} ${hour}h 星下点落在水面`);
      let land = 0, sea = 0;
      for (let dx=-42; dx<=42; dx+=7) {
        for (let dy=-42; dy<=42; dy+=7) {
          if (Math.hypot(dx,dy) > 42) continue;
          if (realElevation(lon+dx,lat+dy) > 0) land++;
          else sea++;
        }
      }
      assert.ok(land > 8 && sea > 8, `${day} ${hour}h 陆地 ${land} / 海洋 ${sea}`);
    }
  }
  assert.equal(distance.size, 1);
});

test('单文件视角码和站点链接均可还原，手动缩放保留距离并拒绝非场景内容', () => {
  const cam = { yaw: -1, pitch: 0.45, distance: 218500000 };
  const scene = { layers: new LayerManager(), jd: MAX_JD, focusId: 'saturn', cam };
  const manual = encodeView(scene);
  const framed = encodeView({ ...scene, fitView: 'body' });
  assert.ok(!manual.has('fit'));
  assert.equal(readSharedView('SkySpan?' + manual).toString(), manual.toString());
  assert.equal(readSharedView('https://example.org/site/?' + framed + '#fragment').get('fit'), '1');
  for (const name of ['太阳', 'https://example.org/?other=a', 'javascript:test?focus=moon', '?focus=constructor']) {
    assert.equal(readSharedView(name), null);
  }
});

test('竖屏重新容纳轨道后，预设、层级标记和分享参数仍指向同一范围', () => {
  for (const [width, height] of [[320,640],[390,844],[1440,900]]) {
    const frame = portraitLayout(width, height);
    for (const [id, distance] of [['inner',7.5e11],['outer',1.2e13],['solar',2.2e13]]) {
      const cam = { distance: distance * frame.overviewScale, yaw: 0.5, pitch: 0.36 };
      const params = encodeView({ layers: new LayerManager(), jd: MAX_JD, focusId: 'sun', cam, frame, fitView: id });
      assert.equal(overviewLevel(cam.distance, frame.overviewScale), id);
      assert.equal(params.get('view'), id);
      assert.ok(cam.distance * width/height >= distance * 0.89);
    }
  }
});

test('全景到地表按相同短边度量，慢帧和交界反向仍逐帧连续', () => {
  for (const [w,h] of [[1440,900], [390,844], [844,390]]) {
    const full = LEVELS.solar.distance * portraitLayout(w,h).overviewScale - SURFACE_RADIUS;
    assert.equal(Math.round(viewSpan(full,w,h) / AU), 131);
    assert.ok(viewSpan(MIN_HEIGHT,w,h) < 80);
    let height = full;
    for (const target of [ENTER_HEIGHT*0.95, EXIT_HEIGHT*1.1, MIN_HEIGHT, full]) {
      const direction = Math.sign(target-height);
      for (let i = 0; i < 500 && height !== target; i++) {
        const next = advanceZoom(height, target, i%3 === 0 ? 0.15 : 1/90);
        assert.ok((next-height)*direction > 0 && (target-next)*direction >= 0);
        assert.ok(Math.abs(Math.log(next/height)) < 0.322);
        const tick = scaleFraction(next, EARTH_RANGE);
        assert.ok(tick >= 0 && tick <= 1);
        assert.ok(Math.abs(metresAt(tick, EARTH_RANGE)/next-1) < 1e-12);
        if (next <= EXIT_HEIGHT) assert.ok(Math.abs(surfaceHeight(surfaceZoom(next)) - next) < 1e-7);
        height = next;
      }
      assert.equal(height, target);
    }
  }
});
