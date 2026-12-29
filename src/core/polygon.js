// 编码、测点及光栅化共用同一套经纬度边界。原始多边形不可变。
const _bb = new WeakMap();

/** 多边形经纬包围盒（缓存） */
export function bboxOf(poly) {
  let bb = _bb.get(poly);
  if (bb) return bb;
  let minLon = Infinity, maxLon = -Infinity, minLat = Infinity, maxLat = -Infinity;
  const rings = [poly.outer, ...poly.holes];
  for (let r = 0; r < rings.length; r++) {
    const ring = rings[r];
    for (let i = 0; i < ring.length; i++) {
      const x = ring[i][0], y = ring[i][1];
      if (x < minLon) minLon = x; if (x > maxLon) maxLon = x;
      if (y < minLat) minLat = y; if (y > maxLat) maxLat = y;
    }
  }
  bb = [minLon, maxLon, minLat, maxLat];
  _bb.set(poly, bb);
  return bb;
}

export function pointInRing(lon, lat, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
    if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
