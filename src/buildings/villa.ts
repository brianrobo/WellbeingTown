/**
 * Hoban Gardenheim blocks other than the photographed one. The design follows the user's site photos of
 * 8302, 8304, 8306, 8311 and 8316: cream walls, grey stone corners, pale stone end walls, green glass,
 * dark eaves, roof lanterns. Where exactly windows, lanterns and columns sit on each block is an estimate.
 */
import type { Building } from '../geo/types.ts';
import { centreline } from './roofline.ts';
import { eachEdge, hash, isGable, mainAxis, NO_UV, SHOP, srgb, TILE, wallTools, type Bufs, type Facade, type RGB } from './shape.ts';
import { streetLevel } from './terrace.ts';

const TRIM = srgb(0x54453f), ROOF = srgb(0x6a5a52), CORNICE = srgb(0xd9ccb0), RAIL = srgb(0x6d574a), GLASS = srgb(0x6fa09a), SIGNS = [0x4c5a5e, 0x6b5a48, 0x38505f, 0x5d6a52].map(srgb);
/** Reach of the shop arcade in front of the wall, and the size and spacing of its columns. */
const ARCADE = 3.2, COL = 0.8, GAP = 6.2;
/** Column positions along a shop front of length L. */
const columns = (L: number) => { const n = Math.max(1, Math.round((L - COL) / GAP)); return Array.from({ length: n + 1 }, (_, k) => ((L - COL) * k) / n); };
const shopFront = (b: Building, axis: { x: number; z: number }, tx: number, tz: number, n: number[], L: number) => !!b.street && Math.abs(tx * axis.x + tz * axis.z) > 0.6 && n[0] * b.street.nx + n[2] * b.street.nz > 0.7 && L > 2.5;
/** Footprints of the arcade columns, so that they block the way. */
export function arcade(b: Building, ring: number[]) {
  const axis = mainAxis(ring), out: number[][] = [];
  eachEdge(ring, (ax, az, bx, bz, L) => {
    const tx = (bx - ax) / L, tz = (bz - az) / L, n = [tz, 0, -tx]; if (!shopFront(b, axis, tx, tz, n, L)) return;
    for (const s of L > 5 ? columns(L) : []) { const at = (u: number, o: number) => [ax + tx * u + n[0] * o, az + tz * u + n[2] * o]; out.push([...at(s, ARCADE - COL), ...at(s + COL, ARCADE - COL), ...at(s + COL, ARCADE), ...at(s, ARCADE)]); }
  });
  return out;
}

