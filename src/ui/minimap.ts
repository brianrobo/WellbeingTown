/** North-up minimap drawn from the loaded chunks' vector data. */
import type { ChunkData } from '../geo/types.ts';

const VEHICLE = /^(motorway|trunk|primary|secondary|tertiary|residential|unclassified|living_street|service)/;
export class Minimap {
  private g: CanvasRenderingContext2D; private cv: HTMLCanvasElement; private cache = new WeakMap<ChunkData, { b: Path2D; roads: [Path2D, number, string][] }>();
  range = 160;
  constructor(cv: HTMLCanvasElement) { this.cv = cv; this.g = cv.getContext('2d')!; const px = Math.round(190 * Math.min(2, devicePixelRatio)); cv.width = cv.height = px; }
  private paths(c: ChunkData) {
    let p = this.cache.get(c);
    if (!p) {
      const b = new Path2D();
      for (const o of c.buildings) if (!o.part) for (const r of o.rings) { b.moveTo(r[0], r[1]); for (let i = 2; i < r.length; i += 2) b.lineTo(r[i], r[i + 1]); b.closePath(); }
      const roads = c.roads.map(r => { const q = new Path2D(); q.moveTo(r.pts[0], r.pts[1]); for (let i = 2; i < r.pts.length; i += 2) q.lineTo(r.pts[i], r.pts[i + 1]); const v = VEHICLE.test(r.cls); return [q, v ? r.w : 2, v ? '#ffffff' : r.cls === 'rail' ? '#8d8d8d' : r.cls === 'stream' ? '#5f97b8' : '#b98f62'] as [Path2D, number, string]; });
      this.cache.set(c, p = { b, roads });
    }
    return p;
  }
  draw(chunks: Iterable<{ data: ChunkData }>, x: number, z: number, yaw: number) {
    const { g, cv } = this, n = cv.width, s = n / (2 * this.range);
    g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#d5dcc3'; g.fillRect(0, 0, n, n);
    g.setTransform(s, 0, 0, s, n / 2 - x * s, n / 2 - z * s); g.lineCap = 'round';
    const list = [...chunks].map(c => this.paths(c.data));
    for (const p of list) for (const [q, w, c] of p.roads) { g.lineWidth = w; g.strokeStyle = c; g.stroke(q); }
    g.fillStyle = '#8f8577'; for (const p of list) g.fill(p.b, 'evenodd');
    g.setTransform(1, 0, 0, 1, n / 2, n / 2); g.fillStyle = '#333'; g.font = `bold ${n * 0.075}px sans-serif`; g.textAlign = 'center'; g.fillText('N', 0, -n / 2 + n * 0.09);
    g.rotate(-yaw); g.beginPath(); g.moveTo(0, -n * 0.06); g.lineTo(n * 0.04, n * 0.045); g.lineTo(0, n * 0.02); g.lineTo(-n * 0.04, n * 0.045); g.closePath();
    g.fillStyle = '#d2412f'; g.strokeStyle = '#fff'; g.lineWidth = n * 0.008; g.fill(); g.stroke();
  }
}
