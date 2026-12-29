// 覆盖物与撞击地形分别生成，月海和亮坑辐射纹不会出现在其他星球。
import { bodySeed, mulberry32 } from '../core/random.js';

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

export async function buildImpactField(id, nextFrame) {
  // Worker 被禁用时按时间片让出主线程，生成顺序和种子保持不变。
  let until = performance.now()+7;
  const field = id === 'moon' || id === 'mercury' ? deposits(id) : impacts(id);
  let result = field.next();
  while (!result.done) {
    if (nextFrame && performance.now() >= until) {
      await nextFrame();
      until = performance.now()+7;
    }
    result = field.next();
  }
  return { data: result.value, width: W, height: H };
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

// 每束溅射物有自己的方位、开角、射程和断续的次级细束。
// 角度以整周回绕；离坑口越近，覆盖物越容易连成扇面。
function rayField(random) {
  const count = 8 + Math.floor(random()*7);
  const lobes = Array.from({length:count}, () => ({
    center: .23+.54*random(), width: .019+.074*random()**2,
    reach: .26+.74*random(), density: .39+.68*random(),
    phase: 2*Math.PI*random(), split: (random()-.5)*.26
  }));
  return (angle, r, t) => {
    const x = (angle/(2*Math.PI)+1)*count;
    const arm = lobes[Math.floor(x)%count];
    if (t>=arm.reach) return 0;
    const u = t/arm.reach;
    const bend = .018*Math.sin(arm.phase+r*.46)+arm.split*.39*u;
    const d = x-Math.floor(x)-arm.center-bend;
    const width = arm.width + .14/(1+r*.43);
    if (Math.abs(d)>3*width+.14) return 0;
    const tail = Math.sin(arm.phase*3+r*.69);
    const main = Math.exp(-((d/width)**2));
    const fork = (d-arm.split-.022*tail)/(width*.52);
    const strands = .69 + .24*Math.cos(arm.phase+d*74)+.14*Math.cos(arm.phase*.48+1.31*r);
    const streak = Math.max(0,main*strands+.57*Math.exp(-fork*fork));
    return streak*arm.density*(1-u)**.83*(.84+.16*tail);
  };
}

// 仅两通道，R 用作月海范围，G 用作喷发沉积。在局部球面上求方位角，
// 让远处的溅射物呈稀疏、长短不一的射纹，避免沿着纬线拉长。
function* deposits(id) {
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
    yield;
    const phase = random()*Math.PI*2;
    const rays = rayField(random);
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
      const fan = .77+.14*Math.cos(3*a+phase)+.11*Math.sin(7*a+phase);
      const ejecta = clamp((range-.53)*2.14)*Math.exp(-Math.max(0,range-1.)*.62);
      const beam = rays(a,range,arc/radius)*clamp((range-.92)*.99);
      const value = clamp((ejecta*.8+beam*1.39)*fan*power*(.32+1.21*random()));
      data[i*2+1] = Math.max(data[i*2+1],Math.round(255*value));
    });
  }
  return data;
}

// 新壳和古老冰原保留的撞击史不同。参数依次为大坑密度、尺寸、破损与溅射亮度。
// 相对尺寸用于区分地貌，并非逐坑测绘。命名主坑单独在球面上重建。
const CRUST = {
  europa: [.017,.41,.66,.26], enceladus: [.25,.71,.35,.32], triton: [.04,.63,.8,.22],
  ganymede: [.66,1.06,.62,1.15], callisto: [1.46,1.03,.72,1.48],
  mimas: [1.04,1.35,.32,.55], rhea: [1.18,1.14,.35,.88], tethys: [1.07,1.11,.60,.41],
  dione: [.96,1.18,.49,.88], iapetus: [1.02,1.50,.53,.55],
  titania: [.76,1.16,.54,.88], oberon: [.81,1.35,.34,1.23], umbriel: [1.24,1.37,.62,.60],
  miranda: [.88,1.08,.42,.52], ariel: [.81,1.13,.53,.73], charon: [.76,1.24,.52,.58],
  pluto: [.55,1.,.56,.39], eris: [.21,.86,.84,.11], makemake: [.36,1.35,.77,.19],
  haumea: [.54,1.16,.69,.35], phobos: [.66,1.56,.23,.28], deimos: [.38,1.38,.69,.46],
  amalthea: [.65,1.21,.49,.51], proteus: [.74,1.29,.46,.54],
  pallas: [1.31,1.36,.31,.43], hygiea: [.66,1.11,.54,.37]
};

