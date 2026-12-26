/**
 * Paints land cover and roads into a chunk's ground texture. Painting instead of
 * laying ribbon meshes means roads follow every slope with no z-fighting.
 */
import type { Area, ChunkData, Road } from '../geo/types.ts';

type Ctx = OffscreenCanvasRenderingContext2D;
const AREA_FILL: Record<string, string> = {
  wood: '#5a6b3c', water: '#4c7389', farmland: '#93895a', grass: '#7f9552', residential: '#8f9a78', commercial: '#a3a097',
  campus: '#a09d86', park: '#7c9a52', parking: '#6d6e70', playground: '#c08a5c', pitch: '#5d8a58', plaza: '#b9afa0',
};
const MAJOR = /^(motorway|trunk|primary|secondary|tertiary)$/;
const VEHICLE = /^(motorway|trunk|primary|secondary|tertiary|residential|unclassified|living_street|service)(_link)?$/;
const SIDEWALK = /^(primary|secondary|tertiary|residential)$/;
const RANK = ['track', 'path', 'footway', 'steps', 'cycleway', 'pedestrian', 'rail', 'service', 'living_street', 'unclassified', 'residential', 'tertiary', 'secondary', 'primary', 'trunk', 'motorway'];
const PATH_FILL: Record<string, string> = { footway: '#b7ab9b', pedestrian: '#bdb2a3', path: '#a08a66', track: '#a08c69', steps: '#a9a196', cycleway: '#a4604f' };

export function paintGround(chunk: ChunkData, size: number, chunkSize: number, half: number): ImageBitmap {
  const cv = new OffscreenCanvas(size, size), g = cv.getContext('2d')!;
  const s = size / chunkSize, ox = chunk.cx * chunkSize - half, oz = chunk.cz * chunkSize - half;
  g.fillStyle = '#8b9569';
  g.fillRect(0, 0, size, size);
  g.setTransform(s, 0, 0, s, -ox * s, -oz * s);
  g.lineJoin = 'round';
  for (const a of chunk.areas) paintArea(g, a);

  const roads = chunk.roads.filter(r => !r.bridge).sort((a, b) => rank(a) - rank(b));
  const line = (r: Road, w: number, colour: string, dash: number[] = [], cap: CanvasLineCap = 'round') => {
    g.lineCap = cap; g.lineWidth = w; g.strokeStyle = colour; g.setLineDash(dash);
    trace(g, r.pts); g.stroke(); g.setLineDash([]);
  };
  for (const r of roads) if (SIDEWALK.test(r.cls)) line(r, r.w + 5.2, '#b3aa9f');
  for (const r of roads) if (VEHICLE.test(r.cls)) line(r, r.w + 0.5, '#c9c6be');
  for (const r of roads) if (r.cls === 'stream') { line(r, r.w + 3, '#7d7a63'); line(r, r.w, '#54809a'); }
  for (const r of roads) if (!VEHICLE.test(r.cls) && r.cls !== 'stream') {
    if (r.cls === 'rail') {
      line(r, 3.4, '#81776b');
      line(r, 2.5, '#5a534c', [0.28, 0.42], 'butt');
      line(r, 1.55, '#a9a9a9'); line(r, 1.4, '#756b60');
    } else {
      line(r, r.w, PATH_FILL[r.cls] ?? '#b0a48f');
      if (r.cls === 'steps') line(r, r.w, '#7f786e', [0.12, 0.28], 'butt');
    }
  }
  for (const r of roads) if (VEHICLE.test(r.cls)) line(r, r.w, r.cls === 'service' || r.cls === 'living_street' ? '#6b6b6c' : '#4b4c4f');
  // Markings only when a painted line covers a useful share of a texel.
  if (s >= 1.9) for (const r of roads) if (VEHICLE.test(r.cls)) paintMarkings(g, r);
  if (s >= 3) paintCrossings(g, chunk, roads, ox, oz);
  return cv.transferToImageBitmap();
}
const rank = (r: Road) => RANK.indexOf(r.cls.replace('_link', ''));
function trace(g: Ctx, p: number[]) { g.beginPath(); g.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]); }
function paintArea(g: Ctx, a: Area) {
  g.beginPath();
  for (const r of a.rings) { g.moveTo(r[0], r[1]); for (let i = 2; i < r.length; i += 2) g.lineTo(r[i], r[i + 1]); g.closePath(); }
  g.fillStyle = AREA_FILL[a.cls] ?? '#8b9569';
  g.fill('evenodd');
  if (a.cls === 'pitch') { g.lineWidth = 0.15; g.strokeStyle = '#e8e8e0'; g.stroke(); }
}
/** Line shifted sideways by off metres (positive = right of the drawing direction). */
function offset(p: number[], off: number) {
  const n = p.length / 2, out: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1), dx = p[2 * b] - p[2 * a], dz = p[2 * b + 1] - p[2 * a + 1], l = Math.hypot(dx, dz) || 1;
    out.push(p[2 * i] - (dz / l) * off, p[2 * i + 1] + (dx / l) * off);
  }
  return out;
}
function paintMarkings(g: Ctx, r: Road) {
  if (r.lanes < 2 && !MAJOR.test(r.cls)) return;
  if (r.cls === 'service' || r.cls === 'living_street') return;
  const lane = r.w / Math.max(1, r.lanes);
  g.lineCap = 'butt';
  const put = (off: number, colour: string, dash: number[]) => { g.lineWidth = 0.15; g.strokeStyle = colour; g.setLineDash(dash); trace(g, offset(r.pts, off)); g.stroke(); };
  for (let i = 1; i < r.lanes; i++) {
    const off = i * lane - r.w / 2, centre = !r.oneway && i === Math.round(r.lanes / 2);
    if (centre && r.lanes > 2) { put(off - 0.15, '#d9a92e', []); put(off + 0.15, '#d9a92e', []); }
    else put(off, centre ? '#d9a92e' : '#dcdcd6', centre ? [] : [3, 5]);
  }
  g.setLineDash([]);
}
/** Zebra bars, aligned with the nearest carriageway. */
function paintCrossings(g: Ctx, c: ChunkData, roads: Road[], ox: number, oz: number) {
  g.fillStyle = '#e4e4de';
  for (let i = 0; i < c.crossings.length; i += 2) {
    const x = ox + c.crossings[i] / 10, z = oz + c.crossings[i + 1] / 10;
    let best = 3, dir: [number, number] | null = null, w = 0;
    for (const r of roads) if (VEHICLE.test(r.cls)) for (let k = 0; k + 3 < r.pts.length; k += 2) {
      const ax = r.pts[k], az = r.pts[k + 1], dx = r.pts[k + 2] - ax, dz = r.pts[k + 3] - az, l = dx * dx + dz * dz;
      if (!l) continue;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l)), d = Math.hypot(x - ax - dx * t, z - az - dz * t);
      if (d < best) { best = d; w = r.w; const q = Math.sqrt(l); dir = [dx / q, dz / q]; }
    }
    if (!dir) continue;
    g.save(); g.transform(dir[0], dir[1], -dir[1], dir[0], x, z);
    for (let o = -w / 2 + 0.3; o < w / 2 - 0.4; o += 0.9) g.fillRect(-1.8, o, 3.6, 0.45);
    g.restore();
  }
}
