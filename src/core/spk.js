// NAIF DAF/SPK，J2000 系的 Type 2 位置段。地址从 1 开始，以 8 字节为单位。
// https://naif.jpl.nasa.gov/pub/naif/toolkit_docs/C/req/daf.html
// https://naif.jpl.nasa.gov/pub/naif/toolkit_docs/C/req/spk.html
import { J2000 } from '../data/constants.js';
import { astroTime } from './astro.js';

const RECORD = 1024;
const WORD = 8;
const SUMMARY = 40;  // 2 个浮点数 + 6 个 int32

function check(ok, why) {
  if (!ok) throw new Error('SPK 文件' + why);
}

export class SPKReader {
  constructor(buffer) {
    check(buffer.byteLength >= RECORD && buffer.byteLength % WORD === 0, '不完整');
    const ascii = off => String.fromCharCode(...new Uint8Array(buffer, off, 8)).trim();
    check(ascii(0) === 'DAF/SPK', '头标识不符');
    const format = ascii(88);
    check(format === 'LTL-IEEE' || format === 'BIG-IEEE', '浮点格式不受支持');
    const dv = new DataView(buffer);
    const little = format === 'LTL-IEEE';
    const int = off => dv.getInt32(off, little);
    this.real = off => dv.getFloat64(off, little);
    check(int(8) === 2 && int(12) === 6, '摘要布局不符');

    this.segments = [];
    let prev = 0;
    let record = int(76);
    const visited = new Set();
    while (record !== 0) {
      check(Number.isInteger(record) && record > 1 && record * RECORD <= dv.byteLength &&
        !visited.has(record), '摘要链越界或成环');
      visited.add(record);
      const off = (record - 1) * RECORD;
      const count = this.real(off + 16);
      check(this.real(off + 8) === prev && Number.isInteger(count) && count >= 0 &&
        24 + SUMMARY * count <= RECORD, '摘要记录损坏');
      for (let i = 0; i < count; i++) {
        const p = off + 24 + i * SUMMARY;
        if (int(p + 24) !== 1 || int(p + 28) !== 2) continue;
        const start = this.real(p), end = this.real(p + 8);
        const target = int(p + 16), center = int(p + 20);
        const first = int(p + 32), last = int(p + 36);
        check(Number.isFinite(start) && Number.isFinite(end) && start <= end && target !== center &&
          first > RECORD / WORD && last - first >= 8 && last * WORD <= dv.byteLength, '数据段越界');
        const tail = (last - 4) * WORD;
        const init = this.real(tail), step = this.real(tail + 8);
        const size = this.real(tail + 16), intervals = this.real(tail + 24);
        const terms = (size - 2) / 3;
        check(Number.isInteger(terms) && terms >= 1 && terms <= 1024 &&
          Number.isInteger(intervals) && intervals > 0 && intervals * size + 4 === last - first + 1 &&
          Number.isFinite(init) && Number.isFinite(step) && step > 0 &&
          start >= init - 1e-5 && end <= init + step * intervals + 1e-5, '插值目录损坏');
        this.segments.push({ start, end, target, center, base: (first-1) * WORD, init, step, size, terms, intervals });
      }
      prev = record;
      record = this.real(off);
    }
    check(prev === int(80) && this.segments.length > 0, '缺少完整的 J2000 Type 2 位置段');
  }

  // Clenshaw 递推，系数顺序为 T0、T1、…，只访问当前区间。
  evaluate(segment, et) {
    const { base, init, step, size, terms, intervals } = segment;
    const index = Math.max(0, Math.min(intervals-1, Math.floor((et-init)/step)));
    const p = base + index * size * WORD;
    const mid = this.real(p), radius = this.real(p + WORD);
    const t = (et-mid) / radius;
    check(radius > 0 && Number.isFinite(radius) && Math.abs(t) <= 1.00000001, '插值区间损坏');
    return [0,1,2].map(axis => {
      const offset = p + (2 + axis*terms)*WORD;
      let next = 0, after = 0;
      for (let i = terms-1; i > 0; i--) {
        const value = 2*t*next - after + this.real(offset + i*WORD);
        after = next;
        next = value;
      }
      const value = this.real(offset) + t*next - after;
      check(Number.isFinite(value), '含有无效位置系数');
      return value;
    });
  }

  /** 几何位置，输入为 J2000 起算的 TDB 秒，输出 J2000 赤道坐标，单位 km。 */
  computeET(targetId, centerId, et) {
    if (!Number.isFinite(et)) return null;
    // 沿各自的参考中心向上查找共同原点。若段重叠，按 SPK 约定后写入的优先。
    const trace = id => {
      const path = new Map();
      let pos = [0,0,0];
      while (!path.has(id)) {
        path.set(id, pos);
        const seg = this.segments.findLast(s => s.target === id && et >= s.start && et <= s.end);
        if (!seg) return path;
        const delta = this.evaluate(seg, et);
        pos = pos.map((x,i) => x + delta[i]);
        id = seg.center;
      }
      throw new Error('SPK 文件参考中心成环');
    };
    const targets = trace(targetId);
    for (const [origin, offset] of trace(centerId)) {
      const target = targets.get(origin);
      if (target) return target.map((x,i) => x - offset[i]);
    }
    return null;
  }

  /** 应用传入 UTC 儒略日，以 astronomy-engine 的 TT 近似 TDB。 */
  compute(targetId, centerId, jd) {
    return this.computeET(targetId, centerId, astroTime(jd).tt * 86400);
  }

  summary() {
    const span = [Infinity, -Infinity];
    const targets = new Set();
    for (const s of this.segments) {
      targets.add(s.target);
      span[0] = Math.min(span[0], J2000 + s.start/86400);
      span[1] = Math.max(span[1], J2000 + s.end/86400);
    }
    return { segments: this.segments.length, targets: [...targets], span };
  }
}
