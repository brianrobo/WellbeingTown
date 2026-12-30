/**
 * Wellbeingtown-ro in front of 8302-8304 -> ground model for the browser: `node scripts/photo/build-street.ts`.
 * Widths, levels, kerbs, steps, tree pits and crossings are measured in the photos; see README for what is estimated.
 */
import fs from 'node:fs';
import { type Canvas, Photos, sharp } from './canvas.ts';
import { tiles } from './street-tiles.ts';

const OUT = 'public/world/gwanggyo-wellbeing/photo/wellbeing-ro', Y0 = 77.8, W = 2048, H = 2048, PAD = 6;
const t = await tiles(new Photos('photos/street-cameras.json'));
type Tile = keyof typeof t;
// ---- atlas: tiles in rows, each with a copied rim against bleeding
const spot = {} as Record<Tile, [number, number]>; let px = PAD, py = PAD, row = 0;
for (const [n, c] of (Object.entries(t) as [Tile, Canvas][]).sort((a, b) => b[1].h - a[1].h)) { if (px + c.w + PAD > W) { px = PAD; py += row + 2 * PAD; row = 0; } spot[n] = [px, py]; px += c.w + 2 * PAD; row = Math.max(row, c.h); }
const FLAT = { white: [212, 212, 206], yellow: [214, 160, 58], frame: [58, 57, 58], dark: [52, 50, 52], stone: [168, 156, 142], glass: [120, 138, 144], fence: [62, 50, 44], bark: [104, 92, 80] }, flatY = py + row + 2 * PAD;
if (flatY + 24 > H) throw new Error('atlas too small');
const rgb = Buffer.alloc(W * H * 3, 90), mark = Buffer.alloc(W * H * 3, 0), PINK = [226, 74, 140], ORANGE = [221, 107, 77];
for (const [n, c] of Object.entries(t) as [Tile, Canvas][]) for (let j = -PAD; j < c.h + PAD; j++) for (let i = -PAD; i < c.w + PAD; i++) {
  const k = Math.max(0, Math.min(c.h - 1, j)) * c.w + Math.max(0, Math.min(c.w - 1, i)), o = ((spot[n][1] + j) * W + spot[n][0] + i) * 3;
  for (let q = 0; q < 3; q++) rgb[o + q] = Math.max(0, Math.min(255, Math.round(c.rgb[k * 3 + q]))); mark.set(PINK, o);
}
Object.values(FLAT).forEach((c, n) => { for (let j = 0; j < 24; j++) for (let i = 0; i < 24; i++) { const o = ((flatY + j) * W + PAD + n * 32 + i) * 3; rgb.set(c, o); mark.set(ORANGE, o); } });
const swatch = (n: keyof typeof FLAT): [number, number] => [PAD + 12 + Object.keys(FLAT).indexOf(n) * 32, flatY + 12];

// ---- levels, metres above Y0, linear between these points
const line = (p: [number, number][]) => (x: number) => { let i = 0; while (i < p.length - 2 && x > p[i + 1][0]) i++; const [a, b] = [p[i], p[i + 1]]; return a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0]); };
const X0 = 90, X1 = 210, GATE: [number, number] = [196, 205], END = 185, BREAKS = [95, 100, 115];
const walkY = line([[90, -0.8], [95, -0.55], [100, -0.4], [210, -0.4]]), roadY = (x: number) => walkY(x) - 0.15, courtY = line([[90, -0.83], [95, -0.58], [100, -0.45], [115, -0.45], [185, -1.63]]);
type Fn = (x: number) => number;
const up = (f: Fn, d: number): Fn => x => f(x) + d;

