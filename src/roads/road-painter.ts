/**
 * Paints land cover and roads into a chunk's ground texture. Painting instead of
 * laying ribbon meshes means roads follow every slope with no z-fighting.
 */
import type { Area, ChunkData, Road } from '../geo/types.ts';
import { VEHICLE, offsetLine } from './marking-mesh.ts';

type Ctx = OffscreenCanvasRenderingContext2D;
const AREA_FILL: Record<string, string> = {
  wood: '#5a6b3c', water: '#4c7389', farmland: '#93895a', grass: '#7f9552', residential: '#78884f', commercial: '#a3a097',
  campus: '#a09d86', university: '#78884f', park: '#7c9a52', parking: '#6d6e70', playground: '#c08a5c', pitch: '#5d8a58', plaza: '#b9afa0',
};
const MAJOR = /^(motorway|trunk|primary|secondary|tertiary)$/;
const SIDEWALK = /^(primary|secondary|tertiary|residential)$/;
const RANK = ['track', 'path', 'footway', 'steps', 'cycleway', 'pedestrian', 'rail', 'service', 'living_street', 'unclassified', 'residential', 'tertiary', 'secondary', 'primary', 'trunk', 'motorway'];
const PATH_FILL: Record<string, string> = { footway: '#b7ab9b', pedestrian: '#bdb2a3', path: '#a08a66', track: '#a08c69', steps: '#a9a196', cycleway: '#a4604f' };

