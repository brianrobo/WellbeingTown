/**
 * Lane lines and zebra crossings as thin meshes that lie exactly on the terrain:
 * each line is split wherever it crosses a terrain triangle edge, so it stays crisp
 * at any distance, unlike lines painted into the ground texture.
 */
import type { ChunkData, Road } from '../geo/types.ts';
import type { MeshArrays } from '../terrain/terrain-mesh.ts';

export const VEHICLE = /^(motorway|trunk|primary|secondary|tertiary|residential|unclassified|living_street|service)(_link)?$/;
const MAJOR = /^(motorway|trunk|primary|secondary|tertiary)$/;
const WHITE = [0.72, 0.72, 0.69], YELLOW = [0.75, 0.43, 0.035], LIFT = 0.025;

export function buildMarkings(chunk: ChunkData, h: ArrayLike<number>, n: number, cell: number, ox: number, oz: number): MeshArrays | null {
  const size = (n - 1) * cell, p: number[] = [], nn: number[] = [], c: number[] = [], idx: number[] = [];
  /** Terrain plane under a point: height at (0,0) and slopes. */
  const plane = (x: number, z: number) => {
    const gx = (x - ox) / cell, gz = (z - oz) / cell, i = Math.max(0, Math.min(n - 2, Math.floor(gx))), j = Math.max(0, Math.min(n - 2, Math.floor(gz)));
    const a = h[j * n + i], b = h[j * n + i + 1], q = h[(j + 1) * n + i], d = h[(j + 1) * n + i + 1], low = gx - i + (gz - j) <= 1;
    const sx = (low ? b - a : d - q) / cell, sz = (low ? q - a : d - b) / cell, x0 = ox + i * cell, z0 = oz + j * cell;
    return low ? (px: number, pz: number) => a + (px - x0) * sx + (pz - z0) * sz : (px: number, pz: number) => d + (px - x0 - cell) * sx + (pz - z0 - cell) * sz;
  };
  const strip = (ax: number, az: number, bx: number, bz: number, w: number, col: number[]) => {
    const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz);
    if (L < 0.02) return;
    const ts = [0, 1], cross = (a: number, b: number) => { const lo = Math.min(a, b), hi = Math.max(a, b); for (let k = Math.ceil(lo / cell); k * cell < hi; k++) { const t = (k * cell - a) / (b - a); if (t > 0 && t < 1) ts.push(t); } };
    cross(ax - ox, bx - ox); cross(az - oz, bz - oz); cross(ax - ox + az - oz, bx - ox + bz - oz);
    ts.sort((a, b) => a - b);
    const ux = (-dz / L) * w / 2, uz = (dx / L) * w / 2;
    for (let k = 0; k + 1 < ts.length; k++) {
      if (ts[k + 1] - ts[k] < 1e-5) continue;
      const m = (ts[k] + ts[k + 1]) / 2, mx = ax + dx * m, mz = az + dz * m;
      if (mx < ox || mz < oz || mx >= ox + size || mz >= oz + size) continue;
      const y = plane(mx, mz), v = p.length / 3;
      for (const [t, s] of [[ts[k], 1], [ts[k], -1], [ts[k + 1], -1], [ts[k + 1], 1]]) { const x = ax + dx * t + ux * s, z = az + dz * t + uz * s; p.push(x, y(x, z) + LIFT, z); nn.push(0, 1, 0); c.push(col[0], col[1], col[2]); }
      idx.push(v, v + 2, v + 1, v, v + 3, v + 2);
    }
  };
  for (const r of chunk.roads) if (!r.bridge && VEHICLE.test(r.cls)) lanes(r, strip);
  crossings(chunk, ox, oz, strip);
  return idx.length ? { position: new Float32Array(p), normal: new Float32Array(nn), color: new Float32Array(c), index: new Uint32Array(idx) } : null;
}
type Strip = (ax: number, az: number, bx: number, bz: number, w: number, col: number[]) => void;

