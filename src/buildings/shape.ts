/** Mesh buffers and edge helpers shared by the building generators. */
export const FACADES = ['apartment', 'glass', 'low', 'shop', 'plain', 'terrace', 'tower', 'grid', 'band', 'stone'] as const;
export type Facade = (typeof FACADES)[number];
/** Facade textures repeat every 8 bays by 8 storeys. */
export const TILE = 8;
/** Height of a shop front. */
export const SHOP = 4;
export type RGB = [number, number, number];
export const srgb = (hex: number): RGB => [16, 8, 0].map(s => Math.pow(((hex >> s) & 255) / 255, 2.2)) as RGB;
export const hash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };
export const NO_UV = [0, 0, 0, 0, 0, 0, 0, 0];
const PALETTE: Record<string, number[]> = {
  apartment: [0xefe9dd, 0xe9e2d3, 0xf1eee8, 0xe4dccd], house: [0xe9e2d5, 0xb98a6d, 0xd8d3c8, 0xa8745c, 0xf0ede6], commercial: [0xdcdcd9, 0xc8c2b8, 0xe6e2da, 0xb9a48f],
  school: [0xf0e6d2, 0xeadfcf], university: [0xc4a68c, 0xd6cbb9, 0xb8957c], plant: [0xd3d8da, 0xc6cdd1], civic: [0xe3dccd, 0xd9d2c6, 0xcdb9a0],
  // Unknown use: the brick, stone and render tones common in low-rise streets.
  other: [0xe8e2d6, 0xb0785f, 0xcfc8bc, 0x9a6b57, 0xefece6, 0xbfb6aa, 0xc79b7c, 0x8f8a84], roof: [0xb8bdc2],
};
/** Wall colour of a building without a design of its own: a guess, steady for each map id. Buildings of one numbered complex share it. */
export const wallTone = (b: { id: string; kind: string; use?: string; name?: string; levels: number }) => {
  // Brick belongs to low streets; taller blocks are rendered or clad in pale tones.
  const p = b.levels > 5 && b.kind !== 'commercial' ? PALETTE.apartment : PALETTE[b.use ?? b.kind] ?? PALETTE[b.kind]; return p[hash(/^\d{3,4}$/.test(b.name ?? '') ? b.name!.slice(0, -2) : b.id) % p.length];
};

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
/** Drawing helpers for one wall: s runs along it from its start, o points out of it, both in metres. */
export function wallTools(bufs: Bufs, src: RGB, ax: number, az: number, bx: number, bz: number, L: number) {
  const tx = (bx - ax) / L, tz = (bz - az) / L, n: RGB = [tz, 0, -tx], at = (s: number, o: number) => [ax + tx * s + n[0] * o, az + tz * s + n[2] * o];
  const wall = (f: Facade, s0: number, s1: number, y0: number, y1: number, c: RGB, u0: number, u1: number, v0: number, v1: number, o = 0) => {
    const [x0, z0] = at(s0, o), [x1, z1] = at(s1, o); bufs[f].quad([x0, y0, z0, x0, y1, z0, x1, y1, z1, x1, y0, z1], n, f === 'plain' ? NO_UV : [u0, v0, u0, v1, u1, v1, u1, v0], c, src);
  };
  const box = (s0: number, s1: number, o0: number, o1: number, y0: number, y1: number, c: RGB) => {
    const [p, q, w, k] = [at(s0, o0), at(s0, o1), at(s1, o1), at(s1, o0)], side = (e: number[], f: number[], m: RGB) => bufs.plain.quad([e[0], y0, e[1], e[0], y1, e[1], f[0], y1, f[1], f[0], y0, f[1]], m, NO_UV, c, src);
    side(q, w, n); side(p, q, [-tx, 0, -tz]); side(w, k, [tx, 0, tz]); if (o0 < 0) side(k, p, [-n[0], 0, -n[2]]);
    bufs.plain.quad([q[0], y1, q[1], p[0], y1, p[1], k[0], y1, k[1], w[0], y1, w[1]], [0, 1, 0], NO_UV, c, src);
    bufs.plain.quad([q[0], y0, q[1], w[0], y0, w[1], k[0], y0, k[1], p[0], y0, p[1]], [0, -1, 0], NO_UV, c, src);
  };
  return { tx, tz, n, at, wall, box };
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
