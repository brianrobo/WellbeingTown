/**
 * Wellbeingtown-ro in front of 8302-8304: paving patterns lifted from photos taken from the pavement.
 * Canvas coordinates: s metres east of the photo's own spot, y metres north of the tactile strip's north edge.
 */
import { Canvas, Photos, pixel, shot, type Plane } from './canvas.ts';

export const PPM = 192;
type Src = (s: number, y: number) => number[] | null;
const rnd = (seed: number) => () => ((seed = Math.imul(seed ^ (seed >>> 15), 2246822519) + 0x9e3779b9) >>> 0) / 4294967296;

export async function tiles(p: Photos) {
  const L = (id: string) => (p.cams[id] as unknown as { tactile: number }).tactile;
  const flat = (id: string): Plane => (s, y) => [s, 0, L(id) - y];
  const src: Record<string, Src> = {}; for (const id of ['10', '14', '17', '18', '19', '21', '24', '26']) src[id] = await shot(p, id, flat(id));
  const lum = (c: number[]) => c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;

  // ---- narrow pavement (hedge side): bands of a few photos put end to end; [photo, west edge, east edge] at the north and south rim
  const N = 1.2, S = -0.57, parts: [string, [number, number], [number, number]][] = [['10', [3.76, 6.19], [3.76, 6.2]], ['14', [3.67, 6.23], [3.67, 6.23]], ['17', [3.91, 5.45], [3.91, 5.45]], ['18', [3.32, 6.39], [3.24, 6.1]]];
  const len = parts.map(q => (q[1][1] - q[1][0] + q[2][1] - q[2][0]) / 2), walk = new Canvas(0, S, len.reduce((a, b) => a + b, 0), N, PPM);
  let at = 0;
  for (const [i, [id, top, low]] of parts.entries()) {
    const w = len[i], from = at, f: Src = (s, y) => { const t = (s - from) / w, k = (N - y) / (N - S); return src[id](top[0] + (top[1] - top[0]) * t + (low[0] + (low[1] - low[0]) * t - top[0] - (top[1] - top[0]) * t) * k, y); };
    await walk.paint([from, S, from + w, N], f); at += w;
  }
  for (let j = 14; j >= 0; j--) for (let i = 0; i < walk.w; i++) { const k = j * walk.w + i; if (!walk.kind[k]) for (let q = 0; q < 3; q++) walk.rgb[k * 3 + q] = walk.rgb[(k + 14 * walk.w) * 3 + q]; }
  even(walk, len);
  // ---- wide pavement at the bus stop, one stretch and its mirror image
  const wide = new Canvas(0, -1.68, 2.56, 1.08, PPM), wf: Src = (s, y) => { const t = 0.29 + Math.min(s, 2.56 - s), k = Math.min(1, (1.08 - y) / 1.3); return src['24']((3.417 + 0.834 * t) * (1 - k) + (3.484 + 0.983 * t) * k, y); };
  await wide.paint([0, -1.68, 2.56, 1.08], wf);
  // ---- granite kerb between pavement and forecourt
  const kerb = new Canvas(0, 0, 5.6, 0.46, PPM); await kerb.paint([0, 0, 2.8, 0.46], (s, y) => src['14'](3.8 + s, 1.27 + y)); await kerb.paint([2.8, 0, 5.6, 0.46], (s, y) => src['21'](3.3 + s - 2.8, 1.33 + y));
  even(kerb, [2.8, 2.8]);
  // ---- forecourt slabs, 0.6 x 0.5 m: faces of real slabs laid out afresh, so that stains do not repeat in rows
  const court = new Canvas(0, 0, 3.6, 3, 160), r = rnd(7), rows = [2.06, 2.56, 3.05, 3.55];
  for (let j = 0; j < 6; j++) for (let i = 0; i < 6; i++) { const k = Math.floor(r() * 4), u = 3.3 + k * 0.45 + r() * 1.7, v = rows[k], x = i * 0.6, y = j * 0.5; await court.paint([x, y, x + 0.6, y + 0.5], (s, t) => src['14'](u + s - x, v + (t - y) * 0.8 + 0.05)); }
  leftovers(court, 0.6, 0.5, 0.55); joints(court, 0.6, 0.5, 0.009);
  // ---- carriageway: a clean stretch and its mirror images
  const road = new Canvas(0, 0, 3.2, 3.2, 160); await road.paint([0, 0, 3.2, 3.2], (s, y) => src['26'](5.6 + Math.min(s, 3.2 - s), -2.75 - Math.min(y, 3.2 - y)));
  leftovers(road, 0.2, 0.2, 0.75);
  const red = new Canvas(0, 0, 3.2, 3.2, 160), grey = lum(road.mean([0, 0, 3.2, 3.2])); await red.paint([0, 0, 3.2, 3.2], (s, y) => { const c = road.get(s, y)!, k = lum(c) / grey; return [94 * k, 70 * k, 69 * k]; });
  const drain = new Canvas(0, 0, 2.4, 0.17, PPM); await drain.paint([0, 0, 2.4, 0.17], (s, y) => src['10'](3 + s, 1.62 + y));
  const gutter = new Canvas(0, 0, 3, 0.28, PPM); await gutter.paint([0, 0, 3, 0.28], (s, y) => src['26'](2.6 + Math.min(s, 3 - s), -2.3 + y)); leftovers(gutter, 0.5, 0.28, 0.6);
  const line = new Canvas(0, 0, 3, 0.13, PPM); await line.paint([0, 0, 3, 0.13], (s, y) => src['26'](2.4 + s, -2.39 - 0.005 * s + y));
  const curb = new Canvas(0, 0, 3, 0.2, PPM); await curb.paint([0, 0, 3, 0.2], (s, y) => src['24'](4 + s, -1.9 + 0.012 * s + y));
  const dots = new Canvas(0, 0, 1.2, 0.26, PPM); await dots.paint([0, 0, 1.2, 0.26], (s, y) => src['24'](4.45 + (s % 0.6), -1.68 + y));
  const soil = new Canvas(0, 0, 1.4, 0.4, PPM); await soil.paint([0, 0, 1.4, 0.4], (s, y) => src['19'](5.68 + Math.min(s, 1.4 - s), -0.8 + y * 0.75));
  // ---- hedge: twigs seen from the side and from above, cut straight from two photos and mirrored
  const cut = async (id: string, u: number, v: number, w: number, h: number, c: Canvas) => { const im = await p.image(id), W = c.s1; await c.paint([0, 0, W, c.y1], (s, y) => pixel(im, u + (Math.min(s, W - s) / (W / 2)) * w, v + (1 - y / c.y1) * h)); return c; };
  const hedge = await cut('18', 1500, 2520, 410, 480, new Canvas(0, 0, 1.6, 0.9, 200)), crown = await cut('19', 2190, 2750, 600, 290, new Canvas(0, 0, 1.6, 0.8, 200));
  leftovers(soil, 0.05, 0.05, 0.45);
  for (const c of [walk, wide, kerb, curb, dots, soil, crown]) c.lift(1.25); court.lift(1.12); hedge.lift(2.8); tint(hedge, crown.mean([0, 0, 1.6, 0.8]), 0.8); road.lift(1.1); red.lift(1.1); drain.lift(1.2); gutter.lift(1.2); line.lift(1.2);
  return { walk, wide, kerb, court, road, red, drain, gutter, line, curb, dots, soil, hedge, crown };

  /** Moves the average colour of a tile towards m. */
  function tint(c: Canvas, m: number[], k: number) { const o = c.mean([c.s0, c.y0, c.s1, c.y1]); for (let i = 0; i < c.rgb.length; i++) c.rgb[i] *= 1 + (m[i % 3] / o[i % 3] - 1) * k; }
  /** Brings neighbouring stretches from different photos to the same average brightness. */
  function even(c: Canvas, w: number[]) {
    const all = lum(c.mean([c.s0, c.y0, c.s1, c.y1])); let s = 0;
    for (const v of w) { const k = all / lum(c.mean([s, c.y0, s + v, c.y1])); scale(c, s, s + v, k); s += v; }
  }
  function scale(c: Canvas, a: number, b: number, k: number) { for (let j = 0; j < c.h; j++) for (let i = Math.round(a * c.ppm); i < Math.min(c.w, Math.round(b * c.ppm)); i++) for (let q = 0; q < 3; q++) c.rgb[(j * c.w + i) * 3 + q] *= k; }
  /** Pulls every cell towards the overall mean by k, which hides large stains and shading. */
  function leftovers(c: Canvas, cw: number, ch: number, k: number) {
    const m = c.mean([c.s0, c.y0, c.s1, c.y1]), nx = Math.round((c.s1 - c.s0) / cw), ny = Math.max(1, Math.round((c.y1 - c.y0) / ch)), g: number[][] = [];
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) g.push(c.mean([c.s0 + i * cw, c.y0 + j * ch, c.s0 + (i + 1) * cw, c.y0 + (j + 1) * ch]));
    for (let j = 0; j < c.h; j++) for (let i = 0; i < c.w; i++) { const [s, y] = c.at(i, j), o = g[Math.min(ny - 1, Math.floor((y - c.y0) / ch)) * nx + Math.min(nx - 1, Math.floor((s - c.s0) / cw))]; for (let q = 0; q < 3; q++) c.rgb[(j * c.w + i) * 3 + q] *= 1 - k + (k * m[q]) / o[q]; }
  }
  function joints(c: Canvas, w: number, h: number, t: number) { for (let j = 0; j < c.h; j++) for (let i = 0; i < c.w; i++) { const [s, y] = c.at(i, j), a = Math.min(s % w, w - (s % w)), b = Math.min(y % h, h - (y % h)); if (Math.min(a, b) < t / 2 + 0.001) for (let q = 0; q < 3; q++) c.rgb[(j * c.w + i) * 3 + q] *= 0.5; } }
}
