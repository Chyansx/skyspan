// 用同一个高程线程处理地球与天体测高格网。转移完成即释放中间数据。
import { decodeHeightGrid, encodeHeightPairs } from '../data/elevation.js';

self.onmessage = async (e) => {
  const { id, buf, body } = e.data || {};
  try {
    const heights = await decodeHeightGrid(buf, body);
    const grid = body ? encodeHeightPairs(heights, body) : heights;
    self.postMessage({ id, ok: true, grid }, [grid.buffer]);
  } catch (err) {
    self.postMessage({ id, ok: false, error: String(err && err.message || err) });
  }
};
