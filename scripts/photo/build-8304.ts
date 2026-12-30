/**
 * Photos of building 8304 -> textured model for the browser: `node scripts/photo/build-8304.ts`.
 * The photos and the solved camera positions stay in the git-ignored photos/ folder; only the straightened walls are published.
 */
import fs from 'node:fs';
import { Canvas, Photos, sharp } from './canvas.ts';
import { COLS, CW, DECK, EAVE, walls, X, Z } from './walls-8304.ts';

const OUT = 'public/world/gwanggyo-wellbeing/photo/8304', Y0 = 77.8, W = 2048, H = 2880;
const w = await walls(new Photos('photos/8304-cameras.json'));
// ---- atlas
const spots: Record<string, [Canvas, number, number]> = { front: [w.front, 0, 0], podium: [w.podium, 0, 812], shop: [w.shop, 0, 1218], gable: [w.gable, 0, 1438], side: [w.side, 968, 1438], p2w: [w.p2w, 1296, 1438], p3w: [w.p3w, 1440, 1438], cone: [w.cone, 1590, 1438] };
const flat: Record<string, number[]> = { roof: [62, 45, 40], ceiling: [92, 88, 82], stone: w.gable.mean([Z.n + 0.1, 2, 92.2, 8]), deck: [150, 146, 138], cream: w.p2w.mean([104.4, 11, 106, 14]) , glass: [86, 124, 126] };
const rgb = Buffer.alloc(W * H * 3, 90), mark = Buffer.alloc(W * H * 3, 0);
for (const [c, ox, oy] of Object.values(spots)) for (let j = 0; j < c.h; j++) for (let i = 0; i < c.w; i++) {
  const k = j * c.w + i, o = ((oy + j) * W + ox + i) * 3; for (let q = 0; q < 3; q++) rgb[o + q] = Math.max(0, Math.min(255, Math.round(c.rgb[k * 3 + q])));
  mark.set(c.kind[k] === 1 ? [226, 74, 140] : [221, 107, 77], o); // photo or filled in
}
Object.values(flat).forEach((c, n) => { for (let j = 0; j < 24; j++) for (let i = 0; i < 24; i++) { const o = ((1900 + j) * W + 1000 + n * 32 + i) * 3; rgb.set(c.map(Math.round), o); mark.set([221, 107, 77], o); } });
// ---- night: lit signs and shop windows, and a few of the homes
const night = Buffer.alloc(W * H * 3, 0), lit = (name: string, s0: number, y0: number, s1: number, y1: number, k: number, warm: number, floor = 0, from = 0.18) => {
  const [c, ox, oy] = spots[name]; for (let j = Math.round((c.y1 - y1) * c.ppm); j < Math.round((c.y1 - y0) * c.ppm); j++) for (let i = Math.round((s0 - c.s0) * c.ppm); i < Math.round((s1 - c.s0) * c.ppm); i++) {
    const p = (j * c.w + i) * 3, l = (c.rgb[p] + c.rgb[p + 1] + c.rgb[p + 2]) / 765, t = k * Math.max(floor, Math.min(1, Math.max(0, (l - from) * 2.5))), o = ((oy + j) * W + ox + i) * 3;
    night[o] = Math.min(255, (c.rgb[p] * (1 - warm) + 255 * warm) * t); night[o + 1] = Math.min(255, (c.rgb[p + 1] * (1 - warm) + 206 * warm) * t); night[o + 2] = Math.min(255, (c.rgb[p + 2] * (1 - warm) + 140 * warm) * t);
  } };
lit('shop', 98.9, -0.6, 126.4, 2.05, 0.95, 0.25);
for (const [a, b, y0, y1] of [[99.1, 105.55, 2.7, 3.2], [106.4, 109.4, 2.62, 3.3], [109.4, 112.4, 2.45, 3.05], [114.8, 118.3, 2.6, 3.2]]) lit('podium', a, y0, b, y1, 0.8, 0.1, 0, 0.72);
for (const [a, b, y] of [[104.6, 106.3, 14.05], [109, 111.6, 10.97], [113.6, 116, 7.88], [118.8, 121.4, 10.97], [123, 125.1, 14.05], [99.6, 101.7, 4.79], [113.6, 116, 4.79]]) lit('front', a, y - 0.55, b, y + 0.95, 0.75, 0.75, 0.5);

