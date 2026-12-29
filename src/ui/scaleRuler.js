import { BODY_BY_ID } from '../data/bodies.js';
import { AU } from '../data/constants.js';
import { LEVELS, SURFACE_RADIUS, fmtDistance, metresAt, scaleFraction } from '../core/scale.js';
import { portraitDistance } from '../core/viewState.js';

// 轨道和地表共用原生范围控件。滑块接收目标位置，细线跟随仍在移动的镜头。
// 连续按键累加在上次输入上，避免相机惯性把未走完的距离写回输入框。
export class ScaleRuler {
  constructor(track, move) {
    this.track = track;
    this.slider = track.querySelector('input');
    this.output = track.querySelector('output');
    this.marks = track.querySelector('#scale-marks');
    const seek = metres => {
      this.seeking = true;
      move(metres);
      this.show(metres);
    };
    const change = () => seek(metresAt(this.slider.valueAsNumber / this.slider.max, this.range));
    this.slider.addEventListener('input', change);
    this.slider.addEventListener('keydown', e => {
      const step = { ArrowLeft:-1, ArrowUp:-1, ArrowRight:1, ArrowDown:1 }[e.key];
      if (!step) return;
      e.preventDefault();
      this.slider.valueAsNumber += step * 100;
      change();
    });
    // 指针松开后恢复场景快捷键。Tab 导航仍可用方向键细调。
    this.slider.addEventListener('pointerdown', () => track.classList.add('dragging'));
    const release = () => {
      track.classList.remove('dragging');
      this.slider.blur();
    };
    this.slider.addEventListener('pointerup', release);
    this.slider.addEventListener('pointercancel', release);
    this.slider.addEventListener('lostpointercapture', release);
    this.marks.addEventListener('click', e => {
      const mark = e.target.closest('button');
      if (mark) seek(+mark.dataset.metres);
    });
    new ResizeObserver(() => this.layout()).observe(track);
  }

  update(body, frame, metres, range, target) {
    if (body !== this.body || frame !== this.frame) {
      this.body = body;
      this.frame = frame;
      this.range = range;
      this.at = null;
      this.slider.setAttribute('aria-label', body.name + (body.id === 'earth' ? '距地表高度' : '距中心距离'));
      this.layout(true);
    }
    if (target == null) this.seeking = false;
    this.show(this.seeking ? target : metres);
    if (this.seeking) {
      this.track.style.setProperty('--camera', 100 * scaleFraction(metres,range) + '%');
    }
    this.track.classList.toggle('seeking', !!this.seeking);
  }

  show(metres) {
    const at = Math.round(this.slider.max * Math.min(1, Math.max(0, scaleFraction(metres,this.range))));
    if (this.at === at) return;
    this.at = at;
    this.track.style.setProperty('--pos', 100*at/this.slider.max + '%');
    if (this.slider.valueAsNumber !== at) this.slider.valueAsNumber = at;
    const value = (this.body.id === 'earth' ? '距地表 ' : '距中心 ') + fmtDistance(metres);
    this.slider.setAttribute('aria-valuetext', value);
    this.output.textContent = value;
  }

  layout(force = false) {
    const { body, frame, range } = this;
    if (!body) return;
    const {width, height} = this.track.getBoundingClientRect();
    if (!width || !height || (!force && width === this.width && height === this.height)) return;
    this.width = width;
    this.height = height;
    const horizontal = getComputedStyle(this.slider).writingMode === 'horizontal-tb';
    this.slider.setAttribute('aria-orientation', horizontal ? 'horizontal' : 'vertical');
    const length = horizontal ? width : height;
    const earth = body.id === 'earth';
    const overview = Math.min(range.max, LEVELS.solar.distance * frame.overviewScale - (earth ? SURFACE_RADIUS : 0));
    const home = portraitDistance(body,frame,innerHeight) - (earth ? SURFACE_RADIUS : 0);
    // 第三列是拥挤时的保留顺序。按实际像素避让，始终保留原本的对数位置。
    const labels = earth
      ? [[overview,'太阳系',0], [AU,'1 AU',3], [BODY_BY_ID.moon.a,'地月距离',4], [home,'地球近景',2],
         [4e5,'近地轨道',5], [1e4,'10 km',6], [range.min,'地表',1]]
      : [[overview,'太阳系',0], [AU,'1 AU',2], [1e10,'1000 万 km',4], [1e9,'100 万 km',3],
         [1e8,'10 万 km',5], [1e7,'1 万 km',6], [1e6,'1000 km',7], [range.min,'最近视距',1]];
    const entries = labels.filter(([m]) => m >= range.min && m <= range.max).map(([m,label,priority]) => {
      // 手机文字是滑块自身的刻度说明，整条区域均可拖动。桌面文字还可以点击。
      const el = document.createElement(horizontal ? 'span' : 'button');
      if (horizontal) el.setAttribute('aria-hidden','true');
      else {
        el.type = 'button';
        el.dataset.metres = m;
        el.title = label + ' · ' + fmtDistance(m);
      }
      el.textContent = label;
      const at = scaleFraction(m,range)*length;
      el.style.setProperty('--at', 100*at/length + '%');
      return {el, at, priority};
    });
    this.marks.replaceChildren(...entries.map(e => e.el));
    const taken = [];
    for (const item of entries.sort((a,b) => a.priority-b.priority)) {
      const {el,at} = item;
      const half = (horizontal ? el.offsetWidth : el.offsetHeight)/2;
      const center = horizontal ? Math.max(half,Math.min(length-half,at)) : at;
      const gap = horizontal ? 12 : 2;
      if (!half || taken.some(t => Math.abs(t.center-center) < half+t.half+gap)) continue;
      item.visible = true;
      item.center = center;
      taken.push({at,center,half});
    }
    for (const {el,at,center,visible} of entries) {
      el.hidden = !visible;
      if (visible && center !== at) el.style.setProperty('--at', 100*center/length + '%');
    }
    const perDecade = length/Math.log10(range.max/range.min);
    const factors = perDecade >= 32 ? [1,2,4,6,8] : perDecade >= 14 ? [1,2,5] : perDecade >= 8 ? [1,3] : [1];
    const tick = (at,cls) => `<i style="--at:${100*at/length}%" class="${cls}"></i>`;
    const ticks = taken.map(t => tick(t.at,'landmark'));
    for (let n = Math.floor(Math.log10(range.min)); n <= Math.log10(range.max); n++) {
      for (const k of factors) {
        const m = k * 10 ** n;
        if (m <= range.min || m >= range.max) continue;
        const at = scaleFraction(m,range)*length;
        if (!taken.some(t => Math.abs(t.at-at)<3)) ticks.push(tick(at,k===1?'major':''));
      }
    }
    this.track.querySelector('#scale-ticks').innerHTML = ticks.join('');
  }
}
