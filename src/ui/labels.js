// 投影后的标注按重要度排列。先试右侧，再试左侧；地名靠近屏幕右边时保留定位点。
const overlaps = (a, b) => a.left < b.right + 4 && b.left < a.right + 4 &&
  a.top < b.bottom + 2 && b.top < a.bottom + 2;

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
