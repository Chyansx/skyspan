import { ICONS } from './icons.js';
import { drawPortraits, viewThumbnail } from './bodyRail.js';
import { panelHeading, escapeText } from './explore.js';

const KEY = 'skyspan.bookmarks';
const nameInput = () => document.getElementById('save-name');

export function libraryPanel() {
  return `<section class="glass panel" id="library" role="dialog" aria-label="我的收藏" aria-hidden="true">
    ${panelHeading('我的收藏', 'library-close')}
    <form id="save-view">
      <label for="save-name">当前视角</label>
      <div class="save-row"><input id="save-name" autocomplete="off" maxlength="48" placeholder="给这个视角起个名字">
        <button type="submit" class="primary">${ICONS.bookmark}收藏</button></div>
    </form>
    <div class="panel-body">
      <div class="library-meta"><span id="library-count"></span><button id="undo-view" type="button" hidden>撤销删除</button></div>
      <div id="saved-list"></div>
    </div>
    <p class="hint">视角、图层和时间保存在此浏览器中。</p>
  </section>`;
}

// 只存场景参数。读取收藏不访问外部地址，换部署目录仍能复用同一份数据。
export class ViewLibrary {
  constructor(handlers, notify, close) {
    this.handlers = handlers;
    this.notify = notify;
    this.close = close;
    this.list = document.getElementById('saved-list');
    this.undo = document.getElementById('undo-view');
    this.items = [];
    document.getElementById('save-view').onsubmit = e => { e.preventDefault(); this.save(); };
    this.list.onclick = e => {
      const button = e.target.closest('button');
      const row = button?.closest('[data-index]');
      if (!row) return;
      const index = Number(row.dataset.index);
      const item = this.items[index];
      if (button.matches('[data-delete]')) {
        if (this.write(this.items.filter((_,i) => i !== index))) {
          this.removed = { index, item };
          this.draw();
          this.undo.focus();
        }
      } else {
        this.close();
        this.handlers.onRestoreView(new URLSearchParams(item.query));
      }
    };
    this.undo.onclick = () => {
      if (!this.removed) return;
      const next = this.items.slice();
      next.splice(this.removed.index, 0, this.removed.item);
      if (this.write(next)) { this.removed = null; this.draw(); }
    };
  }

  open() {
    try {
      const parsed = JSON.parse(localStorage.getItem(KEY) || '[]');
      if (Array.isArray(parsed)) this.items = parsed.filter(item =>
        typeof item?.name === 'string' && typeof item.query === 'string' && item.query.length < 4096);
    } catch { /* 存储受限时，在保存时明确提示 */ }
    this.removed = null;
    this.defaultName = this.handlers.getViewName();
    nameInput().value = this.defaultName;
    this.draw();
  }

  write(items) {
    try {
      localStorage.setItem(KEY, JSON.stringify(items));
      this.items = items;
      return true;
    } catch {
      this.notify('浏览器无法保存收藏，可用分享按钮复制链接');
      return false;
    }
  }

  save() {
    const query = this.handlers.getViewQuery();
    if (!query) { this.notify('镜头正在移动，请在到达后收藏'); return; }
    const name = nameInput().value.trim() || this.defaultName;
    const next = [{name, query}, ...this.items.filter(i => i.query !== query)];
    if (this.write(next)) {
      this.removed = null;
      this.draw();
      this.notify('已收藏「' + name + '」');
    }
  }

  draw() {
    this.undo.hidden = !this.removed;
    document.getElementById('library-count').textContent = this.items.length + ' 个视角';
    this.list.innerHTML = this.items.map((item, i) => {
      const params = new URLSearchParams(item.query);
      const stamp = params.get('t')?.slice(0,16).replace('T',' ') || '';
      return `<div class="saved-row" data-index="${i}">
        <button type="button" class="saved-goto">${viewThumbnail(params)}<span>${escapeText(item.name)}<small>${escapeText(stamp)} UTC</small></span></button>
        <button type="button" class="ic-close" data-delete aria-label="删除收藏 ${escapeText(item.name)}" title="删除">${ICONS.trash}</button>
      </div>`;
    }).join('') || '<div class="empty-views">还没有收藏的视角。</div>';
    drawPortraits(this.list);
  }
}
