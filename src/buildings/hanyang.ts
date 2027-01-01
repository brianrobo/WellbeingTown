/**
 * Hanyang Sujain (82xx), after site photos of block 8204 taken from the street to its west. Seen there: the
 * west end wall, the stair tower, the street side of the lower wing, the dark walls where the front steps
 * back and the metal roof edge. Walls out of sight of that street repeat what was seen and are estimates,
 * as is the use of the same design on blocks 8201 to 8203.
 */
import type { Building } from '../geo/types.ts';
import { eachEdge, isGable, NO_UV, srgb, TILE, wallTools, type Bufs, type RGB } from './shape.ts';

export type Part = 'end' | 'navy' | 'stairs' | 'return' | 'corner' | 'front' | 'rear' | 'bit';
interface Edge { ax: number; az: number; bx: number; bz: number; L: number; part: Part }
/** How much a direction points to the rear (north) side of the blocks. */
const rearness = (x: number, z: number) => -(z + 0.2 * x);
/** True if the rear corner of a wall, where the navy edge is, lies at its end rather than its start. */
export const rearAtEnd = (ax: number, az: number, bx: number, bz: number) => rearness(bx - ax, bz - az) > 0;

/** What each wall of an outline (area positive, as in eachEdge) is, told from its length, direction and neighbours. */
export function partsOf(r: number[]): Edge[] {
  const e: Edge[] = []; eachEdge(r, (ax, az, bx, bz, L) => e.push({ ax, az, bx, bz, L, part: 'bit' }));
  const at = (i: number) => e[(i + e.length) % e.length], front = (q: Edge) => rearness((q.bz - q.az) / q.L, -(q.bx - q.ax) / q.L) < -0.1, gable = (q: Edge) => isGable(r, q.ax, q.az, q.bx, q.bz, q.L);
  e.forEach((q, i) => {
    const near = [at(i - 1), at(i + 1)];
    q.part = gable(q) && q.L > 6 ? 'end' : gable(q) && q.L > 3.2 && near.some(v => v.L < 1.5 && v.L > 1) ? 'navy'
      : !front(q) && !gable(q) && q.L > 6.8 && q.L < 7.6 && near.every(v => v.L > 3 && v.L < 4.2) ? 'stairs'
      : q.L > 1.5 && q.L < 3 ? 'return' : q.L < 2.2 ? 'bit' : front(q) ? 'front' : 'rear';
  });
  e.forEach((q, i) => { const near = [at(i - 1), at(i + 1)]; if (q.part === 'front' && q.L < 6 && near.some(v => v.part === 'end')) q.part = 'corner'; if (q.part === 'bit' && near.every(v => v.part === 'navy')) q.part = 'navy'; });
  return e;
}

