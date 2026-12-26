/** 2D polygon helpers on flat [x,z,...] rings. */
export function signedArea(r: number[]) {
  let a = 0;
  for (let i = 0, n = r.length, j = n - 2; i < n; j = i, i += 2) a += r[j] * r[i + 1] - r[i] * r[j + 1];
  return a / 2;
}
export function inRing(x: number, z: number, r: number[]) {
  let c = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    const zi = r[i + 1], zj = r[j + 1];
    if ((zi > z) !== (zj > z) && x < ((r[j] - r[i]) * (z - zi)) / (zj - zi) + r[i]) c = !c;
  }
  return c;
}
/** Even-odd test, so points inside holes are outside. */
export function inPolygon(x: number, z: number, rings: number[][]) {
  let c = false;
  for (const r of rings) if (inRing(x, z, r)) c = !c;
  return c;
}
export function bounds(r: number[]) {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i < r.length; i += 2) {
    x0 = Math.min(x0, r[i]); x1 = Math.max(x1, r[i]);
    z0 = Math.min(z0, r[i + 1]); z1 = Math.max(z1, r[i + 1]);
  }
  return { x0, z0, x1, z1 };
}
export function centroid(r: number[]) {
  let a = 0, x = 0, z = 0;
  // Relative to the first vertex, to keep precision.
  const ox = r[0], oz = r[1];
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    const ax = r[j] - ox, az = r[j + 1] - oz, bx = r[i] - ox, bz = r[i + 1] - oz, k = ax * bz - bx * az;
    a += k; x += (ax + bx) * k; z += (az + bz) * k;
  }
  return Math.abs(a) < 1e-9 ? { x: ox, z: oz } : { x: ox + x / (3 * a), z: oz + z / (3 * a) };
}
/** Closest point on segment ab to p, with parameter t. */
export function closestOnSegment(px: number, pz: number, ax: number, az: number, bx: number, bz: number) {
  const dx = bx - ax, dz = bz - az, l = dx * dx + dz * dz;
  const t = l ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l)) : 0;
  const x = ax + dx * t, z = az + dz * t;
  return { x, z, t, d: Math.hypot(px - x, pz - z) };
}
