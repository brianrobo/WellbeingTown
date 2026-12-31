/**
 * Schools, shops, plants, houses and low-rise buildings without a design of their own. Outline and, where known,
 * storeys and use come from map data; everything drawn here is an estimate that fits the use, never a likeness.
 */
import type { Building } from '../geo/types.ts';
import { eachEdge, hash, mainAxis, NO_UV, SHOP, srgb, TILE, wallTone, wallTools, type Bufs, type Facade, type RGB } from './shape.ts';

const FRAME = srgb(0x44484a), PALE = srgb(0xe9e6df), GLASSY = srgb(0xffffff), STONE = [0x9d958a, 0x8b857d, 0xb0a698, 0x77736e].map(srgb), BOARDS = [0x5b6b73, 0x7a5c4a, 0x4a6157, 0x8a7a5c, 0x6b5a6b].map(srgb), CAMPUS = [0xc9794f, 0x5e8f9b, 0xd1a546].map(srgb), TILES = [0x6d4a3e, 0x55595c, 0x7d5f4a].map(srgb);
const mix = (a: RGB, b: RGB, k: number) => a.map((v, i) => v * (1 - k) + b[i] * k) as RGB;

/** Smallest box along the main axis: centre, half length, half width and the share of it the outline fills. */
function frame(r: number[]) {
  const m = mainAxis(r); let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity, a = 0;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) { const u = r[i] * m.x + r[i + 1] * m.z, v = -r[i] * m.z + r[i + 1] * m.x; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); a += r[j] * r[i + 1] - r[i] * r[j + 1]; }
  const u = (u0 + u1) / 2, v = (v0 + v1) / 2;
  return { x: u * m.x - v * m.z, z: u * m.z + v * m.x, ux: m.x, uz: m.z, hu: (u1 - u0) / 2, hv: (v1 - v0) / 2, fill: Math.abs(a / 2) / Math.max(1, (u1 - u0) * (v1 - v0)) };
}
/** Hipped roof over the box around a nearly rectangular house. */
function hip(bufs: Bufs, r: number[], y: number, rise: number, c: RGB, src: RGB) {
  const f = frame(r), over = 0.45, long = f.hu >= f.hv, a = (long ? f.hu : f.hv) + over, b = (long ? f.hv : f.hu) + over, ux = long ? f.ux : -f.uz, uz = long ? f.uz : f.ux, ridge = Math.max(0.05, a - b * 0.9);
  const at = (p: number, q: number, h: number) => [f.x + ux * p - uz * q, h, f.z + uz * p + ux * q];
  const face = (e0: number[], e1: number[], t1: number[], t0: number[]) => {
    const p = [0, 1, 2].map(i => t0[i] - e0[i]), q = [0, 1, 2].map(i => e1[i] - e0[i]); let n = [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]]; const l = Math.hypot(...n) || 1, s = n[1] < 0 ? -1 : 1; n = n.map(v => (v * s) / l);
    bufs.plain.quad(s > 0 ? [...e0, ...t0, ...t1, ...e1] : [...e1, ...t1, ...t0, ...e0], n as RGB, NO_UV, c, src);
  };
  const [A, B, C, D, P, Q] = [at(-a, -b, y), at(a, -b, y), at(a, b, y), at(-a, b, y), at(-ridge, 0, y + rise), at(ridge, 0, y + rise)];
  face(A, B, Q, P); face(C, D, P, Q); face(B, C, Q, Q); face(D, A, P, P);
  // Underside of the eaves.
  const low = [A, B, C, D].map(p => [p[0], y - 0.02, p[2]]), n: RGB = [0, -1, 0], turn = (low[1][0] - low[0][0]) * (low[2][2] - low[0][2]) - (low[1][2] - low[0][2]) * (low[2][0] - low[0][0]) > 0;
  bufs.plain.quad((turn ? low : low.reverse()).flat(), n, NO_UV, mix(c, PALE, 0.6), src);
}

