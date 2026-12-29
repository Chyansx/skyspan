import { ALL_BODIES, MOONS, BODY_BY_ID } from '../data/bodies.js';
import { CITIES, FEATURE_LABELS } from '../data/coastlines.js';
import { OBSERVATIONS } from '../data/observations.js';
import { ICONS } from './icons.js';
import { bodyThumbnail, regionThumbnail, viewThumbnail } from './bodyRail.js';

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
    ${bodyThumbnail(b.id)}
    <span>${b.name}<small>${b.en}</small></span></button>`).join('');
}

function places(items, data) {
  return items.map(name => {
    const d = data.find(p => p.name === name);
    return `<button type="button" class="destination place" data-place="${name}">
      ${regionThumbnail(d)}
      <span>${d.name}<small lang="en">${d.en}</small></span>
      <span class="coordinates">${Math.abs(d.lat).toFixed(1)}°${d.lat < 0 ? 'S' : 'N'}<br>${Math.abs(d.lon).toFixed(1)}°${d.lon < 0 ? 'W' : 'E'}</span>
    </button>`;
  }).join('');
}

export function observationLinks(focus) {
  return OBSERVATIONS.filter(o => !focus || o.focus === focus).map((o,i,list) => `
    ${!focus && o.section !== list[i-1]?.section ? '<h3 class="section-title">'+o.section+'</h3>' : ''}
    <button type="button" class="destination observation" data-place="${o.name}">
      ${viewThumbnail(o.params)}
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
    ${panelHeading('天体与地点', 'explore-close')}
    <div class="tabs" role="group" aria-label="目的地分类">
      <button type="button" data-tab="objects" aria-pressed="true">天体</button>
      <button type="button" data-tab="satellites" aria-pressed="false">卫星</button>
      <button type="button" data-tab="places" aria-pressed="false">地点</button>
      <button type="button" data-tab="observations" aria-pressed="false">选景</button>
    </div>
    <div class="panel-body">
      <div data-page="objects">${main.join('')}</div>
      <div data-page="satellites" hidden>${satellites}</div>
      <div data-page="observations" hidden>
        <p class="hint">选景会暂停在标注的时刻。也可以直接搜索地貌名称。</p>
        ${observationLinks()}
      </div>
      <div data-page="places" hidden>
        <h3 class="section-title">山海与地貌</h3>${places(TERRAIN, FEATURE_LABELS)}
        <h3 class="section-title">城市</h3>${places(CITIES_FIRST, CITIES)}
        <p class="hint">可在搜索框输入更多城市和地名。高程以约 11 公里的格网估算，近处细节由程序生成。</p>
      </div>
    </div>
    <nav id="levels" aria-label="尺度层级">${levels.map(([id,label]) =>
      `<button class="lv" type="button" data-level="${id}">${label}</button>`).join('')}</nav>
  </section>`;
}

export function selectExploreTab(key) {
  const panel = document.getElementById('explore-panel');
  for (const t of panel.querySelectorAll('[data-tab]')) t.setAttribute('aria-pressed', t.dataset.tab === key);
  for (const p of panel.querySelectorAll('[data-page]')) p.hidden = p.dataset.page !== key;
  panel.querySelector('.panel-body').scrollTop = 0;
}
