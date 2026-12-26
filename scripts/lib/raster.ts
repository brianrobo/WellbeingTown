/** Byte mask over the world square, used for scatter rejection and DEM masking. */
import { bounds } from '../../src/geo/polygon.ts';

export class Mask {
  n: number; data: Uint8Array; half: number; cell: number;
  constructor(half: number, cell: number) {
    this.half = half; this.cell = cell;
    this.n = Math.ceil((2 * half) / cell);
    this.data = new Uint8Array(this.n * this.n);
  }
  get(x: number, z: number) {
    const i = Math.floor((x + this.half) / this.cell), j = Math.floor((z + this.half) / this.cell);
    return i < 0 || j < 0 || i >= this.n || j >= this.n ? 0 : this.data[j * this.n + i];
  }
  fill(rings: number[][], v = 1) {
    const { n, half, cell } = this, b = bounds(rings[0]);
    const j0 = Math.max(0, Math.floor((b.z0 + half) / cell)), j1 = Math.min(n - 1, Math.ceil((b.z1 + half) / cell));
    for (let j = j0; j <= j1; j++) {
      const z = (j + 0.5) * cell - half, xs: number[] = [];
      for (const r of rings) for (let i = 0, k = r.length - 2; i < r.length; k = i, i += 2) {
        const a = r[k + 1], c = r[i + 1];
        if ((a > z) !== (c > z)) xs.push(r[k] + ((z - a) / (c - a)) * (r[i] - r[k]));
      }
      xs.sort((p, q) => p - q);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const i0 = Math.max(0, Math.ceil((xs[k] + half) / cell - 0.5)), i1 = Math.min(n - 1, Math.floor((xs[k + 1] + half) / cell - 0.5));
        for (let i = i0; i <= i1; i++) this.data[j * n + i] = v;
      }
    }
  }
  stroke(l: number[], width: number, v = 1) {
    const { n, half, cell } = this, r = width / 2;
    for (let k = 0; k + 3 < l.length; k += 2) {
      const len = Math.hypot(l[k + 2] - l[k], l[k + 3] - l[k + 1]), steps = Math.max(1, Math.ceil(len / cell));
      for (let s = 0; s <= steps; s++) {
        const x = l[k] + ((l[k + 2] - l[k]) * s) / steps, z = l[k + 1] + ((l[k + 3] - l[k + 1]) * s) / steps;
        const i0 = Math.max(0, Math.floor((x - r + half) / cell)), i1 = Math.min(n - 1, Math.floor((x + r + half) / cell));
        const j0 = Math.max(0, Math.floor((z - r + half) / cell)), j1 = Math.min(n - 1, Math.floor((z + r + half) / cell));
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
          const dx = (i + 0.5) * cell - half - x, dz = (j + 0.5) * cell - half - z;
          if (dx * dx + dz * dz <= r * r) this.data[j * n + i] = v;
        }
      }
    }
  }
}
