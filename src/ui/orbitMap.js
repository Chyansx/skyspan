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
    this.ctx = button.querySelector('canvas').getContext('2d');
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
    this.scale = Math.min(390 / (maxX - minX), 171 / (maxY - minY));
    this.center = [210 - this.scale*(minX + maxX)/2, 100 - this.scale*(minY + maxY)/2];
    this.last = null;
  }

  draw(jd) {
    if (this.button.hidden || this.last === jd || !this.button.offsetWidth) return;
    this.last = jd;
    const c = this.ctx;
    const sc = this.scale;
    c.resetTransform();
    c.clearRect(0,0,420,200);
    c.translate(...this.center);
    c.save();
    c.scale(sc,sc);
    for (const { key, path } of this.paths) {
      c.lineWidth = (key === this.id ? 2 : 1.55) / sc;
      c.strokeStyle = key === this.id ? '#d9e1ecbd' : '#b0bdd458';
      c.stroke(path);
    }
    c.restore();

    const point = (x,y,r,color) => {
      c.beginPath();
      c.arc(x,y,r,0,Math.PI*2);
      c.fillStyle = color;
      c.fill();
    };
    point(0,0,6.5,'#ffd394');
    for (const { key, position: p } of this.paths) {
      const [u,v] = project(p.x,p.y,p.z);
      const x = u*sc, y = v*sc;
      if (key !== this.id) {
        point(x,y,3.7,'#969fae');
        continue;
      }
      point(x,y,12,'#0d1118');
      c.lineWidth = 1.65;
      c.strokeStyle = '#f3f7fc';
      c.stroke();
      point(x,y,6.3,'#f9faff');
    }
  }
}