// ---- mesh
const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [], estimated: number[] = [], r3 = (v: number) => Math.round(v * 1000) / 1000;
type P3 = [number, number, number];
let guess = false;
/** Convex polygon, counter-clockwise from outside, with one atlas position per corner. */
function poly(p: P3[], t: [number, number][], both = false) {
  const [a, b, c] = p, u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...n) || 1;
  for (const s of both ? [1, -1] : [1]) { const k = pos.length / 3; if (guess && p.length === 4) estimated.push(k); p.forEach((q, i) => { pos.push(r3(q[0]), r3(q[1] + Y0), r3(q[2])); nor.push(...n.map(e => r3((e / l) * s))); uv.push(Math.round((t[i][0] / W) * 1e5) / 1e5, Math.round((t[i][1] / H) * 1e5) / 1e5); }); for (let i = 1; i + 1 < p.length; i++) idx.push(k, k + (s > 0 ? i : i + 1), k + (s > 0 ? i + 1 : i)); }
}
const tex = (name: string, s: number, y: number): [number, number] => { const [c, ox, oy] = spots[name]; return [ox + Math.min(c.w - 1, Math.max(1, (s - c.s0) * c.ppm)), oy + Math.min(c.h - 1, Math.max(1, (c.y1 - y) * c.ppm))]; };
const swatch = (name: string): [number, number] => [1012 + Object.keys(flat).indexOf(name) * 32, 1912];
const solid = (name: string, p: P3[], both = false) => poly(p, p.map(() => swatch(name)), both);
/** Upright rectangle from a to b (right-hand end last, seen from outside), showing a box of a canvas. */
const wall = (a: [number, number], b: [number, number], y0: number, y1: number, name: string, s0: number, s1: number, t0 = y0, t1 = y1, both = false) =>
  poly([[a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]]], [tex(name, s0, t0), tex(name, s1, t0), tex(name, s1, t1), tex(name, s0, t1)], both);

