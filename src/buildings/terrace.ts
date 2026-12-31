/**
 * Low-rise terraced housing. Outline, storeys, street-level shops and their names come from map
 * data; window pattern, balcony detail, materials and colours are estimates until photos replace them.
 */
import type { Building } from '../geo/types.ts';
import { inPolygon } from '../geo/polygon.ts';
import { eachEdge, hash, mainAxis, NO_UV, SHOP, srgb, TILE, wallTools, type Bufs, type Facade, type RGB } from './shape.ts';

const FRAME = srgb(0x4a4d4e), SLAB = srgb(0xe6e1d6), RAIL = srgb(0x9fb0b4), SIGNS = [0x4c5a5e, 0x6b5a48, 0x38505f, 0x5d6a52].map(srgb);
/** Street level in front of the shops at a point. */
export const streetLevel = (s: NonNullable<Building['street']>, x: number, z: number) => s.y + ((x - s.x) * -s.nz + (z - s.z) * s.nx) * s.slope;

export function buildTerrace(bufs: Bufs, b: Building, rings: number[][], src: RGB) {
  const look = b.look!, wallC = srgb(look.wall), stoneC = srgb(look.stone), st = b.street, axis = mainAxis(rings[0]);
  const top = b.gMean + b.h, lid = top - 0.9, base = st ? st.y + SHOP : b.gMean, low = Math.min(b.gMin, st ? st.y : b.gMin) - 1.5;
  const floors = Math.max(1, Math.round((lid - base) / 3)), fh = (lid - base) / floors;
  for (const r of rings) eachEdge(r, (ax, az, bx, bz, L, i) => {
    const { tx, tz, n, at, wall: raw, box } = wallTools(bufs, src, ax, az, bx, bz, L);
    const wall = (f: Facade, s0: number, s1: number, y0: number, y1: number, c: RGB, bays = 1) => {
      const v = f === 'stone' ? (y: number) => y / 8 : f === 'shop' ? (y: number) => (y - y0) / (y1 - y0) : (y: number) => (y - base) / fh / TILE; raw(f, s0, s1, y0, y1, c, f === 'stone' ? s0 / 8 : 0, f === 'stone' ? s1 / 8 : bays / TILE, v(y0), v(y1));
    };
    const along = Math.abs(tx * axis.x + tz * axis.z) > 0.6, south = along && n[2] + 0.2 * n[0] > 0.1, shops = !!st && along && n[0] * st.nx + n[2] * st.nz > 0.7 && L > 2.5;
    // A recess: both neighbouring walls step forward. Its depth becomes the balcony.
    const N = r.length, ahead = (k: number, x: number, z: number) => (r[(k + N) % N] - x) * n[0] + (r[(k + 1 + N) % N] - z) * n[2], depth = Math.min(ahead(i - 2, ax, az), ahead(i + 4, bx, bz), 2.6), recess = along && depth > 0.8;

    if (shops) {
      const units = Math.max(1, Math.round(L / 5)), w = L / units;
      for (let k = 0; k < units; k++) {
        const s = k * w, [x, z] = at(s + w / 2, 0), g = streetLevel(st!, x, z); wall('stone', s, s + w, low, g, stoneC); wall('shop', s, s + w, g, base, [0.92, 0.92, 0.92], 2);
        box(s, s + 0.45, 0, 0.14, g - 0.6, base, stoneC); box(s + 0.45, s + w - (k === units - 1 ? 0.45 : 0), 0, 0.2, base - 0.95, base - 0.2, SIGNS[hash(`${b.id}${i}${k}`) % SIGNS.length]);
        if (k === units - 1) box(s + w - 0.45, s + w, 0, 0.14, g - 0.6, base, stoneC);
      }
      if (!recess) box(0, L, 0, 1, base - 0.14, base + 0.1, SLAB);
    } else wall('stone', 0, L, low, base, stoneC);

    if (L < 2.6 || !along && (L > 16 || L < 4)) wall('stone', 0, L, base, lid, stoneC);
    else if (!along) {
      // End wall: stone up to the last storey, one column of small windows.
      const c = L / 2, lastY = lid - fh; wall('stone', 0, c - 1.7, base, lastY, stoneC); wall('low', c - 1.7, c + 1.7, base, lastY, stoneC); wall('stone', c + 1.7, L, base, lastY, stoneC); wall('plain', 0, L, lastY, lid, wallC); box(0, L, 0, 0.07, lastY - 0.12, lastY + 0.12, SLAB);
    } else {
      wall(south ? 'terrace' : 'low', 0, L, base, lid, wallC, Math.max(1, Math.round(L / (south ? 4.4 : 3.6))));
      for (let f = 0; f <= floors; f++) {
        const y = base + f * fh; if (!recess || !south) { if (f || !shops) box(0, L, 0, 0.1, y - 0.14, y + 0.1, SLAB); continue; }
        // Balcony between the two projecting volumes, with a glass guard and a metal handrail.
        box(0, L, 0, depth, y - 0.2, y + 0.04, SLAB); if (f < floors) { box(0, L, depth - 0.1, depth - 0.05, y + 0.1, y + 1.02, RAIL); box(0, L, depth - 0.13, depth - 0.02, y + 1.02, y + 1.1, FRAME); }
      }
    }
    if (look.terraces && south && !recess && L > 3.5) {
      // Every home has a terrace across its front.
      const homes = Math.max(1, Math.round(L / 10)), w = L / homes;
      for (let f = st ? 0 : 1; f < floors; f++) for (let k = 0; k < homes; k++) { const y = base + f * fh, s0 = k * w + 0.35, s1 = s0 + w - 0.7; box(s0, s1, 0, 1.4, y - 0.2, y + 0.04, SLAB); box(s0, s1, 1.3, 1.35, y + 0.1, y + 1.02, RAIL); box(s0, s1, 1.27, 1.38, y + 1.02, y + 1.1, FRAME); for (const s of [s0, s1 - 0.12]) box(s, s + 0.12, 0, 1.38, y + 0.04, y + 1.1, wallC); }
    }
    if (along && !south && L > 8) {
      // Stairwells (two homes share one) step out of the rear wall, each with an entrance under a canopy.
      const cores = Math.max(1, Math.round(L / 20)), w = L / cores, foot = Math.max(base, b.gMean);
      for (let k = 0; k < cores; k++) { const c = (k + 0.5) * w; box(c - 1.7, c + 1.7, 0, 0.6, low, lid + 0.5, stoneC); raw('low', c - 1.7, c + 1.7, foot + fh, lid, stoneC, 0, 1 / TILE, (foot + fh - base) / fh / TILE, (lid - base) / fh / TILE, 0.62); box(c - 0.95, c + 0.95, 0.6, 0.66, foot - 1.4, foot + 2.2, FRAME); box(c - 1.9, c + 1.9, 0.6, 2, foot + 2.5, foot + 2.7, SLAB); }
    }
    if (look.attics && along && !south && L > 5) {
      // Attic rooms of the top homes, set back so that the sunny half of the roof stays open.
      const homes = Math.max(1, Math.round(L / 10)), w = L / homes;
      for (let k = 0; k < homes; k++) { const s0 = k * w + 1.4, s1 = s0 + w - 2.8; if ([[s0, -1.2], [s1, -1.2], [s0, -6.5], [s1, -6.5]].some(([s, o]) => { const [x, z] = at(s, o); return !inPolygon(x, z, rings); })) continue; box(s0, s1, -5.2, -1.2, lid, lid + 2.6, wallC); box(s0 - 0.2, s1 + 0.2, -5.5, -1, lid + 2.6, lid + 2.75, FRAME); box(s0 + 0.5, s1 - 0.5, -5.26, -5.18, lid + 0.3, lid + 2.2, FRAME); }
    }
    wall('plain', 0, L, lid, top, wallC); box(-0.05, L + 0.05, -0.25, 0.1, top - 0.02, top + 0.1, FRAME);
    const [p, q] = [at(0, -0.2), at(L, -0.2)]; bufs.plain.quad([q[0], lid, q[1], q[0], top, q[1], p[0], top, p[1], p[0], lid, p[1]], [-n[0], 0, -n[2]], NO_UV, wallC, src);
  });
}
