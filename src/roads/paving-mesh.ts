/**
 * Raised pavements with kerbs, hedges and patterned squares as textured meshes that follow the terrain
 * exactly: every polygon is cut along the terrain triangles before it is lifted.
 */
import earcut from 'earcut';
import type { ChunkData } from '../geo/types.ts';
import { sampleGrid } from '../terrain/heightfield.ts';
import { offsetLine } from './marking-mesh.ts';

/** Height of a pavement above the carriageway. */
export const KERB = 0.12;
/** Metres along the street covered by one repeat of the pavement texture; hedge: length and height. */
export const WALK_REPEAT = 8, HEDGE = { w: 0.75, h: 0.82, repeat: 1.6 };
export interface PaveArrays { tile: string; position: Float32Array; normal: Float32Array; uv: Float32Array; lamp: Float32Array; index: Uint32Array }
type P = [number, number]; type V = [number, number, number];

export function buildPaving(chunk: ChunkData, h: ArrayLike<number>, n: number, cell: number, ox: number, oz: number): PaveArrays[] {
  const out = new Map<string, { p: number[]; n: number[]; u: number[]; i: number[] }>(), size = (n - 1) * cell;
  const buf = (t: string) => { let b = out.get(t); if (!b) out.set(t, b = { p: [], n: [], u: [], i: [] }); return b; };
  const H = (x: number, z: number) => sampleGrid(h, n, (x - ox) / cell, (z - oz) / cell);
  /** Convex polygon laid on the terrain. */
  const drape = (tile: string, poly: P[], uv: (x: number, z: number) => P, lift: number) => {
    const b = buf(tile), xs = poly.map(q => q[0]), zs = poly.map(q => q[1]);
    const i0 = Math.max(0, Math.floor((Math.min(...xs) - ox) / cell)), i1 = Math.min(n - 2, Math.floor((Math.max(...xs) - ox) / cell)), j0 = Math.max(0, Math.floor((Math.min(...zs) - oz) / cell)), j1 = Math.min(n - 2, Math.floor((Math.max(...zs) - oz) / cell));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = ox + i * cell, z = oz + j * cell; let c = cut(poly, 1, 0, x); c = cut(c, -1, 0, -x - cell); c = cut(c, 0, 1, z); c = cut(c, 0, -1, -z - cell); if (c.length < 3) continue;
      const a = h[j * n + i], e = h[j * n + i + 1], f = h[(j + 1) * n + i], d = h[(j + 1) * n + i + 1];
      for (const low of [true, false]) {
        const q = low ? cut(c, -1, -1, -(x + z + cell)) : cut(c, 1, 1, x + z + cell); if (q.length < 3) continue;
        const sx = (low ? e - a : d - f) / cell, sz = (low ? f - a : d - e) / cell, l = Math.hypot(sx, 1, sz), k = b.p.length / 3;
        for (const [px, pz] of q) { b.p.push(px, (low ? a + (px - x) * sx + (pz - z) * sz : d + (px - x - cell) * sx + (pz - z - cell) * sz) + lift, pz); b.n.push(-sx / l, 1 / l, -sz / l); b.u.push(...uv(px, pz)); }
        const turn = q.reduce((s, p, t) => { const r = q[(t + 1) % q.length]; return s + p[0] * r[1] - r[0] * p[1]; }, 0); if (Math.abs(turn) < 1e-7) { b.p.length = k * 3; b.n.length = k * 3; b.u.length = k * 2; continue; }
        for (let t = 1; t + 1 < q.length; t++) turn > 0 ? b.i.push(k, k + t + 1, k + t) : b.i.push(k, k + t, k + t + 1);
      }
    }
  };
  const inside = (x: number, z: number) => x >= ox && z >= oz && x < ox + size && z < oz + size;
  /** Upright band between two points of a line, facing right of its direction (or left). */
  const face = (tile: string, a: P, b: P, y0: number, y1: number, right: boolean, u0: number, u1: number, v0: number, v1: number) => {
    const q = buf(tile), L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, s = right ? 1 : -1, nx = (-(b[1] - a[1]) / L) * s, nz = ((b[0] - a[0]) / L) * s, k = q.p.length / 3, ha = H(...a), hb = H(...b);
    q.p.push(a[0], ha + y0, a[1], a[0], ha + y1, a[1], b[0], hb + y1, b[1], b[0], hb + y0, b[1]); for (let i = 0; i < 4; i++) q.n.push(nx, 0, nz); q.u.push(u0, v0, u0, v1, u1, v1, u1, v0);
    right ? q.i.push(k, k + 2, k + 1, k, k + 3, k + 2) : q.i.push(k, k + 1, k + 2, k, k + 2, k + 3);
  };
  for (const w of chunk.walks ?? []) {
    const l = offsetLine(w.pts, -w.w / 2), r = offsetLine(w.pts, w.w / 2), m = w.pts.length / 2, at = (q: number[], i: number): P => [q[2 * i], q[2 * i + 1]]; let s = 0;
    // v runs from the outer edge (0) to the kerb at the carriageway (1).
    const road = w.side < 0 ? r : l, hedge = w.hedge ? offsetLine(w.pts, -w.side * (w.w / 2 + 0.12 + HEDGE.w / 2)) : null;
    for (let i = 0; i + 1 < m; i++) {
      const c = at(w.pts, i), d = at(w.pts, i + 1), L = Math.hypot(d[0] - c[0], d[1] - c[1]); if (L < 1e-3) continue; const tx = (d[0] - c[0]) / L, tz = (d[1] - c[1]) / L, from = s; s += L;
      const uv = (x: number, z: number): P => { const o = ((x - c[0]) * -tz + (z - c[1]) * tx) / w.w; return [(from + (x - c[0]) * tx + (z - c[1]) * tz) / WALK_REPEAT, 0.5 - o * w.side]; };
      drape('walk', [at(l, i), at(l, i + 1), at(r, i + 1), at(r, i)], uv, KERB);
      const k = Math.max(1, Math.ceil(L / 2.5));
      for (let j = 0; j < k; j++) {
        const mix = (q: number[], t: number): P => [q[2 * i] + (q[2 * i + 2] - q[2 * i]) * t, q[2 * i + 1] + (q[2 * i + 3] - q[2 * i + 1]) * t], t0 = j / k, t1 = (j + 1) / k, mid = mix(w.pts, (t0 + t1) / 2); if (!inside(...mid)) continue;
        const u0 = (from + L * t0) / WALK_REPEAT, u1 = (from + L * t1) / WALK_REPEAT;
        for (const q of [l, r]) face('walk', mix(q, t0), mix(q, t1), -0.1, KERB, q === r, u0, u1, q === road ? 0.99 : 0.01, q === road ? 0.92 : 0.06);
        if (hedge) {
          const a = mix(hedge, t0), b = mix(hedge, t1), nx = (-tz * HEDGE.w) / 2, nz = (tx * HEDGE.w) / 2, A = [[a[0] - nx, a[1] - nz], [a[0] + nx, a[1] + nz]] as P[], B = [[b[0] - nx, b[1] - nz], [b[0] + nx, b[1] + nz]] as P[], hu0 = (from + L * t0) / HEDGE.repeat, hu1 = (from + L * t1) / HEDGE.repeat, y = HEDGE.h;
          face('hedge', A[0], B[0], -0.1, y, false, hu0, hu1, 1, 0); face('hedge', A[1], B[1], -0.1, y, true, hu0, hu1, 1, 0);
          const g = buf('hedge'), e = g.p.length / 3; for (const [q, u, v] of [[A[0], hu0, 0], [A[1], hu0, 0.8], [B[1], hu1, 0.8], [B[0], hu1, 0]] as [P, number, number][]) { g.p.push(q[0], H(...q) + y, q[1]); g.n.push(0, 1, 0); g.u.push(u, v); } g.i.push(e, e + 1, e + 2, e, e + 2, e + 3);
          for (const [q, end, on] of [[A, -1, i === 0 && j === 0], [B, 1, i + 2 === m && j === k - 1]] as [P[], number, boolean][]) if (on) face('hedge', q[0], q[1], -0.1, y, end < 0, 0, 0.45, 1, 0);
        }
      }
    }
    // Blunt ends of the raised strip.
    for (const [i, on] of [[0, true], [m - 1, false]] as [number, boolean][]) if (inside(...at(w.pts, i))) face('walk', at(l, i), at(r, i), -0.1, KERB, on, 0, 0.2, 0.01, 0.06);
  }
  for (const y of chunk.yards ?? []) { const t = earcut(y.ring); for (let i = 0; i < t.length; i += 3) drape(y.tile, [0, 1, 2].map(k => [y.ring[t[i + k] * 2], y.ring[t[i + k] * 2 + 1]] as P), (x, z) => [(x - y.x) / y.size, (z - y.z) / y.size], 0.05); }
  const lamps: V[] = []; for (let i = 0; i < chunk.glow.length; i += 2) lamps.push([ox + chunk.glow[i] / 10, 0, oz + chunk.glow[i + 1] / 10]);
  return [...out].filter(([, b]) => b.i.length).map(([tile, b]) => {
    const lamp = new Float32Array(b.p.length / 3);
    for (let i = 0; i < lamp.length; i++) for (const [x, , z] of lamps) { const d = Math.hypot(b.p[3 * i] - x, b.p[3 * i + 2] - z) / 13; if (d < 1) lamp[i] = Math.min(1, lamp[i] + 0.59 * (1 - d) ** 1.8); }
    return { tile, position: new Float32Array(b.p), normal: new Float32Array(b.n), uv: new Float32Array(b.u), lamp, index: new Uint32Array(b.i) };
  });
}
/** Part of a convex polygon where a*x + b*z >= c. */
function cut(p: P[], a: number, b: number, c: number): P[] {
  const o: P[] = [];
  for (let i = 0; i < p.length; i++) {
    const q = p[i], r = p[(i + 1) % p.length], d = a * q[0] + b * q[1] - c, e = a * r[0] + b * r[1] - c;
    if (d >= 0) o.push(q); if (d >= 0 !== e >= 0) { const t = d / (d - e); o.push([q[0] + (r[0] - q[0]) * t, q[1] + (r[1] - q[1]) * t]); }
  }
  return o;
}