const rise = (19.2 - EAVE) / (Z.p1 + 0.24 - Z.ridge), roofY = (z: number) => 19.2 - Math.abs(z - Z.ridge) * rise, EDGE = Z.p1 + 0.24, BACK = 100.7, FLAT = 15.95;
const spans: [number, number, number, boolean][] = [[X.w, X.r1, Z.p1, true], [X.r1, X.p2, Z.r1, false], [X.p2, X.r2, Z.p2, true], [X.r2, X.p3, Z.r2, false], [X.p3, X.e, Z.p3, true]];
for (const [a, b, z, out] of spans) {
  wall([a, z], [b, z], DECK, out ? EAVE : 16.15, 'front', a, out && b < X.e ? b - 0.1 : b);
  if (out) {
    const l = a === X.w ? a - 0.35 : a - 0.05, r = b === X.e ? b + 0.35 : b + 0.05;
    solid('roof', [[l, EAVE, EDGE], [r, EAVE, EDGE], [r, 19.2, Z.ridge], [l, 19.2, Z.ridge]]); solid('roof', [[l, EAVE - 0.14, EDGE], [r, EAVE - 0.14, EDGE], [r, EAVE, EDGE], [l, EAVE, EDGE]]); solid('cream', [[l, EAVE - 0.14, z], [r, EAVE - 0.14, z], [r, EAVE - 0.14, EDGE], [l, EAVE - 0.14, EDGE]]);
  } else {
    guess = true;
    // Roof terrace cut into the slope, with the attic room behind it.
    solid('deck', [[a, FLAT, z], [b, FLAT, z], [b, FLAT, BACK], [a, FLAT, BACK]]); solid('roof', [[a, roofY(BACK), BACK], [b, roofY(BACK), BACK], [b, 19.2, Z.ridge], [a, 19.2, Z.ridge]]); solid('cream', [[a, FLAT, BACK], [b, FLAT, BACK], [b, roofY(BACK), BACK], [a, roofY(BACK), BACK]]);
    solid('glass', [[a + 1.2, FLAT, BACK + 0.03], [b - 1.2, FLAT, BACK + 0.03], [b - 1.2, FLAT + 2, BACK + 0.03], [a + 1.2, FLAT + 2, BACK + 0.03]]);
    for (const x of [a, b]) solid('cream', [[x, FLAT, BACK], [x, FLAT, EDGE], [x, roofY(EDGE), EDGE], [x, roofY(BACK), BACK]], true);
    if (a === X.r1) wall([a, z - 0.12], [b, z - 0.12], 16.1, 17.15, 'podium', 99.1, 104.4, 3.8, 4.79, true);
    guess = false;
  }
}
// Side walls of the projections. East-facing ones were not photographed.
wall([X.p2, Z.r1], [X.p2, Z.p2], DECK, EAVE, 'p2w', Z.r1, Z.p2); wall([X.p3, Z.r2], [X.p3, Z.p3], DECK, EAVE, 'p3w', Z.r2, Z.p3);
guess = true;
wall([X.r1, Z.p1], [X.r1, Z.r1], DECK, EAVE, 'p2w', 106.3, 104.3); wall([X.r2, Z.p2], [X.r2, Z.r2], DECK, EAVE, 'p3w', 106.3, 104.3);
// North roof slope, east and north walls: nothing seen, the photographed parts are repeated.
solid('roof', [[X.e + 0.35, roofY(90.9), 90.9], [X.w - 0.35, roofY(90.9), 90.9], [X.w - 0.35, 19.2, Z.ridge], [X.e + 0.35, 19.2, Z.ridge]]);
{ const n = 6, d = (Z.p3 - Z.n) / n; for (let i = 0; i < n; i++) { const z1 = Z.p3 - i * d; wall([X.e, z1], [X.e, z1 - d], DECK, 16.04, 'p3w', i % 2 ? 104.3 : 106.3, i % 2 ? 106.3 : 104.3); } solid('cream', [[X.e, 16.04, Z.p3], [X.e, 16.04, Z.n], [X.e, roofY(Z.n), Z.n], [X.e, 19.2, Z.ridge]]); wall([X.e, Z.p3], [X.e, Z.n], -2.2, DECK, 'gable', Z.n, 93.5, 0, 5.8); }
{ const cut = [X.e, 117.4, 107.5, X.w]; for (let i = 0; i < 3; i++) { wall([cut[i], Z.n], [cut[i + 1], Z.n], DECK, 16.5, 'front', 108.2, 117); wall([cut[i], Z.n], [cut[i + 1], Z.n], 0.51, DECK, 'front', 108.2, 117, DECK, 6.69); wall([cut[i], Z.n], [cut[i + 1], Z.n], -2.2, 0.51, 'gable', 94, 104, 4, 6.7); } }
guess = false;
// West gable.
{ const p: P3[] = [[X.w, -2.2, Z.n], [X.w, -2.2, Z.p1], [X.w, roofY(Z.p1), Z.p1], [X.w, 19.2, Z.ridge], [X.w, roofY(Z.n), Z.n]]; poly(p, p.map(q => tex('gable', q[2], q[1] - (q[1] > 10 ? 0.12 : 0)))); }
wall([X.w, Z.p1], [COLS[0], Z.p1], -2.2, DECK, 'side', 110.5, 111.3, -1.2, DECK);
// Podium: deck, sign bands, columns, arcade and shop windows.
const END = 125.93, PIER = 127.6, SOFFIT = 1.98, COPE = 3.8, IN = 110.45, w0 = COLS[0];
solid('deck', [[w0, DECK + 0.05, Z.pod], [PIER, DECK + 0.05, Z.pod], [PIER, DECK + 0.05, Z.r2], [w0, DECK + 0.05, Z.r2]]); solid('ceiling', [[w0, SOFFIT, Z.shop], [END, SOFFIT, Z.shop], [END, SOFFIT, Z.pod], [w0, SOFFIT, Z.pod]]);
wall([98.9, Z.shop], [126.3, Z.shop], -1.3, SOFFIT, 'shop', 98.95, 126.35); wall([w0, Z.shop], [98.9, Z.shop], -1.3, SOFFIT, 'side', 106.5, 107.1);
COLS.forEach((x, i) => {
  const e = x + CW, next = COLS[i + 1] ?? END; wall([e, Z.pod - 0.03], [next, Z.pod - 0.03], SOFFIT, COPE, 'podium', e, next);
  const top = i === 3 ? 4.42 : 4.28; wall([x, Z.pod + 0.05], [e, Z.pod + 0.05], -1.4, top, 'podium', x, e); wall([x, IN], [x, Z.pod + 0.05], -1.4, top, 'side', IN + 0.03, 111.32); wall([e, Z.pod + 0.05], [e, IN], -1.4, top, 'side', 111.32, IN + 0.03); wall([e, IN], [x, IN], -1.4, top, 'side', IN + 0.03, 111.1);
  solid('deck', [[x, top, Z.pod + 0.05], [e, top, Z.pod + 0.05], [e, top, IN], [x, top, IN]]);
});
wall([END, Z.pod], [PIER, Z.pod], -1.4, 4.6, 'podium', END, PIER); wall([END, Z.shop], [END, Z.pod], -1.4, SOFFIT, 'podium', 124.3, 125.9); wall([END, IN], [END, Z.pod], COPE, 4.6, 'side', IN + 0.03, 111.3); solid('deck', [[END, 4.6, Z.pod], [PIER, 4.6, Z.pod], [PIER, 4.6, IN], [END, 4.6, IN]]);
guess = true; wall([PIER, Z.pod], [PIER, Z.r2], -1.4, 4.6, 'podium', 125, 126.4, -0.6, 1.9);
guess = false;
wall([w0, Z.pod - 0.2], [END, Z.pod - 0.2], COPE - 0.05, 4.8, 'podium', w0, END, COPE - 0.03, 4.8, true); wall([w0 + 0.06, Z.p1], [w0 + 0.06, Z.pod - 0.2], COPE - 0.05, 4.78, 'side', Z.p1, Z.pod - 0.2, COPE - 0.03, 4.78, true);
wall([w0, Z.p1], [w0, IN], SOFFIT, COPE, 'side', Z.p1, IN); wall([w0, Z.p1], [w0, Z.shop], -1.4, SOFFIT, 'side', Z.p1, Z.shop);
// The clipped conifer on the terrace.
for (let i = 0; i < 10; i++) {
  const at = (k: number, y: number, r: number): P3 => [107.1 + Math.cos((k / 10) * Math.PI * 2) * r, y, 109 + Math.sin((k / 10) * Math.PI * 2) * r], u = 106.75 + (i % 2) * 0.35;
  for (const [y0, r0, y1, r1] of [[3.7, 1.05, 4.7, 1.4], [4.7, 1.4, 6.6, 0.85], [6.6, 0.85, 8.4, 0.05]]) poly([at(i + 1, y0, r0), at(i, y0, r0), at(i, y1, r1), at(i + 1, y1, r1)], [tex('cone', u, 6.4), tex('cone', u + 0.45, 6.4), tex('cone', u + 0.45, 7.1), tex('cone', u, 7.1)]);
}