// ---- mesh; two layers: ground, then paint on top of it
const layer = () => ({ pos: [] as number[], nor: [] as number[], uv: [] as number[], idx: [] as number[], est: [] as number[] });
const base = layer(), paint = layer(), r3 = (v: number) => Math.round(v * 1000) / 1000, r5 = (v: number) => Math.round(v * 1e5) / 1e5; let to = base, guess = false;
type P3 = [number, number, number];
/** Quad, counter-clockwise seen from its front. */
function quad(p: P3[], uv: [number, number][]) {
  const [a, b, , d] = p, u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [d[0] - a[0], d[1] - a[1], d[2] - a[2]], n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...n) || 1, k = to.pos.length / 3;
  if (guess) to.est.push(k); p.forEach((q, i) => { to.pos.push(r3(q[0]), r3(q[1] + Y0), r3(q[2])); to.nor.push(...n.map(e => r3(e / l))); to.uv.push(r5(uv[i][0] / W), r5(uv[i][1] / H)); }); to.idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
}
/** Cuts x0..x1 at the ends of the repeating tile and wherever a slope changes. */
function* pieces(x0: number, x1: number, L: number, from = X0) {
  const cut = new Set([x0, x1]); for (const b of BREAKS) if (b > x0 && b < x1) cut.add(b); for (let k = Math.ceil((x0 - from) / L); from + k * L < x1; k++) if (from + k * L > x0) cut.add(from + k * L);
  const s = [...cut].sort((a, b) => a - b); for (let i = 0; i + 1 < s.length; i++) { const n = Math.max(1, Math.ceil((s[i + 1] - s[i]) / 2.6)); for (let j = 0; j < n; j++) { const a = s[i] + ((s[i + 1] - s[i]) * j) / n, b = s[i] + ((s[i + 1] - s[i]) * (j + 1)) / n, o = Math.floor(((a + b) / 2 - from) / L) * L + from; yield [a, b, a - o, b - o]; } }
}
const uvOf = (n: Tile, s: number, v: number): [number, number] => { const c = t[n]; return [spot[n][0] + Math.max(0.5, Math.min(c.w - 0.5, (s - c.s0) * c.ppm)), spot[n][1] + Math.max(0.5, Math.min(c.h - 0.5, (1 - v) * c.h))]; };
/** Level strip along the street between z0 (north) and z1; v runs from the tile's upper rim (1) to its lower rim (0). */
function strip(n: Tile, x0: number, x1: number, z0: number, z1: number, y: Fn, v0 = 1, v1 = 0, from = X0) {
  for (const [a, b, s, e] of pieces(x0, x1, t[n].s1 - t[n].s0, from)) quad([[a, y(a), z1], [b, y(b), z1], [b, y(b), z0], [a, y(a), z0]], [uvOf(n, s, v1), uvOf(n, e, v1), uvOf(n, e, v0), uvOf(n, s, v0)]);
}
/** Upright strip at z, facing south (or north). */
function face(n: Tile, x0: number, x1: number, z: number, lo: Fn, hi: Fn, south = true, v0 = 1, v1 = 0) {
  for (const [a, b, s, e] of pieces(x0, x1, t[n].s1 - t[n].s0)) south ? quad([[a, lo(a), z], [b, lo(b), z], [b, hi(b), z], [a, hi(a), z]], [uvOf(n, s, v1), uvOf(n, e, v1), uvOf(n, e, v0), uvOf(n, s, v0)]) : quad([[b, lo(b), z], [a, lo(a), z], [a, hi(a), z], [b, hi(b), z]], [uvOf(n, e, v1), uvOf(n, s, v1), uvOf(n, s, v0), uvOf(n, e, v0)]);
}
type Skin = Tile | keyof typeof FLAT;
const skin = (n: Skin): [number, number][] => n in FLAT ? Array(4).fill(swatch(n as keyof typeof FLAT)) : [uvOf(n as Tile, 0.05, 0.1), uvOf(n as Tile, 0.9, 0.1), uvOf(n as Tile, 0.9, 0.9), uvOf(n as Tile, 0.05, 0.9)];
function box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, n: Skin, top: Skin = n) {
  const s = skin(n); quad([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], s); quad([[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], s); quad([[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], s); quad([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], s);
  quad([[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], skin(top)); if (y0 > 1) quad([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], s);
}
/** What feet and wheels rest on: [x0, z0, x1, z1, height at x0, height at x1]; solid objects: outline, foot, height. */
const floors: number[][] = [], solids: { ring: number[]; y: number; h: number }[] = [];
const floor = (x0: number, x1: number, z0: number, z1: number, y: Fn) => { const c = [x0, ...BREAKS.filter(b => b > x0 && b < x1), x1]; for (let i = 0; i + 1 < c.length; i++) floors.push([c[i], z0, c[i + 1], z1, y(c[i]) + Y0, y(c[i + 1]) + Y0].map(r3)); };
const solid = (x0: number, x1: number, z0: number, z1: number, y: number, h: number) => solids.push({ ring: [x0, z0, x1, z0, x1, z1, x0, z1].map(r3), y: r3(y + Y0), h: r3(h) });

// ---- north side, from the building line to the kerb. The tactile strip starts at z = 117.35.
const RIM = 116.15, KERB = 115.69, EDGE = 117.92, BED = 118.04, CURB = 119.15, ROAD = 119.35, STOP = 167, HEDGE = 0.9;
const lanes = (n: Tile, x0: number, x1: number, z0: number, z1: number, y: Fn) => { const h = t[n].y1 - t[n].y0; for (let z = z1, k = 0; z > z0 + 0.01; z -= h, k++) { const a = Math.max(z0, z - h); strip(n, x0, x1, a, z, y, (z - a) / h, 0, X0 - k * 1.2); } };
lanes('court', X0, 98.3, 106, KERB, courtY); lanes('court', 98.3, 127.65, 107.35, KERB, courtY); lanes('court', 127.65, 161, 104.5, KERB, courtY); lanes('court', 161, END, 99.7, KERB, courtY);
floor(X0, 161, 104.5, KERB, courtY); floor(161, END, 99.7, KERB, courtY);
to = paint; strip('drain', 93, 119, KERB - 0.17, KERB, up(courtY, 0.004)); to = base;
strip('kerb', X0, GATE[0], KERB, RIM, walkY); face('curb', X0, END, KERB, courtY, walkY, false);
// Steps appear one after the other as the forecourt sinks below the pavement.
for (let k = 1; k <= 7; k++) { const y = up(walkY, -0.15 * k); let x = 100; while (x < END && courtY(x) > y(x)) x += 0.1; if (x > END - 1) break; strip('kerb', x, END, KERB - 0.3 * k, KERB - 0.3 * (k - 1), y, 1, 0.3); face('curb', x, END, KERB - 0.3 * k, courtY, y, false); floor(x, END, KERB - 0.3 * k, KERB - 0.3 * (k - 1), y); }
strip('walk', X0, STOP, RIM, EDGE, walkY); strip('curb', X0, STOP, EDGE, BED, walkY); strip('soil', X0, STOP, BED, CURB, up(walkY, -0.03));
strip('wide', STOP, GATE[0], RIM, CURB, walkY); strip('curb', X0, GATE[0], CURB, ROAD, walkY); face('curb', X0, GATE[0], ROAD, up(roadY, -0.2), walkY);
floor(X0, GATE[0], KERB, ROAD, walkY); for (const x of [X0, GATE[0]]) quad(x === X0 ? [[x, walkY(x) - 0.5, KERB], [x, walkY(x) - 0.5, ROAD], [x, walkY(x), ROAD], [x, walkY(x), KERB]] : [[x, walkY(x) - 0.5, ROAD], [x, walkY(x) - 0.5, KERB], [x, walkY(x), KERB], [x, walkY(x), ROAD]], skin('curb'));
// Hedge between pavement and carriageway, and the tree pits cut into the paving.
{ const [a, b, n, s] = [90.6, STOP - 0.2, 118.3, 119.08], hi = up(walkY, HEDGE); face('hedge', a, b, s, walkY, hi); face('hedge', a, b, n, walkY, hi, false); strip('crown', a, b, n, s, hi);
  for (const [x, w] of [[a, -1], [b, 1]]) { const y = walkY(x); quad(w > 0 ? [[x, y, s], [x, y, n], [x, y + HEDGE, n], [x, y + HEDGE, s]] : [[x, y, n], [x, y, s], [x, y + HEDGE, s], [x, y + HEDGE, n]], skin('hedge')); }
  for (let x = a; x < b; x += 15) { const e = Math.min(b, x + 15); solid(x, e, n, s, Math.min(walkY(x), walkY(e)), HEDGE + 0.1); } }
/** Leafless street tree as in the photos: position is real, the branches are drawn. */
const stem = (x: number, z: number) => {
  const was = guess, layerWas = to; guess = true; to = base; let k = Math.round(x * 97); const r = () => ((k = Math.imul(k ^ (k >>> 13), 1540483477) >>> 0) & 1023) / 1023, s = skin('bark');
  const limb = (p: P3, d: P3, len: number, w: number, depth: number) => {
    const l = Math.hypot(...d), q = p.map((v, i) => v + (d[i] / l) * len) as P3, e = Math.abs(d[1] / l) > 0.9 ? [1, 0, 0] : [0, 1, 0], u = [d[1] * e[2] - d[2] * e[1], d[2] * e[0] - d[0] * e[2], d[0] * e[1] - d[1] * e[0]], ul = Math.hypot(...u), v = [u[1] * d[2] - u[2] * d[1], u[2] * d[0] - u[0] * d[2], u[0] * d[1] - u[1] * d[0]], vl = Math.hypot(...v), n = depth > 2 ? 5 : 3, w1 = w * (depth ? 0.68 : 0.3);
    const at = (c: P3, a: number, f: number) => c.map((o, i) => o + ((u[i] / ul) * Math.cos(a) + (v[i] / vl) * Math.sin(a)) * f) as P3;
    for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2, b = ((i + 1) / n) * Math.PI * 2; quad([at(p, b, w), at(p, a, w), at(q, a, w1), at(q, b, w1)], s); }
    if (!depth) return; const kids = depth === 4 ? 4 : depth === 1 ? 2 : 3, turn = r() * 6.3;
    for (let i = 0; i < kids; i++) { const a = turn + (i / kids) * Math.PI * 2 + r() * 0.6, spread = depth === 4 ? 0.75 : 0.62; limb(q, [(d[0] / l) * 0.8 + Math.cos(a) * spread, (d[1] / l) * 0.8 + 0.28, (d[2] / l) * 0.8 + Math.sin(a) * spread], len * (depth === 4 ? 0.62 : 0.7) * (0.85 + r() * 0.3), w1 * 0.8, depth - 1); }
  };
  limb([x, walkY(x) - 0.1, z], [0.04, 1, 0.03], 2.3, 0.13, 4); solid(x - 0.13, x + 0.13, z - 0.13, z + 0.13, walkY(x), 3); guess = was; to = layerWas;
};
to = paint;
for (const x of [104.2, 124.9, 138.5, 144.8, 160.6]) { const y = up(walkY, 0.004), f = up(walkY, 0.008); strip('soil', x - 0.5, x + 0.5, EDGE - 0.27, BED, y); strip('curb', x - 0.58, x + 0.58, EDGE - 0.35, EDGE - 0.27, f); stem(x, 118.2); }
strip('soil', 177.3, 178.45, 118.05, 118.95, up(walkY, 0.004)); for (const [a, b, n, s] of [[177.2, 178.55, 117.97, 118.05], [177.2, 178.55, 118.95, 119.03], [177.2, 177.3, 118.05, 118.95], [178.45, 178.55, 118.05, 118.95]]) strip('curb', a, b, n, s, up(walkY, 0.008)); stem(177.9, 118.5);
for (let z = RIM; z < CURB - 0.1; z += 0.26) strip('dots', GATE[0] - 0.6, GATE[0], z, Math.min(CURB, z + 0.26), up(walkY, 0.006));
to = base;
// ---- gate: lane, garden in front of it, wall and ramp parapet (shapes simplified)
guess = true;
lanes('road', GATE[0], GATE[1], 107, ROAD, roadY); floor(GATE[0], GATE[1], 107, ROAD, roadY);
lanes('soil', END, GATE[0], 105, KERB, walkY); face('curb', END, GATE[0], KERB, up(walkY, -0.3), walkY); floor(END, GATE[0], 105, KERB, walkY);
quad([[GATE[0], -1, KERB], [GATE[0], -1, 105], [GATE[0], walkY(GATE[0]), 105], [GATE[0], walkY(GATE[0]), KERB]], skin('curb')); quad([[END, -2.4, 99.7], [END, -2.4, KERB], [END, -0.4, KERB], [END, -0.4, 99.7]], skin('stone'));
box(181.5, 188, -1.8, 0.55, 115.2, 115.6, 'dark'); solid(181.5, 188, 115.2, 115.6, -1.8, 2.35); box(177.8, 181.5, -1.8, 0.05, 113.9, 115.35, 'stone', 'curb'); solid(177.8, 181.5, 113.9, 115.35, -1.8, 1.85);
box(188.15, 195.45, -0.4, 0.39, 114.35, 115.5, 'hedge'); face('hedge', 188.1, 195.5, 115.55, walkY, up(walkY, 0.8)); face('hedge', 188.1, 195.5, 114.3, walkY, up(walkY, 0.8), false); strip('crown', 188.1, 195.5, 114.3, 115.55, up(walkY, 0.8)); solid(188.1, 195.5, 114.3, 115.55, -0.4, 0.8);
strip('kerb', GATE[1], X1, KERB, RIM, walkY); strip('wide', GATE[1], X1, RIM, CURB, walkY); strip('curb', GATE[1], X1, CURB, ROAD, walkY); face('curb', GATE[1], X1, ROAD, up(roadY, -0.2), walkY); face('curb', GATE[1], X1, KERB, up(walkY, -0.4), walkY, false); floor(GATE[1], X1, KERB, ROAD, walkY);
quad([[GATE[1], -0.9, KERB], [GATE[1], -0.9, ROAD], [GATE[1], -0.4, ROAD], [GATE[1], -0.4, KERB]], skin('curb'));
for (const z of [116.9, 118.3]) { box(195.05, 195.2, -0.4, 0.5, z, z + 0.15, 'frame'); solid(195.05, 195.2, z, z + 0.15, -0.4, 0.9); }
// Bus shelter: place and outline from the photos, details simplified.
box(170, 170.3, -0.4, 2.25, 116.3, 116.62, 'frame'); box(170.3, 171.2, -0.3, 1.9, 116.38, 116.55, 'glass'); box(171.2, 171.3, -0.4, 2.25, 116.35, 116.6, 'frame'); box(173.2, 173.32, -0.4, 2.25, 116.38, 116.5, 'frame'); box(169.7, 173.6, 2.25, 2.37, 116.2, 117.8, 'frame'); box(171.5, 173, 0, 0.06, 116.35, 116.75, 'fence'); solid(170, 171.3, 116.3, 116.62, -0.4, 2.65);

// ---- carriageway: gutter and lines measured on the north half, colours by stretch
const MID = 125.15, SOUTH = 134, OFF = 119.63;
guess = false; strip('gutter', X0, GATE[0], ROAD, OFF, roadY); lanes('red', X0, 112, OFF, MID, roadY); lanes('road', 112, GATE[0], OFF, MID, roadY);
guess = true; lanes('road', GATE[0], X1, ROAD, MID, roadY); lanes('red', X0, 188, MID, SOUTH - 0.28, roadY); lanes('road', 188, X1, MID, SOUTH - 0.28, roadY); strip('gutter', X0, X1, SOUTH - 0.28, SOUTH, roadY, 0, 1); floor(X0, X1, ROAD, SOUTH, roadY);
// South pavement: not photographed from close by, so the north side is repeated.
face('curb', X0, X1, SOUTH, up(roadY, -0.2), walkY, false); strip('curb', X0, X1, SOUTH, SOUTH + 0.2, walkY); strip('walk', X0, X1, SOUTH + 0.2, SOUTH + 1.97, walkY, 0, 1); strip('kerb', X0, X1, SOUTH + 1.97, SOUTH + 2.43, walkY); strip('soil', X0, X1, SOUTH + 2.43, 137.6, up(walkY, -0.02)); face('curb', X0, X1, 137.6, up(walkY, -0.5), walkY); floor(X0, X1, SOUTH, 137.6, walkY);
for (const y of [0.35, 0.85]) for (const [a, b] of pieces(X0, 188, 10)) quad([[b, walkY(b) + y, 137], [a, walkY(a) + y, 137], [a, walkY(a) + y + 0.07, 137], [b, walkY(b) + y + 0.07, 137]], skin('fence'));
for (let x = X0; x < 188; x += 2) box(x, x + 0.08, walkY(x) - 0.05, walkY(x) + 0.98, 136.96, 137.04, 'fence'); solid(100, 188, 136.95, 137.05, -0.4, 1); solid(X0, 100, 136.95, 137.05, -0.8, 1);

// ---- paint
to = paint; const ry = up(roadY, 0.006), flat = (c: 'white' | 'yellow', p: [number, number][]) => quad(p.map(([x, z]): P3 => [x, ry(x), z]), skin(c));
/** Straight line at z, whole or dashed. */
const stripe = (c: 'white' | 'yellow', x0: number, x1: number, z: number, w = 0.13, on = 0, off = 0) => { for (const [a, b] of on ? Array.from({ length: Math.ceil((x1 - x0) / (on + off)) }, (_, i) => [x0 + i * (on + off), Math.min(x1, x0 + i * (on + off) + on)]) : [[x0, x1]]) for (const [p, q] of pieces(a, b, 1e4)) flat(c, [[p, z + w / 2], [q, z + w / 2], [q, z - w / 2], [p, z - w / 2]]); };
const HUMP: [number, number] = [159.6, 163.6], STOPLINE = 190.5, spans: [number, number][] = [[X0, HUMP[0]], [HUMP[1], STOPLINE]];
guess = false; for (const [a, b] of [[X0, HUMP[0]], [HUMP[1], 193]]) strip('line', a, b, 119.68, 119.81, ry);
for (const [a, b] of spans) { stripe('yellow', a, b, MID - 0.14); stripe('yellow', a, b, MID + 0.14); stripe('white', a + 2, b, 122.45, 0.13, 3.2, 4.8); }
for (let z = 119.75, k = 0; z < 133.6; z += 0.55, k++) flat(k % 2 ? 'white' : 'yellow', [[HUMP[0], z + 0.55], [HUMP[1], z + 0.55], [HUMP[1], z], [HUMP[0], z]]);
for (let z = 119.9; z < 133.4; z += 0.72) for (const [x, d] of [[194, 0], [196, 0.36]]) { const s = x - (z - 119.9) * 0.22; flat('yellow', [[s, z + d + 0.36], [s + 1.85, z + d + 0.36], [s + 1.85, z + d], [s, z + d]]); }
for (let x = GATE[0] + 0.35; x < GATE[1] - 0.3; x += 0.64) flat('yellow', [[x, 119.2], [x + 0.34, 119.2], [x + 0.34, 115.9], [x, 115.9]]);
guess = true; for (const [a, b] of spans) { stripe('white', a + 2, b, 128.15, 0.13, 3.2, 4.8); stripe('white', a + 2, b, 131, 0.13, 3.2, 4.8); stripe('yellow', a, b, 133.55); } flat('white', [[STOPLINE, 133.4], [STOPLINE + 0.4, 133.4], [STOPLINE + 0.4, MID + 0.3], [STOPLINE, MID + 0.3]]);
const arrow = (x: number, z: number, d: 1 | -1) => { flat('white', d > 0 ? [[x, z + 0.08], [x + 2.2, z + 0.08], [x + 2.2, z - 0.08], [x, z - 0.08]] : [[x - 2.2, z + 0.08], [x, z + 0.08], [x, z - 0.08], [x - 2.2, z - 0.08]]); const h = x + 2.2 * d; flat('white', d > 0 ? [[h, z + 0.4], [h + 1.2, z], [h + 1.2, z], [h, z - 0.4]] : [[h, z - 0.4], [h - 1.2, z], [h - 1.2, z], [h, z + 0.4]]); };
for (const x of [118, 150, 182]) { for (const z of [126.65, 129.6, 132.3]) arrow(x, z, 1); for (const z of [121.05, 123.7]) arrow(x - 8, z, -1); }

// ---- terrain under the model: height wanted at each 5 m grid point, and how firmly
const under: number[][] = [], UP = 0.12, set = (x: number, z: number, y: number, k = 1) => under.push([x, z, r3(y + Y0), r3(k)]);
const ease = (v: number) => { const q = Math.max(0, Math.min(1, v)); return q * q * (3 - 2 * q); };
for (let x = X0; x <= X1; x += 5) for (let z = 100; z <= 150; z += 5) {
  const rim = x === X0 || x === X1 ? 0.02 : UP;
  if (z >= 140) set(x, z, walkY(x) - 0.05, 1 - (z - 140) / 15);
  else if (z >= 120) set(x, z, roadY(x) - rim);
  else if (x < END + 1) set(x, z, courtY(x) - rim);
  else if (x < X1) set(x, z, roadY(x) - 0.16, z >= 105 ? 1 : 0.85); else set(x, z, walkY(x) - rim, z >= 110 ? 1 : 0.8);
}
for (let x = 195; x <= 210; x += 5) for (let z = 60; z <= 95; z += 5) set(x, z, -0.5, ease((z - 55) / 45) * 0.85);
for (let x = X1 + 5; x < 330; x += 5) for (let z = 110; z <= 150; z += 5) set(x, z, roadY(X1), (1 - ease((x - X1) / 120)) * (z === 110 ? 0.6 : z > 140 ? 0.5 : 1));

const pick = <K extends 'pos' | 'nor' | 'uv'>(k: K) => [...base[k], ...paint[k]], shift = base.pos.length / 3;
fs.writeFileSync(`${OUT}.json`, JSON.stringify({ floors, solids, under, area: [X0, 104, X1, 138], lampLines: [118.7, 136.6], split: base.idx.length, estimated: [...base.est, ...paint.est.map(i => i + shift)], mark: swatch('stone').map((v, i) => v / (i ? H : W)), position: pick('pos'), normal: pick('nor'), uv: pick('uv'), index: [...base.idx, ...paint.idx.map(i => i + shift)] }));
const raw = { raw: { width: W, height: H, channels: 3 } };
await sharp(rgb, raw).webp({ quality: 86 }).toFile(`${OUT}.webp`); await sharp(mark, raw).resize(W / 8, H / 8, { kernel: 'nearest' }).png({ palette: true }).toFile(`${OUT}-source.png`);
for (const e of ['.json', '.webp', '-source.png']) console.log(OUT + e, Math.round(fs.statSync(OUT + e).size / 1024), 'KB'); console.log((base.idx.length + paint.idx.length) / 3, 'triangles, atlas used to', flatY + 24, floors.length, 'floors');
