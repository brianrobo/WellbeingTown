import { sampleGrid } from './heightfield.ts';

export interface MeshArrays { position: Float32Array; normal: Float32Array; uv?: Float32Array; color?: Float32Array; index: Uint32Array }

/**
 * Regular terrain patch with a downward skirt that hides cracks against coarser
 * neighbours. uv (0,0) is the north-west corner, matching the painted ground canvas.
 */
export function buildTerrain(h: ArrayLike<number>, n: number, cell: number, x0: number, z0: number, skirt: number): MeshArrays {
  const border = 4 * (n - 1), total = n * n + border;
  const position = new Float32Array(total * 3), normal = new Float32Array(total * 3), uv = new Float32Array(total * 2);
  const H = (i: number, j: number) => h[Math.max(0, Math.min(n - 1, j)) * n + Math.max(0, Math.min(n - 1, i))];
  const put = (k: number, i: number, j: number, drop: number) => {
    position.set([x0 + i * cell, H(i, j) - drop, z0 + j * cell], k * 3);
    const wx = i === 0 || i === n - 1 ? 1 : 2, wz = j === 0 || j === n - 1 ? 1 : 2;
    const dx = (H(i + 1, j) - H(i - 1, j)) / (wx * cell), dz = (H(i, j + 1) - H(i, j - 1)) / (wz * cell), l = Math.hypot(dx, 1, dz);
    normal.set([-dx / l, 1 / l, -dz / l], k * 3);
    uv.set([i / (n - 1), j / (n - 1)], k * 2);
  };
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) put(j * n + i, i, j, 0);
  const idx: number[] = [];
  for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) {
    const a = j * n + i, b = a + 1, c = a + n, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const ring: [number, number][] = [];
  for (let i = 0; i < n - 1; i++) ring.push([i, 0]);
  for (let j = 0; j < n - 1; j++) ring.push([n - 1, j]);
  for (let i = n - 1; i > 0; i--) ring.push([i, n - 1]);
  for (let j = n - 1; j > 0; j--) ring.push([0, j]);
  ring.forEach(([i, j], k) => put(n * n + k, i, j, skirt));
  for (let k = 0; k < border; k++) {
    const m = (k + 1) % border, a = ring[k][1] * n + ring[k][0], b = ring[m][1] * n + ring[m][0];
    idx.push(a, b, n * n + k, b, n * n + m, n * n + k);
  }
  return { position, normal, uv, index: new Uint32Array(idx) };
}

/** Far landscape: a coarse grid with a square hole where the streamed world sits. */
export function buildFar(h: number[], half: number, cell: number, hole: number): MeshArrays {
  const n = Math.round((2 * half) / cell) + 1, m = buildTerrain(h, n, cell, -half, -half, 0);
  const idx: number[] = [];
  for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) {
    const x = (i + 0.5) * cell - half, z = (j + 0.5) * cell - half;
    if (Math.abs(x) < hole && Math.abs(z) < hole) continue;
    const a = j * n + i, b = a + 1, c = a + n, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  return { ...m, index: new Uint32Array(idx) };
}
export { sampleGrid };
