/**
 * Building 8304 (Hoban Gardenheim): which photo shows which wall, and what covers the hidden spots.
 * Coordinates: world x and z; heights in metres above Y0. Wall positions come from solving the photo positions.
 */
import { align, Canvas, Photos, pixel, sharp, shot, withoutBranches, type Plane } from './canvas.ts';

export const X = { w: 97.66, r1: 102.63, p2: 108.1, r2: 117.08, p3: 122.29, e: 127.29 }, Z = { p1: 106.61, r1: 104.33, p2: 106.36, r2: 104.31, p3: 106.38, pod: 111.33, shop: 107.4, n: 91.6, ridge: 98.5 };
export const EAVE = 16.04, DECK = 3.6, STOREY = 3.09, PPM = 64, COLS = [98.33, 105.66, 112.51, 119.41], CW = 0.61;
const south = (z: number): Plane => (s, y) => [s, y, z], west = (x: number): Plane => (s, y) => [x, y, s];

export async function walls(p: Photos) {
  // ---- upper front: five wall planes side by side, all measured along x
  const front = new Canvas(97.3, DECK, 127.7, 16.2, PPM);
  { const pl = south(Z.p1), a = await shot(p, '09', pl), b0 = await shot(p, '08', pl), b = await shot(p, '08', pl, align(a, b0, [99.4, 9.4, 102.6, 15.4]));
    await front.paint([97.3, 6.9, X.r1, 16.2], withoutBranches(a, b)); }
  { const pl = south(Z.r1), a = await shot(p, '09', pl), b0 = await shot(p, '08', pl), b = await shot(p, '08', pl, align(a, b0, [104.8, 10.6, 108, 15.8]));
    await front.paint([X.r1, 9.9, X.p2, 16.2], withoutBranches(a, b)); }
  { const pl = south(Z.p2), a = await shot(p, '09', pl), b0 = await shot(p, '11', pl), b = await shot(p, '11', pl, align(a, b0, [112.6, 9.6, 117, 15.6]));
    await front.paint([X.p2, 8.7, 113.2, 16.2], a); await front.paint([112.55, 8.7, X.r2, 16.2], b, 1, 0.1); }
  { const pl = south(Z.r2), b = await shot(p, '12', pl), a0 = await shot(p, '13', pl), a = await shot(p, '13', pl, align(b, a0, [119.6, 10.4, 122.2, 14.4]));
    await front.paint([X.r2, 9.9, X.p3, 16.2], b); await front.paint([X.r2, 9.9, X.p3, 13.6], a, 1, 0.1); }
  { const pl = south(Z.p3), b = await shot(p, '12', pl), a0 = await shot(p, '13', pl), a = await shot(p, '13', pl, align(b, a0, [122.6, 9.4, 127, 15]));
    await front.paint([X.p3, 9.4, 127.7, 16.2], b); await front.paint([X.p3, 9.4, 127.7, 16.2], a); }
  // Next to a projection the photo shows that projection, not the recess behind it: plain wall and the window edge stand in.
  for (const [a, b, w0, w1] of [[X.r1, 104.56, 107.27, 107.86], [X.r2, 118.72, 121.67, 122.12]]) {
    if (a === X.r2) { await front.copy([118.66, 10.46, 119.47, 12.06], 118.66, 13.6); await front.copy([119.5, 15.1, 120.35, 16.2], 118.66, 15.1); }
    const W = w1 - w0; for (let x = a, m = false; x < b - 0.12; x += W, m = !m) await front.copy([w0, 9.9, Math.min(w1, w0 + b - 0.12 - x), 16.2], x, 9.9, m);
    await front.fill([b - 0.1, 10.4, b, 12.02], [236, 232, 220]); await front.fill([b - 0.1, 13.5, b, 15.1], [236, 232, 220]);
  }
  await front.copy([97.3, 10, 99.55, 12.75], 97.3, 10 + STOREY, false, 0.05); // twigs in front of the top storey
  await front.copy([110.4, 12, 113.4, 13.95], 110.4, 12 - STOREY, false, 0.05); await front.copy([113.2, 12.2, 114.1, 12.85], 113.2, 12.2 - STOREY, false, 0.05); // conifer on the terrace
  // The fence hides the lower storeys: the storey above is repeated.
  await front.copy([99.58, 9.97, X.r1, 11.24], 99.58, 6.88, false, 0.03);
  for (const [a, b, y] of [[97.3, X.r1, 6.93], [X.r1, X.p2, 10.04], [X.p2, X.r2, 8.97], [X.r2, X.p3, 10.13], [X.p3, 127.7, 9.44]])
    for (let t = y; t > DECK; t -= STOREY) await front.copy([a, t, b, t + STOREY + 0.03], a, t - STOREY);

  // ---- podium: columns, sign band and fence in one plane; the openings are cut out by the model
  const podium = new Canvas(98.2, -1.4, 127.7, 4.85, PPM), pod = south(Z.pod);
  await podium.paint([98.2, -1.4, 105.7, 4.85], await shot(p, '08', pod)); await podium.paint([105.6, -1.4, 112.5, 4.85], await shot(p, '11', pod)); await podium.paint([112.42, -1.4, 127.7, 4.85], await shot(p, '13', pod));
  // The sign letters stand in front of the wall: straightened on their own plane.
  const signs = south(Z.pod + 0.25); await podium.paint([99, 2.62, 105.6, 3.5], await shot(p, '08', signs), 1, 0.04); await podium.paint([106.35, 2.45, 112.45, 3.45], await shot(p, '11', signs), 1, 0.04); await podium.paint([113.2, 2.5, 119.38, 3.3], await shot(p, '13', signs), 1, 0.04);
  for (let y = -0.95; y > -2; y -= 1.3) await podium.copy([98.33, 0.35, 98.94, 1.65], 98.33, y); // plant tub
  for (const x of COLS.slice(1, 3)) await podium.copy([98.33, -1.4, 98.94, 2.95], x, -1.4); // alarm notice, moving-text sign, clutter
  await podium.copy([112.0, 2, 112.12, 2.8], 112.39, 2);
  await podium.copy([100.1, 2.28, 101.6, 2.62], 103.95, 2.28, false, 0.02); // a person's name

  // Whatever stands in the openings (people, flyers) never leaves this machine.
  COLS.forEach((x, i) => podium.fill([x + CW + 0.02, -1.4, i < 3 ? COLS[i + 1] - 0.02 : 123.9, 1.95], [40, 38, 36]));

  // ---- shop windows behind the arcade
  const shop = new Canvas(98.9, -1.3, 126.4, 2.05, PPM), sh = south(Z.shop), s08 = await shot(p, '08', sh), s11 = await shot(p, '11', sh), s13 = await shot(p, '13', sh);
  await shop.paint([98.9, -1.3, 100.5, 2.05], s08); await shop.paint([103.35, -1.3, 106.6, 2.05], s08); await shop.paint([109.1, -1.3, 117, 2.05], s11); await shop.paint([116.6, -1.3, 124.7, 2.05], s13);
  await shop.copy([98.95, -1.3, 100.5, 2.05], 100.5, -1.3); await shop.copy([103.36, -1.3, 104.36, 2.05], 102.36, -1.3); await shop.copy([103.9, -1.3, 104.36, 2.05], 101.9, -1.3); await shop.copy([110.2, -1.3, 112.7, 2.05], 106.6, -1.3); await shop.copy([121.2, -1.3, 122.95, 2.05], 124.7, -1.3);
  await shop.blur([116.5, 0.18, 119.5, 0.52], 0.12); // mobile number

  // ---- west side of the podium
  const side = new Canvas(106.4, -1.4, 111.4, 4.85, PPM); await side.paint([106.4, -1.4, 111.4, 4.85], await shot(p, '08', west(COLS[0])));
  await side.copy([106.42, -0.05, 107.38, 0.62], 106.42, 0.63); // flyers
  for (let z = 106.42; z < 110.44; z += 0.92) for (let y = 2.02; y < 3.7; y += 0.58) await side.copy([106.42, 1.32, Math.min(107.34, 106.42 + 110.45 - z), 1.32 + Math.min(0.6, 3.72 - y)], z, y); // bicycle shelter
  await side.copy([110.45, 1.5, 111.4, 2.05], 110.45, 2.3);
  await side.fill([107.42, -1.4, 110.42, 1.98], [40, 38, 36]);
  const cone = new Canvas(106.4, 6, 107.9, 8, PPM); await cone.paint([106.4, 6, 107.9, 8], await shot(p, '09', south(109)));
  // ---- side walls of the projections, plain below the fence line
  const wall = async (x: number, id: string, z: number, y: number) => { const c = new Canvas(104.25, DECK, 106.4, 16.2, PPM); await c.paint([104.25, y, z, 16.2], await shot(p, id, west(x))); for (let t = y; t > DECK; t -= 2.6) await c.copy([104.25, t + 0.03, z, t + 2.66], 104.25, t - 2.6); return c; };
  const p2w = await wall(X.p2, '09', 106.4, 10.1), p3w = await wall(X.p3, '13', 106.4, 10.4);

  // ---- west gable, seen almost square on through a long lens
  const im = await p.image('G'), gable = new Canvas(Z.n, -2.2, Z.p1, 19.4, PPM), K = 165.3;
  await gable.paint([Z.n, -2.2, Z.p1, 19.4], (z, y) => { const u = 2652 - (Z.p1 - z) * K, v = 788 + (EAVE - y) * K, o = [0, 0, 0]; let n = 0; for (const i of [-0.8, 0.8]) for (const j of [-0.8, 0.8]) { const c = pixel(im, u + i, v + j); if (c) { n++; for (let q = 0; q < 3; q++) o[q] += c[q]; } } return n ? o.map(c => c / n) : null; });
  // Twigs cover the wall below the lettering. Thin ones are removed; the lower half is rebuilt from clean parts of the same building.
  const a = 93.55, b = 104.5; await gable.clear([a + 0.05, 13.6, 97.4, 16.9], 4); await gable.clear([100.45, 13.6, b - 0.05, 16.4], 4);
  const cream = gable.mean([100.6, 15.1, 103.8, 16.3]), grey = gable.mean([Z.n + 0.05, 14.2, 92.4, 15.4]), dim = (c: number[], k: number) => c.map(v => v * k);
  for (let y = 13.62 - 1.4; y > -2.2 - 1.4; y -= 1.4) for (let z = a, m = false; z < b; z += 3.2, m = !m) await gable.copy([100.6, 14.9, 100.6 + Math.min(3.2, b - z), 16.33], z, y, m);
  // Corner stone: plain slabs with a striped middle, both taken from the podium, matched in brightness.
  const slab = side.mean([106.45, 1.35, 107.3, 1.85]), strip = podium.mean([98.4, 0.4, 98.9, 2.3]);
  const mod = (v: number, m: number) => ((v % m) + m) % m, tone = (c: number[] | null, m: number[], k: number) => c && c.map((v, q) => (v / m[q]) * grey[q] * k);
  for (const [z0, z1, top] of [[Z.n, a, 16.3], [b, Z.p1, 15.55]]) await gable.paint([z0, -2.2, z1, top], (z, y) => { const t = (z - z0) / (z1 - z0); return t > 0.36 && t < 0.66 ? tone(podium.get(98.45 + ((t - 0.36) / 0.3) * 0.42, 0.45 + mod(y, 1.302)), strip, 1.06) : tone(side.get(106.45 + mod(z - z0, 0.85), 1.34 + mod(y, 0.55)), slab, 0.97); }, 2);
  const text = await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="140"><g font-family="Arial Black,Arial" font-weight="900" font-size="104" textLength="280"><text x="14" y="112" fill="#3c3d39">8304</text><text x="8" y="108" fill="#6d7068">8304</text></g></svg>')).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  await gable.paint([97.8, 10.45, 99.95, 11.45], (z, y) => { const i = Math.floor(((z - 97.8) / 2.15) * text.info.width), j = Math.floor(((11.45 - y) / 1) * text.info.height), k = (j * text.info.width + i) * 4, t = text.data[k + 3] / 255; return t < 0.05 ? null : (gable.get(z, y) ?? cream).map((v, q) => v * (1 - t) + text.data[k + q] * t); }, 2);
  const bar = (z0: number, z1: number, y0: number, y1: number, c: number[]) => gable.fill([z0, y0, z1, y1], c);
  for (let y = 9; y > -2.2; y -= 0.53) await bar(a + 0.02, b - 0.02, y, y + 0.016, dim(cream, 0.72));
  for (const y of [9.85, 9.2]) { await bar(94.4, 103.2, y, y + 0.14, dim(cream, 0.94)); await bar(94.4, 103.2, y - 0.05, y, dim(cream, 0.5)); }
  for (const z of [96.4, 98.4, 100.5]) { await bar(z, z + 0.88, 3.1, 8.2, dim(grey, 0.95)); await bar(z, z + 0.88, 8.12, 8.2, dim(grey, 0.45)); await bar(z, z + 0.1, 3.1, 8.2, dim(grey, 0.62)); }
  await bar(96.8, 98.4, -2.2, 1, [44, 42, 40]); await bar(97.55, 97.62, -2.2, 0.95, [120, 116, 108]);
  shop.lift(1.75); side.lift(1.2); podium.lift(1.12); front.lift(1.08); gable.lift(1.08); p2w.lift(1.08); p3w.lift(1.08);
  return { front, podium, shop, side, cone, p2w, p3w, gable };
}