export function buildHanyang(bufs: Bufs, b: Building, rings: number[][], src: RGB) {
  const look = b.look!, white = srgb(look.wall), stoneC = srgb(look.stone), navy = srgb(look.accent!), dark = srgb(look.dark!), strip = srgb(look.side!);
  const panel = srgb(0xdfe3e9), charcoal = srgb(0x62656d), metal = srgb(0x868e96), vent = srgb(0x4a5359), frame = srgb(0xe6e9ea), shade = (c: RGB, k: number) => c.map(v => v * k) as RGB;
  const top = b.gMean + b.h, deck = top - 0.9, base = b.gMean + b.minH, low = b.minH > 0 ? base : b.gMin - 1.5, floors = Math.max(1, b.levels), fh = (deck - base) / floors, based = Math.min(look.stoneFloors ?? 2, Math.max(1, floors - 2)), stoneTop = base + fh * based, Y = (f: number) => base + f * fh;
  for (const r of rings) partsOf(r).forEach(({ ax, az, bx, bz, L, part }, i, all) => {
    const before = all[(i + all.length - 1) % all.length].part, after = all[(i + 1) % all.length].part, { n, wall, box, at } = wallTools(bufs, src, ax, az, bx, bz, L);
    const plain = (s0: number, s1: number, y0: number, y1: number, c: RGB, o = 0) => { if (y1 > y0 && s1 > s0) wall('plain', s0, s1, y0, y1, c, 0, 0, 0, 0, o); }, stone = (s0: number, s1: number, y0: number, y1: number, o = 0) => { if (y1 > y0) wall('stone', s0, s1, y0, y1, stoneC, s0 / 8, s1 / 8, y0 / 8, y1 / 8, o); };
    /** One framed window: the pane is cut out of a drawn facade, so that it lights up at night like the others. */
    const pane = (s0: number, s1: number, f: number, a: number, e: number, o: number, k = 0) => {
      const y0 = Y(f + a), y1 = Y(f + e), u = (f * 3 + k) % TILE; plain(s0 - 0.07, s1 + 0.07, y0 - 0.07, y1 + 0.07, frame, o + 0.05);
      wall('band', s0, s1, y0, y1, white, (u + 0.1) / TILE, (u + 0.9) / TILE, (f + 0.42) / TILE, (f + 0.78) / TILE, o + 0.1);
    };
    const joints = (s0: number, s1: number, c: RGB, o = 0, to = floors) => { for (let f = based + 1; f < to; f++) plain(s0, s1, Y(f) - 0.03, Y(f) + 0.03, shade(c, 0.78), o + 0.04); };
    /** Dark metal roof edge on short posts, clear of the wall. */
    const coping = (s0: number, s1: number, y = top + 0.75) => { box(s0, s1, -0.7, 0.5, y, y + 0.3, metal); const k = Math.max(1, Math.round((s1 - s0) / 3.4)); for (let i = 0; i <= k; i++) { const s = s0 + 0.15 + ((s1 - s0 - 0.3) * i) / k; box(s - 0.09, s + 0.09, -0.5, -0.3, top - 0.05, y, metal); } };
    // Distances from the rear corner of this wall, whichever way it runs.
    const turn = rearAtEnd(ax, az, bx, bz), m = (a: number, e: number): [number, number] => turn ? [L - e, L - a] : [a, e];
    stone(0, L, low, base); if (b.minH <= 0) stone(0, L, base, stoneTop); const up = b.minH > 0 ? base : stoneTop;
    /** Storeys f to to without their outer wall: a room-deep hole, with a window at the back where there is one. */
    const recess = ([s0, s1]: [number, number], f: number, to: number, c: RGB, sill: number, lintel: number, back: number, window: boolean) => {
      const y0 = Y(f + sill), y1 = Y(to - lintel), D = -1.3, [p, q, w, k] = [at(s0, 0), at(s0, D), at(s1, D), at(s1, 0)], t = [(bx - ax) / L, (bz - az) / L], dim = shade(c, 0.5), quad = (v: number[][], ya: number[], nn: RGB, cc: RGB) => bufs.plain.quad(v.flatMap((g, i) => [g[0], ya[i], g[1]]), nn, NO_UV, cc, src);
      plain(s0, s1, Y(f), y0, c); plain(s0, s1, y1, Y(to), c); plain(s0, s1, y0, y1, shade(c, back), D); if (window) pane(s0 + 0.15, s1 - 0.15, f, 0.38, 0.72, D);
      quad([p, p, q, q], [y0, y1, y1, y0], [t[0], 0, t[1]], dim); quad([w, w, k, k], [y0, y1, y1, y0], [-t[0], 0, -t[1]], dim); quad([p, k, w, q], [y1, y1, y1, y1], [0, -1, 0], shade(c, 0.14)); quad([q, w, k, p], [y0, y0, y0, y0], [0, 1, 0], dim);
    };
    // The parapet as seen from the roof.
    // At an inward corner it runs on to meet its neighbour.
    const inward = (p: Edge, q: Edge) => (p.bx - p.ax) * (q.bz - q.az) - (p.bz - p.az) * (q.bx - q.ax) < 0 ? 0.2 : 0, here = all[i], [p0, p1] = [at(-inward(all[(i + all.length - 1) % all.length], here), -0.2), at(L + inward(here, all[(i + 1) % all.length]), -0.2)]; bufs.plain.quad([p1[0], deck, p1[1], p1[0], top, p1[1], p0[0], top, p0[1], p0[0], deck, p0[1]], [-n[0], 0, -n[2]], NO_UV, white, src); bufs.plain.quad([ax, top, az, p0[0], top, p0[1], p1[0], top, p1[1], bx, top, bz], [0, 1, 0], NO_UV, white, src);
    const tall = floors > based + 6, gap = floors - 4;
    if (part === 'end') {
      // From the rear corner: navy fin, pale panel with the number, blue-grey strip, windows, white pier, blue-grey corner.
      const a1 = 0.95, a2 = Math.min(2.5, L * 0.33), a3 = a2 + 0.55, a5 = L - 1.05, a4 = a5 - 0.75, P = (a: number, e: number, o0: number, o1: number, y0: number, y1: number, c: RGB) => { const [s0, s1] = m(a, e); box(s0, s1, o0, o1, y0, y1, c); }, W = (a: number, e: number, y0: number, y1: number, c: RGB, o = 0) => { const [s0, s1] = m(a, e); plain(s0, s1, y0, y1, c, o); };
      W(0, a2, up, top, panel); joints(...m(a1, a2), panel); P(-0.1, a1, -0.4, 0.4, up, top - 0.5, navy); W(a2, a3, up, top, strip); W(a4, L, up, top, strip);
      P(a4, a5, 0, 0.35, up, top + 0.7, white); P(a5, L + 0.05, -0.3, 0.12, up, top + 0.1, strip);
      const wide = Math.min(a4 - a3 - 0.3, 4.2), mid = (a3 + a4) / 2, w0 = mid - wide / 2, w1 = mid + wide / 2;
      for (let f = 0; f < floors; f++) {
        const inFrame = tall && f > gap, o = inFrame ? 0.12 : 0; if (tall && f === gap) { recess(m(a3, a4), f, f + 1, white, 0.3, 0.22, 0.5, true); continue; }
        if (f >= based) W(a3, a4, Y(f), Y(f + 1), white, o); const [s0, s1] = m(w0, w1); pane(s0, s1, f, 0.37, 0.72, o); W(w0, w0 + wide * 0.34, Y(f + 0.37), Y(f + 0.72), vent, o + 0.14); W(w0 + wide * 0.34, w0 + wide * 0.34 + 0.06, Y(f + 0.37), Y(f + 0.72), frame, o + 0.16);
      }
      joints(...m(a3, a4), white, 0, tall ? gap : floors);
      if (tall) {
        // The frame round the three top storeys, and the long fin beside the number.
        P(a2 - 0.05, a2 + 0.45, 0, 0.5, Y(gap + 1) - 0.3, top + 0.6, shade(strip, 0.86)); P(a4 - 0.38, a4 + 0.05, 0, 0.55, Y(gap + 1) + 0.25, top + 0.7, white); P(a3 - 0.1, a4, 0, 0.35, Y(gap + 1) - 0.22 * fh, Y(gap + 1) + 0.12, white);
      }
      P(a3 - 0.1, a4, -0.3, 0.55, Y(floors - 0.16), top + 0.7, white); coping(...m(0, a2 + 0.3)); P(a5 - 0.1, L + 0.3, -0.9, 0.5, top + 1.5, top + 1.8, metal); P(a5 + 0.3, a5 + 0.5, -0.5, -0.3, top, top + 1.5, metal); return;
    }
    if (part === 'navy') { plain(0, L, up, top - 0.4, navy); joints(0, L, navy); box(0, L, -0.3, 0.02, top - 0.4, top - 0.3, shade(navy, 0.8)); coping(0, L); return; }
    if (part === 'return') { plain(0, L, up, top, dark); joints(0, L, dark); coping(0, L); return; }
    if (part === 'bit') { plain(0, L, up, top, white); coping(0, L); return; }
    if (part === 'stairs') {
      // Rises two storeys above the roof, with a slit of glass under the cap that turns down beside the windows.
      const high = top + 2.2 * fh, S = (a: number, e: number): [number, number] => turn ? [L - e, L - a] : [a, e]; plain(0, L, up, deck, strip); box(0, L, -4.5, 0.02, deck, high, strip); joints(0, L, strip, 0.02, floors + 2);
      for (let f = 0; f < floors + 1; f++) { const [s0, s1] = S(1.6, 3.2); pane(s0, s1, f, 0.3, 0.85, 0.02, 1); plain(...S(2.62, 2.7), Y(f + 0.3), Y(f + 0.85), frame, 0.17); }
      const glass = srgb(0x4f6a6c); plain(...S(0.15, 4.45), high - 0.75, high - 0.25, glass, 0.06); plain(...S(4.05, 4.45), high - 5.2 * fh, high - 0.25, glass, 0.06); for (let y = high - 1.35; y > high - 5.2 * fh; y -= 0.6) plain(...S(4.05, 4.45), y - 0.04, y + 0.04, frame, 0.09); for (let s = 0.85; s < 4; s += 0.8) plain(...S(s - 0.04, s + 0.04), high - 0.75, high - 0.25, frame, 0.09);
      box(-0.3, L + 0.3, -4.8, 0.45, high - 0.2, high + 0.7, panel); return;
    }
    if (part === 'corner') {
      // Living-room bay beside the corner: glass with a guard on every storey, under an arched roof edge. Below the top storey
      // the bay is open over two storeys.
      const C = (a: number, e: number): [number, number] => before === 'end' ? [a, e] : [L - e, L - a];
      for (let f = 0; f < floors; f++) {
        if (tall && f === floors - 2) continue;
        if (tall && f === floors - 3) { const c = shade(white, 0.94); plain(...C(0, 0.95), Y(f), Y(f + 2), c); plain(...C(L - 0.45, L), Y(f), Y(f + 2), c); recess(C(0.95, L - 0.45), f, f + 2, c, 0.35, 0.12, 0.8, false); continue; }
        if (f >= based) plain(0, L, Y(f), Y(f + 1), shade(white, 0.94)); const [s0, s1] = C(0.95, L - 0.45); pane(s0, s1, f, 0.16, 0.84, 0, 2); plain(s0, s1, Y(f + 0.14), Y(f + 0.44), srgb(0xb9c4c6), 0.15); plain(s0, s1, Y(f + 0.44), Y(f + 0.47), metal, 0.18);
      }
      plain(...C(0, 0.75), up, top, strip, 0.05); joints(0, L, white, 0, tall ? floors - 2 : floors); if (tall) plain(0, L, Y(floors - 1) - 0.03, Y(floors - 1) + 0.03, shade(white, 0.78), 0.04); plain(0, L, deck, top, white);
      for (let i = 0; i < 6; i++) { const y = (k: number) => top + 1.5 - 0.75 * (k / 6) ** 2, [s0, s1] = C((L * i) / 6, (L * (i + 1)) / 6); box(s0, s1, -0.9, 0.5, y(i + 1), y(i) + 0.3, metal); } return;
    }
    if (part === 'front') {
      const bays = Math.max(1, Math.round(L / 3.2)), w = L / bays; plain(0, L, up, top, white); joints(0, L, white);
      for (let k = 0; k < bays; k++) { const big = k % 2 === 0; for (let f = 0; f < floors; f++) { const s0 = k * w + (big ? 0.35 : 0.65), s1 = (k + 1) * w - (big ? 0.35 : 0.65); pane(s0, s1, f, big ? 0.2 : 0.36, 0.84, 0, k); plain((s0 + s1) / 2 - 0.04, (s0 + s1) / 2 + 0.04, Y(f + (big ? 0.2 : 0.36)), Y(f + 0.84), frame, 0.13); if (big) { plain(s0, s1, Y(f + 0.18), Y(f + 0.46), srgb(0xb9c4c6), 0.15); plain(s0, s1, Y(f + 0.46), Y(f + 0.49), frame, 0.18); } } }
      coping(0, L); return;
    }
    // Rear and street side of the wings. From the navy edge: small windows, a service bay with a louvre, a charcoal strip, bedrooms.
    const wing = (before === 'navy' || after === 'navy') && L > 9, unit = wing ? L : Math.max(6, L / Math.max(1, Math.round(L / 10.5))), homes = Math.max(1, Math.round(L / unit)), K = (L / homes) / 12.8; plain(0, L, up, top, panel); joints(0, L, panel);
    if (L < 7) { const w = Math.min(0.7, L / 4); for (let f = 0; f < floors; f++) pane(L / 2 - w, L / 2 + w, f, 0.36, 0.76, 0, 2); coping(0, L); return; }
    for (let h = 0; h < homes; h++) {
      const Q = (a: number, e: number): [number, number] => m(h * (L / homes) + a * K, h * (L / homes) + e * K); if (wing) { plain(...Q(0, 2.3), up, top, navy, 0.05); } plain(...Q(7.45, 9.6), up, top, charcoal, 0.05);
      for (let f = 0; f < floors; f++) {
        if (wing) pane(...Q(1.5, 2.15), f, 0.4, 0.74, 0.05, 1); pane(...Q(2.65, 3.45), f, 0.36, 0.78, 0, 2); plain(...Q(3.85, 4.6), Y(f + 0.06), Y(f + 0.9), shade(srgb(0xd9d3c4), (f * 5 + h) % 3 ? 1 : 0.72), 0.05); pane(...Q(5.5, 6.9), f, 0.5, 0.67, 0, 3);
        pane(...Q(7.65, 8.45), f, 0.42, 0.76, 0.05, 4); const [s0, s1] = Q(9.95, 11.2); pane(s0, s1, f, 0.12, 0.84, 0, 5); plain(s0, s1, Y(f + 0.42), Y(f + 0.45), frame, 0.18); plain(s0, s1, Y(f + 0.12), Y(f + 0.42), shade(metal, 1.3), 0.15);
      }
    }
    coping(0, L);
  });
}
