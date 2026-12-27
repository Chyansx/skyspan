// 投影后的标注按重要度排列。先试右侧，再试左侧；地名靠近屏幕右边时保留定位点。
const overlaps = (a, b) => a.left < b.right + 4 && b.left < a.right + 4 &&
  a.top < b.bottom + 2 && b.top < a.bottom + 2;

// 先试正上方与正下方。手机横屏时左右两侧的按钮可能分别挡住读数的一角，
// 取附近控件的边作为候选位置，选择最靠近测点的空位。
export function placeProbe(x, y, w, h, width, height, obstacles = []) {
  if (w + 16 > width || h + 16 > height) return null;
  const preferred = Math.max(8, Math.min(width - w - 8, x - w / 2));
  const boxAt = (left, bottom) => ({ left, right: left + w, top: bottom - h, bottom });
  const fits = b => b.left >= 8 && b.right <= width - 8 && b.top >= 8 && b.bottom <= height - 8 &&
    (b.bottom <= y - 12 || b.top >= y + 12) && !obstacles.some(o => overlaps(o, b));
  const above = Math.max(h + 8, y - 18);
  const below = Math.min(height - 8, y + 26 + h);
  for (const bottom of [above, below]) {
    const box = boxAt(preferred, bottom);
    if (fits(box)) return box;
  }

  const columns = [preferred], rows = [above, below, y - 12, y + 12 + h];
  for (const o of obstacles) {
    columns.push(o.left - w - 5, o.right + 5);
    rows.push(o.top - 4, o.bottom + 4 + h);
  }
  let nearest = null, best = Infinity;
  for (const left of columns) {
    for (const bottom of rows) {
      const distance = Math.hypot(left + w/2 - x, bottom - h/2 - y);
      if (distance >= best) continue;
      const box = boxAt(left, bottom);
      if (fits(box)) { nearest = box; best = distance; }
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
