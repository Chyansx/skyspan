import test from 'node:test';
import assert from 'node:assert/strict';
import { LayerManager } from '../../src/data/layers.js';
import { BODY_BY_ID } from '../../src/data/bodies.js';
import { julianDate } from '../../src/core/astro.js';
import { encodeView, readLayers, readTime, portraitPose, MIN_JD, MAX_JD } from '../../src/core/viewState.js';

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

test('横屏和竖屏都能完整容纳地球与土星环，并保留轨道相机参数', () => {
  for (const [w,h] of [[360,800], [1440,900], [844,390]]) {
    for (const id of ['saturn','earth']) {
      const body = BODY_BY_ID[id];
      const pose = portraitPose(body, { x: 1e11, y: 1e10, z: -1e10 }, w, h);
      const radius = body.radius * (body.ring ? 2.27 : 1);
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
