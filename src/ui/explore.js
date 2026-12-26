import { ALL_BODIES, MOONS, BODY_BY_ID } from '../data/bodies.js';
import { CITIES, FEATURE_LABELS } from '../data/coastlines.js';
import { OBSERVATIONS } from '../data/observations.js';
import { ICONS } from './icons.js';

export const TYPE_LABEL = {
  star: '恒星', planet: '行星', dwarf: '矮行星', minor: '小行星', comet: '彗星', moon: '卫星'
};
const TERRAIN = ['喜马拉雅山脉', '大堡礁', '阿尔卑斯山脉', '亚马孙平原', '冰岛', '马里亚纳海沟', '安第斯山脉', '青藏高原'];
const CITIES_FIRST = ['北京', '上海', '东京', '伦敦', '纽约', '悉尼', '开罗', '雷克雅未克'];

export const escapeText = value => String(value ?? '').replace(/[&<>"']/g, c => ({
  '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
})[c]);

export function panelHeading(title, id, desc = '') {
  return `<div class="panel-head"><div><b>${title}</b>${desc ? '<small>'+desc+'</small>' : ''}</div>
    <button class="ic-close" id="${id}" type="button" data-close aria-label="关闭${title}">${ICONS.close}</button></div>`;
}

export function bodyLinks(bodies) {
  return bodies.map(b => `<button type="button" class="destination" data-go="${b.id}">
    <canvas width="96" height="72" data-portrait="${b.id}" aria-hidden="true"></canvas>
    <span>${b.name}<small>${b.en}</small></span></button>`).join('');
}

function places(items, data, kind) {
  return items.map(name => {
    const d = data.find(p => p.name === name);
    return `<button type="button" class="destination" data-place="${name}">
      ${kind === 'city' ? ICONS.locate : ICONS.terrain}
      <span>${d.name}<small>${d.en}</small></span></button>`;
  }).join('');
}

export function observationLinks(focus) {
  return OBSERVATIONS.filter(o => !focus || o.focus === focus).map(o => `
    <button type="button" class="destination observation" data-place="${o.name}">
      ${focus ? ICONS.eye : `<canvas width="96" height="72" data-portrait="${o.focus}" aria-hidden="true"></canvas>`}
      <span>${o.name}<small>${o.time}</small></span>${ICONS.next}
    </button>`).join('');
}

export function explorePanel() {
  const levels = [['solar','太阳系'],['outer','外行星'],['inner','内行星'],['earth','地球'],['surface','地表']];
  const main = ['star','planet','dwarf','minor','comet'].map(type => {
    const group = ALL_BODIES.filter(b => b.type === type);
    return `<h3 class="section-title">${TYPE_LABEL[type]}</h3><div class="destinations">${bodyLinks(group)}</div>`;
  });
  const parents = [...new Set(MOONS.map(b => b.parent))];
  const satellites = parents.map(id => `
    <h3 class="section-title">${BODY_BY_ID[id].name}</h3>
    <div class="destinations">${bodyLinks(MOONS.filter(b => b.parent === id))}</div>`).join('');
  return `<section class="glass panel" id="explore-panel" role="dialog" aria-label="探索" aria-hidden="true">
    ${panelHeading('探索', 'explore-close')}
    <nav id="levels" aria-label="尺度层级">${levels.map(([id,label]) =>
      `<button class="lv" type="button" data-level="${id}">${label}</button>`).join('')}</nav>
    <div class="tabs" role="group" aria-label="目的地分类">
      <button type="button" data-tab="objects" aria-pressed="true">天体</button>
      <button type="button" data-tab="satellites" aria-pressed="false">卫星</button>
      <button type="button" data-tab="places" aria-pressed="false">地球地表</button>
      <button type="button" data-tab="observations" aria-pressed="false">选景</button>
    </div>
    <div class="panel-body">
      <div data-page="objects">${main.join('')}</div>
      <div data-page="satellites" hidden>${satellites}</div>
      <div data-page="observations" hidden>
        <p class="hint">选中后，画面会停在所列时刻。天体外观由程序模拟。</p>
        ${observationLinks()}
      </div>
      <div data-page="places" hidden>
        <h3 class="section-title">山海与地貌</h3><div class="destinations">${places(TERRAIN, FEATURE_LABELS, 'place')}</div>
        <h3 class="section-title">城市</h3><div class="destinations">${places(CITIES_FIRST, CITIES, 'city')}</div>
        <p class="hint">可在搜索框输入更多城市和地名。高程以约 11 公里的格网估算，近处细节由程序生成。</p>
      </div>
    </div>
  </section>`;
}

export function selectExploreTab(key) {
  const panel = document.getElementById('explore-panel');
  for (const t of panel.querySelectorAll('[data-tab]')) t.setAttribute('aria-pressed', t.dataset.tab === key);
  for (const p of panel.querySelectorAll('[data-page]')) p.hidden = p.dataset.page !== key;
  panel.querySelector('.panel-body').scrollTop = 0;
}
