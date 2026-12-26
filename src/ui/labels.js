// 投影后的标注按重要度排列。先试右侧，再试左侧；地名靠近屏幕右边时保留定位点。
const overlaps = (a, b) => a.left < b.right + 4 && b.left < a.right + 4 &&
  a.top < b.bottom + 2 && b.top < a.bottom + 2;

// 地表读数靠近光标时优先向上摆放。沿同一列寻找最近的空隙，避开读数栏和底部控件。
// 直接用工具栏的边界作为候选位置，避免逐像素搜索，缩放与旋转后使用同一套规则。
export function placeProbe(x, y, w, h, width, height, obstacles = []) {
  if (w + 16 > width || h + 16 > height) return null;
  const left = Math.max(8, Math.min(width - w - 8, x - w / 2));
  const right = left + w;
  const boxAt = bottom => ({ left, right, top: bottom - h, bottom });
  const fits = b => b.top >= 8 && b.bottom <= height - 8 && (b.bottom <= y - 12 || b.top >= y + 12) &&
    !obstacles.some(o => overlaps(o, b));
  const above = boxAt(Math.max(h + 8, y - 18));
  if (fits(above)) return above;
  const below = boxAt(Math.min(height - 8, y + 26 + h));
  if (fits(below)) return below;
  let nearest = null, best = Infinity;
  for (const o of obstacles) {
    for (const bottom of [o.top - 6, o.bottom + 6 + h]) {
      const d = Math.abs(bottom - h / 2 - y);
      if (d >= best) continue;
      const box = boxAt(bottom);
      if (fits(box)) { nearest = box; best = d; }
    }
  }
  return nearest;
}

export function placeLabels(items, width, height, obstacles = []) {
  const placed = [];
  for (const item of items) {
    const { x, y, name, point } = item;
    if (x < 0 || x > width || y < 14 || y > height - 14) continue;
    if (!point && placed.some(p => Math.hypot(x - p.x, y - p.y) < 21)) continue;
    const w = name.length * 14 + (point ? 23 : 14);
    const gap = point ? -6 : item.id === 'sun' ? 9 : 3;
    for (const side of [1, -1]) {
      const left = x + (side > 0 ? gap : -gap - w);
      const box = { left, top: y - 12, right: left + w, bottom: y + 12 };
      if (left < 3 || box.right > width - 3 || obstacles.some(b => overlaps(b, box))) continue;
      if (placed.some(p => overlaps(p.box, box))) continue;
      placed.push({ ...item, box, side });
      break;
    }
  }
  return placed;
}
