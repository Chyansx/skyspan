import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { placeLabels, placeProbe } from '../../src/ui/labels.js';
import * as THREE from 'three';
import { EARTH_R, SHELL, EarthDetail, earthFrame, surfaceWindow, coversFootprint } from '../../src/render/EarthDetail.js';
import { createPatchJob, stepPatchJob } from '../../src/render/patchCore.js';
import { ELEV_W, ELEV_H, ELEV_LAT0, ELEV_LON0, ELEV_DEG, decodeElevBytes } from '../../src/data/elevation.js';
import { setElevGrid, elevationAt, elevationLabel, elevationColor, realElevation, localRelief, landElevation, oceanDepth, landFineDetail, seafloorDetail } from '../../src/core/terrain.js';

const footprint = (lat, lon, alt, aspect, tilt = 0, heading = 0) => {
  const st = {lat, lon, alt, aspect, tilt, heading, h: 900, w: 900*aspect};
  return surfaceWindow(EarthDetail.prototype.coverage(st), st);
};

test('极区、倾斜和近地窗口均覆盖自身，同一块纹理能跨日界线复用', () => {
  for (const lat of [-85,-73,0,68,85]) {
    for (const alt of [85, 25000, 180000, 2600000, 9450000]) {
      for (const aspect of [0.47,1,2.1]) {
        for (const tilt of [0,0.31,1.2]) {
          const w = footprint(lat, 179.99, alt, aspect, tilt, 0.4);
          assert.ok(w.tw <= 2048 && w.th <= 2048 && w.pxPerDeg > 0);
          assert.ok(coversFootprint(w,w), JSON.stringify(w));
          assert.ok(w.latMin >= -90 && w.latMax <= 90);
        }
      }
    }
  }
  const west = footprint(12, -179.97, 250000, 1.65);
  const east = footprint(12, 179.97, 250000, 1.65);
  assert.ok(coversFootprint(west, east));
  assert.ok(!coversFootprint(west, footprint(12, 170, 250000, 1.65)));
  const close = footprint(12, 179.97, 5000, 1.65);
  assert.ok(coversFootprint(west, close));
  assert.ok(!coversFootprint(close, west));
});

test('倾斜镜头从地表过渡到地平线，球面贴图覆盖可见交点并保留近景细节', () => {
  const r = EARTH_R + SHELL;
  const sphere = new THREE.Sphere(new THREE.Vector3(), r);
  const camera = new THREE.PerspectiveCamera(48, 1, 0.1, 1e8);
  const ray = new THREE.Raycaster(), screen = new THREE.Vector2(), hit = new THREE.Vector3();
  const frame = { n: new THREE.Vector3(), north: new THREE.Vector3(), east: new THREE.Vector3() };
  for (const [lat,alt,aspect,tilt,heading] of [
    [28.4,430000,1.6,0.59,0], [50,50000,0.46,1.2,0.4],
    [-84,2600000,1.95,1.2,-1.1], [8,9450000,2.4,0.8,1.9]
  ]) {
    const lon = 179.99;
    const w = footprint(lat, lon, alt, aspect, tilt, heading);
    earthFrame(lon, lat, new THREE.Quaternion(), frame);
    camera.aspect = aspect;
    camera.up.copy(frame.north).multiplyScalar(Math.cos(heading)).addScaledVector(frame.east, -Math.sin(heading));
    camera.position.copy(frame.n).multiplyScalar(r + alt).addScaledVector(camera.up, -alt * Math.tan(tilt));
    camera.lookAt(frame.n.clone().multiplyScalar(r));
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    let hits = 0;
    for (let y = -12; y <= 12; y++) for (let x = -12; x <= 12; x++) {
      ray.setFromCamera(screen.set(x / 12, y / 12), camera);
      if (!ray.ray.intersectSphere(sphere, hit)) continue;
      const la = Math.asin(hit.y / r) * 180 / Math.PI;
      const lo = Math.atan2(-hit.z, hit.x) * 180 / Math.PI;
      assert.ok(w.south <= la && la <= w.north);
      assert.ok(Math.abs((lo - w.cLon + 540) % 360 - 180) <= w.longitudeSpan);
      hits++;
    }
    assert.ok(hits > 0);
  }
  const before = footprint(28.4, 86.58, 430000, 1.6, 0.45);
  const after = footprint(28.4, 86.58, 430000, 1.6, 0.59);
  assert.ok(after.pxPerDeg > before.pxPerDeg * 0.7);
});

