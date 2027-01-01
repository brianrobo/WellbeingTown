/**
 * Kinematic collision against the map itself: exact terrain triangles, building
 * footprints as extruded polygons, and bridge decks. No rigid-body engine is needed
 * until there are dynamic objects.
 */
import { KERB } from '../roads/paving-mesh.ts';
import type { Building, Deck, Walk } from '../geo/types.ts';
import { bounds, closestOnSegment, inPolygon } from '../geo/polygon.ts';
import { sampleGrid } from '../terrain/heightfield.ts';

interface Collider { rings: number[][]; x0: number; z0: number; x1: number; z1: number; bottom: number; top: number; /** Cars, benches and posts: a fast runner is not stopped by them. */ small: boolean }
interface Patch { heights: ArrayLike<number>; n: number; x0: number; z0: number; colliders: Collider[]; decks: Deck[]; floors: number[][]; walks: (Walk & ReturnType<typeof bounds>)[] }
export interface Body { x: number; y: number; z: number }

export class WorldPhysics {
  private patches = new Map<string, Patch>();
  private half: number; private size: number; private cell: number;
  constructor(half: number, size: number, cell: number) { this.half = half; this.size = size; this.cell = cell; }

  add(key: string, cx: number, cz: number, heights: ArrayLike<number>, buildings: Building[], decks: Deck[], floors: number[][] = [], walks: Walk[] = []) {
    const colliders = buildings.filter(b => !b.part && b.kind !== 'roof' && b.minH < 2.2)
      .map(b => ({ rings: b.rings, ...bounds(b.rings[0]), bottom: b.gMin - 2, top: b.gMean + b.h, small: /^(car|thing)~/.test(b.id) }));
    this.patches.set(key, { heights, n: Math.round(this.size / this.cell) + 1, x0: cx * this.size - this.half, z0: cz * this.size - this.half, colliders, decks, floors, walks: walks.map(w => ({ ...w, ...bounds(w.pts) })) });
  }
  remove(key: string) { this.patches.delete(key); }
  private key(x: number, z: number) {
    const m = Math.round((2 * this.half) / this.size) - 1, c = (v: number) => Math.max(0, Math.min(m, Math.floor((v + this.half) / this.size)));
    return [c(x), c(z)] as const;
  }
  ready(x: number, z: number) { const [i, j] = this.key(x, z); return this.patches.has(`${i}_${j}`); }
  /** True once every chunk within r metres is loaded: a house is stored with the chunk its middle lies in, which may be the next one. */
  readyAround(x: number, z: number, r = 130) {
    const [i0, j0] = this.key(x - r, z - r), [i1, j1] = this.key(x + r, z + r);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) if (!this.patches.has(`${i}_${j}`)) return false; return true;
  }
  terrain(x: number, z: number): number | null {
    const [i, j] = this.key(x, z), p = this.patches.get(`${i}_${j}`);
    return p ? sampleGrid(p.heights, p.n, (x - p.x0) / this.cell, (z - p.z0) / this.cell) : null;
  }
  private *near(x: number, z: number) {
    const [i, j] = this.key(x, z);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const p = this.patches.get(`${i + a}_${j + b}`); if (p) yield p; }
  }
  /** Highest surface that feet at height y can stand on (terrain, deck or roof). step: how far below a bridge deck the feet may be and still get onto it. */
  floor(x: number, z: number, y: number, step = 0.9): number | null {
    let g = this.terrain(x, z);
    if (g === null) return null;
    // Pavements lie a kerb above the ground; runs are stored with every chunk they touch.
    { const [i, j] = this.key(x, z), base = g; for (const w of this.patches.get(`${i}_${j}`)!.walks) { const m = w.w / 2; if (x < w.x0 - m || x > w.x1 + m || z < w.z0 - m || z > w.z1 + m) continue; for (let k = 0; k + 3 < w.pts.length; k += 2) if (closestOnSegment(x, z, w.pts[k], w.pts[k + 1], w.pts[k + 2], w.pts[k + 3]).d <= m) { g = base + KERB; break; } } }
    for (const p of this.near(x, z)) {
      for (const [x0, z0, x1, z1, a, b] of p.floors) if (x >= x0 && x <= x1 && z >= z0 && z <= z1) { const h = a + ((b - a) * (x - x0)) / (x1 - x0); if (h > g && y >= h - 0.9) g = h; }
      for (const d of p.decks) for (let k = 0; k + 5 < d.pts.length; k += 3) {
        const q = closestOnSegment(x, z, d.pts[k], d.pts[k + 2], d.pts[k + 3], d.pts[k + 5]);
        if (q.d > d.w / 2) continue;
        const h = d.pts[k + 1] + (d.pts[k + 4] - d.pts[k + 1]) * q.t + 0.1;
        if (h > g && y >= h - step) g = h;
      }
      for (const c of p.colliders) if (c.top > g && y >= c.top - 0.5 && x > c.x0 && x < c.x1 && z > c.z0 && z < c.z1 && inPolygon(x, z, c.rings)) g = c.top;
    }
    return g;
  }
  /** True inside terrain or a building: used by the camera. */
  solid(x: number, y: number, z: number) {
    const g = this.terrain(x, z); if (g !== null && y < g + 0.15) return true;
    for (const p of this.near(x, z)) for (const c of p.colliders) if (y < c.top + 0.1 && y > c.bottom && x > c.x0 - 0.3 && x < c.x1 + 0.3 && z > c.z0 - 0.3 && z < c.z1 + 0.3 && inPolygon(x, z, c.rings)) return true;
    return false;
  }
  /** True if the place lies within the outline of a building; cars and benches do not count. */
  indoors(x: number, z: number) { for (const p of this.near(x, z)) for (const c of p.colliders) if (!c.small && x > c.x0 && x < c.x1 && z > c.z0 && z < c.z1 && inPolygon(x, z, c.rings)) return true; return false; }
  /** True while the body overlaps a car, bench or post, as after running through one. */
  amongSmall(b: Body, radius: number) {
    for (const p of this.near(b.x, b.z)) for (const c of p.colliders) {
      if (!c.small || b.y >= c.top - 0.5 || b.y + 1.7 < c.bottom || b.x < c.x0 - radius || b.x > c.x1 + radius || b.z < c.z0 - radius || b.z > c.z1 + radius) continue;
      if (inPolygon(b.x, b.z, c.rings)) return true;
      for (const r of c.rings) for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if (closestOnSegment(b.x, b.z, r[j], r[j + 1], r[i], r[i + 1]).d < radius - 0.002) return true;
    }
    return false;
  }
  /** First thing the line of sight meets, up to far metres; ground gives a height where no chunk is loaded. */
  aim(o: Body, d: Body, far: number, ground: (x: number, z: number) => number): Body | null {
    for (let t = 2, step = 1; t < far; t += step) {
      const x = o.x + d.x * t, y = o.y + d.y * t, z = o.z + d.z * t, g = this.terrain(x, z) ?? ground(x, z); if (Math.max(Math.abs(x), Math.abs(z)) > this.half - 5) return null;
      if (y <= g || this.solid(x, y, z)) return { x, y: g, z };
      step = Math.max(0.5, Math.min(6, (y - g) * 0.12));
    }
    return null;
  }
  blocked(x: number, z: number, y: number, radius: number) {
    const b = { x, y, z }; this.resolve(b, radius, 1); return Math.hypot(b.x - x, b.z - z) > 1e-6;
  }
  /** Pushes a vertical capsule out of every wall it overlaps. */
  resolve(b: Body, radius: number, passes = 6, skipSmall = false) {
    for (let it = 0; it < passes; it++) {
      let moved = false;
      for (const p of this.near(b.x, b.z)) for (const c of p.colliders) {
        if ((skipSmall && c.small) || b.y >= c.top - 0.5 || b.y + 1.7 < c.bottom || b.x < c.x0 - radius || b.x > c.x1 + radius || b.z < c.z0 - radius || b.z > c.z1 + radius) continue;
        const inside = inPolygon(b.x, b.z, c.rings);
        let best = { x: 0, z: 0, t: 0, d: Infinity }, nx = 0, nz = 0;
        for (const r of c.rings) for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
          const q = closestOnSegment(b.x, b.z, r[j], r[j + 1], r[i], r[i + 1]);
          if (q.d < best.d) { best = q; nx = r[i + 1] - r[j + 1]; nz = r[j] - r[i]; }
        }
        if (!inside && best.d >= radius) continue;
        let dx = b.x - best.x, dz = b.z - best.z;
        if (best.d < 1e-6) {
          // Exactly on the wall: use the edge normal, pointed outwards.
          const l = Math.hypot(nx, nz) || 1; dx = nx / l; dz = nz / l;
          if (inPolygon(best.x + dx * 0.01, best.z + dz * 0.01, c.rings)) { dx = -dx; dz = -dz; }
        } else { const s = (inside ? -1 : 1) / best.d; dx *= s; dz *= s; }
        b.x = best.x + dx * (radius + 1e-4); b.z = best.z + dz * (radius + 1e-4); moved = true;
      }
      if (!moved) return true;
    }
    return false;
  }
  /** Moves in sub-steps shorter than the radius, so speed can never carry a body through a wall. Who is wedged between cars with no way to be pushed clear may walk through them. */
  move(b: Body, dx: number, dz: number, radius: number, skipSmall = false) {
    const n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / (radius * 0.6))), lim = this.half - 3; if (!skipSmall && this.amongSmall(b, radius)) skipSmall = !this.resolve({ x: b.x, y: b.y, z: b.z }, radius);
    for (let i = 0; i < n; i++) {
      const ox = b.x, oz = b.z;
      b.x = Math.max(-lim, Math.min(lim, b.x + dx / n)); b.z = Math.max(-lim, Math.min(lim, b.z + dz / n));
      if (!this.resolve(b, radius, 6, skipSmall) || !this.ready(b.x, b.z)) { b.x = ox; b.z = oz; return; }
    }
  }
  /** Free spot some way off that has a clear view of (x,z), so arrivals see the place, not a wall. */
  viewSpot(x: number, z: number, radius: number) {
    const lim = this.half - 5;
    for (const r of [38, 50, 28, 20, 65]) for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2 + Math.PI / 2, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r, y = this.terrain(px, pz);
      if (y === null || Math.max(Math.abs(px), Math.abs(pz)) > lim || this.blocked(px, pz, y, radius + 1.5)) continue;
      let clear = true;
      for (let s = 2; s < r * 0.55 && clear; s += 1.5) { const qx = px + ((x - px) * s) / r, qz = pz + ((z - pz) * s) / r, g = this.terrain(qx, qz); clear = g !== null && g < y + 2.5 && !this.blocked(qx, qz, Math.max(g, y), 0.3); }
      if (clear) return { x: px, z: pz, yaw: Math.atan2(-(x - px), -(z - pz)) };
    }
    return null;
  }
  /** Nearest wall-free spot, searched outwards in rings. */
  findFree(x: number, z: number, radius: number) {
    for (let r = 0; r < 120; r += 1.5) for (let k = 0, m = r ? Math.ceil(r * 3) : 1; k < m; k++) {
      const a = (k / m) * Math.PI * 2, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r, y = this.terrain(px, pz);
      if (y !== null && Math.max(Math.abs(px), Math.abs(pz)) <= this.half - 5 && !this.blocked(px, pz, y, radius + 0.6)) return { x: px, z: pz };
    }
    return { x, z };
  }
}
