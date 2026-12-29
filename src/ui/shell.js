import { ICONS } from './icons.js';
import { bodyRail } from './bodyRail.js';
import { explorePanel, panelHeading } from './explore.js';
import { libraryPanel } from './library.js';

const button = (id, icon, title, label = '', panel = '') =>
  `<button type="button" id="${id}" class="icon-btn" aria-label="${title}" ${label || panel ? `title="${title}"` : ''}
     ${panel ? `aria-controls="${panel}" aria-expanded="false"` : ''}>
     ${ICONS[icon]}${label ? `<span>${label}</span>` : ''}</button>`;

function header() {
  return `<header id="topbar">
    <div id="identity">
      <div id="brand"><span class="logo">${ICONS.logo}</span><h1>SkySpan</h1></div>
    </div>
    <div id="search-wrap">
      <button id="search-toggle" type="button" aria-label="搜索" aria-controls="search" aria-expanded="false">${ICONS.search}</button>
      <div id="search" role="search">
        <span class="s-icon">${ICONS.search}</span>
        <input id="q" placeholder="搜索天体或地点" autocomplete="off" spellcheck="false" enterkeyhint="search"
          role="combobox" aria-label="搜索天体、城市、地名或粘贴分享视角" maxlength="4096" aria-autocomplete="list" aria-expanded="false" aria-controls="suggest">
        <button id="q-clear" type="button" title="清空搜索" aria-label="清空搜索" hidden>${ICONS.close}</button>
        <kbd aria-hidden="true">/</kbd>
      </div>
      <div id="suggest" class="glass" role="listbox" aria-label="搜索建议"></div>
    </div>
    <div id="top-right">
      ${button('layer-btn', 'layers', '图层与筛选 (L)', '图层', 'layer-panel')}
      ${button('library-btn', 'bookmark', '我的收藏 (B)', '收藏', 'library')}
      ${button('share-btn', 'share', '复制当前视角 (U)', '分享')}
      ${button('help', 'help', '帮助与离线安装 (?)', '', 'help-panel')}
    </div>
  </header>`;
}

function info() {
  return `<div id="hud" role="group" aria-label="画面读数">
    <div class="hud-cell h-level"><span>层级</span><b id="h-level"></b></div>
    <button class="hud-cell" id="details-btn" type="button" aria-expanded="false" aria-controls="detail-panel">
      <span>目标</span><b id="h-target"></b>${ICONS.info}
    </button>
    <div class="hud-cell h-fov" title="按画面短边计算。地球取中心地表的切平面，其他天体取过球心的平面。"><span>视场</span><b id="h-fov"></b></div>
  </div>
  <button type="button" id="primary-action"></button>
  <section class="panel glass" id="detail-panel" role="dialog" aria-label="天体资料" aria-hidden="true">
    <div class="panel-head">
      <h2><span id="ic-sign" aria-hidden="true"></span><span id="ic-name"></span><span id="detail-en" lang="en"></span></h2>
      <button class="ic-close" id="detail-close" type="button" data-close aria-label="关闭天体资料">${ICONS.close}</button>
    </div>
    <div class="panel-body">
      <div id="ic-badge"></div>
      <p id="detail-desc"></p>
      <button type="button" id="orbit-map" title="查看公转轨道" aria-label="查看公转轨道" hidden>
        <canvas width="840" height="352" aria-hidden="true"></canvas>
        <span>查看轨道 ${ICONS.diagonal}</span>
      </button>
      <button type="button" id="lunar-phase" aria-pressed="false" hidden>
        <svg width="40" height="40" viewBox="0 0 40 40" aria-hidden="true">
          <circle cx="20" cy="20" r="18" stroke="#636b78" fill="#212934"/>
          <path id="phase-lit" fill="#ebe6d8"/>
        </svg>
        <span><b id="phase-name"></b><small id="phase-label"></small></span>
        <span id="phase-action">跟随地球</span>
      </button>
      <div id="ic-live"></div>
      <div id="ic-stats"></div>
      <div id="related"></div>
    </div>
  </section>
  <div id="surface-tools">
    <button id="exit-surface" type="button">${ICONS.back}<span>返回太空</span></button>
    <button id="places-btn" type="button">${ICONS.terrain}<span>选择地点</span></button>
  </div>`;
}

