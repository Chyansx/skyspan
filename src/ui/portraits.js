import { bodySeed, mulberry32 } from '../core/random.js';
import { GIANT_AXES, BASINS, LUNAR_SEAS } from '../data/figures.js';
import { figureOutline } from '../render/figures.js';
import { ringProfile } from '../render/rings.js';

const TAU = Math.PI*2;
const TILT = { jupiter: -.41, saturn: -.36, uranus: .99, neptune: .46, venus: -.33, moon: 0 };
const BASE = {
  sun: '#ff9f36', mercury: '#b9aca0', moon: '#bbb8b2', venus: '#ecd098', mars: '#cf7c4b',
  jupiter: '#ede0ca', neptune: '#407fbb', saturn: '#e9cd9c', uranus: '#87ccd0', titan: '#dea458',
  io: '#efca7d', europa: '#ecdec5', callisto: '#726662', charon: '#ada59e', pluto: '#ac7961',
  eris: '#e4e4e0', makemake: '#be7c52', haumea: '#d1ced0', iapetus: '#d4cdc1'
};

// 单位为图中赤道半径，使用固定姿态，方便在导航、目录和搜索间辨认。
function oval(ctx, color, x, y, rx, ry=rx, tilt=0) {
  ctx.beginPath();
  ctx.ellipse(x,y,rx,ry,tilt,0,TAU);
  ctx.fillStyle = color;
  ctx.fill();
}

function arc(ctx, color, y, depth, width, end=y) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(-1.1,y);
  ctx.quadraticCurveTo(0,depth*2+(y+end)/2,1.1,end);
  ctx.stroke();
}

// 将主场景的预乘颜色和不透明度分箱缩小。前后半环分开画，环缝和球缘都能透出背景。
function ringPainter(ctx, body) {
  const { inner, outer, data } = ringProfile(body.id);
  const scale = GIANT_AXES[body.id][0];
  const open = body.id === 'saturn' ? .34 : .49;
  const g = ctx.createRadialGradient(0,0,inner/scale,0,0,outer/scale);
  g.addColorStop(0,'#0000');
  // 缩略图里环宽约 30 / 11 像素。细于像素的窄环先求平均，避免圆弧断成亮点。
  const bins = body.id==='saturn' ? 32 : 8;
  const samples = data.length/(bins*4);
  for (let i=0; i<bins; i++) {
    let r=0, b=0, green=0, a=0;
    for (let j=i*samples*4; j<(i+1)*samples*4; j+=4) {
      r+=data[j]; green+=data[j+1]; b+=data[j+2]; a+=data[j+3];
    }
    const alpha = 1-(1-a/(samples*255))**(1/open);
    const k = 255/Math.max(a,1);
    g.addColorStop((i+.5)/bins,`rgba(${r*k},${green*k},${b*k},${alpha})`);
  }
  g.addColorStop(1,'#0000');
  return front => {
    ctx.save();
    ctx.scale(1,open);
    ctx.fillStyle = g;
    ctx.fillRect(-2.5,front ? 0 : -2.5,5,2.5);
    ctx.restore();
  };
}