function* impacts(id) {
  const [density,scale,age,ejecta] = CRUST[id];
  const unit = W / 360;
  const rnd = mulberry32(bodySeed(id));
  const height = new Float32Array(W*H);
  const tone = new Float32Array(W*H);
  const data = new Uint8Array(W*H*4);
  const stamp = surfaceStamp();
  const darkFloors = id === 'oberon' || id === 'proteus';
  function crater(lon,lat,size,fresh) {
    const radius = size*unit;
    const worn = age*(1.-fresh);
    const power = (.146+.147*fresh-.071*worn)*radius**.875;
    const broad = ease(clamp((radius-2)/11));
    const depth = .76 + .40*rnd();
    const center = broad*(.21+.43*rnd());
    const breakage = .016 + .045*worn;
    const phase = Math.PI*2*rnd();
    const cos = Math.cos(phase), sin = Math.sin(phase);
    const rays = fresh>.845 && radius>1.35 && radius<17 ? Math.floor(6+rnd()*10) : 0;
    const spread = rays ? 2.0+3.2*rnd()*ejecta : 1.57;
    const wall = .71-.29*broad+.22*worn;
    const cx = Math.floor((lon+180)*unit), cy = Math.min(H-1,Math.floor((lat+90)*unit));
    const floor = height[cy*W+cx];
    const bright = (fresh**4)*ejecta*(radius > 18 ? .31 : 1);
    stamp(lon,lat,size,size,spread,(k,r,dx,dy) => {
      // 不同朝向的塌陷坑壁、断续台地和几股较远的亮溅射带。
      const u = (cos*dx-sin*dy)/(r+.00001), v = (cos*dy+sin*dx)/(r+.00001);
      const tri = u*(4*u*u-3);
      const crack = tri + .47*v*(16*u*u*u*u-12*u*u+1) + .27*tri*(4*tri*tri-3);
      const d = r*(1.+breakage*crack);
      if (d < 1.51) {
        const bowl = ease(clamp((.986-d)/wall));
        const rim = 1-ease(clamp(Math.abs(d-.996)/(.216+.14*worn)));
        const terrace = broad*(1-ease(clamp(Math.abs(d-.77)/.108)));
        const peak = center*(1-ease(clamp(d/.245)));
        const transition = ease(clamp((1.5-d)/.56));
        const talus = (rnd()-.5)*.061*broad*transition;
        const profile = .235*rim - bowl*depth + peak + .078*terrace + talus/Math.sqrt(1+power);
        // 以落点原有高度为基准。小坑只能削平自己尺寸以内的高差，
        // 不能把整片大坑底拉回球面，尤其不能在低角度日照下产生尖柱。
        const fill = Math.max(-power,Math.min(power,floor-height[k]));
        height[k] += transition*(.62-.23*worn)*fill + power*profile;
        tone[k] *= 1-transition*.83;
        tone[k] += (.078*rim + .14*peak + talus - (darkFloors ? .205 : .081)*bowl)*(.53+.55*fresh);
      }
      if (bright>.025) {
        const apron = .67*ease(clamp((1.64-d)/.61))*ease(clamp((d-.37)/.51));
        let beam = 0;
        if (rays && d>1) {
          const a = Math.atan2(dy,dx) + phase;
          const vein = .49*Math.cos(a*rays+.036*d) + .35*Math.sin(23*a-phase) + .22*Math.cos(41*a);
          beam = (.22 + .78*Math.max(0,vein))**2 * clamp((spread-r)/(spread-1))**1.53;
        }
        tone[k] += (apron+.64*beam)*bright*(.27+.31*rnd());
      }
    });
  }
  // 先形成破损的盆地，再叠加小坑。稀疏新坑最后打穿早期沉积。
  for (const [count,lo,hi] of [[25,4,8.6],[214,1.46,3.97],[2810,.44,1.46],[34300,.12,.48],[58000,.05,.165]]) {
    const batch = lo>1 ? 1 : lo>.4 ? 32 : 384;
    const limit = Math.round(count*(lo>1 ? density : density**.68));
    for (let i=0; i<limit; i++) {
      if (i % batch === 0) yield;
      const lon = rnd()*360 - 180, lat = Math.asin(2*rnd()-1)/RAD;
      const radius = (lo+(hi-lo)*rnd()**2)*(lo>1 ? scale : 1);
      crater(lon,lat,radius,rnd()**(lo>3 ? 3.1 : 1.77));
    }
  }

  // 罕见的多重冲击会超过 A 通道量程。先平滑压缩深坑，再由同一高度求坡度，
  // 避免阴影沿着已被截平的坑底移动，而光照仍指向陡坡。
  for (let k=0; k<height.length; k++) {
    const h = height[k];
    if (Math.abs(h)>6) height[k] = Math.sign(h)*(8-4/(Math.abs(h)-4));
  }
  // R 为局部反照率差，GB 为两条正交坡度，A 以 16 个赤道格距编码相对高度。
  for (let y=0; y<H; y++) {
    if (!(y % 24)) yield;
    const width = Math.max(.03,Math.sin((y+.5)/H*Math.PI));
    const south = Math.max(0,y-1)*W, north = Math.min(H-1,y+1)*W;
    for (let x=0; x<W; x++) {
      const k = y*W+x, i = k*4;
      const eastSlope = (height[y*W + ((x+1)&(W-1))] - height[y*W + ((x-1)&(W-1))]) / width;
      const northSlope = height[north+x] - height[south+x];
      data[i] = Math.round(255*clamp(.5+tone[k]));
      data[i+1] = Math.round(255*clamp(.5-eastSlope*.32));
      data[i+2] = Math.round(255*clamp(.5-northSlope*.32));
      data[i+3] = Math.round(255*clamp(.5+height[k]/16));
    }
  }
  return data;
}
