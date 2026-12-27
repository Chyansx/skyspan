// 视图控制：输入、浮层、时间轴、天体资料与场景标注。
import { ALL_BODIES, MOONS } from '../data/bodies.js';
import { OBSERVATIONS } from '../data/observations.js';
import { CITIES, FEATURE_LABELS } from '../data/coastlines.js';
import { dateFromJD } from '../core/astro.js';
import { MIN_JD, MAX_JD, readSharedView } from '../core/viewState.js';
import { LAYERS, LAYER_GROUPS } from '../data/layers.js';

import { BODY_SIGNS, ICONS, phasePath } from './icons.js';
import { shell } from './shell.js';
import { TYPE_LABEL, escapeText as esc, bodyLinks, observationLinks, selectExploreTab } from './explore.js';
import { ViewLibrary } from './library.js';
import { bodyThumbnail, drawPortraits, regionThumbnail, viewThumbnail } from './bodyRail.js';
import { OrbitMap } from './orbitMap.js';
import { placeLabels, placeProbe } from './labels.js';

const el = id => document.getElementById(id);

const norm = (s) => String(s || '').toLowerCase().replace(/[\s'’\-·.]/g, '');
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* 隐私模式忽略 */ } }
};
const REDUCE = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

// 拼音/英文别名（供中文输入法之外的检索方式）
const PY_BODY = {
  sun: 'taiyang', mercury: 'shuixing', venus: 'jinxing', earth: 'diqiu', mars: 'huoxing',
  jupiter: 'muxing', saturn: 'tuxing', uranus: 'tianwangxing', neptune: 'haiwangxing',
  pluto: 'mingwangxing', ceres: 'gushenxing', eris: 'yishenxing', makemake: 'niaoshenxing',
  haumea: 'renshenxing', vesta: 'zaoshenxing', pallas: 'zhishenxing', hygiea: 'jianshenxing',
  halley: 'haleihuixing', encke: 'enkekuixing', '67p': 'chuliumofu gelaximengke huixing', moon: 'yueqiu yueliang 月亮',
  phobos: 'huoweiyi', deimos: 'huoweier', amalthea: 'muweiwu', io: 'muweiyi 伊奥 艾奥',
  europa: 'muweier 欧罗巴', ganymede: 'muweisan 盖尼米德', callisto: 'muweisi 卡利斯托',
  mimas: 'tuweiyi 弥玛斯', enceladus: 'tuweier 恩克拉多斯', tethys: 'tuweisan',
  dione: 'tuweisi', rhea: 'tuweiwu', titan: 'tuweiliu 泰坦', iapetus: 'tuweiba',
  miranda: 'tianweiwu', ariel: 'tianweiyi', umbriel: 'tianweier', titania: 'tianweisan',
  oberon: 'tianweisi', proteus: 'haiweiba', triton: 'haiweiyi 特里同', charon: 'mingweiyi 卡戎'
};

const FEATURE_KIND = { ocean: '海洋', land: '大洲/岛屿', feature: '地貌' };

const SUP = { '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹', '-': '⁻', '+': '⁺' };

function sci(n) {
  if (!n) return '—';
  const e = Math.floor(Math.log10(Math.abs(n)));
  const m = n / Math.pow(10, e);
  return `${m.toFixed(2)} × 10${String(e).split('').map(c => SUP[c] || c).join('')} kg`;
}
function fmtRadius(m) {
  const km = m / 1000;
  if (km < 100) return `${+km.toFixed(1)} km`;
  return `${Math.round(km).toLocaleString('en-US')} km`;
}
function fmtPeriod(days) {
  const d = Math.abs(days);
  if (d < 1) return `${(d * 24).toFixed(1)} 小时`;
  if (d < 400) return `${d.toFixed(2)} 天`;
  if (d < 100000) return `${(d / 365.25).toFixed(2)} 年`;
  return `${(d / 365.25).toFixed(0)} 年`;
}
function fmtRotation(days) {
  if (!days) return '—';
  const retro = days < 0 ? '（逆行）' : '';
  const d = Math.abs(days);
  if (d < 1) return `${(d * 24).toFixed(1)} 小时${retro}`;
  return `${d.toFixed(2)} 天${retro}`;
}

function categoryOf(body, parentName) {
  if (body.parent) return parentName + '的卫星';
  if (body.type !== 'planet') return TYPE_LABEL[body.type];
  if (body.id === 'jupiter' || body.id === 'saturn') return '气态巨行星';
  if (body.id === 'uranus' || body.id === 'neptune') return '冰巨行星';
  return '类地行星';
}

// 摘要中的数值和单位沿用资料页的换算与精度。
function metric([label, text]) {
  const [value, unit] = text.split(' ');
  return `<div><span>${esc(label)}</span><b>${esc(value)}${unit ? ' <small>' + esc(unit) + '</small>' : ''}</b></div>`;
}

const HELP_ROWS = [
  ['滚轮', '缩放，地表以光标为中心'],
  ['拖拽', '轨道旋转 / 地表平移'],
  ['右键 / Shift+拖拽', '地表倾斜视角与朝向'],
  ['双指捏合 / 双指拖动', '缩放 · 倾斜与旋转'],
  ['单击', '选择天体，在地表固定测点'],
  ['双击', '放大 / 聚焦'],
  ['F', '重新取景，地表朝北俯视'],
  ['Enter', '聚焦画面中心天体 / 展开信息卡'],
  ['空格', '播放 / 暂停时间'],
  ['+ / −', '缩放'],
  ['T', '回到当前时刻'],
  ['J', '打开时间跳转（日期输入 / 倒放 / ±1 天）'],
  ['U', '复制视角，可粘贴至搜索框打开'],
  ['B', '打开收藏夹'],
  ['P', '将当前画面保存为 PNG'],
  ['H', '隐藏或显示界面'],
  ['地表读数', '点读数可复制位置和估算高度'],
  ['轨道小图', '切换到对应的行星轨道视图'],
  ['R', '返回太阳系全景'],
  ['C', '进入地球地表'],
  ['L', '图层与筛选'],
  ['/', '搜索天体 · 城市 · 地名'],
  ['0 / 1–8 / 9', '太阳 / 八大行星 / 地球'],
  ['方向键 / WASD', '旋转轨道视角 · 地表平移'],
  ['Q / E', '地表倾斜视角'],
  ['?', '打开 / 关闭本帮助'],
  ['Esc', '关闭面板 / 返回上一层']
];