function viewTools() {
  return `<div id="h-geo-cell" class="hide">
    <span id="h-geo"><span id="h-loc"></span> <span id="h-sun"></span></span>
    <span id="grid-note" title="高程数据按 0.1° 采样，纹理细节由程序生成">高程格网 0.1°</span>
    <span id="refine-badge" aria-hidden="true"><i></i>地形细化中</span>
  </div>
  <div id="zoom-tools" class="tool-set" role="group" aria-label="缩放">
    ${button('zoom-out','minus','缩小 (−)')}
    <div id="scale-progress">
      <div id="scale-ticks" aria-hidden="true"></div>
      <div id="scale-marks"></div>
      <input id="scale-range" type="range" min="0" max="10000" value="0" step="1" aria-label="对数缩放">
      <div id="scale-thumb" aria-hidden="true"></div>
      <output id="scale-value" for="scale-range" aria-live="off"></output>
    </div>
    ${button('zoom-in','plus','放大 (+)')}
  </div>
  <div id="view-tools" class="tool-set" role="group" aria-label="视角控制">
    ${button('recenter','locate','重新聚焦 (F)')}
    ${button('capture','camera','保存无界面图片 (P)')}
    ${button('full-screen','screen','全屏')}
    ${button('hide-ui','hidden','隐藏界面 (H)')}
  </div>`;
}

// 每年一格，逢五年加长。刻度与原生 range 的滑块中心共用左右端点。
function timeScale() {
  const marks = Array.from({ length: 101 }, (_, i) =>
    `M${i} ${i % 10 === 0 ? 0 : i % 5 === 0 ? 5 : 10}V15`).join('');
  const years = Array.from({ length: 11 }, (_, i) => `<span>${2000 + i * 10}</span>`).join('');
  return `<div class="tl-slider">
    <input type="range" id="time-range" min="0" max="36525" value="0" step="1" aria-label="日期时间轴（2000 至 2100 年）">
    <div class="tl-ticks" aria-hidden="true">
      <svg viewBox="0 0 100 15" preserveAspectRatio="none"><path d="${marks}" vector-effect="non-scaling-stroke"/></svg>
      <div class="tl-years">${years}</div>
      <span id="time-preview" hidden></span>
    </div>
  </div>`;
}

function timeline() {
  const speeds = [[1,'实时'],[60,'1 分 / 秒'],[3600,'1 时 / 秒'],[86400,'1 天 / 秒'],[2592000,'1 月 / 秒'],[31536000,'1 年 / 秒']];
  return `<footer id="timeline" aria-label="时间控制">
    <button class="tl-date" id="tl-date-btn" type="button" title="跳转日期时间 (J)" aria-haspopup="dialog" aria-expanded="false" aria-controls="tl-pop">
      <span id="tl-date"></span>${ICONS.down}
    </button>
    <div class="tl-nav">
      ${button('day-back','prevDay','前一天')}
      <button id="tl-play" type="button" title="播放或暂停时间 (空格)" aria-label="播放时间" aria-pressed="false" aria-describedby="tl-speed-label"></button>
      <span id="tl-speed-label" class="sr-only"></span>
      ${button('day-next','nextDay','后一天')}
    </div>
    <div class="speed-wrap">
      <select id="speed-select" aria-label="时间流速">${speeds.map(([k,v]) => `<option value="${k}">${v}</option>`).join('')}</select>
      ${ICONS.down}
    </div>
    ${timeScale()}
    <button id="tl-now" type="button" title="跳回当前时刻 (T)">${ICONS.now}现在</button>
  </footer>

  <section id="tl-pop" class="glass panel" role="dialog" aria-label="时间跳转" aria-hidden="true">
    ${panelHeading('时间跳转', 'tp-close', '协调世界时 UTC · 2000 至 2100 年')}
    <div class="tp-row">
      <input type="datetime-local" id="tl-jump" step="60" min="2000-01-01T00:00" max="2100-01-01T00:00" aria-label="输入 UTC 日期时间">
      <button id="tp-apply" class="primary" type="button">跳转</button>
    </div>
    <div class="tp-row tp-actions">
      <button id="tl-prev" type="button" title="前一天">−1 天</button>
      <button id="tl-next" type="button" title="后一天">+1 天</button>
      <button id="tl-rev" type="button" aria-pressed="false" title="时间倒放">倒放</button>
      <button id="tl-now2" type="button">现在</button>
    </div>
  </section>`;
}

