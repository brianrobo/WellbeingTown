/** Straightens photos onto flat walls. A canvas covers part of a plane: s metres along it, y metres up. */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

/** Only this offline tool needs sharp: `npm i --no-save sharp`, or point SHARP at an installed copy. */
export const sharp = createRequire(import.meta.url)(process.env.SHARP ?? 'sharp');
export type Vec = [number, number, number];
export type Plane = (s: number, y: number) => Vec;
type Box = [s0: number, y0: number, s1: number, y1: number];
interface Camera { file: string; f: number; cam: number[] }
interface Image { d: Uint8Array; w: number; h: number }
const RAD = Math.PI / 180;

/** World point to pixel of a 3000 x 4000 photo; cam = x, y, z, yaw (from north, clockwise), pitch, roll. */
export function project({ f, cam: [x, y, z, yaw, pitch, roll] }: Camera, [X, Y, Z]: Vec): Vec {
  const dx = X - x, dy = Y - y, dz = Z - z, s = Math.sin(yaw * RAD), k = Math.cos(yaw * RAD), cp = Math.cos(pitch * RAD), sp = Math.sin(pitch * RAD), cr = Math.cos(roll * RAD), sr = Math.sin(roll * RAD);
  const fw = dx * s - dz * k, rt = dx * k + dz * s, d = fw * cp + dy * sp, up = -fw * sp + dy * cp;
  return [1500 + (f * (rt * cr + up * sr)) / d, 2000 - (f * (-rt * sr + up * cr)) / d, d];
}
export class Photos {
  readonly cams: Record<string, Camera>; private dir: string; private cache = new Map<string, Promise<Image>>();
  constructor(list: string) { this.cams = JSON.parse(fs.readFileSync(list, 'utf8')); this.dir = path.dirname(list); }
  image(id: string) {
    let p = this.cache.get(id);
    if (!p) { p = sharp(path.join(this.dir, this.cams[id].file)).rotate().removeAlpha().raw().toBuffer({ resolveWithObject: true }).then((r: { data: Uint8Array; info: { width: number; height: number } }) => ({ d: r.data, w: r.info.width, h: r.info.height })); this.cache.set(id, p!); }
    return p!;
  }
}
export class Canvas {
  readonly w: number; readonly h: number; readonly rgb: Float32Array;
  /** 0 empty, 1 photo, 2 filled in. */
  readonly kind: Uint8Array;
  readonly s0: number; readonly y0: number; readonly s1: number; readonly y1: number; readonly ppm: number;
  constructor(s0: number, y0: number, s1: number, y1: number, ppm: number) {
    this.s0 = s0; this.y0 = y0; this.s1 = s1; this.y1 = y1; this.ppm = ppm;
    this.w = Math.round((s1 - s0) * ppm); this.h = Math.round((y1 - y0) * ppm); this.rgb = new Float32Array(this.w * this.h * 3); this.kind = new Uint8Array(this.w * this.h);
  }
  private each([s0, y0, s1, y1]: Box, f: (i: number, j: number, k: number) => void) {
    const a = Math.max(0, Math.round((s0 - this.s0) * this.ppm)), b = Math.min(this.w, Math.round((s1 - this.s0) * this.ppm)), c = Math.max(0, Math.round((this.y1 - y1) * this.ppm)), d = Math.min(this.h, Math.round((this.y1 - y0) * this.ppm));
    for (let j = c; j < d; j++) for (let i = a; i < b; i++) f(i, j, j * this.w + i);
  }
  at(i: number, j: number): [number, number] { return [this.s0 + (i + 0.5) / this.ppm, this.y1 - (j + 0.5) / this.ppm]; }
  /** Paints a box from any source; the source returns null where it has nothing. */
  async paint(box: Box, src: (s: number, y: number) => number[] | null, kind = 1, blend = 0) {
    this.each(box, (i, j, k) => {
      const [s, y] = this.at(i, j), c = src(s, y); if (!c) return;
      const t = blend && this.kind[k] ? Math.min(1, Math.min(s - box[0], box[2] - s, y - box[1], box[3] - y) / blend) : 1;
      for (let q = 0; q < 3; q++) this.rgb[k * 3 + q] = this.rgb[k * 3 + q] * (1 - t) + c[q] * t; this.kind[k] = t > 0.5 ? kind : this.kind[k];
    });
  }
  get(s: number, y: number): number[] | null {
    const i = Math.floor((s - this.s0) * this.ppm), j = Math.floor((this.y1 - y) * this.ppm); if (i < 0 || j < 0 || i >= this.w || j >= this.h) return null;
    const k = j * this.w + i; return this.kind[k] ? [this.rgb[k * 3], this.rgb[k * 3 + 1], this.rgb[k * 3 + 2]] : null;
  }
  /** Repeats a visible part of the wall over a hidden one. mirror flips it left to right. */
  copy(from: Box, s: number, y: number, mirror = false, blend = 0) {
    // Whole pixels only, so that repeated parts meet without a seam.
    const q = this.ppm, a0 = Math.round((from[0] - this.s0) * q), w = Math.round((from[2] - from[0]) * q), b0 = Math.round((this.y1 - from[3]) * q), h = Math.round((from[3] - from[1]) * q), da = Math.round((s - this.s0) * q), db = b0 + Math.round((from[1] - y) * q);
    const rgb = this.rgb.slice(), kind = this.kind.slice();
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const x = da + i, z = db + j, u = a0 + (mirror ? w - 1 - i : i), v = b0 + j; if (x < 0 || z < 0 || x >= this.w || z >= this.h || u < 0 || v < 0 || u >= this.w || v >= this.h || !kind[v * this.w + u]) continue;
      const k = z * this.w + x, e = v * this.w + u, t = blend && kind[k] ? Math.min(1, (Math.min(i, w - 1 - i, j, h - 1 - j) + 1) / q / blend) : 1;
      for (let c = 0; c < 3; c++) this.rgb[k * 3 + c] = rgb[k * 3 + c] * (1 - t) + rgb[e * 3 + c] * t; if (t > 0.5) this.kind[k] = 2;
    }
  }
  fill(box: Box, c: number[]) { return this.paint(box, () => c, 2); }
  /** Brightens the mid-tones: photos taken in the shade would be darkened a second time by the light in the world. */
  lift(k: number) { for (let i = 0; i < this.rgb.length; i++) { const v = Math.min(1, this.rgb[i] / 255); this.rgb[i] = 255 * v * (k - (k - 1) * v); } }
  /** Average colour of a box. */
  mean(box: Box) { const o = [0, 0, 0]; let n = 0; this.each(box, (_i, _j, k) => { if (!this.kind[k]) return; n++; for (let q = 0; q < 3; q++) o[q] += this.rgb[k * 3 + q]; }); return o.map(v => v / Math.max(1, n)); }
  /** Removes dark lines thinner than about 2 r pixels, such as twigs in front of a pale wall. */
  clear([s0, y0, s1, y1]: Box, r: number) {
    const [i0, i1, j0, j1] = [Math.max(0, Math.round((s0 - this.s0) * this.ppm)), Math.min(this.w, Math.round((s1 - this.s0) * this.ppm)), Math.max(0, Math.round((this.y1 - y1) * this.ppm)), Math.min(this.h, Math.round((this.y1 - y0) * this.ppm))];
    const pass = (src: Float32Array, sign: number, dx: number, dy: number) => { const o = src.slice(); this.each([s0, y0, s1, y1], (i, j, k) => { for (let c = 0; c < 3; c++) { let m = -1e9; for (let t = -r; t <= r; t++) { const x = i + t * dx, y = j + t * dy; if (x >= i0 && y >= j0 && x < i1 && y < j1) m = Math.max(m, sign * src[(y * this.w + x) * 3 + c]); } o[k * 3 + c] = sign * m; } }); return o; };
    this.rgb.set(pass(pass(pass(pass(this.rgb, 1, 1, 0), 1, 0, 1), -1, 1, 0), -1, 0, 1)); this.each([s0, y0, s1, y1], (_i, _j, k) => { this.kind[k] = 2; });
  }
  /** Blurs a box beyond recognition: faces, plates, phone numbers. */
  blur(box: Box, cell: number) { const m = new Map<string, number[]>(); return this.paint(box, (s, y) => { const a = Math.floor(s / cell), b = Math.floor(y / cell), k = `${a}_${b}`; let c = m.get(k); if (!c) { c = this.mean([a * cell, b * cell, (a + 1) * cell, (b + 1) * cell]); m.set(k, c); } return c; }, 2); }
}
/** Photo as a paint source for a plane, with a small correction dx, dy (functions of s, y) in metres. */
export async function shot(p: Photos, id: string, plane: Plane, fix: (s: number, y: number) => [number, number] = () => [0, 0]) {
  const im = await p.image(id), cam = p.cams[id];
  return (s: number, y: number) => { const [a, b] = fix(s, y), [u, v, d] = project(cam, plane(s + a, y + b)); return d > 0 ? pixel(im, u, v) : null; };
}
export function pixel(im: Image, u: number, v: number): number[] | null {
  if (u < 1 || v < 1 || u >= im.w - 2 || v >= im.h - 2) return null;
  const x = Math.floor(u), y = Math.floor(v), a = u - x, b = v - y, o = [0, 0, 0], k = (y * im.w + x) * 3, r = im.w * 3;
  for (let c = 0; c < 3; c++) o[c] = (im.d[k + c] * (1 - a) + im.d[k + 3 + c] * a) * (1 - b) + (im.d[k + r + c] * (1 - a) + im.d[k + r + 3 + c] * a) * b;
  return o;
}
type Source = (s: number, y: number) => number[] | null;
const lum = (c: number[] | null) => (c ? c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11 : NaN);
/** Finds the affine correction that lays photo b over photo a, by matching small squares inside the box. */
export function align(a: Source, b: Source, [s0, y0, s1, y1]: Box, reach = 0.24): (s: number, y: number) => [number, number] {
  const st = 0.025, R = 12, pts: [number, number, number, number][] = [];
  for (let s = s0 + 0.4; s < s1 - 0.4; s += 0.45) for (let y = y0 + 0.4; y < y1 - 0.4; y += 0.45) {
    const A: number[] = []; for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) A.push(lum(a(s + i * st, y + j * st)));
    const n = A.length, ma = A.reduce((p, q) => p + q, 0) / n, va = A.reduce((p, q) => p + (q - ma) ** 2, 0); if (!(va / n > 90)) continue;
    const M = Math.round(reach / st), N = 2 * (R + M) + 1, B = new Float32Array(N * N); for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) B[j * N + i] = lum(b(s + (i - R - M) * st, y + (j - R - M) * st));
    let best = 0, bx = 0, by = 0;
    for (let dy = -M; dy <= M; dy++) for (let dx = -M; dx <= M; dx++) {
      let sb = 0, sbb = 0, sab = 0, k = 0; for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++, k++) { const q = B[(j + dy + R + M) * N + i + dx + R + M]; sb += q; sbb += q * q; sab += q * A[k]; }
      const c = (sab - ma * sb) / Math.sqrt(va * (sbb - (sb * sb) / n)); if (c > best) { best = c; bx = dx; by = dy; }
    }
    if (best > 0.75 && Math.abs(bx) < M && Math.abs(by) < M) pts.push([s, y, bx * st, by * st]);
  }
  const cs = (s0 + s1) / 2, cy = (y0 + y1) / 2, fit = (q: 2 | 3) => { // robust least squares: v = k0 + k1 (s - cs) + k2 (y - cy)
    let k = [0, 0, 0], w = pts.map(() => 1);
    for (let it = 0; it < 12; it++) {
      const m = [[1e-6, 0, 0, 0], [0, 0.5, 0, 0], [0, 0, 0.5, 0]]; pts.forEach((p, i) => { const r = [1, p[0] - cs, p[1] - cy]; for (let a1 = 0; a1 < 3; a1++) { for (let b1 = 0; b1 < 3; b1++) m[a1][b1] += w[i] * r[a1] * r[b1]; m[a1][3] += w[i] * r[a1] * p[q]; } });
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) if (i !== j) { const t = m[j][i] / m[i][i]; for (let l = 0; l < 4; l++) m[j][l] -= t * m[i][l]; }
      k = [0, 1, 2].map(i => m[i][3] / m[i][i]); w = pts.map(p => 1 / (1 + ((p[q] - k[0] - k[1] * (p[0] - cs) - k[2] * (p[1] - cy)) / 0.03) ** 2));
    }
    return k;
  };
  if (pts.length < 6) { console.log('  align: too few matches', pts.length); return () => [0, 0]; }
  const u = fit(2), v = fit(3), off = pts.map(p => Math.hypot(p[2] - u[0] - u[1] * (p[0] - cs) - u[2] * (p[1] - cy), p[3] - v[0] - v[1] * (p[0] - cs) - v[2] * (p[1] - cy))).sort((p, q) => p - q);
  console.log(`  align: ${pts.length} matches, shift ${u[0].toFixed(2)}/${v[0].toFixed(2)} m, median rest ${(off[off.length >> 1] * 100).toFixed(1)} cm`);
  return (s, y) => [u[0] + u[1] * (s - cs) + u[2] * (y - cy), v[0] + v[1] * (s - cs) + v[2] * (y - cy)];
}
/** Two shots from nearly the same spot: branches close to the lens move, the wall does not. Keeps a unless it is clearly darker. */
export const withoutBranches = (a: Source, b: Source, limit = 22): Source => (s, y) => {
  const p = a(s, y), q = b(s, y); if (!p || !q) return p ?? q;
  let d = 0; for (const [i, j] of [[0, 0], [0.03, 0], [-0.03, 0], [0, 0.03], [0, -0.03]]) d = Math.max(d, lum(b(s + i, y + j)) - lum(a(s + i, y + j)) || 0);
  const t = Math.min(1, Math.max(0, (d - limit) / 14)); return lum(q) > lum(p) - 12 ? p.map((v, i) => v * (1 - t) + q[i] * t) : p;
};
