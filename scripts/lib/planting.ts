/**
 * Invented fittings on mapped ground: planted beds and hedges on housing estates, growth along streams,
 * and marked bays with parked cars in car parks. The map says where the estate, path, stream or car park is;
 * everything placed here is an estimate.
 */
import { bounds, inPolygon } from '../../src/geo/polygon.ts';
import type { Area } from '../../src/geo/types.ts';

interface Line { cls: string; w: number; pts: number[]; bridge?: boolean }
type Free = (x: number, z: number) => boolean;
/** Random numbers that depend only on the place, so a change to one building leaves the planting elsewhere as it was. */
export function random(x: number, z: number) {
  let s = Math.imul(Math.round(x * 10) + 20_000, 73856093) ^ Math.imul(Math.round(z * 10) + 20_000, 19349663);
  return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const area = (r: number[]) => { let a = 0; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) a += r[j] * r[i + 1] - r[i] * r[j + 1]; return Math.abs(a / 2); };

/** Beds of bushes with a tree or two, as on most Korean estates. */
export function plantBeds(free: Free, reach: number) {
  const beds: Area[] = [], shrubs: number[] = [], trees: number[] = [], STEP = 10.5;
  for (let z = -reach; z < reach; z += STEP) for (let x = -reach; x < reach; x += STEP) {
    const rnd = random(x, z), cx = x + rnd() * STEP, cz = z + rnd() * STEP, r = 2.2 + rnd() * 2.8, turn = rnd() * 6.283, long = 1 + rnd() * 0.9, keep = rnd() < 0.72, ring: number[] = [];
    if (Math.hypot(cx, cz) > reach || !free(cx, cz)) continue;
    for (let k = 0; k < 12; k++) {
      // Every edge point is pulled in until it is on open ground.
      const a = (k / 12) * 6.283, q = r * (0.8 + 0.2 * Math.sin(a * 3 + turn * 5)), u = Math.cos(a) * long, v = Math.sin(a), dx = u * Math.cos(turn) - v * Math.sin(turn), dz = u * Math.sin(turn) + v * Math.cos(turn);
      let d = 0; while (d < q && free(cx + dx * (d + 0.4), cz + dz * (d + 0.4))) d += 0.4; ring.push(cx + dx * d, cz + dz * d);
    }
    const size = area(ring); if (!keep || size < 7) continue;
    beds.push({ cls: 'bed', rings: [ring] });
    const b = bounds(ring), put = (l: number[]) => { for (let t = 0; t < 12; t++) { const px = b.x0 + rnd() * (b.x1 - b.x0), pz = b.z0 + rnd() * (b.z1 - b.z0); if (inPolygon(px, pz, [ring])) { l.push(px, pz); return; } } };
    for (let i = 0; i < size * 0.42; i++) put(shrubs);
    for (let i = 0; i < Math.min(3, Math.round(size / 16)); i++) put(trees);
  }
  return { beds, shrubs, trees };
}

/** Low clipped hedges beside the paths of an estate, with gaps. */
export function plantHedges(lines: Line[], free: Free) {
  const out: number[] = [];
  for (const r of lines) for (const side of [1, -1]) {
    const rnd = random(r.pts[0] + side, r.pts[1]); let left = 0, on = false;
    for (let k = 0; k + 3 < r.pts.length; k += 2) {
      const dx = r.pts[k + 2] - r.pts[k], dz = r.pts[k + 3] - r.pts[k + 1], L = Math.hypot(dx, dz) || 1, o = (r.w / 2 + 0.75) * side;
      for (let s = 0.4; s < L; s += 0.8) {
        if (left <= 0) { on = rnd() < 0.55; left = on ? 6 + rnd() * 14 : 3 + rnd() * 10; } left -= 0.8;
        const x = r.pts[k] + (dx / L) * s - (dz / L) * o, z = r.pts[k + 1] + (dz / L) * s + (dx / L) * o; if (on && free(x, z)) out.push(x, z);
      }
    }
  }
  return out;
}