function lanes(r: Road, strip: Strip) {
  if (r.cls === 'service' || r.cls === 'living_street' || (r.lanes < 2 && !MAJOR.test(r.cls))) return;
  const lane = r.w / Math.max(1, r.lanes), gaps = r.gaps ?? [];
  const put = (off: number, col: number[], on: number, period: number) => {
    const q = offsetLine(r.pts, off); let s = 0;
    for (let k = 0; k + 3 < r.pts.length; k += 2) {
      const L = Math.hypot(r.pts[k + 2] - r.pts[k], r.pts[k + 3] - r.pts[k + 1]);
      if (!L) continue;
      for (let d = Math.floor(s / period) * period; d < s + L; d += period) {
        // One dash (or the whole period for a solid line), minus junction gaps.
        let parts: [number, number][] = [[Math.max(s, d), Math.min(s + L, d + on)]];
        for (let g = 0; g < gaps.length; g += 2) parts = parts.flatMap(([a, b]): [number, number][] => gaps[g + 1] <= a || gaps[g] >= b ? [[a, b]] : [[a, gaps[g]], [gaps[g + 1], b]]);
        for (const [a, b] of parts) if (b - a > 0.05) {
          const t = (a - s) / L, u = (b - s) / L, X = (f: number) => q[k] + (q[k + 2] - q[k]) * f, Z = (f: number) => q[k + 1] + (q[k + 3] - q[k + 1]) * f;
          strip(X(t), Z(t), X(u), Z(u), 0.14, col);
        }
      }
      s += L;
    }
  };
  for (let i = 1; i < r.lanes; i++) {
    const off = i * lane - r.w / 2, centre = !r.oneway && i === Math.round(r.lanes / 2);
    if (centre && r.lanes > 2) { put(off - 0.14, YELLOW, 50, 50); put(off + 0.14, YELLOW, 50, 50); }
    else if (centre) put(off, YELLOW, 50, 50); else put(off, WHITE, 3, 8);
  }
}
/** Line shifted sideways by off metres (positive = right of the drawing direction). */
export function offsetLine(p: number[], off: number) {
  const n = p.length / 2, out: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1), dx = p[2 * b] - p[2 * a], dz = p[2 * b + 1] - p[2 * a + 1], l = Math.hypot(dx, dz) || 1;
    out.push(p[2 * i] - (dz / l) * off, p[2 * i + 1] + (dx / l) * off);
  }
  return out;
}
function crossings(c: ChunkData, ox: number, oz: number, strip: Strip) {
  for (let i = 0; i < c.crossings.length; i += 2) {
    const x = ox + c.crossings[i] / 10, z = oz + c.crossings[i + 1] / 10;
    let best = 3, dx = 0, dz = 0, w = 0, on: Road | null = null, s = 0;
    for (const r of c.roads) if (VEHICLE.test(r.cls) && !r.bridge) for (let k = 0, run = 0; k + 3 < r.pts.length; k += 2) {
      const ax = r.pts[k], az = r.pts[k + 1], ex = r.pts[k + 2] - ax, ez = r.pts[k + 3] - az, l = ex * ex + ez * ez;
      if (!l) continue; const from = run; run += Math.sqrt(l);
      const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / l)), d = Math.hypot(x - ax - ex * t, z - az - ez * t);
      if (d < best) { best = d; w = r.w; on = r; s = from + Math.sqrt(l) * t; dx = ex / Math.sqrt(l); dz = ez / Math.sqrt(l); }
    }
    if (w) for (let o = -w / 2 + 0.5; o < w / 2 - 0.3; o += 0.9) strip(x - dz * o - dx * 1.8, z + dx * o - dz * 1.8, x - dz * o + dx * 1.8, z + dx * o + dz * 1.8, 0.45, WHITE);
    // Stop lines on the right-hand half, except on the side that lies inside a junction.
    if (on && on.lanes >= 2 && on.cls !== 'service') for (const way of on.oneway ? [1] : [1, -1]) {
      const back = s - way * 4.4, gaps = on.gaps ?? [], end = on.pts.reduce((l, _, k) => k >= 2 && k % 2 === 0 ? l + Math.hypot(on!.pts[k] - on!.pts[k - 2], on!.pts[k + 1] - on!.pts[k - 1]) : l, 0); if (back < 0 || back > end || gaps.some((g, k) => k % 2 === 0 && back > g && back < gaps[k + 1])) continue;
      const mx = x - dx * way * 3.9, mz = z - dz * way * 3.9, side = (o: number) => [mx - dz * way * o, mz + dx * way * o] as const, a = side(on.oneway ? 0.3 - w / 2 : 0.3), b = side(w / 2 - 0.3); strip(a[0], a[1], b[0], b[1], 0.4, WHITE);
    }
  }
}
