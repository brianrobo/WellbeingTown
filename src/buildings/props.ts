/** Hand-placed objects seen in site photos: gate arch, sign walls, planters, seats, stairs. Shapes are simplified, positions good to a few metres. */
import type { Prop } from '../geo/types.ts';
import { NO_UV, srgb, type Bufs, type RGB } from './shape.ts';

const hex = (s: string) => srgb(parseInt(s.slice(1), 16));
/** Level a prop stands on. */
const foot = (p: Prop, ground: (x: number, z: number) => number) => (p.at ?? ground(p.x, p.z)) + (p.y ?? 0);
export const isSolid = (p: Prop) => p.t !== 'stairs' && p.t !== 'arch' && (p.y ?? 0) < 1.5 && p.h > 0.35;
/** Outline of a prop on the ground. */
export function propRing(p: Prop) {
  const a = ((p.a ?? 0) * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  if (p.t === 'planter' || p.t === 'pot') return Array.from({ length: 12 }, (_, i) => { const t = (i / 12) * Math.PI * 2; return [p.x + (Math.cos(t) * p.w) / 2, p.z + (Math.sin(t) * p.d) / 2]; }).flat();
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].flatMap(([u, v]) => [p.x + (u * p.w * c) / 2 + (v * p.d * s) / 2, p.z - (u * p.w * s) / 2 + (v * p.d * c) / 2]);
}
export function buildProps(bufs: Bufs, props: Prop[], ground: (x: number, z: number) => number, src: RGB) {
  const b = bufs.plain;
  /** Upright prism over a ring that runs clockwise seen from above; the upper ring may be scaled. */
  const prism = (r: number[], y0: number, y1: number, c: RGB, cx = 0, cz = 0, k = 1) => {
    const n = r.length / 2, up = (i: number) => [cx + (r[2 * i] - cx) * k, cz + (r[2 * i + 1] - cz) * k];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, [ax, az, bx, bz] = [r[2 * i], r[2 * i + 1], r[2 * j], r[2 * j + 1]], [ux, uz] = up(i), [vx, vz] = up(j), L = Math.hypot(bx - ax, bz - az) || 1;
      b.quad([ax, y0, az, ux, y1, uz, vx, y1, vz, bx, y0, bz], [(bz - az) / L, 0, -(bx - ax) / L], NO_UV, c, src);
      if (i > 0 && i < n - 1) { const [ox, oz] = up(0); b.quad([ox, y1, oz, vx, y1, vz, ux, y1, uz, ux, y1, uz], [0, 1, 0], NO_UV, c, src); }
    }
  };
  for (const p of props) {
    const y = foot(p, ground), c = hex(p.c ?? '#8c8a86'), ring = propRing(p);
    if (p.t === 'box') prism(ring, y - (p.y ? 0 : 0.6), y + p.h, c);
    else if (p.t === 'planter') { prism(ring, y - 0.4, y + p.h, c); const s = ring.map((v, i) => { const m = i % 2 ? p.z : p.x; return m + (v - m) * 0.62; }); prism(s, y + p.h - 0.02, y + p.h + 0.03, srgb(0x5b5a3a)); }
    else if (p.t === 'pot') { prism(ring.map((v, i) => { const m = i % 2 ? p.z : p.x; return m + (v - m) * 0.55; }), y - 0.2, y + p.h * 0.45, c, p.x, p.z, 1.8); const s = propRing({ ...p, w: p.w * 0.85, d: p.d * 0.85 }); prism(s, y + p.h * 0.45, y + p.h * 1.5, srgb(0x55502f), p.x, p.z, 0.8); prism(s.map((v, i) => { const m = i % 2 ? p.z : p.x; return m + (v - m) * 0.8; }), y + p.h * 1.5, y + p.h * 2.1, srgb(0x5d5834), p.x, p.z, 0.25); }
    else if (p.t === 'stairs') {
      // Rises along -d (away from the heading) by h; every step is a solid block.
      const n = Math.max(1, Math.round(p.h / 0.16)), a = ((p.a ?? 0) * Math.PI) / 180, dx = Math.sin(a), dz = Math.cos(a), run = p.d / n;
      for (let i = 0; i < n; i++) { const o = p.d / 2 - run * (i + 0.5); prism(propRing({ ...p, t: 'box', x: p.x + dx * o, z: p.z + dz * o, d: run }), y - 1.5, y + ((i + 1) * p.h) / n, c); }
    } else {
      // Shallow arch between two piers: w across, underside rising to the middle.
      const a = ((p.a ?? 0) * Math.PI) / 180, tx = Math.cos(a), tz = -Math.sin(a), N = 12, under = (t: number) => y + p.h * (0.2 + 0.42 * Math.sqrt(Math.max(0, 1 - (2 * t - 1) ** 2)));
      for (let i = 0; i < N; i++) {
        const t0 = i / N, t1 = (i + 1) / N, at = (t: number, s: number) => [p.x + tx * (t - 0.5) * p.w + (Math.sin(a) * s * p.d) / 2, p.z + tz * (t - 0.5) * p.w + (Math.cos(a) * s * p.d) / 2];
        for (const s of [1, -1]) { const A = at(s > 0 ? t0 : t1, s), B = at(s > 0 ? t1 : t0, s), ua = under(s > 0 ? t0 : t1), ub = under(s > 0 ? t1 : t0); b.quad([B[0], ub, B[1], B[0], y + p.h, B[1], A[0], y + p.h, A[1], A[0], ua, A[1]], [Math.sin(a) * s, 0, Math.cos(a) * s], NO_UV, c, src); }
        const A = at(t0, 1), B = at(t1, 1), C = at(t1, -1), D = at(t0, -1); b.quad([A[0], under(t0), A[1], D[0], under(t0), D[1], C[0], under(t1), C[1], B[0], under(t1), B[1]], [0, -1, 0], NO_UV, c, src);
      }
      prism(propRing({ ...p, t: 'box', w: p.w + 1, d: p.d + 0.5 }), y + p.h, y + p.h + 0.3, srgb(0xb9b7b2));
    }
  }
}