function clouds(ctx, id, random) {
  if (id === 'sun') {
    for(let i=0; i<430; i++) oval(ctx,random()<.35 ? '#ae451741' : '#ffea994c',
      2*random()-1,2*random()-1,.013+.069*random());
    oval(ctx,'#7b2806',-.24,-.24,.076,.053,-.36);
    oval(ctx,'#923416',-.086,-.27,.032);
    oval(ctx,'#b14d1c',.37,.23,.046);
    return;
  }
  if (id === 'venus') {
    for (let i=0; i<43; i++) {
      const y = random()*2-1;
      arc(ctx,i%3 ? '#fff0c842' : '#98522048',y,-.46*y,.022+.17*random(),y*1.37-.24);
    }
    return;
  }
  const jove = id==='jupiter', blue = id==='uranus' || id==='neptune';
  const dark = jove ? '#974d28' : blue ? '#184778' : '#7f5135';
  if (jove) {
    for (const y of [-.32,.12]) {
      arc(ctx,'#bc774d',y,.11,.19);
      arc(ctx,'#774933',y-.048,.11,.038);
    }
    arc(ctx,'#6b7680',-.195,.11,.049);
    arc(ctx,'#eebc7e',-.102,.11,.071);
  }
  ctx.save();
  for (let i=0; i<50; i++) {
    const y = random()*2-1;
    ctx.globalAlpha = (jove ? .24 : .10)*random();
    arc(ctx,i%2 ? '#fff4e2' : dark,y,.11,.014+.103*random(),y+.047*random());
  }
  ctx.restore();
  if (jove || id==='neptune') {
    oval(ctx,jove ? '#f8e8cb' : '#b9def3',.15,.34,.247,.127);
    oval(ctx,jove ? '#c0522c' : '#153b73',.16,.366,.196,.112);
    oval(ctx,jove ? '#863c22' : '#0f2c58',.145,.36,.111,.049,-.2);
  } else if (id==='saturn') {
    arc(ctx,'#69401f56',-.23,.13,.13);
    arc(ctx,'#3d3023c7',.014,.202,.119);
  } else {
    const titan = id==='titan';
    arc(ctx,titan ? '#936436' : '#c0e2de',-.97,.23,.43);
    arc(ctx,'#f0e8cb70',-.76,.23,.034);
  }
}

// 保留在 20–40 像素下仍有辨识度的地貌。亮壁朝向与球面受光一致。
function crater(ctx, x, y, r, depth=1) {
  ctx.save();
  ctx.translate(x,y);
  ctx.scale(r,r);
  ctx.globalAlpha = depth;
  oval(ctx,'#fffcf4a1',-.08,-.11,1.05);
  oval(ctx,'#231d1abb',0,0,1);
  oval(ctx,'#dad3c48f',.16,.18,.81);
  if (r>.21) oval(ctx,'#fffce3aa',0,0,.14);
  ctx.restore();
}

function geology(ctx, body, random) {
  const { id } = body;
  const ice = ['europa','enceladus','dione','ganymede','ariel','miranda','titania'].includes(id);
  if (id==='moon') {
    const rad = Math.PI/180;
    for (const [lon,lat,dx,dy] of LUNAR_SEAS) {
      if (Math.abs(lon)>=90) continue;
      oval(ctx,'#62605c',Math.sin(lon*rad)*Math.cos(lat*rad),-Math.sin(lat*rad),
        dx*rad*Math.cos(lon*rad),dy*rad*Math.cos(lat*rad),lon*lat*rad*rad);
    }
  } else if (id==='mars') {
    oval(ctx,'#833f27',.04,.30,.71,.21,.12);
    oval(ctx,'#703b29',.39,.05,.18,.43,-.28);
    oval(ctx,'#f4e9dc',0,-.96,.63,.097);
    oval(ctx,'#ffc49c',.47,.51,.23,.13);
  } else if (id==='pluto') {
    arc(ctx,'#6c3429',.13,.18,.47);
    oval(ctx,'#eddac2',.09,.12,.28,.53,-.48);
    oval(ctx,'#e4c7ae',.44,.13,.22,.48,.55);
  } else if (id==='iapetus') {
    oval(ctx,'#514238',.49,.29,.86,1.27,.18);
    arc(ctx,'#c7b099',-.06,.11,.047);
  } else if (id==='charon') {
    arc(ctx,'#853e21c2',-1,.17,.4);
    arc(ctx,'#39291ea8',.04,.14,.075,-.14);
  } else if (id==='io') {
    oval(ctx,'#b04c20',.19,.21,.42,.36,-.42);
    oval(ctx,'#efb959',.18,.21,.32,.27,-.42);
  }
  const size = body.type==='comet' ? 1.65 : 1.16;
  const rocky = !ice && !['io','pluto','mars'].includes(id);
  for (let i=0; i<190; i++) {
    const x=(2*random()-1)*size, y=2*random()-1;
    const r=.011+(rocky ? .145 : .092)*random()**3;
    const shade = random()<.49 ? '#3927193d' : '#fff6dd4a';
    oval(ctx,shade,x,y,r*1.6,r,random()*Math.PI);
    if (id==='io' && i%5===0) {
      oval(ctx,'#faf4ae9e',x,y,.12,.073);
      oval(ctx,'#432620',x,y,.016+r*.44,.026+r*.26);
    }
    if (i%4===0 && rocky) {
      crater(ctx,x,y,.014+r*.65,.58);
    }
  }
  if (BASINS[id]) {
    const [x,y,,r] = BASINS[id];
    crater(ctx,x*.72,-y,r);
  }
  if (id==='ceres') {
    crater(ctx,-.29,-.25,.16);
    oval(ctx,'#fffff8',-.32,-.27,.056);
    oval(ctx,'#fff',-.2,-.25,.024);
  } else if (id==='callisto') {
    for (let i=1;i<=5;i++) {
      ctx.lineWidth=.023; ctx.strokeStyle='#ece3db9c';
      ctx.beginPath(); ctx.arc(-.21,.04,.092*i,0,TAU); ctx.stroke();
    }
  } else if (ice || id==='mercury') {
    ctx.save();
    const rays = id==='mercury';
    if (rays) ctx.translate(-.27,-.44);
    const color = id==='europa' ? '#822e18ab' : rays ? '#fff8dc87' : '#32415d9e';
    for (let i=0;i<12;i++) {
      ctx.rotate(random()*Math.PI);
      const y = rays ? 0 : random()*1.7-.85;
      const bend = rays ? 0 : random()*.21-.105;
      arc(ctx,color,y,bend,rays ? .021 : .034);
      if (!rays) arc(ctx,'#ffffff83',y+.026,bend,.015);
    }
    ctx.restore();
    if (id==='enceladus') {
      for (let i=0;i<4;i++) arc(ctx,'#357393',.32+.143*i,.09,.046,.14+.143*i);
    }
  }
}

