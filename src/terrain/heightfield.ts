/**
 * Height on a regular grid, evaluated on the same two triangles per cell that the
 * terrain mesh draws, so feet and wheels touch the visible surface exactly.
 * Cell corners: a(0,0) b(1,0) c(0,1) d(1,1); the diagonal runs b-c.
 */
export function sampleGrid(h: ArrayLike<number>, n: number, gx: number, gz: number) {
  const i = Math.max(0, Math.min(n - 2, Math.floor(gx))), j = Math.max(0, Math.min(n - 2, Math.floor(gz)));
  const u = Math.max(0, Math.min(1, gx - i)), v = Math.max(0, Math.min(1, gz - j));
  const a = h[j * n + i], b = h[j * n + i + 1], c = h[(j + 1) * n + i], d = h[(j + 1) * n + i + 1];
  return u + v <= 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
}