/** Bushes and tall grass on the banks of streams. */
export function plantBanks(streams: Line[], free: Free) {
  const out: number[] = [];
  for (const r of streams) for (const side of [1, -1]) for (let k = 0; k + 3 < r.pts.length; k += 2) {
    const rnd = random(r.pts[k] + side, r.pts[k + 1]), dx = r.pts[k + 2] - r.pts[k], dz = r.pts[k + 3] - r.pts[k + 1], L = Math.hypot(dx, dz) || 1;
    for (let s = rnd() * 1.2; s < L; s += 0.7 + rnd() * 1.3) {
      const thick = 0.5 + 0.5 * Math.sin((r.pts[k] + (dx / L) * s) * 0.13 + (r.pts[k + 1] + (dz / L) * s) * 0.17 + side); if (rnd() > 0.25 + 0.7 * thick) continue;
      const o = (r.w / 2 + 0.2 + rnd() * 1.9) * side, x = r.pts[k] + (dx / L) * s - (dz / L) * o, z = r.pts[k + 1] + (dz / L) * s + (dx / L) * o; if (free(x, z)) out.push(x, z);
    }
  }
  return out;
}

const BAY = 2.5, DEEP = 5, AISLE = 6;
/** Rows of bays along the longest side of a car park. Cars: x, z, heading in degrees, colour number. */
export function parkCars(lots: Area[], blocked: Free) {
  const bays: Area[] = [], cars: number[] = [], taken: [number, number][] = [];
  for (const lot of lots) {
    const r = lot.rings[0], rnd = random(r[0], r[1]); let L = 0, a = 0;
    for (let i = 0; i < r.length; i += 2) { const j = (i + 2) % r.length, l = Math.hypot(r[j] - r[i], r[j + 1] - r[i + 1]); if (l > L) { L = l; a = Math.atan2(r[j + 1] - r[i + 1], r[j] - r[i]); } }
    const c = Math.cos(a), s = Math.sin(a), us: number[] = [], vs: number[] = []; for (let i = 0; i < r.length; i += 2) { us.push(r[i] * c + r[i + 1] * s); vs.push(-r[i] * s + r[i + 1] * c); }
    const u0 = Math.min(...us) + 0.1, u1 = Math.max(...us) - 0.1, v0 = Math.min(...vs) + 0.1, v1 = Math.max(...vs) - 0.1, wide = v1 - v0, at = (u: number, v: number): [number, number] => [u * c - v * s, u * s + v * c];
    const inLot = (u: number, v: number) => { const [x, z] = at(u, v); return inPolygon(x, z, lot.rings) && !blocked(x, z); };
    // Narrow lots are mapped row by row: one row, or two back to back; the aisle is the road beside them.
    if (wide < 4.2) continue;
    const deep = wide < 7.5 ? Math.min(wide, 5.5) : wide < DEEP * 2 + AISLE ? Math.min(DEEP, wide / 2) : DEEP, rows: number[] = wide < 7.5 ? [v0] : wide < DEEP * 2 + AISLE ? [v0, v0 + deep] : [];
    if (!rows.length) for (let v = v0, k = 0; v + DEEP <= v1; v += k++ % 2 ? DEEP : DEEP + AISLE) rows.push(v);
    for (const v of rows) for (let u = u0; u + BAY <= u1; u += BAY) {
      let ok = true; for (const p of [0, 0.5, 1]) for (const q of [0, 0.33, 0.67, 1]) ok &&= inLot(u + 0.1 + p * (BAY - 0.2), v + 0.1 + q * (deep - 0.2)); if (!ok) continue;
      const [x, z] = at(u + BAY / 2, v + deep / 2);
      // Car parks mapped twice must not hold two cars in one place.
      if (taken.some(t => Math.hypot(t[0] - x, t[1] - z) < 2.2)) continue;
      taken.push([x, z]); bays.push({ cls: 'bay', rings: [[...at(u, v), ...at(u + BAY, v), ...at(u + BAY, v + deep), ...at(u, v + deep)]] });
      if (rnd() < 0.62) cars.push(x + (rnd() - 0.5) * 0.25, z + (rnd() - 0.5) * 0.25, Math.round((-a * 180) / Math.PI + (rnd() < 0.3 ? 180 : 0) + (rnd() - 0.5) * 3), Math.floor(rnd() * 10));
    }
  }
  return { bays, cars };
}