function earth(ctx, r, pixels, weather) {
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
}

export function paintPortrait(body, pixels, weather) {
  const { id } = body;
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 96;
  const ctx = canvas.getContext('2d');
  const random = mulberry32(bodySeed(id));
  const r = id === 'saturn' ? 26 : id === 'uranus' ? 25 : id === 'sun' ? 31 : 36;
  const outline = figureOutline(body);
  const axes = GIANT_AXES[id];
  ctx.translate(64,48);
  ctx.rotate(TILT[id] ?? (outline ? -.32 : .14));
  ctx.scale(r,r);
  const ring = body.ring && ringPainter(ctx,body);
  if (ring) ring(false);
  ctx.save();
  if (axes) ctx.scale(1,axes[1]/axes[0]);
  ctx.beginPath();
  if (outline) {
    for (const point of outline) ctx.lineTo(point.x,-point.y);
    ctx.closePath();
  } else ctx.arc(0,0,1,0,TAU);
  const sun = id==='sun';
  if (sun) { ctx.shadowColor = '#ff942d'; ctx.shadowBlur = 15; }
  ctx.fillStyle = BASE[id] ?? (body.type==='comet' ? '#8d827b' : '#' + body.color.toString(16).padStart(6,'0'));
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.clip();
  if (id==='earth') earth(ctx,r,pixels,weather);
  else if (axes || sun || id==='titan' || id==='venus') clouds(ctx,id,random);
  else geology(ctx,body,random);
  const shade = ctx.createRadialGradient(-.37,-.42,0,0,0,outline ? 1.44 : 1.06);
  shade.addColorStop(0,sun ? '#ffefaf75' : '#ffffff42');
  shade.addColorStop(.48,sun ? '#ffaf3200' : '#050c1800');
  shade.addColorStop(1,sun ? '#ed6309ad' : '#00040cd6');
  ctx.fillStyle = shade;
  ctx.fillRect(-2,-2,4,4);
  ctx.restore();
  if (ring) ring(true);
  return { canvas, radius:r };
}
