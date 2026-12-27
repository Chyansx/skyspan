// 小图与主视图共用轨迹顶点和同一时刻的天体位置。黄道北侧斜视，点径只表示选中状态。
import { OBLIQUITY } from '../data/constants.js';

const inner = ['mercury','venus','earth','mars'];
const outer = ['jupiter','saturn','uranus','neptune'];
const cos = Math.cos(OBLIQUITY), sin = Math.sin(OBLIQUITY);
function project(x, y, z) {
  const a = y * sin - z * cos;
  const b = y * cos + z * sin;
  return [0.86*x - 0.51*a, -0.38*(0.51*x + 0.86*a) - 0.925*b];
}

export class OrbitMap {
  constructor(button, bodies, go) {
    this.button = button;
    const canvas = button.querySelector('canvas');
    this.ctx = canvas.getContext('2d');
    // 按屏幕实际像素绘制细线，避免缩小固定尺寸画布时轨道断成点。
    new ResizeObserver(([entry]) => {
      const width = Math.round(entry.contentRect.width * Math.min(devicePixelRatio, 3));
      if (!width || width === canvas.width) return;
      canvas.width = width;
      canvas.height = Math.round(width * 176 / 420);
      const last = this.last;
      this.last = null;
      if (last != null) this.draw(last);
    }).observe(canvas);
    this.bodies = bodies;
    button.onclick = () => go(this.level);
  }

  select(id) {
    if (this.id === id) return;
    this.id = id;
    const record = this.bodies.get(id);
    this.button.hidden = !record?.orbitLine;
    if (this.button.hidden) return;
    this.level = inner.includes(id) ? 'inner' : outer.includes(id) ? 'outer' : 'solar';
    const group = this.level === 'inner' ? inner : this.level === 'outer' ? outer : [id];
    this.button.title = '在太阳系中查看' + record.body.name + '的轨道';
    this.button.setAttribute('aria-label', this.button.title);
    let minX = 0, maxX = 0, minY = 0, maxY = 0;
    this.paths = group.map(key => {
      const rec = this.bodies.get(key);
      const xyz = rec.orbitLine.geometry.attributes.position.array;
      const path = new Path2D();
      for (let i = 0; i < xyz.length; i += 3) {
        const [x, y] = project(xyz[i], xyz[i + 1], xyz[i + 2]);
        if (i === 0) path.moveTo(x,y);
        else path.lineTo(x,y);
        minX = Math.min(minX,x); maxX = Math.max(maxX,x);
        minY = Math.min(minY,y); maxY = Math.max(maxY,y);
      }
      return { key, path, position: rec.root.position };
    });
    this.scale = Math.min(388 / (maxX - minX), 146 / (maxY - minY));
    this.center = [210 - this.scale*(minX + maxX)/2, 88 - this.scale*(minY + maxY)/2];
    this.last = null;
  }

  draw(jd) {
    if (this.button.hidden || this.last === jd || !this.button.offsetWidth) return;
    this.last = jd;
    const c = this.ctx;
    const sc = this.scale;
    const px = c.canvas.width / 420;
    c.setTransform(px,0,0,c.canvas.height / 176,0,0);
    c.clearRect(0,0,420,176);
    c.translate(...this.center);
    c.save();
    c.scale(sc,sc);
    for (const { key, path } of this.paths) {
      c.lineWidth = (key === this.id ? Math.max(1.9, 1/px) : Math.max(1.5, .8/px)) / sc;
      c.strokeStyle = key === this.id ? '#d6e4f3cc' : '#b0bdd46b';
      c.stroke(path);
    }
    c.restore();

    const point = (x,y,r,color) => {
      c.beginPath();
      c.arc(x,y,r,0,Math.PI*2);
      c.fillStyle = color;
      c.fill();
    };
    let active;
    for (const { key, position: p } of this.paths) {
      const [u,v] = project(p.x,p.y,p.z);
      const x = u*sc, y = v*sc;
      if (key === this.id) active = {x,y};
      else point(x,y,3.8,'#a5b3c4');
    }
    // 虚线对应下方的日心距离。选中点最后画，行星交会时也不会被盖住。
    const {x,y} = active;
    c.save();
    c.beginPath();
    c.moveTo(0,0);
    c.lineTo(x,y);
    c.lineWidth = 1.7;
    c.setLineDash([3,4]);
    c.strokeStyle = '#c4d9f8b0';
    c.stroke();
    c.restore();
    point(0,0,6.3,'#ffda9e');
    point(x,y,11.6,'#0b121a');
    c.lineWidth = Math.max(1.7, .85/px);
    c.strokeStyle = '#e3f1ff';
    c.stroke();
    point(x,y,6.1,'#f5f9ff');
  }
}