export function buildVilla(bufs: Bufs, b: Building, rings: number[][], src: RGB) {
  const look = b.look!, wallC = srgb(look.wall), stoneC = srgb(look.stone), gableC = srgb(look.accent ?? look.stone), st = b.street, axis = mainAxis(rings[0]);
  const eave = b.gMean + b.h - 1.2, base = st ? st.y + SHOP : b.gMean, low = Math.min(b.gMin, st ? st.y : b.gMin) - 1.5, floors = Math.max(1, Math.round((eave - base) / 3)), fh = (eave - base) / floors;
  const line = centreline(rings[0]);
  for (const r of rings) eachEdge(r, (ax, az, bx, bz, L, i) => {
    const { tx, tz, n, at, wall: raw, box } = wallTools(bufs, src, ax, az, bx, bz, L), N = r.length;
    const v = (y: number) => (y - base) / fh / TILE, stone = (s0: number, s1: number, y0: number, y1: number, c: RGB, o = 0) => { if (y1 > y0 && s1 > s0) raw('stone', s0, s1, y0, y1, c, s0 / 8, s1 / 8, y0 / 8, y1 / 8, o); };
    const shift = (2 * (hash(`${b.id}${i}`) % 4)) / TILE; // other curtains and lit rooms on every front
    const face = (f: Facade, s0: number, s1: number, y0: number, y1: number, c: RGB, bays: number) => { if (y1 > y0) raw(f, s0, s1, y0, y1, c, shift, shift + bays / TILE, v(y0), v(y1)); };
    const along = Math.abs(tx * axis.x + tz * axis.z) > 0.6, end = isGable(r, ax, az, bx, bz, L) && L > 5, south = along && n[2] + 0.2 * n[0] > 0.1, shops = shopFront(b, axis, tx, tz, n, L);
    const ahead = (k: number, x: number, z: number) => (r[(k + N) % N] - x) * n[0] + (r[(k + 1 + N) % N] - z) * n[2], recess = along && Math.min(ahead(i - 2, ax, az), ahead(i + 4, bx, bz)) > 0.6;
    if (shops) {
      const units = Math.max(1, Math.round(L / 5)), w = L / units;
      for (let k = 0; k < units; k++) { const s = k * w, [x, z] = at(s + w / 2, 0), g = streetLevel(st!, x, z); stone(s, s + w, low, g, gableC); raw('shop', s, s + w, g, base, [0.85, 0.85, 0.85], 0, 2 / TILE, 0, 1); }
      // Deck over the arcade: a stone band with shop signs, a dark railing on top, columns below.
      const o = L > 5 ? ARCADE : 1; box(0, L, 0, o, base - 1.15, base, gableC); box(0, L, o, o + 0.05, base - 0.16, base + 0.02, stoneC);
      box(0, L, o - 0.12, o - 0.05, base + 0.08, base + 1.02, RAIL); box(-0.02, L + 0.02, o - 0.16, o, base + 1.02, base + 1.12, TRIM);
      if (o === ARCADE) { for (const s of columns(L)) { const [x, z] = at(s, o), g = streetLevel(st!, x, z); box(s, s + COL, o - COL, o + 0.02, g - 0.6, base - 1.1, stoneC); } for (let k = 0; k < units; k += 1) if (hash(`${b.id}${i}${k}`) % 5) box(k * w + 0.9, (k + 1) * w - 0.7, o + 0.02, o + 0.12, base - 0.88, base - 0.36, SIGNS[hash(`${b.id}${i}${k}`) % 4]); }
    } else stone(0, L, low, base, end ? gableC : stoneC);
    if (end) {
      // Pale stone end wall between two grey stone corners.
      const c = Math.min(1.5, L * 0.13); stone(c, L - c, base, eave, gableC); stone(0, c, base, eave, stoneC, 0.06); stone(L - c, L, base, eave, stoneC, 0.06);
      box(c - 0.1, c, 0, 0.08, base, eave, TRIM); box(L - c, L - c + 0.1, 0, 0.08, base, eave, TRIM); box(c + 0.9, L - c - 0.9, 0, 0.07, base + (eave - base) * 0.62, base + (eave - base) * 0.62 + 0.18, CORNICE);
    } else if (L < 2.6 || !along) stone(0, L, base, eave, recess || !along ? stoneC : wallC);
    else {
      // Next to an end wall the stone corner turns onto the front, with a louvred opening per storey.
      const isEnd = (k: number) => { const j = ((k % N) + N) % N, q = (j + 2) % N, M = Math.hypot(r[q] - r[j], r[q + 1] - r[j + 1]); return M > 5 && isGable(r, r[j], r[j + 1], r[q], r[q + 1], M); };
      const s0 = L > 6 && isEnd(i - 2) ? 1.6 : 0, s1 = L > 6 && isEnd(i + 2) ? L - 1.6 : L; for (const [p, q] of [[0, s0], [s1, L]]) if (q > p) { stone(p, q, base, eave, stoneC); for (let f = 0; f < floors; f++) box(p + 0.4, q - 0.4, 0, 0.05, base + f * fh + 0.7, base + f * fh + 2.3, CORNICE); }
      const w = s1 - s0, bays = Math.max(1, Math.round(w / (south ? 4 : 3.6)));
      // The lowest home storey is faced with stone, as on the photographed blocks.
      face(south ? 'terrace' : 'low', s0, s1, base, base + fh, recess ? stoneC : gableC, bays); face(south ? 'terrace' : 'low', s0, s1, base + fh, eave, recess ? gableC : wallC, bays);
      if (south && !shops && !recess && L > 4) { box(0.2, L - 0.2, 0, 1.6, base + fh - 0.35, base + fh, gableC); box(0.2, L - 0.2, 1.48, 1.54, base + fh, base + fh + 0.95, RAIL); box(0.15, L - 0.15, 1.45, 1.58, base + fh + 0.95, base + fh + 1.03, TRIM); }
      if (!south && L > 8) {
        const cores = Math.max(1, Math.round(L / 20)), cw = L / cores, foot = Math.max(base, b.gMean);
        for (let k = 0; k < cores; k++) { const c = (k + 0.5) * cw; box(c - 1.7, c + 1.7, 0, 0.6, low, eave - 0.1, stoneC); raw('low', c - 1.7, c + 1.7, foot + fh, eave - 0.2, stoneC, 0, 1 / TILE, v(foot + fh), v(eave - 0.2), 0.62); box(c - 0.95, c + 0.95, 0.6, 0.66, foot - 1.4, foot + 2.2, TRIM); box(c - 1.9, c + 1.9, 0.6, 2, foot + 2.5, foot + 2.7, CORNICE); }
      }
    }
    if (!end) { box(0, L, 0, 0.18, eave - 0.42, eave - 0.12, CORNICE); box(-0.05, L + 0.05, 0, 0.3, eave - 0.12, eave + 0.02, TRIM); }
  });
  if (line) pitched(bufs, line, eave, wallC, gableC, src, hash(b.id)); else flat(bufs, rings, eave, wallC, src);
}

