import { PLANETS, SUN, BODY_BY_ID } from '../data/bodies.js';
import { mulberry32 } from '../core/astro.js';
import { figureOutline } from '../render/figures.js';
import { ICONS } from './icons.js';

const ORDER = [SUN, ...PLANETS.slice(0,3), BODY_BY_ID.moon, ...PLANETS.slice(3)];
// 导航的选中圈按含环外径留白，资料页和目录保留原图比例。
const DIAMETERS = [30, 16, 23, 25, 16, 20, 34, 18, 20, 23];

export function bodyRail() {
  const items = ORDER.map((b,i) => `
    <button type="button" class="body-choice" data-body="${b.id}" aria-pressed="false" title="聚焦${b.name}">
      <span class="portrait"><canvas width="128" height="96" data-portrait="${b.id}" data-size="${DIAMETERS[i]}" aria-hidden="true"></canvas></span>
      <span>${b.name}</span>
    </button>`).join('');
  return `<nav id="body-rail" aria-label="快速选择天体">
    <button type="button" id="overview" class="body-choice" data-level="solar" title="太阳系全景 (R)">
      <span class="portrait">${ICONS.orbit}</span><span>全景</span>
    </button>
    <div id="rail-scroll">${items}</div>
    <div id="map-controls" role="group" aria-label="地表图层">
      <button type="button" id="north-up" title="正北俯视 (F)" aria-label="正北俯视">
        <svg viewBox="0 0 28 28" aria-hidden="true" fill="none" stroke="currentColor">
          <circle cx="14" cy="14" r="12.5" opacity=".56"/>
          <path d="M14 4 10 16 14 14 18 16Z" fill="currentColor"/><path d="M14 24 10 16 14 14 18 16Z"/>
        </svg>北
      </button>
      <div id="map-scale" title="画面中心的水平距离"></div>
      ${[['elevation','地形'],['cities','城市'],['places','地名'],['roads','公路'],['dayNight','昼夜']].map(([id,name]) =>
        `<button type="button" class="map-toggle" data-map="${id}"><span class="map-check">${ICONS.check}</span>${name}</button>`).join('')}
    </div>
    <button type="button" id="all-bodies" class="body-choice" aria-controls="explore-panel" title="浏览全部天体">
      <span class="portrait">${ICONS.menu}</span><span>全部</span>
    </button>
  </nav>`;
}

// 同一天体的目录、资料与导航复用一张小图；不额外创建 WebGL 上下文。
const portraits = new Map();
export function drawPortraits(root) {
  for (const canvas of root.querySelectorAll('[data-portrait]')) {
    const source = portraits.get(canvas.dataset.portrait);
    if (!source) continue;
    const scale = canvas.dataset.size ? +canvas.dataset.size / source.radius : 0.75;
    const w = source.canvas.width * scale, h = source.canvas.height * scale;
    canvas.getContext('2d').drawImage(source.canvas, (canvas.width-w)/2, (canvas.height-h)/2, w, h);
  }
}

