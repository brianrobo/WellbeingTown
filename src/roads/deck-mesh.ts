/** Bridge decks with side walls and rails. */
import type { Deck } from '../geo/types.ts';
import type { MeshArrays } from '../terrain/terrain-mesh.ts';

const PATHS = /^(footway|path|cycleway|pedestrian|steps|track)$/;
/** Rails and side walls are left out where the deck lies on the ground: a ramp meets its street there. */
export function buildDecks(decks: Deck[], ground?: (x: number, z: number) => number): MeshArrays | null {
  const p: number[] = [], nn: number[] = [], c: number[] = [], idx: number[] = [];
  const quad = (v: number[][], n: number[], col: number[]) => {
    const k = p.length / 3;
    for (const q of v) { p.push(...q); nn.push(...n); c.push(...col); }
    idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
  };
  for (const d of decks) {
    const top = PATHS.test(d.cls) ? [0.48, 0.3, 0.22] : d.cls === 'rail' ? [0.3, 0.28, 0.25] : [0.075, 0.077, 0.082], side = [0.5, 0.49, 0.46];
    const n = d.pts.length / 3, off: number[][] = [];
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1) * 3, b = Math.min(n - 1, i + 1) * 3, dx = d.pts[b] - d.pts[a], dz = d.pts[b + 2] - d.pts[a + 2], l = Math.hypot(dx, dz) || 1;
      off.push([(-dz / l) * d.w / 2, (dx / l) * d.w / 2]);
    }
    for (let i = 0; i + 1 < n; i++) {
      const [ax, ay, az] = d.pts.slice(i * 3, i * 3 + 3), [bx, by, bz] = d.pts.slice(i * 3 + 3, i * 3 + 6), T = 0.1;
      const at = (s: number, e: 0 | 1, h: number) => e ? [bx + off[i + 1][0] * s, by + h, bz + off[i + 1][1] * s] : [ax + off[i][0] * s, ay + h, az + off[i][1] * s];
      quad([at(-1, 0, T), at(1, 0, T), at(1, 1, T), at(-1, 1, T)], [0, 1, 0], top);
      // Lane lines, drawn just above the deck: yellow in the middle, white between lanes.
      if (d.lanes) for (let k = 1; k < d.lanes; k++) {
        const o = (2 * k * (d.w - 1)) / d.lanes / d.w - (d.w - 1) / d.w, half = 0.14 / d.w, mid = !d.oneway && k === Math.round(d.lanes / 2), col = mid ? [0.75, 0.43, 0.035] : [0.72, 0.72, 0.69]; if (!mid && i % 2) continue;
        for (const s of mid && d.lanes > 2 ? [o - 2 * half, o + 2 * half] : [o]) quad([at(s - half, 0, T + 0.02), at(s + half, 0, T + 0.02), at(s + half, 1, T + 0.02), at(s - half, 1, T + 0.02)], [0, 1, 0], col);
      }
      quad([at(-1, 0, -0.9), at(-1, 1, -0.9), at(1, 1, -0.9), at(1, 0, -0.9)], [0, -1, 0], side);
      for (const s of [-1, 1]) {
        const m = at(s, 0, 0), n1 = at(s, 1, 0), mx = (m[0] + n1[0]) / 2, mz = (m[2] + n1[2]) / 2; if (ground && !PATHS.test(d.cls) && (m[1] + n1[1]) / 2 - ground(mx, mz) < 0.7) continue;
        const l = Math.hypot(...off[i]) || 1, o = [(off[i][0] / l) * s, 0, (off[i][1] / l) * s];
        quad([at(s, 0, -0.9), at(s, 1, -0.9), at(s, 1, 0.95), at(s, 0, 0.95)], o, side);
      }
    }
  }
  return idx.length ? { position: new Float32Array(p), normal: new Float32Array(nn), color: new Float32Array(c), index: new Uint32Array(idx) } : null;
}