test('日界线两侧共享相邻格点，局部起伏在换格网后重新插值', () => {
  const grid = new Int16Array(ELEV_W * ELEV_H);
  grid[ELEV_W - 1] = -3400;
  grid[ELEV_W] = 800;
  setElevGrid(grid);
  assert.equal(localRelief(-180,-90),4200);
  assert.equal(localRelief(180,-90),4200);
  // 经线的下一格只看得到海拔 800 米的高地，两格的中点取平均。
  assert.ok(Math.abs(localRelief(ELEV_LON0 + 0.5*ELEV_DEG,ELEV_LAT0) - 2500)<1e-6);
  grid.fill(12);
  setElevGrid(grid);
  assert.equal(localRelief(180,-90),0);
});

test('测点读数避开上下工具栏，地名不会穿过固定读数', () => {
  const controls = [
    {left:0,right:390,top:8,bottom:50},
    {left:16,right:374,top:55,bottom:85},
    {left:141,right:374,top:110,bottom:150},
    {left:0,right:390,top:690,bottom:844}
  ];
  for (const [x,y] of [[365,96],[5,155],[202,320],[386,678]]) {
    const box = placeProbe(x,y,226,28,390,844,controls);
    assert.ok(box && box.left>=8 && box.right<=382);
    assert.ok(controls.every(r=>r.bottom<=box.top || r.top>=box.bottom));
    const point = {x:box.left+88, y:box.top+14, name:'上海', point:true};
    assert.equal(placeLabels([point],390,844,[...controls,box]).length,0);
  }
  // 横屏中央读数上方右侧是目标信息，下方左侧是返回按钮，沿一列无法放下。
  const landscape = [
    {left:0,right:568,top:0,bottom:48}, {left:55,right:274,top:49,bottom:106},
    {left:432,right:506,top:52,bottom:112}, {left:57,right:173,top:164,bottom:204},
    {left:15,right:553,top:215,bottom:320}
  ];
  const panel = placeProbe(284,160,307,33,568,320,landscape);
  assert.ok(panel && panel.left < 284 && panel.right > 284);
  assert.ok(landscape.every(r => r.bottom <= panel.top || r.top >= panel.bottom ||
    r.left >= panel.right || r.right <= panel.left));
});

test('相同地表的整块与分帧高程计算一致，探针读数不叠加绘图起伏', () => {
  setElevGrid(decodeElevBytes(readFileSync(new URL('../../public/data/elevation.bin',import.meta.url))));
  assert.ok(Math.abs(realElevation(180, 20) - realElevation(-180, 20)) < 1e-6);
  const point = {lon:86.925,lat:27.988};
  const args = {...point, zoom:60, pxPerRad:16000, w:103, h:71, q:1};
  const a = createPatchJob(args);
  const b = createPatchJob(args);
  assert.ok(stepPatchJob(a,Infinity));
  let steps = 0;
  while (!stepPatchJob(b,0)) assert.ok(++steps <= 2*b.ph);
  assert.deepEqual(a.img.data, b.img.data);
  assert.ok(a.hs.some(h => h > 5000));
  const height = elevationAt(point.lon, point.lat).elevation;
  assert.ok(Math.abs(height - realElevation(point.lon,point.lat)) < 1e-6);
});

