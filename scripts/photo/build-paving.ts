/**
 * Repeating ground patterns for streets outside the measured stretch: `node scripts/photo/build-paving.ts`.
 * walk and hedge are cut from site photos; block and fan are drawn, with laying pattern and colours read off photos of the inner square.
 */
import fs from 'node:fs';
import { Canvas, Photos, sharp } from './canvas.ts';
import { tiles } from './street-tiles.ts';

const OUT = 'public/world/gwanggyo-wellbeing/photo', t = await tiles(new Photos('photos/street-cameras.json'));
const save = async (n: string, w: number, h: number, at: (u: number, v: number) => number[]) => {
  const b = Buffer.alloc(w * h * 3); for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) at((i + 0.5) / w, (j + 0.5) / h).forEach((c, q) => { b[(j * w + i) * 3 + q] = Math.max(0, Math.min(255, Math.round(c))); });
  await sharp(b, { raw: { width: w, height: h, channels: 3 } }).webp({ quality: 82 }).toFile(`${OUT}/pave-${n}.webp`); console.log(n, w, h, fs.statSync(`${OUT}/pave-${n}.webp`).size);
};
const get = (c: Canvas, s: number, y: number) => c.get(Math.max(c.s0 + 0.004, Math.min(c.s1 - 0.004, s)), Math.max(c.y0 + 0.004, Math.min(c.y1 - 0.004, y))) ?? [120, 110, 100];
// ---- pavement 2.2 m wide, 8 m long: granite edge, brick with the tactile strip, granite kerb
const W = 2.2, L = 8, edge = 0.2;
const half = Math.min(L, t.walk.s1);
await save('walk', 1024, 256, (u, v) => {
  const s = u * L, y = v * W;
  if (y < edge) return get(t.kerb, s % 5.6, 0.1 + (y / edge) * 0.3);
  if (y > W - edge) return get(t.curb, 1.5 - Math.abs((s % 3) - 1.5), 0.02 + ((W - y) / edge) * 0.16);
  const k = (y - edge) / (W - 2 * edge); return get(t.walk, (s / L) * half, t.walk.y1 - k * (t.walk.y1 - t.walk.y0));
});
// Sky and litter seen through the twigs would repeat as white spots.
await save('hedge', 512, 256, (u, v) => { const c = get(t.hedge, u * 1.6, (1 - v) * 0.9), l = c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11; return l > 135 ? c.map((q, i) => (q / l) * 0.35 * 95 + [96, 78, 66][i] * 0.65) : c; });
// ---- inner square: slabs in broken courses, warm to dark grey
let seed = 11; const rnd = () => ((seed = Math.imul(seed ^ (seed >>> 15), 2246822519) + 0x9e3779b9) >>> 0) / 4294967296;
const noise = (() => { const g = Array.from({ length: 64 * 64 }, rnd); return (x: number, y: number, f: number) => { const a = x * f, b = y * f, i = Math.floor(a), j = Math.floor(b), p = a - i, q = b - j, m = (v: number) => ((v % f) + f) % f % 64, G = (k: number, l: number) => g[m(l) * 64 + m(k)]; return (G(i, j) * (1 - p) + G(i + 1, j) * p) * (1 - q) + (G(i, j + 1) * (1 - p) + G(i + 1, j + 1) * p) * q; }; })();
const TONES = [[140, 130, 121], [126, 118, 111], [112, 108, 106], [98, 96, 97], [150, 134, 114], [134, 116, 98], [106, 102, 102], [120, 112, 106]], ROWS = 12;
const rows = Array.from({ length: ROWS }, () => { const w: number[] = []; let s = 0; while (s < 0.86) { const k = [0.075, 0.11, 0.15][Math.floor(rnd() * 3)]; w.push(Math.min(k, 1 - s)); s += k; } if (s < 1) w.push(1 - s); return w.map(q => ({ w: q, c: TONES[Math.floor(rnd() * TONES.length)] })); });
await save('block', 512, 512, (u, v) => {
  const j = Math.floor(v * ROWS), f = v * ROWS - j; let s = 0, k = 0; while (k < rows[j].length - 1 && u > s + rows[j][k].w) s += rows[j][k++].w;
  const du = Math.min(u - s, s + rows[j][k].w - u) * 4, dv = (Math.min(f, 1 - f) / ROWS) * 4, n = 0.8 + 0.28 * noise(u, v, 16) + 0.16 * noise(u + 0.3, v, 61), e = Math.min(du, dv) < 0.007 ? 0.45 : 1; return rows[j][k].c.map(q => q * n * e);
});
// ---- round square: dark setts in rings, a paler ring now and then, single pale setts between them; 18 m across
const pale = new Map<string, number>();
await save('fan', 1024, 1024, (u, v) => {
  const x = (u - 0.5) * 18, y = (v - 0.5) * 18, r = Math.hypot(x, y), ring = Math.floor(r / 0.115), a = Math.atan2(y, x), n = Math.max(6, Math.round((2 * Math.PI * (ring + 0.5) * 0.115) / 0.19)), k = Math.floor(((a / (2 * Math.PI) + 1 + (ring % 2) / (2 * n)) % 1) * n), id = `${ring}_${k}`; if (!pale.has(id)) pale.set(id, rnd());
  const t = pale.get(id)!, band = Math.floor(ring / 4) % 4 === 3, fr = r / 0.115 - ring, fa = (((a / (2 * Math.PI) + 1 + (ring % 2) / (2 * n)) % 1) * n) % 1, joint = Math.min(fr, 1 - fr) < 0.09 || Math.min(fa, 1 - fa) < 0.06 ? 0.62 : 1, c = band ? [128, 122, 116] : t < 0.045 ? [148, 142, 134] : [66, 66, 70]; return c.map(q => q * (0.85 + 0.3 * t) * joint);
});
