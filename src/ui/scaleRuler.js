import { BODY_BY_ID } from '../data/bodies.js';
import { AU } from '../data/constants.js';
import { LEVELS, SURFACE_RADIUS, fmtDistance, metresAt, scaleFraction } from '../core/scale.js';
import { portraitDistance } from '../core/viewState.js';

// 轨道和地表使用同一个原生范围控件，标记与指针都由真实距离反算。
// 轨道快捷方式会换目标，尺度尺则只改变当前目标的视距。
export class ScaleRuler {
  constructor(track, move) {
    this.track = track;
    this.slider = track.querySelector('input');
    this.output = track.querySelector('output');
    this.marks = track.querySelector('#scale-marks');
    // 鼠标或触屏松开后恢复场景快捷键，Tab 导航仍可用方向键细调。
    this.slider.addEventListener('pointerup', () => this.slider.blur());
    const change = () => move(metresAt(this.slider.valueAsNumber / this.slider.max, this.range));
    this.slider.addEventListener('input', change);
    this.slider.addEventListener('keydown', e => {
      const step = { ArrowLeft:-1, ArrowUp:-1, ArrowRight:1, ArrowDown:1 }[e.key];
      if (!step) return;
      e.preventDefault();
      this.slider.valueAsNumber += step * 100;
      change();
    });
    this.marks.addEventListener('click', e => {
      const mark = e.target.closest('button');
      if (mark) move(+mark.dataset.metres);
    });
  }

  update(body, frame, metres, range) {
    if (body !== this.body || this.frame !== frame) {
      this.body = body;
      this.range = range;
      this.frame = frame;
      this.draw();
    }
    const at = Math.round(10000 * Math.min(1, Math.max(0, scaleFraction(metres,range))));
    if (this.at === at) return;
    this.at = at;
    this.track.style.setProperty('--pos', at/100 + '%');
    this.slider.valueAsNumber = at;
    const value = (body.id === 'earth' ? '距地表 ' : '距中心 ') + fmtDistance(metres);
    this.slider.setAttribute('aria-valuetext', value);
    this.output.textContent = value;
  }

  draw() {
    const { body, frame, range } = this;
    this.at = null;
    const earth = body.id === 'earth';
    const overview = Math.min(range.max, LEVELS.solar.distance * frame.overviewScale - (earth ? SURFACE_RADIUS : 0));
    const home = portraitDistance(body,frame,innerHeight) - (earth ? SURFACE_RADIUS : 0);
    const labels = earth
      ? [[overview,'太阳系'], [AU,'1 AU'], [BODY_BY_ID.moon.a,'地月距离'], [home,'地球近景'], [4e5,'近地轨道'], [1e4,'10 km'], [range.min,'地表']]
      : [[overview,'太阳系'], [AU,'1 AU'], [1e10,'1000 万 km'], [1e9,'100 万 km'], [1e8,'10 万 km'], [1e7,'1 万 km'], [1e6,'1000 km'], [range.min,'最近视距']];
    const at = m => (scaleFraction(m,range)*100).toFixed(3) + '%';
    const ticks = [];
    for (let n = Math.floor(Math.log10(range.min)); n <= Math.log10(range.max); n++) {
      for (const k of [1,2,4,6,8]) {
        const m = k * 10 ** n;
        if (m > range.min && m < range.max) ticks.push(`<i style="--at:${at(m)}" class="${k===1?'major':''}"></i>`);
      }
    }
    this.track.querySelector('#scale-ticks').innerHTML = ticks.join('');
    this.marks.innerHTML = labels.filter(([m],i) => i === labels.length-1 || scaleFraction(m,range) < 0.88)
      .map(([m,label]) => `<button type="button" style="--at:${at(m)}" data-metres="${m}" title="${label} · ${fmtDistance(m)}">${label}</button>`).join('');
    this.slider.setAttribute('aria-label', body.name + (earth ? '距地表高度' : '距中心距离'));
  }
}
