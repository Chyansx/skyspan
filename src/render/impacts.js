// 覆盖物与撞击地形分别生成，月海和亮坑辐射纹不会出现在其他星球。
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
const LUNAR = [
  [-11.36,-43.3,1.43,1], [-20.1,9.6,1.55,0.8], [-47.5,23.7,0.7,0.96],
  [-9.3,51.6,1.7,0.15], [-14.4,-58.8,3.7,0.18], [-68.5,-5.4,2.9,0.1],
  [3.2,-9.2,2.5,0.1], [23.6,9.2,0.51,0.91], [68,-8,2.4,0.18],
  [-45.5,21.4,0.7,0.4], [-15,29,1.4,0.4], [9.1,-0.6,0.75,0.45]
];

// 经度、纬度、角半径和新鲜程度。溅射纹方向和范围由固定种子模拟。
const MERCURIAN = [
  [16.8,57.8,1.34,1], [-31.35,-11.3,.73,.92], [-12.5,-33.9,1,.96],
  [-69.5,-20.4,.75,.78], [135.7,18.6,.67,.76], [125.1,-44.9,.8,.92],
  [163.1,52.5,.41,.68], [-158.4,10.54,.43,.85]
];

export function buildImpactField(id) {
  const data = id === 'moon' || id === 'mercury' ? deposits(id) : impacts();
  return { data, width: W, height: H };
}

function surfaceStamp() {
  const unit = W / 360;
  // 经纬网在两极收敛。每一行分别求局部东西方向缩放，经度循环取样。
  const widths = Float32Array.from({length:H},(_,i) =>
    Math.max(0.03,Math.sin((i+0.5)/H*Math.PI)));
  return (lon, lat, rx, ry, radius, draw) => {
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
}

// 仅两通道，R 用作月海范围，G 用作喷发沉积。在局部球面上求方位角，
// 让远处的溅射物呈稀疏、长短不一的射纹，避免沿着纬线拉长。
function deposits(id) {
  const data = new Uint8Array(W*H*2);
  const stamp = surfaceStamp();
  if (id === 'moon') {
    for (const [lon,lat,rx,ry] of SEAS) {
      stamp(lon,lat,rx,ry,1.28,(i,r) => {
        data[i*2] = Math.max(data[i*2], Math.round(255 * ease(clamp((1.28-r)/.56))));
      });
    }
  }
  const random = mulberry32(id === 'moon' ? 4021 : 934);
  for (const [lon,lat,size,power] of id === 'moon' ? LUNAR : MERCURIAN) {
    const phase = random()*Math.PI*2;
    const spokes = 6 + Math.floor(random()*8);
    const branch = 19 + Math.floor(random()*16);
    const length = 19 + 17*random();
    const s = Math.sin(lat*RAD), c = Math.cos(lat*RAD);
    const radius = size*(power > .6 ? length : 2);
    stamp(lon,lat,radius,radius,1.44,(i) => {
      const dx = (i%W+.5)*2*Math.PI/W - (lon+180)*RAD;
      const y = (Math.floor(i/W)+.5)*Math.PI/H - Math.PI/2;
      const cosY = Math.cos(y), sinY = Math.sin(y);
      const arc = Math.acos(Math.min(1, c*cosY*Math.cos(dx)+s*sinY))/RAD;
      if (arc >= radius) return;
      const a = Math.atan2(cosY*Math.sin(dx),c*sinY - s*cosY*Math.cos(dx)) + phase;
      const range = arc/size;
      const strand = .49*Math.sin(spokes*a+.017*range)+.36*Math.sin(branch*a+phase);
      const ray = strand+.23*Math.cos(47*a+.014*range)+.19*Math.sin(85*a+phase);
      const ejecta = clamp((range-.42)*2.1)*Math.exp(-Math.max(0,range-1.)*.68);
      const fan = .75+.25*Math.cos(3*a+phase);
      const beam = Math.max(0,ray)**2*clamp((range-1.)*.7)*(1-arc/radius)**1.48;
      const value = clamp((ejecta*.88+beam*fan*.88)*power*(.68+.7*random()));
      data[i*2+1] = Math.max(data[i*2+1],Math.round(255*value));
    });
  }
  return data;
}

function impacts() {
  const stamp = surfaceStamp();
  const unit = W / 360;
  const rnd = mulberry32(912083);
  const height = new Float32Array(W*H);
  const albedo = new Float32Array(W*H);
  const data = new Uint8Array(W*H*4);
  function crater(lon, lat, size, freshness) {
    const power = (0.11 + 0.19*freshness) * Math.pow(unit * size,0.91);
    stamp(lon,lat,size,size,1.4,(i,r) => {
      // 坑底、内壁、隆起边缘和中央峰。新坑覆盖旧坑，坑外地面连续过渡。
      const lip = (1-ease(clamp(Math.abs(r-0.99)/0.33)))*0.37;
      const bowl = ease(clamp((0.95-r)/0.57));
      const peak = (size > 0.8 ? 0.48 : 0.14) * (1 - ease(clamp(r/0.31)));
      const mix = clamp((1.3-r)*2);
      height[i] = height[i]*(1-0.84*mix) + (lip-bowl+peak)*power;
      albedo[i] += (0.21*lip - 0.09*bowl + 0.12*peak)*freshness;
    });
  }
  for (const [count,lo,hi] of [[185,1.55,4.15],[2350,0.46,1.6],[29000,0.13,0.52],[52000,0.05,0.17]]) {
    for (let i=0; i<count; i++) {
      const lon = rnd()*360 - 180, lat = Math.asin(2*rnd()-1)/RAD;
      const radius = lo + (hi-lo)*rnd()**2;
      crater(lon,lat,radius,rnd()**1.7);
    }
  }

  for (let y=0; y<H; y++) {
    const width = Math.max(.03,Math.sin((y+.5)/H*Math.PI));
    const south = Math.max(0,y-1)*W, north = Math.min(H-1,y+1)*W;
    for (let x=0; x<W; x++) {
      const k = y*W+x, i = k*4;
      const eastSlope = (height[y*W + ((x+1)&(W-1))] - height[y*W + ((x-1)&(W-1))]) / width;
      const northSlope = height[north+x] - height[south+x];
      data[i] = Math.round(255*clamp(0.5 + albedo[k] + (rnd()-0.5)*0.087));
      data[i+1] = Math.round(255*clamp(0.5 - eastSlope*0.32));
      data[i+2] = Math.round(255*clamp(0.5 - northSlope*0.32));
      data[i+3] = 255;
    }
  }
  return data;
}