console.log('wall', flat.cream.map(Math.round), 'stone', flat.stone.map(Math.round));
const box = (a: number, b: number, c: number, d: number) => [a, c, b, c, b, d, a, d].map(r3);
const solids = [...COLS.map(x => box(x, x + CW, IN, Z.pod)), box(END, PIER, Z.p3, Z.pod), box(w0, 126.4, 106.4, Z.shop)];
fs.mkdirSync('public/world/gwanggyo-wellbeing/photo', { recursive: true });
fs.writeFileSync(`${OUT}.json`, JSON.stringify({ solids, estimated, mark: swatch('stone').map((v, i) => v / (i ? H : W)), position: pos, normal: nor, uv, index: idx }));
const raw = { raw: { width: W, height: H, channels: 3 } };
await sharp(rgb, raw).webp({ quality: 88 }).toFile(`${OUT}.webp`); await sharp(night, raw).resize(W / 2, H / 2).webp({ quality: 70 }).toFile(`${OUT}-night.webp`); await sharp(mark, raw).resize(W / 8, H / 8, { kernel: 'nearest' }).png({ palette: true }).toFile(`${OUT}-source.png`);
for (const e of ['.json', '.webp', '-night.webp', '-source.png']) console.log(OUT + e, Math.round(fs.statSync(OUT + e).size / 1024), 'KB'); console.log(idx.length / 3, 'triangles');
