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
      <button id="explore-btn" class="icon-btn" type="button" aria-expanded="false" aria-controls="explore-panel">
        天体目录 ${ICONS.down}</button>
      ${button('layer-btn', 'layers', '图层与筛选 (L)', '图层', 'layer-panel')}
      ${button('library-btn', 'bookmark', '我的收藏 (B)', '收藏', 'library')}
      ${button('share-btn', 'share', '复制当前视角 (U)', '分享')}
      ${button('help', 'help', '帮助与离线安装 (?)', '', 'help-panel')}
    </div>
  </header>`;
}

function info() {
  return `<aside id="info-card" aria-label="当前天体">
    <div class="ic-title">
      <h2 id="ic-name"></h2>
      <button class="ic-close" id="ic-close" type="button" title="收起资料" aria-label="收起资料">${ICONS.back}</button>
    </div>
    <div class="ic-caption">
      <span id="ic-sign" aria-hidden="true"></span><span id="ic-en" lang="en"></span><span id="ic-badge"></span>
    </div>
    <div id="ic-key"></div>
    <div class="ic-orbit">
      <button type="button" id="orbit-map" title="查看公转轨道" aria-label="查看公转轨道" hidden>
        <canvas width="840" height="352" aria-hidden="true"></canvas>
        <span>查看轨道 ${ICONS.diagonal}</span>
      </button>
      <div id="ic-distance"><span></span><b></b></div>
    </div>
    <nav id="system-scales" aria-label="行星轨道范围">
      <button type="button" data-level="inner">内行星</button>
      <button type="button" data-level="outer">外行星</button>
      <button type="button" data-level="solar">太阳系</button>
    </nav>
    <div class="ic-actions">
      <button type="button" id="primary-action"></button>
      <button type="button" id="details-btn" aria-expanded="false" aria-controls="detail-panel">天体资料 ${ICONS.arrow}</button>
    </div>
  </aside>
  <div id="compact-info">
    <button id="ic-restore" type="button" aria-controls="info-card" title="显示天体信息"></button>
    <button id="compact-action" type="button"></button>
  </div>
  <section class="panel glass" id="detail-panel" role="dialog" aria-label="天体资料" aria-hidden="true">
    <div class="panel-head">
      <h2><span id="detail-name"></span><span id="detail-en" lang="en"></span></h2>
      <button class="ic-close" id="detail-close" type="button" data-close aria-label="关闭天体资料">${ICONS.close}</button>
    </div>
    <div class="panel-body">
      <p id="detail-desc"></p>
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
  return `<div id="lens">
    <div id="hud">
      <div class="hud-cell h-subject"><span id="h-level">地球</span><span id="h-target">地球</span></div>
      <div class="hud-cell h-fov"><span>视场</span><span id="h-fov"></span></div>
      <div id="h-geo-cell" class="hide"><span id="h-geo"><span id="h-loc"></span> <span id="h-sun"></span></span></div>
      <span id="refine-badge" aria-hidden="true"><i></i>地形细化中</span>
    </div>
    <div id="zoom-tools" class="tool-set" role="group" aria-label="缩放">
      ${button('zoom-in','plus','放大 (+)')}
      <div id="scale-progress" aria-hidden="true"><div id="scale-thumb"></div></div>
      ${button('zoom-out','minus','缩小 (−)')}
    </div>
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
        <p class="hint">行星位置和地球昼夜按所选时间计算。云层、灯光和行星表面是模拟画面。地球高程网格间距在赤道附近约为 11 公里，放大后的细节仅供观察。</p>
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