export class UI {
  constructor(handlers) {
    this.h = handlers;
    this.labelEls = new Map();
    this.suggestIndex = -1;
    this.suggestHits = [];
    this.scrubbing = false;
    this._uiInfoOn = true;
    this._lastInfo = null;
    this.compact = matchMedia('(max-width: 960px), (max-height: 540px)');
    this.searchCompact = matchMedia('(max-width: 720px)');
    this.desktopClosed = store.get('skyspan.infoClosed') === '1';
    this.infoClosed = this.compact.matches || this.desktopClosed;
    this.build();
    this.compact.addEventListener('change', () => {
      this.infoClosed = this.compact.matches || this._hud?.surface || this.desktopClosed;
      this._syncRestore();
    });
    this.searchCompact.addEventListener('change', () => this.closeSearch());
    const smallMap = matchMedia('(max-width: 720px) and (orientation: portrait)');
    const moveScale = () => {
      const scale = el('map-scale');
      if (smallMap.matches) el('zoom-tools').prepend(scale);
      else el('north-up').after(scale);
      this._scaleMpp = null;
    };
    moveScale();
    smallMap.addEventListener('change', moveScale);
  }

  build() {
    const root = el('ui-root');
    root.innerHTML = shell(HELP_ROWS);
    this.orbitMap = new OrbitMap(el('orbit-map'), this.h.bodies, this.h.onLevel);
    this.library = new ViewLibrary(this.h, msg => this.toast(msg), () => this.closeTopPanel());
    this.bindPanels(root);
    this.bindNavigation(root);
    // 软键盘通常只缩小可见视口。把可输入的浮层移到键盘上方，保持相机和天体栏不动。
    const viewport = window.visualViewport;
    if (viewport) {
      const fitInputs = () => {
        const clipped = viewport.scale === 1 && viewport.height < innerHeight - 1;
        root.classList.toggle('short-viewport', clipped);
        if (!clipped) return;
        root.style.setProperty('--visible-height', viewport.height + 'px');
        root.style.setProperty('--view-offset', viewport.offsetTop + 'px');
      };
      viewport.addEventListener('resize', fitInputs);
      viewport.addEventListener('scroll', fitInputs);
      fitInputs();
    }
    // 只有控件尺寸、显隐或窗口改变时才读取布局。天体与地名共用同一组避让区。
    const obstacles = ['topbar', 'zoom-tools', 'view-tools', 'timeline', 'body-rail', 'hud',
      'info-card', 'compact-info', 'surface-tools', 'map-scale'].map(el);
    const bounds = new ResizeObserver(() => {
      this.labelBounds = obstacles.map(node => node.getBoundingClientRect()).filter(r => r.width && r.height);
    });
    for (const node of [root, ...obstacles]) bounds.observe(node);
    el('day-back').onclick = () => this.h.onStepDays(-1);
    el('day-next').onclick = () => this.h.onStepDays(1);

    // 「现在」按钮
    el('tl-now').onclick = () => this.h.onNow && this.h.onNow();
    el('tl-now2').onclick = () => { this.h.onNow && this.h.onNow(); this.closeTimePop(); };

    // 分享视角
    el('share-btn').onclick = () => this.h.onShare && this.h.onShare();

    const jump = () => {
      const value = el('tl-jump').value;
      if (value) this.h.onTimeJump(value);
      else { this.toast('请输入完整的日期和时间'); el('tl-jump').focus(); }
    };
    el('tp-apply').onclick = jump;
    el('tl-jump').addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); jump(); }
    });
    el('tl-prev').onclick = () => this.h.onStepDays(-1);
    el('tl-next').onclick = () => this.h.onStepDays(1);
    el('tl-rev').onclick = () => this.h.onReverse(!this.reverse);

    // 图层面板
    const lpBody = el('lp-body');
    for (const group of LAYER_GROUPS) {
      const title = document.createElement('div');
      title.className = 'lp-group';
      title.textContent = group;
      lpBody.appendChild(title);
      for (const l of LAYERS.filter(x => x.group === group)) {
        const row = document.createElement('label');
        row.className = 'lp-row';
        const cb = document.createElement('input');
        cb.type = 'checkbox'; cb.checked = l.default; cb.dataset.layer = l.id;
        cb.onchange = () => this.h.onLayer && this.h.onLayer(l.id, cb.checked);
        const sw = document.createElement('span'); sw.className = 'switch';
        const span = document.createElement('span'); span.className = 'lp-name'; span.textContent = l.name;
        row.append(cb, sw, span);
        lpBody.appendChild(row);
      }
    }
    el('lp-min').onclick = () => this.h.onLayersPreset('min');
    el('lp-all').onclick = () => this.h.onLayersPreset('all');

    // 时间轴
    const range = el('time-range');
    const cursor = el('time-preview');
    const ticks = cursor.parentElement;
    const preview = day => {
      cursor.textContent = dateFromJD(MIN_JD + day).toISOString().slice(0,10);
      cursor.style.setProperty('--at', 100 * day / range.max + '%');
      cursor.hidden = false;
    };
    range.addEventListener('pointermove', e => {
      if (this.scrubbing || e.pointerType === 'touch') return;
      const r = ticks.getBoundingClientRect();
      const fraction = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
      preview(Math.round(fraction * range.max));
    });
    range.addEventListener('pointerleave', () => { if (!this.scrubbing) cursor.hidden = true; });
    range.addEventListener('pointerdown', () => {
      this.scrubbing = true;
      preview(range.valueAsNumber);
    });
    const finishScrub = () => {
      this.scrubbing = false;
      cursor.hidden = true;
      this._lastJD = null;
    };
    for (const type of ['change','pointerup','pointercancel','lostpointercapture']) range.addEventListener(type, finishScrub);
    range.oninput = () => {
      if (this.scrubbing) preview(range.valueAsNumber);
      this.h.onTimeScrub?.(range.valueAsNumber / range.max);
    };
    el('tl-play').onclick = () => this.h.onPlay && this.h.onPlay(!this.playing);
    const speedSel = el('speed-select');
    speedSel.onchange = () => {
      const s = +speedSel.value;
      this.setSpeedActive(s);
      this.h.onSpeed && this.h.onSpeed(s);
    };
    // 返回太空 / 信息卡折叠与恢复
    el('exit-surface').onclick = () => this.h.onExitSurface && this.h.onExitSurface();
    el('ic-close').onclick = () => {
      this.infoClosed = true;
      if (!this.compact.matches && !this._hud?.surface) {
        this.desktopClosed = true;
        store.set('skyspan.infoClosed', '1');
      }
      this._syncRestore();
    };
    el('ic-restore').onclick = () => this.restoreInfo();
    el('hide-ui').onclick = () => this.setImmersive(true);
    el('show-ui').onclick = () => this.setImmersive(false);

    // 标签点击/键盘聚焦
    const labels = el('labels');
    const activateLabel = e => {
      const node = e.target.closest('.label');
      if (!node) return;
      if (node.dataset.place) {
        const item = this.items.find(i => i.name === node.dataset.place);
        if (item) this.pick(item);
      } else this.h.onLabelClick(node.dataset.id);
    };
    labels.addEventListener('click', activateLabel);
    labels.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        activateLabel(e);
      }
    });

    // 探针复制
    const probe = el('surface-probe');
    probe.title = '复制测点读数';
    const copyProbe = () => {
      if (!this._probeInfo) return;
      this.copyText(this._probeInfo.text, '已复制测点读数');
    };
    probe.addEventListener('click', copyProbe);
    probe.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); copyProbe(); }
    });

    // 天体目录和搜索共用同一组目的地，天体与地名的精确匹配优先。
    this.items = [
      ...ALL_BODIES.map(b => ({ name: b.name, en: b.en || '', py: PY_BODY[b.id] || '', kind: 'body', kindLabel: TYPE_LABEL[b.type] || '天体', sub: '', data: b })),
      ...MOONS.map(b => ({ name: b.name, en: b.en || '', py: PY_BODY[b.id] || '', kind: 'body', kindLabel: '卫星', sub: '', data: b })),
      ...CITIES.map(c => ({
        name: c.name, en: c.en || '', py: c.py || '', kind: 'city', kindLabel: '城市',
        sub: `${Math.abs(c.lat).toFixed(1)}°${c.lat >= 0 ? 'N' : 'S'} ${Math.abs(c.lon).toFixed(1)}°${c.lon >= 0 ? 'E' : 'W'}`, data: c
      })),
      ...FEATURE_LABELS.map(f => ({ name: f.name, en: f.en || '', py: f.py || '', kind: 'place', kindLabel: FEATURE_KIND[f.type] || '地名', sub: '', data: f })),
      ...OBSERVATIONS.map(o => ({ name:o.name, en:o.en, kind:'observation', kindLabel:'选景', sub:o.time, data:o.params }))
    ];
    const q = el('q');
    el('search-toggle').onclick = () => {
      if (this.searchOpen()) this.closeSearch();
      else this.focusSearch();
    };
    q.oninput = () => this.showSuggest(q.value.trim());
    q.onfocus = () => { if (this.activePanel) this.closeTopPanel(false); this.showSuggest(q.value.trim()); };
    q.onkeydown = (e) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (!this.suggestHits.length) return;
        const dir = e.key === 'ArrowDown' ? 1 : -1;
        this.suggestIndex = (this.suggestIndex + dir + this.suggestHits.length) % this.suggestHits.length;
        this.renderSuggestActive();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const item = this.suggestHits[this.suggestIndex] || this.suggestHits[0];
        if (item) this.pick(item);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        this.closeSearch();
        q.blur();
      }
    };
    el('q-clear').onclick = () => { q.value = ''; q.focus(); this.showSuggest(''); };

    window.addEventListener('keydown', e => {
      if (e.defaultPrevented || e.isComposing || e.ctrlKey || e.metaKey || e.altKey || el('copy-dialog').open) return;
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target?.tagName)) return;
      const key = e.key.toLowerCase();
      if (key === 'h' && !e.repeat) { e.preventDefault(); this.setImmersive(!this.immersive); }
      if (this.immersive) return;
      if (key === '/') { e.preventDefault(); this.focusSearch(); }
      else if (key === '?' || key === 'f1') { e.preventDefault(); this.togglePanel('help'); }
      else if (key === 'l') { e.preventDefault(); this.togglePanel('layer-btn'); }
      else if (key === 'b') { e.preventDefault(); this.togglePanel('library-btn'); }
    });
  }

  bindPanels(root) {
    for (const button of root.querySelectorAll('button[aria-controls]')) {
      if (el(button.getAttribute('aria-controls'))?.matches('.panel') && button.id !== 'all-bodies') {
        button.onclick = () => this.togglePanel(button.id);
      }
    }
    for (const close of root.querySelectorAll('[data-close]')) close.onclick = () => this.closeTopPanel();
    document.addEventListener('pointerdown', e => {
      const panel = this.activePanel;
      if (panel && !panel.contains(e.target) && !this.trigger.contains(e.target)) this.closeTopPanel(false);
      if (!el('search-wrap').contains(e.target)) this.closeSearch();
    });
    root.addEventListener('keydown', e => {
      const panel = this.activePanel;
      if (e.key !== 'Tab' || !panel) return;
      const options = [...panel.querySelectorAll('button, input, select')].filter(n => !n.disabled && n.offsetWidth);
      const first = options[0], last = options.at(-1);
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
      if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
    });
  }

  bindNavigation(root) {
    root.addEventListener('click', e => {
      const btn = e.target.closest('button');
      if (!btn) return;
      const { body, level, go, tab, place, map } = btn.dataset;
      if (map) { this.h.onLayer(map, btn.getAttribute('aria-pressed') !== 'true'); return; }
      if (tab) { selectExploreTab(tab); return; }
      if (body || go || level) {
        this.closeTopPanel(false);
        this.clearSelection();
        if (level) this.h.onLevel(level);
        else this.h.onLabelClick(body || go);
      }
      if (place) {
        this.closeTopPanel(false);
        const item = this.items.find(x => x.name === place);
        if (item) this.pick(item);
      }
    });
    el('all-bodies').onclick = () => this.openExplorer('objects', 'all-bodies');
    el('places-btn').onclick = () => this.openExplorer('places', 'places-btn');
    el('primary-action').onclick = el('compact-action').onclick = () => {
      const body = this._lastInfo.body;
      if (this._hud?.surface) this.openExplorer('places', 'primary-action');
      else if (this._overview()) this.h.onLevel('earth');
      else if (body.id === 'earth') this.h.onLevel('surface');
      else if (body.parent) this.h.onLabelClick(body.parent);
      else if (MOONS.some(m => m.parent === body.id)) {
        this.openExplorer('satellites', this.infoClosed ? 'compact-action' : 'primary-action');
        const first = MOONS.find(m => m.parent === body.id);
        const list = el('explore-panel').querySelector('[data-page="satellites"]');
        const section = list.querySelector('[data-go="' + first.id + '"]').parentElement.previousElementSibling;
        section.scrollIntoView({ block: 'start' });
      } else this.h.onLevel('solar');
    };
    el('lunar-phase').onclick = () => {
      this.closeTopPanel(false);
      this.clearCompactInfo();
      this.h.onMoonView();
    };
    el('zoom-in').onclick = () => this.h.onZoom(1.45);
    el('zoom-out').onclick = () => this.h.onZoom(1 / 1.45);
    el('recenter').onclick = el('north-up').onclick = () => this.h.onRecenter();
    el('capture').onclick = () => this.h.onCapture();
    const full = el('full-screen');
    full.hidden = !document.fullscreenEnabled;
    full.onclick = async () => {
      try {
        if (document.fullscreenElement) await document.exitFullscreen();
        else await document.documentElement.requestFullscreen();
      } catch { this.toast('当前浏览器无法进入全屏'); }
    };
    document.addEventListener('fullscreenchange', () => {
      full.innerHTML = document.fullscreenElement ? ICONS.shrink : ICONS.screen;
      full.setAttribute('aria-label', document.fullscreenElement ? '退出全屏' : '全屏');
    });
    const rail = el('rail-scroll');
    // 栏位变窄或横竖屏互换后继续显示当前天体，手动浏览时不干预滚动。
    new ResizeObserver(() => this.centerChoice(false)).observe(rail);
    rail.addEventListener('wheel', e => {
      if (rail.scrollWidth <= rail.clientWidth || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      e.preventDefault();
      rail.scrollLeft += e.deltaY;
    }, {passive: false});
  }

  centerChoice(animate) {
    const rail = el('rail-scroll');
    const selected = rail.querySelector('[aria-pressed="true"]');
    if (!selected || !rail.clientWidth) return;
    rail.scrollTo({
      left: selected.offsetLeft - (rail.clientWidth - selected.offsetWidth) / 2,
      top: selected.offsetTop - (rail.clientHeight - selected.offsetHeight) / 2,
      behavior: animate && !REDUCE ? 'smooth' : 'instant'
    });
  }

  async copyText(value, message) {
    try {
      await navigator.clipboard.writeText(value);
      this.toast(message);
    } catch {
      const dialog = el('copy-dialog');
      const output = el('copy-value');
      output.value = value;
      if (!dialog.open) dialog.showModal();
      output.select();
      try {
        if (document.execCommand('copy')) { dialog.close(); this.toast(message); }
      } catch { /* 保持选中，供用户长按或按 Ctrl+C */ }
    }
  }

  setImmersive(enabled) {
    this.closeTopPanel(false);
    this.closeSearch();
    this.immersive = enabled;
    el('ui-root').classList.toggle('immersive', enabled);
    el('scene').focus({ preventScroll: true });
  }

  searchOpen() {
    return el('search-wrap').classList.contains('expanded');
  }

  focusSearch() {
    if (this.searchCompact.matches) {
      el('search-wrap').classList.add('expanded');
      el('search-toggle').setAttribute('aria-expanded','true');
      el('search-toggle').innerHTML = ICONS.back;
      el('search-toggle').setAttribute('aria-label','关闭搜索');
    }
    el('q').focus();
    el('q').select();
  }

  // ---------- 浮层面板 ----------
  openExplorer(tab, trigger) {
    this.showPanel('explore-panel', trigger);
    selectExploreTab(tab);
  }

  togglePanel(id) {
    const panelId = el(id).getAttribute('aria-controls');
    if (this.immersive) this.setImmersive(false);
    if (this.activePanel?.id === panelId) { this.closeTopPanel(); return; }
    if (panelId === 'tl-pop') { this.openTimePop(); return; }
    if (panelId === 'library') this.library.open();
    this.showPanel(panelId, id);
  }

  showPanel(id, trigger) {
    this.closeTopPanel(false);
    this.closeSearch();
    if (this.immersive) this.setImmersive(false);
    const panel = el(id);
    this.activePanel = panel;
    this.trigger = el(trigger);
    // 旧场景的提示不应盖在刚打开的面板上。
    el('toast').classList.remove('show');
    this.trigger.setAttribute('aria-expanded', 'true');
    panel.setAttribute('aria-hidden', 'false');
    panel.classList.add('open');
    if (panel.querySelector('.panel-body')) panel.querySelector('.panel-body').scrollTop = 0;
    const focus = id === 'tl-pop' ? el('tl-jump') : panel.querySelector('button');
    focus?.focus({ preventScroll: true });
  }

  closeSearch() {
    if (this.searchOpen()) {
      el('search-wrap').classList.remove('expanded');
      el('search-toggle').setAttribute('aria-expanded','false');
      el('search-toggle').innerHTML = ICONS.search;
      el('search-toggle').setAttribute('aria-label','搜索');
    }
    el('suggest').classList.remove('open');
    el('q').setAttribute('aria-expanded', 'false');
    el('q').removeAttribute('aria-activedescendant');
    this.suggestIndex = -1;
  }

  clearSelection() {
    this.closeSearch();
    el('q').value = '';
    this.showSuggest('');
  }

  closeTopPanel(restore = true) {
    const panel = this.activePanel;
    if (!panel) {
      if (!this.searchOpen() && !el('suggest').classList.contains('open')) return false;
      this.closeSearch();
      return true;
    }
    this.trigger.setAttribute('aria-expanded', 'false');
    if (!restore && panel.contains(document.activeElement)) document.activeElement.blur();
    panel.classList.remove('open');
    if (restore) this.trigger.focus({ preventScroll: true });
    panel.setAttribute('aria-hidden', 'true');
    this.activePanel = this.trigger = null;
    return true;
  }

  // ---------- 搜索 ----------
  showSuggest(text) {
    const box = el('suggest');
    const qEl = el('q');
    const hasText = !!qEl.value;
    if (hasText) el('toast').classList.remove('show');
    el('q-clear').hidden = !hasText;
    el('search').classList.toggle('has-text', hasText);
    this.suggestIndex = -1;
    qEl.setAttribute('aria-expanded', 'false');
    qEl.removeAttribute('aria-activedescendant');
    const raw = String(text || '').trim();
    if (!raw) {
      box.classList.remove('open');
      this.suggestHits = [];
      return;
    }
    const lower = raw.toLowerCase(), nq = norm(raw);
    const shared = readSharedView(raw);
    this.suggestHits = shared ? [{
      name: '打开分享的视角', kind: 'view', kindLabel: '视角', data: shared,
      sub: shared.get('view') === 'surface' ? '地球地表' : this.h.bodies.get(shared.get('focus'))?.body.name
    }] : this.items
      .map(i => {
        const nm = i.name.toLowerCase(), ne = (i.en || '').toLowerCase(), npy = norm(i.py || '');
        let score = -1;
        if (i.name === raw) score = 130;
        else if (nm.startsWith(lower)) score = 112;
        else if (nm.includes(lower)) score = 96;
        else if (ne && ne === lower) score = 108;
        else if (ne && ne.startsWith(lower)) score = 90;
        else if (npy && nq && npy.startsWith(nq)) score = 86;
        else if (ne && ne.includes(lower)) score = 74;
        else if (npy && nq && npy.includes(nq)) score = 60;
        else if (i.kindLabel && i.kindLabel.includes(raw)) score = 22;
        return score >= 0 ? { item: i, score } : null;
      })
      .filter(Boolean)
      .sort((a, b) => b.score - a.score)
      .slice(0, 10)
      .map(x => x.item);

    box.innerHTML = this.suggestHits.length
      ? this.suggestHits.map((h, i) => {
        let nameHtml = esc(h.name);
        let enHtml = h.en ? esc(h.en) : '';
        let highlighted = false;
        const nmL = h.name.toLowerCase(), neL = (h.en || '').toLowerCase();
        if (h.name !== raw && nmL.includes(lower)) {
          const idx = nmL.indexOf(lower);
          nameHtml = esc(h.name.slice(0, idx)) + '<mark>' + esc(h.name.slice(idx, idx + lower.length)) + '</mark>' + esc(h.name.slice(idx + lower.length));
          highlighted = true;
        }
        if (!highlighted && h.en && neL.includes(lower)) {
          const idx = neL.indexOf(lower);
          enHtml = esc(h.en.slice(0, idx)) + '<mark>' + esc(h.en.slice(idx, idx + lower.length)) + '</mark>' + esc(h.en.slice(idx + lower.length));
        }
        const pyHit = (!highlighted && nq && h.py && norm(h.py).includes(nq))
          ? `<span class="sug-py">${esc(h.py.split(' ')[0])}</span>` : '';
        const thumbnail = h.kind === 'body' ? bodyThumbnail(h.data.id)
          : h.kind === 'city' || h.kind === 'place' ? regionThumbnail(h.data) : viewThumbnail(h.data);
        return `<div class="sug" id="sug-${i}" role="option" aria-selected="false" data-i="${i}">
            ${thumbnail}
            <span class="sug-main"><span class="sug-name">${nameHtml}</span>${enHtml ? `<span class="sug-en">${enHtml}</span>` : ''}${pyHit}${h.kind === 'observation' ? `<small class="sug-time">${esc(h.sub)}</small>` : ''}</span>
            <span class="sug-kind">${esc(h.kindLabel)}${h.sub && h.kind !== 'observation' ? `<small class="sug-sub">${esc(h.sub)}</small>` : ''}</span>
          </div>`;
      }).join('')
      : '<div class="sug-empty" role="status">没有找到。试试行星名、地名或英文名。</div>';
    drawPortraits(box);
    box.scrollTop = 0;
    box.classList.add('open');
    qEl.setAttribute('aria-expanded', 'true');
    box.querySelectorAll('.sug[data-i]').forEach(d => {
      d.onclick = () => this.pick(this.suggestHits[+d.dataset.i]);
    });
  }

  renderSuggestActive() {
    el('suggest').querySelectorAll('.sug[data-i]').forEach((d, i) => {
      const on = i === this.suggestIndex;
      d.classList.toggle('active', on);
      d.setAttribute('aria-selected', on ? 'true' : 'false');
      if (on) {
        d.scrollIntoView({ block: 'nearest' });
        el('q').setAttribute('aria-activedescendant', d.id);
      }
    });
  }

  pick(item) {
    el('q').blur();
    this.clearSelection();
    if (item.kind === 'view' || item.kind === 'observation') {
      this.clearCompactInfo();
      this.h.onRestoreView(item.data, item.kind === 'view' ? '已打开分享的视角' : item.name);
    } else this.h.onSearch(item);
  }

  // ---------- 时间 ----------
  setTime(jd) {
    if (this._lastJD === jd) return;
    this._lastJD = jd;
    const d = dateFromJD(jd);
    const pad = (n) => String(n).padStart(2, '0');
    const txt = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}  ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} UTC`;
    const range = el('time-range');
    if (txt !== this._timeTxt) {
      this._timeTxt = txt;
      el('tl-date').textContent = txt;
      range.setAttribute('aria-valuetext', txt);
    }
    if (!this.scrubbing) {
      const val = Math.round(Math.max(0, Math.min(1, (jd - MIN_JD) / (MAX_JD - MIN_JD))) * range.max);
      if (val !== +range.value) range.value = val;
    }
  }

  setPlaying(on) {
    this.playing = on;
    const btn = el('tl-play');
    btn.innerHTML = on ? ICONS.pause : ICONS.play;
    btn.classList.toggle('playing', on);
    btn.setAttribute('aria-label', on ? '暂停时间' : '播放时间');
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    this.updateSpeedLabel();
  }

  setSpeedActive(s) {
    const sel = el('speed-select');
    sel.value = String(s);
    this.speedLabel = sel.selectedOptions[0]?.textContent || '';
    this.updateSpeedLabel();
  }

  updateSpeedLabel() {
    el('tl-speed-label').textContent = this.playing
      ? (this.reverse ? '倒放 · ' : '') + (this.speedLabel || '播放中')
      : this.reverse ? '暂停 · 倒放' : '已暂停';
  }

  // ---------- 时间跳转弹层 / 倒放 / 信息卡展开 ----------
  openTimePop() {
    const d = dateFromJD(this._lastJD ?? MIN_JD);
    el('tl-jump').value = d.toISOString().slice(0,16);
    this.showPanel('tl-pop', 'tl-date-btn');
  }

  closeTimePop() {
    if (this.activePanel?.id === 'tl-pop') this.closeTopPanel();
  }

  setReverse(on) {
    this.reverse = !!on;
    el('timeline').classList.toggle('reverse', this.reverse);
    this.updateSpeedLabel();
    const b = el('tl-rev');
    if (b) b.setAttribute('aria-pressed', on ? 'true' : 'false');
  }

  clearCompactInfo() {
    if (!this.compact.matches) return;
    this.infoClosed = true;
    this._syncRestore();
  }

  restoreInfo() {
    this.infoClosed = false;
    if (!this.compact.matches && !this._hud?.surface) {
      this.desktopClosed = false;
      store.set('skyspan.infoClosed', '0');
    }
    this._syncRestore();
  }

  // ---------- HUD ----------
  /** 写 HUD 并缓存上次值：仅在文本/进度变化时触碰 DOM（每帧调用也几乎零开销） */
  setHUD({ level, fov, target, geo, solar, logFrac, surface, closeUp }) {
    const c = this._hud || (this._hud = {});
    const geoText = geo || '';
    if (c.level !== level) { c.level = level; el('h-level').textContent = level; }
    if (c.fov !== fov) { c.fov = fov; el('h-fov').textContent = fov; }
    if (c.target !== target) { c.target = target; el('h-target').textContent = target; }
    if (c.solar !== solar) { c.solar = solar; el('h-sun').textContent = solar; }
    if (c.geo !== geoText) {
      c.geo = geoText;
      el('h-loc').textContent = geoText;
      el('h-geo-cell').classList.toggle('hide', !geoText);
    }
    const frac = Math.max(0, Math.min(1, logFrac));
    const pct = Math.round(frac * 1000) / 10;
    if (c.pct !== pct) { c.pct = pct; el('scale-thumb').style.left = pct + '%'; }
    if (c.closeUp !== closeUp) {
      c.closeUp = closeUp;
      el('ui-root').classList.toggle('close-up', closeUp);
    }
    if (c.surface !== !!surface) {
      c.surface = !!surface;
      el('ui-root').classList.toggle('surface', !!surface);
      this.infoClosed = this.compact.matches || surface || this.desktopClosed;
      if (surface) el('surface-tools').append(el('ic-restore'));
      else el('compact-info').prepend(el('ic-restore'));
      this._syncRestore();
      el('exit-surface').classList.toggle('show', !!surface);
      el('recenter').setAttribute('aria-label', surface ? '正北俯视 (F)' : '重新聚焦 (F)');
    }
    const hideTarget = target === level || target === '太阳' || surface;
    if (c.hideTarget !== hideTarget) { el('h-target').hidden = hideTarget; c.hideTarget = hideTarget; }
  }

  setMapScale(mpp, heading) {
    if (this._mapHeading !== heading) {
      this._mapHeading = heading;
      el('north-up').firstElementChild.style.transform = 'rotate(' + heading + 'rad)';
    }
    if (this._scaleMpp === mpp) return;
    this._scaleMpp = mpp;
    const max = (innerWidth < 375 ? 58 : 86) * mpp;
    const factor = 10 ** Math.floor(Math.log10(max));
    const value = factor * (max >= factor*5 ? 5 : max >= factor*2 ? 2 : 1);
    const scale = el('map-scale');
    scale.style.setProperty('--scale-width', value / mpp + 'px');
    scale.textContent = value >= 1000 ? value/1000 + ' km' : value + ' m';
  }

  /** 地表细化状态指示（draft→full / 窗口重建 / 补丁计算中） */
  setRefine(on) {
    const b = el('refine-badge');
    if (!b) return;
    const v = !!on;
    if (this._refine === v) return;
    this._refine = v;
    b.classList.toggle('show', v);
    b.setAttribute('aria-hidden', v ? 'false' : 'true');
  }

  setActiveLevel(level) {
    if (this._activeLevel === level) return;
    this._activeLevel = level;
    this.syncPresentation();
    document.querySelectorAll('#levels .lv, #system-scales button').forEach(d => {
      const on = d.dataset.level === level;
      d.classList.toggle('active', on);
      if (on) d.setAttribute('aria-current', 'true');
      else d.removeAttribute('aria-current');
    });
  }

  setUiVisible(id, on) {
    const map = { uiBrand: 'brand', uiHud: 'hud', uiInfo: 'info-card', uiTime: 'timeline', uiLevels: 'levels', uiHelp: 'help' };
    const node = el(map[id]);
    if (!node) return;
    if (id === 'uiInfo') {
      this._uiInfoOn = on;
      el('ui-root').classList.toggle('off-uiInfo', !on);
      node.style.display = on ? '' : 'none';
      if (on && !this.infoClosed && this._lastInfo) this.setInfo(this._lastInfo.body, this._lastInfo.extra);
      this._syncRestore();
      return;
    }
    if (id === 'uiHelp' && !on && this.activePanel?.id === 'help-panel') this.closeTopPanel(false);
    if (id === 'uiLevels') {
      el('body-rail').hidden = !on;
      el('explore-btn').hidden = !on;
    }
    el('ui-root').classList.toggle('off-' + id, !on);
    node.style.display = on ? '' : 'none';
    if (id === 'uiHud') el('scale-progress').hidden = !on;
  }

  setLayerChecked(id, on) {
    const cb = el('lp-body').querySelector(`input[data-layer="${id}"]`);
    if (cb) cb.checked = on;
    const shortcut = el('map-controls').querySelector('[data-map="' + id + '"]');
    shortcut?.setAttribute('aria-pressed', String(on));
  }

  // ---------- 信息卡 ----------
  _syncRestore() {
    el('info-card').classList.toggle('open', !this.infoClosed && this._uiInfoOn);
    const show = this.infoClosed && this._uiInfoOn !== false && !!this._lastInfo;
    el('compact-info').classList.toggle('show', show);
    el('ic-restore').classList.toggle('show', show);
    el('ic-restore').setAttribute('aria-expanded', String(!this.infoClosed && this._uiInfoOn));
    this.syncPresentation();
  }

  _overview() {
    return ['sun', 'earth'].includes(this._lastInfo?.body.id) && ['solar', 'inner', 'outer'].includes(this._activeLevel);
  }

  syncPresentation() {
    if (!this._lastInfo) return;
    const { body } = this._lastInfo;
    const overview = this._overview();
    const surface = this._hud?.surface;
    const view = surface ? 'surface' : overview ? this._activeLevel : body.id;
    if (this._presentation === view) return;
    this._presentation = view;
    el('ui-root').classList.toggle('overview', overview);
    const names = {solar: '太阳系', inner: '内行星', outer: '外行星'};
    const title = names[view] || body.name;
    this.orbitMap.select(overview || surface ? null : body.id);
    el('ic-name').textContent = title;
    el('ic-name').classList.toggle('long', title.length > 3);
    const en = ({solar: 'Solar System', inner: 'Inner planets', outer: 'Outer planets'})[view] || body.en;
    el('ic-sign').innerHTML = overview ? '' : BODY_SIGNS[body.id] || '';
    for (const link of el('explore-panel').querySelectorAll('[data-go]')) {
      if (!overview && !surface && link.dataset.go === body.id) link.setAttribute('aria-current','true');
      else link.removeAttribute('aria-current');
    }
    el('ic-en').textContent = en;
    el('ic-badge').textContent = overview ? '光点大小不表示实际直径' : categoryOf(body, this._lastInfo.extra.parentName);
    const action = surface ? '选择地点' : overview ? '回到地球' : body.id === 'earth' ? '探索地表'
      : body.parent ? '前往母星' : MOONS.some(m => m.parent === body.id) ? '查看卫星' : '太阳系全景';
    const icon = body.id === 'earth' ? ICONS.terrain : ICONS.orbit;
    for (const id of ['primary-action','compact-action']) el(id).innerHTML = icon + action;
    const subtitle = title.length <= 3 && en.length <= 8 ? `<span lang="en">${esc(en)}</span>` : '';
    const compactName = title.length > 6 && en.length < title.length ? en : title;
    const restore = el('ic-restore');
    restore.innerHTML = surface ? ICONS.info : `<strong>${esc(compactName)}</strong>${subtitle}${ICONS.next}`;
    restore.title = '查看' + title + '详情';
    restore.setAttribute('aria-label', restore.title);
    for (const btn of el('body-rail').querySelectorAll('.body-choice')) {
      const on = (!overview && btn.dataset.body === body.id) || (btn.id === 'overview' && overview);
      btn.setAttribute('aria-pressed', String(on));
    }
    this.centerChoice(true);
  }

  setInfo(body, extra = {}) {
    if (!body) return;
    const prevKey = this._infoKey;
    const key = body.id || body.name;
    this._lastInfo = { body, extra };
    el('detail-name').textContent = body.name;
    el('detail-en').textContent = body.en;
    el('lunar-phase').hidden = true;
    el('detail-desc').textContent = body.desc;
    const related = body.parent ? [ALL_BODIES.find(b => b.id === body.parent)] : MOONS.filter(m => m.parent === body.id);
    const family = related.length ? `<h3 class="section-title">${body.parent ? '母星' : '可探索的卫星'}</h3><div class="destinations">${bodyLinks(related)}</div>` : '';
    const selections = observationLinks(body.id);
    el('related').innerHTML = family + (selections ? `<h3 class="section-title">选景</h3>${selections}` : '');
    drawPortraits(el('related'));
    const rows = [];
    if (body.type === 'moon') {
      rows.push(['轨道半长轴', fmtRadius(body.a)]);
      rows.push(['公转周期', fmtPeriod(body.period) + (body.i > 90 ? '（逆行）' : '')]);
      rows.push(['平均半径', fmtRadius(body.radius)]);
      if (body.mass) rows.push(['质量', sci(body.mass)]);
      if (body.gravity != null) rows.push(['表面重力', `${body.gravity} m/s²`]);
      if (body.temp != null) rows.push(['平均温度', `${body.temp} °C`]);
    } else {
      if (body.a) rows.push(['轨道半长轴', `${body.a.toFixed(2)} AU`]);
      if (body.period) rows.push(['公转周期', fmtPeriod(body.period)]);
      if (body.rotation) rows.push(['自转周期', fmtRotation(body.rotation)]);
      rows.push(['平均半径', fmtRadius(body.radius)]);
      if (body.mass) rows.push(['质量', sci(body.mass)]);
      if (body.gravity != null) rows.push(['表面重力', `${body.gravity} m/s²`]);
      if (body.temp != null) rows.push(['平均温度', `${body.temp} °C`]);
      if (body.tilt) rows.push(['转轴倾角', `${+(+body.tilt).toFixed(2)}°`]);
      if (related.length) rows.push(['收录卫星', `${related.length} 颗`]);
      if (body.albedo != null && body.type !== 'star') rows.push(['反照率', `${body.albedo}`]);
    }
    el('ic-stats').innerHTML = rows.map(([k, v]) => `<div class="stat"><span class="k">${esc(k)}</span><span class="v">${esc(v)}</span></div>`).join('');
    el('ic-live').textContent = '';
    const period = body.period ? ['公转周期', fmtPeriod(body.period)] : ['自转周期', fmtRotation(body.rotation)];
    const metrics = [['平均半径', fmtRadius(body.radius)], period];
    el('ic-key').innerHTML = metrics.map(metric).join('');
    const card = el('info-card');
    if (this.infoClosed) {
      card.classList.remove('open');
    } else {
      card.classList.add('open');
      if (prevKey && prevKey !== key) {
        card.classList.remove('swap');
        void card.offsetWidth;
        card.classList.add('swap');
      }
    }
    this._infoKey = key;
    this._syncRestore();
  }

  setInfoLive(text, label, value, jd, phase, fromEarth) {
    this.orbitMap.draw(jd);
    const line = el('ic-distance');
    if (line.firstChild.textContent !== label) line.firstChild.textContent = label;
    if (line.lastChild.textContent !== value) line.lastChild.textContent = value;
    const node = el('ic-live');
    if (node.textContent !== text) node.textContent = text;
    if (phase) {
      const label = '从地球看，亮面占 ' + (phase.fraction * 100).toFixed(1) + '%';
      const holder = el('lunar-phase');
      if (holder.hidden || holder.getAttribute('aria-pressed') !== String(fromEarth)) {
        holder.setAttribute('aria-pressed', String(fromEarth));
        el('phase-action').textContent = fromEarth ? '停止跟随' : '跟随地球';
        el('ic-badge').textContent = fromEarth ? '地球视角' : '地球的卫星';
      }
      if (!holder.hidden && el('phase-label').textContent === label && el('phase-name').textContent === phase.name) return;
      holder.hidden = false;
      el('phase-lit').setAttribute('d', phasePath(phase));
      el('phase-name').textContent = phase.name;
      el('phase-label').textContent = label;
    }
  }

  toast(msg, ms = 2600) {
    const t = el('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => t.classList.remove('show'), REDUCE ? Math.min(ms, 2200) : ms);
  }

  /** 近地地表光标探针（海拔 / 经纬度读数），pinned 时钉点并支持点击复制 */
  setProbe(info) {
    const node = el('surface-probe');
    const pin = el('probe-pin');
    if (!node) return;
    if (info && node.firstChild.textContent !== info.text) node.firstChild.textContent = info.text;
    node.classList.toggle('pinned', !!info?.pinned);
    const rect = info && placeProbe(info.x, info.y, node.offsetWidth, node.offsetHeight,
      innerWidth, innerHeight, this.labelBounds);
    if (!rect) {
      this._probeInfo = this.probeBounds = null;
      node.classList.remove('show', 'pinned');
      node.removeAttribute('role'); node.removeAttribute('tabindex'); node.removeAttribute('aria-label');
      pin.classList.remove('show');
      return;
    }
    this._probeInfo = info;
    if (info.pinned) {
      node.setAttribute('role', 'button');
      node.setAttribute('tabindex', '0');
      node.setAttribute('aria-label', '复制测点读数：' + info.text);
    } else {
      node.removeAttribute('role'); node.removeAttribute('tabindex'); node.removeAttribute('aria-label');
    }
    this.probeBounds = info.pinned ? rect : null;
    node.style.left = `${(rect.left + rect.right) / 2}px`;
    node.style.top = `${rect.bottom}px`;
    node.classList.add('show');
    if (info.pinned) {
      pin.style.left = `${info.x}px`;
      pin.style.top = `${info.y}px`;
      pin.classList.add('show');
    } else pin.classList.remove('show');
  }

  /** 悬停天体名称提示：自动夹到视口内 */
  setHover(info) {
    const tip = el('hover-tip');
    if (!tip) return;
    if (!info) { tip.classList.remove('show'); return; }
    if (tip.textContent !== info.name) tip.textContent = info.name;
    const w = tip.offsetWidth || 80;
    const h = tip.offsetHeight || 26;
    let x = info.x + 14;
    let y = info.y - h - 10;
    if (x + w > innerWidth - 8) x = info.x - w - 14;
    if (x < 8) x = 8;
    if (y < 8) y = info.y + 18;
    tip.style.left = `${x}px`;
    tip.style.top = `${y}px`;
    tip.classList.add('show');
  }

  // ---------- 天体标签 ----------
  labelVisible(id) {
    const label = this.labelEls.get(id);
    return !!label && !label.classList.contains('hide') && !this.immersive;
  }

  updateLabels(items) {
    const layer = el('labels');
    const seen = new Set();
    const controls = this.labelBounds || [];
    const obstacles = this.probeBounds ? [...controls, this.probeBounds] : controls;
    for (const it of placeLabels(items, innerWidth, innerHeight, obstacles)) {
      seen.add(it.id);
      let node = this.labelEls.get(it.id);
      if (!node) {
        node = document.createElement('div');
        node.className = 'label ' + (it.cls || '');
        node.dataset.id = it.id;
        if (it.point) node.dataset.place = it.name;
        node.tabIndex = 0;
        node.setAttribute('role', 'button');
        node.innerHTML = `<i></i><span>${esc(it.name)}</span>`;
        layer.appendChild(node);
        this.labelEls.set(it.id, node);
      }
      const {left, top, right} = it.box;
      node.style.transform = `translate(${left.toFixed(1)}px, ${top.toFixed(1)}px)`;
      node.style.width = Math.round(right - left) + 'px';
      node.style.opacity = it.opacity ?? 0.9;
      node.classList.toggle('reverse', it.side < 0);
      node.classList.remove('hide');
    }
    for (const [id, node] of this.labelEls) if (!seen.has(id)) node.classList.add('hide');
  }
}
