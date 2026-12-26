/** Mesh buffers and edge helpers shared by the building generators. */
export const FACADES = ['apartment', 'glass', 'low', 'shop', 'plain', 'terrace', 'stone'] as const;
export type Facade = (typeof FACADES)[number];
/** Facade textures repeat every 8 bays by 8 storeys. */
export const TILE = 8;
/** Height of a shop front. */
export const SHOP = 4;
export type RGB = [number, number, number];
export const srgb = (hex: number): RGB => [16, 8, 0].map(s => Math.pow(((hex >> s) & 255) / 255, 2.2)) as RGB;
export const hash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };
export const NO_UV = [0, 0, 0, 0, 0, 0, 0, 0];

export class Buf {
  p: number[] = []; n: number[] = []; u: number[] = []; c: number[] = []; s: number[] = []; i: number[] = [];
  quad(v: number[], n: RGB, u: number[], c: RGB, s: RGB) {
    const k = this.p.length / 3;
    this.p.push(...v); this.u.push(...u);
    for (let q = 0; q < 4; q++) { this.n.push(...n); this.c.push(...c); this.s.push(...s); }
    this.i.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
}
export type Bufs = Record<Facade, Buf>;

export function reverse(r: number[]) { const o: number[] = []; for (let i = r.length - 2; i >= 0; i -= 2) o.push(r[i], r[i + 1]); return o; }
export function eachEdge(r: number[], f: (ax: number, az: number, bx: number, bz: number, L: number, i: number) => void) {
  for (let i = 0; i < r.length; i += 2) {
    const j = (i + 2) % r.length, L = Math.hypot(r[j] - r[i], r[j + 1] - r[i + 1]);
    if (L > 0.05) f(r[i], r[i + 1], r[j], r[j + 1], L, i);
  }
}
/** Direction and length of the longest wall: the axis of a slab block. */
export function mainAxis(r: number[]) { const m = { x: 1, z: 0, L: 0 }; eachEdge(r, (ax, az, bx, bz, L) => { if (L > m.L) { m.L = L; m.x = (bx - ax) / L; m.z = (bz - az) / L; } }); return m; }
/**
 * Is this the end wall of a slab or of one wing? Within 18 m of an end wall most wall length runs
 * across it; around a front, also one broken into short steps, most runs along it.
 */
export function isGable(r: number[], ax: number, az: number, bx: number, bz: number, L: number) {
  if (L > 16) return false;
  const mx = (ax + bx) / 2, mz = (az + bz) / 2, tx = (bx - ax) / L, tz = (bz - az) / L; let same = 0, across = 0;
  eachEdge(r, (px, pz, qx, qz, M) => {
    const ux = (qx - px) / M, uz = (qz - pz) / M, s = (mx - px) * ux + (mz - pz) * uz, d2 = (px + ux * s - mx) ** 2 + (pz + uz * s - mz) ** 2; if (d2 >= 324) return;
    const h = Math.sqrt(324 - d2), l = Math.min(M, s + h) - Math.max(0, s - h); if (l > 0) if (Math.abs(ux * tx + uz * tz) > 0.7) same += l; else across += l;
  });
  return same < across * 0.8;
}