export function paintPortraits(earthMap, weather) {
  const preview = document.createElement('canvas');
  preview.width = 256;
  preview.height = 128;
  const p = preview.getContext('2d', { willReadFrequently: true });
  p.drawImage(earthMap, 0, 0, 256, 128);
  const pixels = p.getImageData(0, 0, 256, 128).data;
  for (const body of Object.values(BODY_BY_ID)) {
    const id = body.id;
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 96;
    const ctx = canvas.getContext('2d');
    const random = mulberry32(body.radius | 0);
    const r = id === 'saturn' ? 26 : id === 'uranus' ? 25 : id === 'sun' ? 31 : 36;
    const outline = figureOutline(body);
    portraits.set(id, { canvas, radius: r });
    ctx.translate(64, 48);
    ctx.rotate(id === 'saturn' ? -0.36 : id === 'uranus' ? 0.99 : outline ? -0.32 : 0.14);
    const ring = (from, to) => {
      if (id === 'uranus') {
        ctx.lineWidth = 1.6;
        ctx.strokeStyle = '#9acee39c';
        for (const k of [1.62, 1.83, 1.94]) {
          ctx.beginPath();
          ctx.ellipse(0,0,r*k,r*k*0.46,0,from,to);
          ctx.stroke();
        }
        return;
      }
      ctx.lineWidth = 3;
      for (let k = 1.27; k <= 2.2; k += 0.12) {
        if (k > 1.74 && k < 1.9) continue;
        ctx.strokeStyle = 'rgba(226,209,177,' + (k < 1.5 ? 0.43 : 0.86) + ')';
        ctx.beginPath();
        ctx.ellipse(0,0,r*k,r*k*0.25,0,from,to);
        ctx.stroke();
      }
    };
    if (body.ring) ring(Math.PI, Math.PI*2);
    ctx.save();
    ctx.beginPath();
    if (outline) {
      for (const point of outline) ctx.lineTo(point.x * r, -point.y * r);
      ctx.closePath();
    } else ctx.arc(0,0,r,0,Math.PI*2);
    if (id === 'sun') { ctx.shadowColor = '#ff942d'; ctx.shadowBlur = 15; }
    ctx.fillStyle = body.type === 'comet' ? '#83786e' : '#' + body.color.toString(16).padStart(6,'0');
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.clip();
    if (id === 'earth') {
      const globe = ctx.createImageData(r*2, r*2);
      for (let j = 0; j < 2*r; j++) {
        for (let i = 0; i < 2*r; i++) {
          const x = (i+0.5)/r-1, y = (j+0.5)/r-1, z = Math.sqrt(1-x*x-y*y);
          if (!Number.isFinite(z)) continue;
          const u = 0.60 + Math.atan2(x, z) / (2*Math.PI);
          const v = 0.5 + Math.asin(y) / Math.PI;
          const off = 4 * ((v*128 | 0)*256 + (u*256 | 0));
          const cloud = weather.data[((1-v)*weather.height | 0) * weather.width + (u*weather.width | 0)] / 310;
          const dst = (j*r*2 + i)*4;
          for (let k = 0; k < 3; k++) globe.data[dst+k] = pixels[off+k] * (1-cloud) * 1.4 + cloud*255 + k*16;
          globe.data[dst+3] = 255;
        }
      }
      ctx.putImageData(globe,64-r,48-r);
    } else if (['jupiter','saturn','neptune','uranus','venus'].includes(id)) {
      const strong = id === 'jupiter';
      for (let y=-r; y<r; y+=1.5) {
        const warm = Math.sin(y*0.47) + Math.sin(y*0.82)*0.37 > 0;
        ctx.strokeStyle = warm ? '#fff8df' : (strong ? '#75391f' : '#25262c');
        ctx.globalAlpha = (strong ? 0.33 : id === 'uranus' ? 0.02 : 0.08) + random() * 0.08;
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(-r,y);
        ctx.quadraticCurveTo(0,y+6,r,y); ctx.stroke();
      }
      ctx.globalAlpha = 1;
      if (strong) {
        ctx.fillStyle = '#ae512e'; ctx.beginPath(); ctx.ellipse(10,10,7,4,0,0,Math.PI*2); ctx.fill();
      }
    } else {
      for (let i = 0; i < 130; i++) {
        ctx.fillStyle = random() < 0.5 ? '#16090029' : '#fff0cf35';
        ctx.beginPath(); ctx.arc((random()*2-1)*r,(random()*2-1)*r,random()*r*0.24,0,Math.PI*2); ctx.fill();
      }
    }
    const shade = ctx.createRadialGradient(-r*0.37,-r*0.42,0,0,0,r*(outline ? 1.44 : 1.06));
    const sun = id === 'sun';
    shade.addColorStop(0,sun ? '#ffefaf' : '#ffffff42');
    shade.addColorStop(0.48,sun ? '#ffaf32b0' : 'rgba(5,12,24,0)');
    shade.addColorStop(1,sun ? '#ff7209' : 'rgba(0,4,12,0.84)');
    ctx.fillStyle = shade;
    ctx.fillRect(-64,-48,128,96);
    ctx.restore();
    if (body.ring) ring(0,Math.PI);
  }
  drawPortraits(document);
}