test('高倍地形缓存锚定地理坐标，跨窗口平移和逐行恢复不改变山脊或日界线', () => {
  setElevGrid(decodeElevBytes(readFileSync(new URL('../../public/data/elevation.bin',import.meta.url))));
  for (const [lon,lat] of [[97.85,24.15],[86.925,27.988],[180,20]]) {
    const args = { lon, lat, pxPerRad:6e7, zoom:220000, w:120, h:80, q:1 };
    const a = createPatchJob(args);
    const step = args.w / (a.pw * args.pxPerRad) * 180/Math.PI;
    const shift = 19;
    const b = createPatchJob({...args, lon:(lon === 180 ? -180 : lon) + shift*step});
    stepPatchJob(a,Infinity);
    let rows = 0;
    while (!stepPatchJob(b,0)) assert.ok(++rows <= b.ph*2);
    for (let y = 0; y < a.ph; y += 3) {
      for (let x = shift; x < a.pw; x += 4) {
        const i = y*a.pw+x;
        assert.equal(a.types[i],b.types[i-shift]);
        assert.ok(Math.abs(a.hs[i]-b.hs[i-shift]) < 0.001);
        // 对照同一地点逐点计算的绘图起伏，不使用地表探针作纹理参考。
        const u = lon + (x + 0.5 - a.pw/2)*step, v = lat - (y + 0.5 - a.ph/2)*step;
        const land = a.types[i] !== 0;
        const base = land ? landElevation(u,v) : oceanDepth(u,v);
        const detail = land ? landFineDetail(u,v,base,step*111320) : seafloorDetail(u,v,base,step*111320);
        const ref = base + detail * (a.types[i] === 3 ? 0.28 : 1);
        if (land) assert.ok(Math.abs(a.hs[i]-ref) < 0.02);
        else {
          // 贴近水面时海底只保留能影响设色的频带。
          const rgb = elevationColor(ref,false);
          assert.ok(elevationColor(a.hs[i],false).every((v,k) => Math.abs(v-rgb[k]) <= 1));
        }
      }
    }
  }
});

test('湖面按水体取值，岛屿在地表纹理与射线读数中均为陆地', () => {
  setElevGrid(decodeElevBytes(readFileSync(new URL('../../public/data/elevation.bin',import.meta.url))));
  for (const [lon,lat,height] of [
    [28,-17,485], [28.4,-16.65,485], // 卡里巴湖两处相距 50 多公里的测点
    [-85.3,11.5,32], [50,41,-28], // 尼加拉瓜湖、里海
    [-79.4,44.44,215], [-79.4,44.53,215], [-79.3,43.59,74] // 辛科湖不借用安大略湖的水位
  ]) {
    assert.deepEqual(elevationAt(lon,lat),{elevation:height,land:false,lake:true});
  }
  const deadSea = elevationAt(35.48,31.5);
  assert.ok(deadSea.lake && deadSea.elevation < -350);
  assert.deepEqual(elevationAt(35.52,31.68),deadSea);
  const lochNess = elevationAt(-4.46,57.29);
  assert.ok(lochNess.lake && lochNess.elevation === null);
  assert.equal(elevationLabel(lochNess.elevation,lochNess.lake),'湖面高程未收录');

  // 奥尔洪岛曾被当成第二个湖面覆盖在贝加尔湖上。
  for (const [lon,type] of [[107.52,1],[107.9,2]]) {
    const patch = createPatchJob({lon,lat:53.2,zoom:200,pxPerRad:48000,w:31,h:31,q:1});
    assert.equal(patch.types[Math.floor(patch.types.length/2)],type);
    const hit = elevationAt(lon,53.2);
    assert.equal(hit.land,type===1);
    if (hit.land) assert.ok(Math.abs(hit.elevation-realElevation(lon,53.2)) < 1e-6);
    else assert.equal(hit.elevation,456);
  }

  setElevGrid(new Int16Array(ELEV_W*ELEV_H).fill(120));
  assert.equal(elevationAt(-79.4,44.44).elevation,120,'替换格网时应清空湖面估值缓存');
  assert.equal(elevationAt(-79.3,43.59).elevation,74,'已知湖面不受周围格网高度影响');
});

