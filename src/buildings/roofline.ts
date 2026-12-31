/** Centre line of a slab block between its two end walls, for pitched roofs on bent and stepped outlines. */
import { eachEdge, isGable } from './shape.ts';

/** Ridge point, direction along the block, and distance to the eaves on either side (a: towards n = (-dz, dx), b: the other way). */
export interface Station { x: number; z: number; dx: number; dz: number; a: number; b: number }
const STEP = 1.5;

export function centreline(r: number[]): Station[] | null {
  const ends: number[][] = []; eachEdge(r, (ax, az, bx, bz, L) => { if (L > 5 && isGable(r, ax, az, bx, bz, L)) ends.push([(ax + bx) / 2, (az + bz) / 2, -(bz - az) / L, (bx - ax) / L]); });
  let from: number[] | null = null, to: number[] | null = null, far = 0;
  for (const p of ends) for (const q of ends) { const d = Math.hypot(p[0] - q[0], p[1] - q[1]); if (d > far) { far = d; from = p; to = q; } }
  if (!from || !to || far < 14) return null;
  /** Distance from a point to the first wall in a direction. */
  const reach = (x: number, z: number, ux: number, uz: number) => {
    let best = Infinity;
    eachEdge(r, (ax, az, bx, bz) => { const ex = bx - ax, ez = bz - az, k = ux * ez - uz * ex; if (Math.abs(k) < 1e-9) return; const t = ((ax - x) * ez - (az - z) * ex) / k, s = ((ax - x) * uz - (az - z) * ux) / k; if (t > 1e-4 && s >= -1e-6 && s <= 1 + 1e-6) best = Math.min(best, t); });
    return best;
  };
  let dx = from[2], dz = from[3], x = from[0] + dx * 0.3, z = from[1] + dz * 0.3; const raw: Station[] = [];
  for (let i = 0; i < 120; i++) {
    const a = reach(x, z, -dz, dx), b = reach(x, z, dz, -dx); if (a > 20 || b > 20) return null;
    const m = (a - b) / 2, last = raw.at(-1); x += -dz * m; z += dx * m;
    raw.push({ x, z, dx, dz, a: (a + b) / 2, b: (a + b) / 2 });
    if (Math.hypot(x - to[0], z - to[1]) < STEP * 1.6) break;
    if (last && raw.length > 4) { const p = raw[raw.length - 5], l = Math.hypot(x - p.x, z - p.z); if (l > 1) { const k = 0.35; dx += ((x - p.x) / l - dx) * k; dz += ((z - p.z) / l - dz) * k; const n = Math.hypot(dx, dz); dx /= n; dz /= n; } }
    if (reach(x, z, dx, dz) < STEP + 0.2) break;
    x += dx * STEP; z += dz * STEP;
  }
  if (raw.length < 6 || Math.hypot(raw.at(-1)!.x - to[0], raw.at(-1)!.z - to[1]) > 6) return null;
  // Steps in the outline are smoothed away; the eaves reach over the recesses.
  const n = raw.length, out: Station[] = [];
  for (let i = 0; i < n; i += i + 2 < n || i === n - 1 ? 2 : 1) {
    let sx = 0, sz = 0, c = 0, a = 0, b = 0; const w = Math.min(4, i, n - 1 - i); for (let k = -w; k <= w; k++) { sx += raw[i + k].x; sz += raw[i + k].z; c++; }
    const mx = sx / c, mz = sz / c, s = raw[i]; for (let k = -Math.min(2, w); k <= Math.min(2, w); k++) { const q = raw[i + k], off = (q.x - mx) * -q.dz + (q.z - mz) * q.dx; a = Math.max(a, q.a + off); b = Math.max(b, q.b - off); }
    out.push({ x: mx, z: mz, dx: s.dx, dz: s.dz, a, b });
  }
  // The end stations sit exactly in the end walls.
  const first = out[0], end = out.at(-1)!; Object.assign(first, { x: from[0], z: from[1], dx: from[2], dz: from[3] }); Object.assign(end, { x: to[0], z: to[1], dx: -to[2], dz: -to[3] });
  for (let i = 0; i < out.length; i++) { const p = out[Math.max(0, i - 1)], q = out[Math.min(out.length - 1, i + 1)]; if (i && i < out.length - 1) { const l = Math.hypot(q.x - p.x, q.z - p.z); out[i].dx = (q.x - p.x) / l; out[i].dz = (q.z - p.z) / l; } }
  return out;
}