export function shell(helpRows) {
  return `
    <div id="labels"></div>
    ${header()}
    ${info()}
    ${viewTools()}
    ${bodyRail()}
    ${timeline()}
    <button type="button" id="show-ui" title="显示界面 (H)" aria-label="显示界面">${ICONS.eye}</button>
    ${explorePanel()}
    ${libraryPanel()}

    <section id="help-panel" class="glass panel" role="dialog" aria-label="帮助与离线安装" aria-hidden="true">
      ${panelHeading('使用帮助', 'hp-close')}
      <div class="panel-body">
        <section class="install-info">
          <b>${ICONS.download}离线使用</b>
          <p id="offline-state" role="status">正在检查离线缓存…</p>
          <button type="button" id="offline-action" hidden></button>
          <button type="button" id="install" hidden>安装 SkySpan</button>
        </section>
        <div class="gesture-help">
          <h3 class="section-title">触屏操作</h3>
          <p>拖动旋转，双指捏合缩小、张开放大。滑动天体栏，轻点缩略图切换天体。</p>
          <p>在地表用两指上下滑动改变倾角，轻点地图可查看海拔或水深。点北针回到朝北俯视。</p>
          <p>收到视角链接或分享码后，粘贴到搜索框就能打开。</p>
        </div>
        <h3 class="section-title">操作与快捷键</h3>
        <div class="hp-grid">${helpRows.map(([k,d]) => `<kbd>${k}</kbd><span>${d}</span>`).join('')}</div>
        <h3 class="section-title">关于 SkySpan</h3>
        <p class="hint">SkySpan 用真实星历和地理数据检验 AI 编码能力。点「全景」再持续放大，可从约 130 AU 一直靠近地球表面。星空、天体和地图都由代码绘制。</p>
        <p class="hint">高程格网南北间隔约 11 公里，冰区格网可能低于冰面。细部起伏、水纹、云层和灯光由程序模拟。请勿用于观测规划、科研或测绘。</p>
      </div>
    </section>

    <section id="layer-panel" class="glass panel" role="dialog" aria-label="图层与筛选" aria-hidden="true">
      ${panelHeading('图层与筛选', 'lp-close')}
      <div class="lp-actions">
        <button id="lp-min" type="button" title="恢复默认图层">恢复默认</button>
        <button id="lp-all" type="button">全部显示</button>
      </div>
      <div id="lp-body" class="panel-body"></div>
    </section>
    <div id="hover-tip" role="tooltip"></div>
    <div id="probe-pin" aria-hidden="true"></div>
    <div id="surface-probe"><span></span>${ICONS.copy}</div>
    <div id="toast" role="status" aria-live="polite"></div>
    <dialog id="copy-dialog" class="glass" aria-label="手动复制">
      <form method="dialog">
        <div class="panel-head"><b>请手动复制</b><button class="ic-close" aria-label="关闭">${ICONS.close}</button></div>
        <textarea id="copy-value" readonly aria-label="需要复制的文本"></textarea>
      </form>
    </dialog>`;
}