test('水面反光随球面移动，日界线两侧相接，岸色分帧计算与整幅一致', () => {
  setElevGrid(decodeElevBytes(readFileSync(new URL('../../public/data/elevation.bin',import.meta.url))));
  const near = { zoom:220000, pxPerRad:6e7, w:240, h:160, q:1 };
  for (const [lon,lat,type] of [[107.9,53.2,2],[180,20,0]]) {
    const a = createPatchJob({...near,lon,lat});
    const step = near.w / (a.pw * near.pxPerRad) * 180/Math.PI;
    const shift = 17;
    const b = createPatchJob({...near,lon:(lon === 180 ? -180 : lon)+shift*step,lat});
    stepPatchJob(a,Infinity);
    stepPatchJob(b,Infinity);
    assert.ok(a.types.every(t => t === type));
    const shades = new Set();
    for (let y = 0; y < a.ph; y++) {
      for (let x = shift; x < a.pw; x++) {
        const i = 4*(y*a.pw + x)+1;
        const green = a.img.data[i];
        shades.add(green);
        assert.ok(Math.abs(green-b.img.data[i-shift*4]) <= 1);
      }
    }
    assert.ok(shades.size > 32);
    if (type === 2) {
      assert.ok(a.hs.every(h => h === 0));
      assert.equal(elevationAt(lon,lat).elevation,456);
    }
  }
  const shore = { ...near, lon:107.63, lat:53.28, pxPerRad:48000, zoom:240 };
  const a = createPatchJob(shore), b = createPatchJob(shore);
  assert.ok(a.types.includes(1) && a.types.includes(2));
  stepPatchJob(a, Infinity);
  let rows = 0;
  while (!stepPatchJob(b,0)) assert.ok(++rows <= b.ph*2);
  assert.deepEqual(a.img.data,b.img.data);
});

test('格陵兰冰盖图层可独立关闭，关闭后保留地形设色', () => {
  setElevGrid(decodeElevBytes(readFileSync(new URL('../../public/data/elevation.bin',import.meta.url))));
  const sample = elevationAt(-40,71);
  assert.ok(sample.ice && sample.land && sample.elevation < 0);
  assert.equal(sample.elevation, realElevation(-40,71));
  assert.equal(elevationLabel(sample.elevation, sample.lake, sample.land, sample.ice), '冰区格网高程约 -25 m');
  const close = createPatchJob({lon:-40,lat:71,zoom:220000,pxPerRad:2e7,w:160,h:118,q:1});
  stepPatchJob(close,Infinity);
  assert.ok(close.types.every(t=>t===3));
  assert.ok(new Set(close.img.data.filter((_,i) => i%4===1)).size > 12);
  assert.deepEqual(elevationAt(-40,71),sample);
  const greenland = { lon: -29, lat: 73, zoom: 12, pxPerRad: 1200, w: 160, h: 90, q: 1 };
  const ice = createPatchJob(greenland);
  const bare = createPatchJob({ ...greenland, ice: false });
  assert.ok(ice.types.includes(3) && bare.types.every(t => t < 3));
  stepPatchJob(ice, Infinity);
  stepPatchJob(bare, Infinity);
  assert.ok(bare.hs.some(h => h > 1500) && bare.hs.some(h => h < -500));
  assert.ok(ice.types.every((t, i) => t >= 3 || t === bare.types[i]));
  assert.notDeepEqual(ice.img.data, bare.img.data);
});

test('高倍起伏跨过日界线，预览与完整窗口在雪面也保留层次', () => {
  setElevGrid(decodeElevBytes(readFileSync(new URL('../../public/data/elevation.bin',import.meta.url))));
  for (const mpp of [0.1, 10, 320]) {
    const land = lon => landFineDetail(lon, 45, 1000, mpp);
    const sea = lon => seafloorDetail(lon, -20, -3000, mpp);
    assert.ok(Math.abs(land(180)-land(-180)) < 1e-6);
    assert.ok(Math.abs(sea(180)-sea(-180)) < 1e-6);
  }
  for (const q of [0,0.35,1]) {
    const p = createPatchJob({lon:86.925, lat:27.988, zoom:220000, pxPerRad:6e7, w:320, h:180, q});
    stepPatchJob(p,Infinity);
    const green = p.img.data.filter((_,i) => i%4===1);
    assert.ok(new Set(green).size > 12);
    assert.ok(!green.includes(255), '雪面已大面积溢出色域');
  }
});
