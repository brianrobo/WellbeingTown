/** Bare-ground estimate from a surface DEM, plus grade separation under bridges. */
import type { Projection } from '../../src/geo/projection.ts';
import { closestOnSegment } from '../../src/geo/polygon.ts';
import type { Mask } from './raster.ts';

interface Tile { lon0: number; lat0: number; dLon: number; dLat: number; w: number; h: number; data: number[] }

export function demSampler(tiles: Tile[], proj: Projection) {
  return (x: number, z: number) => {
    const { lat, lon } = proj.toLatLon(x, z);
    for (const t of tiles) {
      const c = (lon - t.lon0) / t.dLon, r = (lat - t.lat0) / t.dLat;
      // Half a cell of tolerance bridges the seam between neighbouring tiles.
      if (c < -0.5 || r < -0.5 || c > t.w - 0.5 || r > t.h - 0.5) continue;
      const i = Math.max(0, Math.min(t.w - 2, Math.floor(c))), j = Math.max(0, Math.min(t.h - 2, Math.floor(r)));
      const u = Math.max(0, Math.min(1, c - i)), v = Math.max(0, Math.min(1, r - j)), k = j * t.w + i;
      return (t.data[k] * (1 - u) + t.data[k + 1] * u) * (1 - v) + (t.data[k + t.w] * (1 - u) + t.data[k + t.w + 1] * u) * v;
    }
    throw new Error(`DEM does not cover ${lat},${lon}`);
  };
}

/**
 * GLO-30 sees roofs. Cells on or next to buildings are discarded and refilled from
 * the surrounding open ground (Laplace relaxation), then the 30 m staircase is blurred.
 */
export function bareGround(dem: (x: number, z: number) => number, buildings: Mask, half: number, cell: number) {
  const n = Math.round((2 * half) / cell) + 1, h = new Float64Array(n * n), hole = new Uint8Array(n * n);
  let masked = 0;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = i * cell - half, z = j * cell - half, k = j * n + i;
    h[k] = dem(x, z);
    if (i && j && i < n - 1 && j < n - 1 && buildings.get(x, z)) { hole[k] = 1; masked++; }
  }
  for (let it = 0; it < 1500; it++) {
    let change = 0;
    for (let k = n + 1; k < n * n - n - 1; k++) if (hole[k]) {
      const v = (h[k - 1] + h[k + 1] + h[k - n] + h[k + n]) / 4, d = (v - h[k]) * 1.8;
      h[k] += d; change = Math.max(change, Math.abs(d));
    }
    if (change < 0.002) break;
  }
  const sigma = 14 / cell, R = Math.ceil(sigma * 3), w = Array.from({ length: R + 1 }, (_, i) => Math.exp(-(i * i) / (2 * sigma * sigma)));
  const blur = (src: Float64Array, step: number, axis: (k: number) => number) => {
    const out = new Float64Array(src.length);
    for (let k = 0; k < src.length; k++) {
      const p = axis(k); let s = 0, t = 0;
      for (let d = -R; d <= R; d++) { const q = p + d; if (q < 0 || q >= n) continue; s += src[k + d * step] * w[Math.abs(d)]; t += w[Math.abs(d)]; }
      out[k] = s / t;
    }
    return out;
  };
  const out = blur(blur(h, 1, k => k % n), n, k => Math.floor(k / n));
  return { n, cell, half, h: out, maskedShare: masked / (n * n) };
}

/** keep: roads whose own surface must not be dragged down by this cut. */
export interface Cut { pts: number[]; w: number; x: number; z: number; depth: number; keep: { pts: number[]; w: number }[] }
/** Lowers a road corridor towards a crossing so that the road above it clears. */
export function applyCuts(h: Float64Array, n: number, cell: number, half: number, cuts: Cut[]) {
  const RUN = 110, BANK = 6, drop = new Float64Array(n * n);
  const dist = (x: number, z: number, p: number[]) => { let d = Infinity; for (let k = 0; k + 3 < p.length; k += 2) d = Math.min(d, closestOnSegment(x, z, p[k], p[k + 1], p[k + 2], p[k + 3]).d); return d; };
  for (const c of cuts) {
    const keep = c.keep.filter(r => dist(c.x, c.z, r.pts) < RUN + 20);
    const i0 = Math.max(0, Math.floor((c.x - RUN + half) / cell)), i1 = Math.min(n - 1, Math.ceil((c.x + RUN + half) / cell));
    const j0 = Math.max(0, Math.floor((c.z - RUN + half) / cell)), j1 = Math.min(n - 1, Math.ceil((c.z + RUN + half) / cell));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = i * cell - half, z = j * cell - half, run = Math.hypot(x - c.x, z - c.z);
      if (run > RUN) continue;
      const d = dist(x, z, c.pts);
      if (d > c.w / 2 + 1 + BANK) continue;
      let spare = 1;
      for (const r of keep) spare = Math.min(spare, Math.max(0, (dist(x, z, r.pts) - r.w / 2 - 3) / 6));
      const across = 1 - Math.max(0, Math.min(1, (d - c.w / 2 - 1) / BANK));
      const t = Math.max(0, 1 - Math.max(0, run - 12) / (RUN - 12)), along = t * t * (3 - 2 * t);
      drop[j * n + i] = Math.max(drop[j * n + i], c.depth * across * along * spare);
    }
  }
  for (let k = 0; k < h.length; k++) h[k] -= drop[k];
}

/**
 * Evens out carriageways: road cells are averaged with neighbouring road cells only, which
 * smooths the grade along the road and levels it across, including at junctions. Neighbours
 * more than 2 m apart belong to different levels (road over road) and are not mixed.
 */
export function gradeRoads(h: Float64Array, n: number, cell: number, half: number, road: Mask, passes = 100) {
  const on = new Uint8Array(n * n), before = h.slice();
  for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) on[j * n + i] = road.get(i * cell - half, j * cell - half);
  for (let p = 0; p < passes; p++) {
    const src = h.slice();
    for (let k = n; k < n * n - n; k++) if (on[k]) {
      let s = src[k] * 2, w = 2;
      for (const q of [k - 1, k + 1, k - n, k + n]) if (on[q] && Math.abs(src[q] - src[k]) < 2) { s += src[q]; w++; }
      h[k] = s / w;
    }
  }
  // The verge follows its road, fading out over a few cells.
  let delta = h.map((v, k) => v - before[k]), known = on.slice();
  for (const fade of [0.7, 0.4, 0.15]) {
    const nd = delta.slice(), nk = known.slice();
    for (let k = n; k < n * n - n; k++) if (!known[k]) {
      let s = 0, w = 0; for (const q of [k - 1, k + 1, k - n, k + n]) if (known[q]) { s += delta[q]; w++; }
      if (w) { nd[k] = (s / w) * fade; nk[k] = 1; h[k] += nd[k]; }
    }
    delta = nd; known = nk;
  }
}