export function paintGround(chunk: ChunkData, size: number, chunkSize: number, half: number): ImageBitmap {
  const cv = new OffscreenCanvas(size, size), g = cv.getContext('2d')!;
  const s = size / chunkSize, ox = chunk.cx * chunkSize - half, oz = chunk.cz * chunkSize - half;
  g.fillStyle = '#7f8b56';
  g.fillRect(0, 0, size, size);
  g.setTransform(s, 0, 0, s, -ox * s, -oz * s);
  g.lineJoin = 'round';
  for (const a of chunk.areas) if (!/^(apron|court|lane|bed|bay)$/.test(a.cls)) paintArea(g, a);
  // Planted beds with a soft edge, and the lines between parking bays (all estimated).
  const beds = chunk.areas.filter(a => a.cls === 'bed'), ringOf = (r: number[]) => { g.beginPath(); g.moveTo(r[0], r[1]); for (let i = 2; i < r.length; i += 2) g.lineTo(r[i], r[i + 1]); g.closePath(); };
  for (const a of beds) { ringOf(a.rings[0]); g.fillStyle = '#5b4f3b'; g.fill(); g.lineWidth = 0.7; g.strokeStyle = 'rgba(91,79,59,.45)'; g.stroke(); }
  // Round the blocks: a paved surround, a planted bed at the wall, and paths to the street (all estimated).
  const outline = (a: Area, w: number, colour: string) => { g.lineWidth = w; g.strokeStyle = colour; g.beginPath(); for (const r of a.rings) { g.moveTo(r[0], r[1]); for (let i = 2; i < r.length; i += 2) g.lineTo(r[i], r[i + 1]); if (a.cls !== 'lane') g.closePath(); } g.stroke(); };
  g.lineCap = 'round'; for (const [cls, w, colour] of [['court', 5.6, '#8f8b84'], ['court', 5, '#a8a39a'], ['apron', 10.6, '#8f8b84'], ['lane', 3.2, '#8f8b84'], ['apron', 10, '#a59f96'], ['lane', 2.6, '#a59f96'], ['apron', 5, '#6f7048']] as const) for (const a of chunk.areas) if (a.cls === cls) outline(a, w, colour);

  const roads = chunk.roads.filter(r => !r.bridge).sort((a, b) => rank(a) - rank(b));
  const line = (r: Road, w: number, colour: string, dash: number[] = [], cap: CanvasLineCap = 'round') => {
    g.lineCap = cap; g.lineWidth = w; g.strokeStyle = colour; g.setLineDash(dash);
    trace(g, r.pts); g.stroke(); g.setLineDash([]);
  };
  for (const r of roads) if (SIDEWALK.test(r.cls)) line(r, r.w + 5.2, '#94685a');
  for (const r of roads) if (VEHICLE.test(r.cls)) line(r, r.w + 0.5, '#c9c6be');
  // No kerbs along the aisles of a car park.
  for (const a of chunk.areas) if (a.cls === 'parking') paintArea(g, a);
  for (const r of roads) if (r.cls === 'stream') { line(r, r.w + 3.4, '#6b7048'); line(r, r.w + 1.4, '#8b8676'); line(r, r.w, '#4f7488'); }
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
  for (const r of roads) if (VEHICLE.test(r.cls)) line(r, r.w, r.cls === 'service' || r.cls === 'living_street' ? '#707071' : '#5d5e61');
  g.lineWidth = 0.14; g.strokeStyle = '#d6d6d0'; for (const a of chunk.areas) if (a.cls === 'bay') { ringOf(a.rings[0]); g.stroke(); }
  // Close up, buildMarkings() supplies crisp lines; only the distant texture carries painted ones.
  if (s >= 1.9 && s < 3) for (const r of roads) if (VEHICLE.test(r.cls)) paintMarkings(g, r);
  return cv.transferToImageBitmap();
}
/** Brightness of street-lamp light on the ground, one channel, same layout as the ground texture. */
export function paintGlow(chunk: ChunkData, chunkSize: number, size = 256): ImageBitmap {
  const cv = new OffscreenCanvas(size, size), g = cv.getContext('2d')!, s = size / chunkSize; g.fillStyle = '#000'; g.fillRect(0, 0, size, size); g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < chunk.glow.length; i += 2) {
    const x = (chunk.glow[i] / 10) * s, y = (chunk.glow[i + 1] / 10) * s, r = 13 * s, f = g.createRadialGradient(x, y, 0, x, y, r);
    f.addColorStop(0, 'rgb(150,150,150)'); f.addColorStop(0.35, 'rgb(78,78,78)'); f.addColorStop(0.7, 'rgb(18,18,18)'); f.addColorStop(1, 'rgb(0,0,0)'); g.fillStyle = f; g.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  return cv.transferToImageBitmap();
}
const rank = (r: Road) => RANK.indexOf(r.cls.replace('_link', ''));
function trace(g: Ctx, p: number[]) { g.beginPath(); g.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]); }
function paintArea(g: Ctx, a: Area) {
  g.beginPath();
  for (const r of a.rings) { g.moveTo(r[0], r[1]); for (let i = 2; i < r.length; i += 2) g.lineTo(r[i], r[i + 1]); g.closePath(); }
  g.fillStyle = AREA_FILL[a.cls] ?? '#7f8b56';
  g.fill('evenodd');
  if (a.cls === 'pitch') { g.lineWidth = 0.15; g.strokeStyle = '#e8e8e0'; g.stroke(); }
}
function paintMarkings(g: Ctx, r: Road) {
  if (r.lanes < 2 && !MAJOR.test(r.cls)) return;
  if (r.cls === 'service' || r.cls === 'living_street') return;
  const lane = r.w / Math.max(1, r.lanes);
  g.lineCap = 'butt';
  const put = (off: number, colour: string, dash: number[]) => { g.lineWidth = 0.15; g.strokeStyle = colour; g.setLineDash(dash); trace(g, offsetLine(r.pts, off)); g.stroke(); };
  for (let i = 1; i < r.lanes; i++) {
    const off = i * lane - r.w / 2, centre = !r.oneway && i === Math.round(r.lanes / 2);
    if (centre && r.lanes > 2) { put(off - 0.15, '#d9a92e', []); put(off + 0.15, '#d9a92e', []); }
    else put(off, centre ? '#d9a92e' : '#dcdcd6', centre ? [] : [3, 5]);
  }
  g.setLineDash([]);
}