/** Low pitched roof on the centre line, with dark eaves, closed end walls and a few glazed lanterns. */
function pitched(bufs: Bufs, l: ReturnType<typeof centreline> & object, y: number, wallC: RGB, gableC: RGB, src: RGB, seed: number) {
  const p = bufs.plain, OVER = 0.4, rise = Math.min(2.6, 0.36 * Math.min(l[0].a + l[0].b, l.at(-1)!.a + l.at(-1)!.b) / 2 + 0.3), pt = (s: typeof l[number], o: number, h: number, u = 0): [number, number, number] => [s.x - s.dz * o + s.dx * u, h, s.z + s.dx * o + s.dz * u];
  const slope = (s: typeof l[number], o: number, w: number) => y + rise * (1 - Math.abs(o) / w), put = (a: number[], b: number[], c: number[], d: number[], col: RGB) => {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [d[0] - a[0], d[1] - a[1], d[2] - a[2]], n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], k = Math.hypot(n[0], n[1], n[2]) || 1; p.quad([...a, ...b, ...c, ...d], [n[0] / k, n[1] / k, n[2] / k], NO_UV, col, src);
  };
  for (let i = 0; i + 1 < l.length; i++) {
    const s = l[i], t = l[i + 1], us = i ? 0 : -OVER, ut = i + 2 < l.length ? 0 : OVER, r0 = pt(s, 0, y + rise + 0.1, us), r1 = pt(t, 0, y + rise + 0.1, ut);
    const a0 = pt(s, s.a + OVER, slope(s, s.a + OVER, s.a) + 0.1, us), a1 = pt(t, t.a + OVER, slope(t, t.a + OVER, t.a) + 0.1, ut), b0 = pt(s, -s.b - OVER, slope(s, s.b + OVER, s.b) + 0.1, us), b1 = pt(t, -t.b - OVER, slope(t, t.b + OVER, t.b) + 0.1, ut), dn = (q: number[]) => [q[0], q[1] - 0.22, q[2]];
    put(r0, a0, a1, r1, ROOF); put(b0, r0, r1, b1, ROOF);
    // Eave boards and their undersides.
    put(a0, dn(a0), dn(a1), a1, TRIM); put(b1, dn(b1), dn(b0), b0, TRIM); put(dn(r1), dn(a1), dn(a0), dn(r0), TRIM); put(dn(b1), dn(r1), dn(r0), dn(b0), TRIM);
  }
  for (const [s, sign, u] of [[l[0], -1, -OVER], [l.at(-1)!, 1, OVER]] as const) {
    const A = pt(s, s.a, y - 0.05), B = pt(s, -s.b, y - 0.05), R = pt(s, 0, y + rise); sign < 0 ? put(A, R, R, B, gableC) : put(B, R, R, A, gableC);
    for (const w of [s.a + OVER, -s.b - OVER]) { const e = pt(s, w, slope(s, w, w > 0 ? s.a : s.b) + 0.12, u), t = pt(s, 0, y + rise + 0.12, u), lo = (q: number[]) => [q[0], q[1] - 0.34, q[2]]; (w > 0) === (sign > 0) ? put(lo(e), e, t, lo(t), TRIM) : put(lo(t), t, e, lo(e), TRIM); }
  }
  // Lanterns: small glazed rooms on the ridge under an overhanging dark cap.
  const n = Math.max(1, Math.round(l.length / 9));
  for (let k = 0; k < n; k++) {
    const s = l[Math.min(l.length - 2, Math.max(1, Math.round(((k + 0.3 + ((seed >> (k * 3)) & 7) / 20) * l.length) / n)))], box = (hu: number, ho: number, y0: number, y1: number, c: RGB) => {
      const q = [[-hu, -ho], [hu, -ho], [hu, ho], [-hu, ho]].map(([a, o]) => [pt(s, o, y0, a), pt(s, o, y1, a)]); for (let j = 0; j < 4; j++) { const e = q[j], f = q[(j + 1) % 4]; put(f[0], e[0], e[1], f[1], c); } put(q[3][1], q[2][1], q[1][1], q[0][1], c); put(q[0][0], q[1][0], q[2][0], q[3][0], c);
    };
    box(1.5, 1.5, y + rise * 0.3, y + rise + 0.55, wallC); box(1.42, 1.42, y + rise + 0.55, y + rise + 1.35, GLASS); box(2, 2, y + rise + 1.35, y + rise + 1.58, TRIM);
  }
}
/** Fallback for outlines without two end walls. */
function flat(bufs: Bufs, rings: number[][], y: number, wallC: RGB, src: RGB) { for (const r of rings) eachEdge(r, (ax, az, bx, bz, L) => { const { box } = wallTools(bufs, src, ax, az, bx, bz, L); box(0, L, -0.2, 0.1, y - 0.1, y + 0.9, wallC); }); }
