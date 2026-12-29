// 由球面撞击坑合成反照率、坡度和月海遮罩。大月海与少数显著陨坑按大致经纬度布置，
// 其余撞击纹理是固定种子的示意。只有靠近岩质天体时才生成，所有岩质天体共用一张纹理。
import * as THREE from 'three';
import { mulberry32 } from '../core/random.js';

const W = 2048, H = W / 2;
const RAD = Math.PI / 180;
const clamp = x => Math.max(0, Math.min(1, x));
const ease = x => x*x*(3 - 2*x);

// 东经、北纬、东西和南北方向半径（度）。边缘在着色器里由多尺度噪声细化。
const SEAS = [
  [-18,33,19,17], [-41,15,20,20], [-51,1,16,13], [-29,4,14,8],
  [-16,-20,13,11], [-38,-24,7,8], [-3,14,8,6], [18,27,12,12],
  [31,8,14,12], [42,-3,10,12], [51,-7,10,10], [35,-15,6,7],
  [59,17,8,7], [-30,57,11,3], [-11,57,9,4], [0,59,9,2], [11,57,5,3],
  [-64,-6,4,4], [-10,9,5,6], [7,19,6,4], [-31,-10,8,7], [-24,-14,7,7],
  [-91,-19,8,8], [147,27,6,6], [164,-26,5,4], [83,3,6,11]
];
const IMPACTS = [
  [-11.36,-43.3,1.43,1], [-20.1,9.6,1.55,0.8], [-47.5,23.7,0.7,0.96],
  [-9.3,51.6,1.7,0.15], [-14.4,-58.8,3.7,0.18], [-68.5,-5.4,2.9,0.1],
  [3.2,-9.2,2.5,0.1], [23.6,9.2,0.51,0.91], [68,-8,2.4,0.18],
  [-45.5,21.4,0.7,0.4], [-15,29,1.4,0.4], [9.1,-0.6,0.75,0.45]
];

export function buildImpactTexture() {
  const rnd = mulberry32(912083);
  const height = new Float32Array(W*H);
  const albedo = new Float32Array(W*H);
  const seas = new Uint8Array(W*H);
  const data = new Uint8Array(W*H*4);
  const unit = W / 360;
  // 经纬网在两极收敛。每一行分别求局部东西方向缩放，经度循环取样。
  const widths = Float32Array.from({length:H},(_,i) =>
    Math.max(0.03,Math.sin((i+0.5)/H*Math.PI)));
  const stamp = (lon, lat, rx, ry, radius, draw) => {
    const cx = (lon + 180)*unit, cy = (lat + 90)*unit;
    const bottom = Math.max(0,Math.floor(cy - radius*ry*unit));
    const top = Math.min(H,Math.ceil(cy + radius*ry*unit));
    for (let y = bottom; y < top; y++) {
      const dy = (y+0.5-cy)/(ry*unit);
      const step = widths[y]/(rx*unit);
      const span = Math.min(W/2, radius/step);
      for (let x = Math.floor(cx-span); x < cx+span; x++) {
        const dx = (x+0.5-cx)*step;
        const d2 = dx*dx + dy*dy;
        if (d2 <= radius*radius) draw(y*W + (x & (W-1)), Math.sqrt(d2), dx, dy);
      }
    }
  };
  for (const [lon,lat,rx,ry] of SEAS) {
    stamp(lon,lat,rx,ry,1.32,(i,r) => {
      seas[i] = Math.max(seas[i], Math.round(255 * ease(clamp((1.32-r)/0.65))));
    });
  }
  function crater(lon, lat, size, freshness, rays = false) {
    const angle = rnd() * Math.PI*2;
    const power = (0.11 + 0.19*freshness) * Math.pow(unit * size,0.91);
    const radius = rays ? 12 : 1.65;
    stamp(lon,lat,size,size,radius,(i,r,dx,dy) => {
      if (r > 1.4) {
        if (!rays) return;
        const phi = Math.atan2(dy,dx) + angle;
        const ray = Math.max(0, Math.sin(17*phi + 0.06*r)*0.48 + Math.cos(37*phi)*0.32 + Math.sin(73*phi)*0.2);
        albedo[i] += freshness*0.38*ray**2 * (1 - r/radius) * (0.4 + rnd());
        return;
      }
      // 坑底、内壁、隆起边缘和中央峰。新坑覆盖旧坑，坑外地面连续过渡。
      const lip = (1-ease(clamp(Math.abs(r-0.99)/0.33)))*0.37;
      const bowl = ease(clamp((0.95-r)/0.57));
      const peak = (size > 0.8 ? 0.48 : 0.14) * (1 - ease(clamp(r/0.31)));
      const mix = clamp((1.3-r)*2);
      height[i] = height[i]*(1-0.84*mix) + (lip-bowl+peak)*power;
      albedo[i] += (0.21*lip - 0.09*bowl + 0.12*peak)*freshness;
      if (rays) albedo[i] += 0.18*freshness*mix;
    });
  }
  for (const [count,lo,hi] of [[185,1.55,4.15],[2350,0.46,1.6],[29000,0.13,0.52],[52000,0.05,0.17]]) {
    for (let i=0; i<count; i++) {
      const lon = rnd()*360 - 180, lat = Math.asin(2*rnd()-1)/RAD;
      const radius = lo + (hi-lo)*rnd()**2;
      if (radius > 1.8 && Math.abs(lon) < 67 && lat > -35 && lat < 51) continue;
      crater(lon,lat,radius,rnd()**1.7);
    }
  }
  for (const [lon,lat,r,light] of IMPACTS) crater(lon,lat,r,light,light > 0.6);

  for (let y=0; y<H; y++) {
    const south = Math.max(0,y-1)*W, north = Math.min(H-1,y+1)*W;
    for (let x=0; x<W; x++) {
      const k = y*W+x, i = k*4;
      const eastSlope = (height[y*W + ((x+1)&(W-1))] - height[y*W + ((x-1)&(W-1))]) / widths[y];
      const northSlope = height[north+x] - height[south+x];
      data[i] = Math.round(255*clamp(0.5 + albedo[k] + (rnd()-0.5)*0.087));
      data[i+1] = Math.round(255*clamp(0.5 - eastSlope*0.32));
      data[i+2] = Math.round(255*clamp(0.5 - northSlope*0.32));
      data[i+3] = seas[k];
    }
  }
  const texture = new THREE.DataTexture(data,W,H);
  texture.wrapS = THREE.RepeatWrapping;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}
