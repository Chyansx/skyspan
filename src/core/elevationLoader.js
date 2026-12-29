// 高程数据异步加载：fetch 独立二进制 → Worker 解码（失败回退主线程）→ 注入 terrain 格网
import { ELEV_DATA_URL, RELIEF, decodeHeightGrid, encodeHeightPairs } from '../data/elevation.js';
import { setElevGrid, hasElevGrid } from './terrain.js';
import { createElevationWorker } from './workers.js';
import { workerTask } from './workerTask.js';

let _loading = null;

async function readBytes(body) {
  const embedded = document.getElementById(body ? body + '-data' : 'elevation-data');
  if (embedded) {
    const base64 = embedded.textContent.trim();
    const bytes = Uint8Array.fromBase64 ? Uint8Array.fromBase64(base64)
      : Uint8Array.from(atob(base64), c => c.charCodeAt(0));
    embedded.remove();
    return bytes.buffer;
  }
  const res = await fetch(new URL(body ? RELIEF[body].file : ELEV_DATA_URL, document.baseURI));
  if (!res.ok) throw new Error(`高程数据加载失败（HTTP ${res.status}）`);
  return res.arrayBuffer();
}

export async function loadHeightGrid(body) {
  const buf = await readBytes(body);
  if (typeof Worker !== 'undefined') {
    try {
      // 保留本地副本，线程不可用时无需再次加载。
      const copy = buf.slice(0);
      return (await workerTask(createElevationWorker, { buf: copy, body }, [copy])).grid;
    } catch { /* 回退主线程 */ }
  }
  const heights = await decodeHeightGrid(buf, body);
  return body ? encodeHeightPairs(heights, body) : heights;
}

/**
 * 加载并解码全球高程格网；重复调用复用同一 Promise。
 * 失败会抛出（调用方决定降级或提示）；成功返回格网（Int16Array）。
 */
export function loadElevation() {
  if (hasElevGrid()) return Promise.resolve(null);
  if (_loading) return _loading;
  _loading = (async () => {
    const grid = await loadHeightGrid();
    setElevGrid(grid);
    return grid;
  })();
  _loading.catch(() => { _loading = null; });
  return _loading;
}