/** Draws the walls, and for pitched houses the roof too (then true). Flat roofs are left to the caller. */
export function buildCommon(bufs: Bufs, b: Building, rings: number[][], src: RGB): boolean {
  const k = hash(b.id), tone = srgb(wallTone(b)), stone = STONE[(k >>> 4) % 4], top = b.gMean + b.h, high = b.h - b.minH > 7 && b.kind !== 'house', deck = high ? top - 0.9 : top, base = b.gMean + b.minH, low = b.minH > 0 ? base : b.gMin - 1.5;
  const box0 = frame(rings[0]), pitched = b.kind === 'house' && rings.length === 1 && b.minH === 0 && b.levels <= 3 && box0.fill > 0.72 && box0.hv < 9, rise = pitched ? Math.min(2.6, Math.min(box0.hu, box0.hv) * 0.42) : 0, lid = deck - rise;
  const floors = Math.max(1, b.levels), fh = (lid - base) / floors, small = floors === 1 && Math.min(box0.hu, box0.hv) < 4;
  // The longest wall that looks south carries the main entrance.
  let front = -1, best = 0; eachEdge(rings[0], (ax, az, bx, bz, L, i) => { const s = L * (1 + 0.35 * -(bx - ax) / L); if (s > best) { best = s; front = i; } });
  rings.forEach((r, ri) => eachEdge(r, (ax, az, bx, bz, L, i) => {
    const { n, at, wall: raw, box } = wallTools(bufs, src, ax, az, bx, bz, L), v = (y: number) => (y - base) / fh / TILE, main = ri === 0 && i === front;
    const plain = (s0: number, s1: number, y0: number, y1: number, c: RGB) => { if (y1 > y0 && s1 > s0) raw('plain', s0, s1, y0, y1, c, 0, 0, 0, 0); };
    const rock = (s0: number, s1: number, y0: number, y1: number, c: RGB) => { if (y1 > y0 && s1 > s0) raw('stone', s0, s1, y0, y1, c, s0 / 8, s1 / 8, y0 / 8, y1 / 8); };
    const windows = (f: Facade, s0: number, s1: number, y0: number, y1: number, c: RGB, bay: number, o = 0) => {
      if (y1 <= y0) return;
      if (c[0] + c[1] + c[2] < 1.45 && f !== 'glass') {
        // Dark brick would tint the glass as well: masonry first, then each window cut out of the texture and set in front.
        rock(s0, s1, y0, y1, c); const nb = Math.max(1, Math.round((s1 - s0) / bay)), w = (s1 - s0) / nb, [p, q, lo, hi] = f === 'band' ? [0.07, 0.93, 0.39, 0.81] : [0.22, 0.78, 0.27, 0.77];
        for (let g = Math.round((y0 - base) / fh); base + (g + 0.9) * fh < y1 + fh * 0.2; g++) for (let u = 0; u < nb; u++) raw(f, s0 + (u + p) * w, s0 + (u + q) * w, base + (g + lo) * fh, base + (g + hi) * fh, [0.95, 0.95, 0.95], (u + p) / TILE, (u + q) / TILE, (g + lo) / TILE, (g + hi) / TILE, o + 0.03);
        return;
      }
      raw(f, s0, s1, y0, y1, c, 0, Math.max(1, Math.round((s1 - s0) / bay)) / TILE, v(y0), v(y1), o);
    };
    rock(0, L, low, base, stone);
    if (b.use === 'plant') {
      // Sheds: ribbed panels, a strip of windows under the eaves, wide doors.
      const strip = Math.min(1.8, (lid - base) * 0.25), doors = L > 14 && lid - base > 5; rock(0, L, base, base + 0.9, stone); plain(0, L, base + 0.9, lid - strip - 0.8, tone);
      if (L > 4) raw('glass', 0, L, lid - strip - 0.8, lid - 0.8, GLASSY, 0, Math.max(1, Math.round(L / 3)) / TILE, 0.02, 0.105); else plain(0, L, lid - strip - 0.8, lid - 0.8, tone); plain(0, L, lid - 0.8, lid, mix(tone, FRAME, 0.35));
      for (let s = 4; s < L - 1; s += 8) box(s, s + 0.3, 0, 0.16, base, lid, mix(tone, FRAME, 0.18)); if (doors) for (let s = 6; s + 5 < L; s += 24) box(s, s + 4.6, 0, 0.1, base, base + 4.4, mix(tone, FRAME, 0.55));
    } else if (b.kind === 'civic') {
      const accent = b.use === 'school' ? CAMPUS[k % 3] : mix(tone, STONE[k % 4], 0.6);
      if (L < 3.5) plain(0, L, base, lid, tone);
      else if (L < 15 && !main) { const c = L / 2, w = Math.min(1.9, L * 0.28); rock(0, c - w, base, lid, stone); rock(c + w, L, base, lid, stone); windows('band', c - w, c + w, base, lid, tone, 4); }
      else {
        windows('band', 0, L, base, lid, tone, 4.2); rock(0, L, base, base + 0.85, stone);
        for (let f = 1; f < floors; f++) box(0, L, 0, 0.12, base + f * fh - 0.18, base + f * fh + 0.08, PALE);
        const step = L / Math.max(1, Math.round(L / 16)); for (let s = step; s < L - 4; s += step) box(s - 0.35, s + 0.35, 0, 0.22, base, lid, accent);
        if (main && L > 12) { const c = L / 2, w = Math.min(4.2, L * 0.16); box(c - w - 0.4, c - w, 0, 0.9, low, top + 0.5, accent); box(c + w, c + w + 0.4, 0, 0.9, low, top + 0.5, accent); raw('glass', c - w, c + w, base, lid, GLASSY, 0, 3 / TILE, v(base), v(lid), 0.5); box(c - w - 0.4, c + w + 0.4, 0.9, 3.6, base + 3, base + 3.35, PALE); for (const s of [c - w, c + w - 0.35]) box(s, s + 0.35, 3, 3.35, base - 1.2, base + 3, PALE); }
      }
    } else if (b.kind === 'commercial') {
      const shops = b.minH === 0 && b.h > 5 && L > 3, foot = shops ? base + Math.min(SHOP, lid - base) : base, office = floors >= 7;
      if (shops) { raw('shop', 0, L, low, foot, [0.92, 0.92, 0.92], 0, Math.max(1, Math.round(L / 3)) / TILE, (low - base) / SHOP, 1); const units = Math.max(1, Math.round(L / 7)), w = L / units; for (let q = 0; q <= units; q++) { const s = Math.min(L - 0.5, Math.max(0, q * w - 0.25)); box(s, s + 0.5, 0, 0.16, low, foot, stone); } box(0, L, 0, 0.3, foot - 0.95, foot - 0.15, mix(tone, FRAME, 0.7)); }
      if (L < 3) plain(0, L, foot, lid, tone);
      else if (office) { windows('glass', 0, L, foot, lid, GLASSY, 3); const step = L / Math.max(1, Math.round(L / 6)); for (let s = 0; s <= L + 0.01; s += step) { const q = Math.min(L - 0.4, Math.max(0, s - 0.2)); box(q, q + 0.4, 0, 0.35, foot, lid, tone); } }
      else {
        windows('band', 0, L, foot, lid, tone, 4.4);
        // Blank sign boards between the storeys: no names, none are known.
        for (let f = Math.max(1, Math.round((foot - base) / fh)); f < floors; f++) { box(0, L, 0, 0.08, base + f * fh - 0.1, base + f * fh + 0.06, mix(tone, PALE, 0.5)); if (L > 7) for (let q = 0; q * 6 + 4.6 < L; q++) { const h = hash(`${b.id}${i}${f}${q}`); if (h % 5 < 2) box(q * 6 + 0.8, q * 6 + 4.4, 0.02, 0.2, base + f * fh + 0.12, base + f * fh + 0.62, BOARDS[h % 7 % 5]); } }
      }
    } else if (small) { plain(0, L, base, lid, tone); if (main && L > 1.6) box(L / 2 - 0.5, L / 2 + 0.5, 0, 0.04, low, base + 2.1, FRAME); }
    else {
      // Houses and buildings of unknown use: a stone ground floor under brick or render.
      const ground = floors > 1 ? base + fh : base, bay = 3 + ((k >>> 7) % 3) * 0.5; if (L < 2.6) { rock(0, L, base, ground, stone); plain(0, L, ground, lid, tone); }
      else { if (ground > base) windows('low', 0, L, base, ground, stone, bay); const mode = (k >>> 9) % 3; windows(mode === 1 && L > 6 && !pitched ? 'band' : 'low', 0, L, ground, lid, tone, mode === 1 ? 4.2 : bay); }
      if (floors > 1) box(0, L, 0, 0.1, ground - 0.1, ground + 0.12, PALE);
      if (main && L > 5) { const c = L * 0.3; box(c - 0.75, c + 0.75, 0, 0.08, low, base + 2.2, FRAME); box(c - 1.2, c + 1.2, 0, 1, base + 2.35, base + 2.5, PALE); if (floors > 1 && L > 8) for (let f = 1; f < floors; f++) { const y = base + f * fh; box(L * 0.52, L - 0.7, 0, 1.1, y - 0.12, y + 0.06, PALE); box(L * 0.52, L - 0.7, 1.04, 1.1, y + 0.1, y + 1, FRAME); } }
    }
    if (high) { plain(0, L, deck, top, mix(tone, PALE, 0.35)); const [p, q] = [at(0, -0.2), at(L, -0.2)]; bufs.plain.quad([q[0], deck, q[1], q[0], top, q[1], p[0], top, p[1], p[0], deck, p[1]], [-n[0], 0, -n[2]], NO_UV, tone, src); }
    if (!pitched) box(-0.05, L + 0.05, -0.22, 0.12, top - 0.02, top + 0.1, mix(tone, FRAME, 0.45));
  }));
  if (pitched) { hip(bufs, rings[0], lid, rise, TILES[(k >>> 6) % 3], src); return true; }
  return false;
}
