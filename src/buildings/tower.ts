/**
 * Apartment blocks of a complex with its own look (region file, `complexes`). Outline, storeys and block
 * numbers come from map data. Colours and the design of the end walls come from site photos where the
 * region file says so, otherwise they are guesses; window layout and relief are always estimates.
 */
import type { Building } from '../geo/types.ts';
import { eachEdge, isGable, NO_UV, srgb, TILE, wallTools, type Bufs, type Facade, type RGB } from './shape.ts';

export function buildTower(bufs: Bufs, b: Building, rings: number[][], src: RGB) {
  const look = b.look!, wallC = srgb(look.wall), stoneC = srgb(look.stone), accent = srgb(look.accent ?? look.stone), dark = srgb(look.dark ?? look.stone), side = srgb(look.side ?? look.wall), slab = wallC.map(v => v * 0.86) as RGB;
  const top = b.gMean + b.h, deck = top - 0.9, base = b.gMean + b.minH, low = b.minH > 0 ? base : b.gMin - 1.5, floors = Math.max(1, b.levels), fh = (deck - base) / floors, stoneTop = b.minH > 0 ? base : base + fh * Math.min(look.stoneFloors ?? 2, Math.max(1, floors - 2));
  for (const r of rings) eachEdge(r, (ax, az, bx, bz, L) => {
    const { n, wall: raw, box, at } = wallTools(bufs, src, ax, az, bx, bz, L), v = (y: number) => (y - base) / fh / TILE;
    const plain = (s0: number, s1: number, y0: number, y1: number, c: RGB) => { if (y1 > y0 && s1 > s0) raw('plain', s0, s1, y0, y1, c, 0, 0, 0, 0); }, stone = (s0: number, s1: number, y0: number, y1: number) => { if (y1 > y0 && s1 > s0) raw('stone', s0, s1, y0, y1, stoneC, s0 / 8, s1 / 8, y0 / 8, y1 / 8); };
    const windows = (f: Facade, s0: number, s1: number, y0: number, y1: number, c: RGB, bays: number, o = 0) => { if (y1 > y0) raw(f, s0, s1, y0, y1, c, 0, bays / TILE, v(y0), v(y1), o); };
    stone(0, L, low, base);
    if (L < 2.2) { stone(0, L, base, stoneTop); plain(0, L, stoneTop, deck, side); }
    else if (isGable(r, ax, az, bx, bz, L)) {
      stone(0, L, base, stoneTop); const c = L / 2;
      if (look.ends === 'glazed' && L > 6) {
        // Hanyang Sujain: a tall column of living-room windows, a navy fin on one edge, a grey fin with the number beside it.
        plain(0, L - 3, stoneTop, deck, wallC); plain(L - 3, L, stoneTop, deck, side); windows('band', 0.9, L - 3.1, stoneTop, deck - fh * 0.15, wallC, 1, 0.02);
        box(0, 0.7, 0, 0.35, base, top + 0.2, side); box(L - 1.1, L, 0, 0.4, base, top + 0.2, accent); box(L - 3, L - 2.75, 0, 0.3, base, top + 0.2, side);
      } else if (look.ends === 'stripes') {
        // Hoban Verdium Trael: white wall between two orange corner bands, cut by white lines and browner towards the top.
        plain(0, L, stoneTop, deck, wallC); const w = Math.min(1.9, L * 0.17), h = deck - stoneTop;
        for (const s of [0, L - w]) { box(s, s + w, 0, 0.1, base, base + h * 0.62, accent); box(s, s + w, 0, 0.1, base + h * 0.62, deck, dark); for (let k = 0; k < 7; k++) { const y = base + h * 0.7 + k * 1.05; if (y < deck - 0.6) box(s - 0.01, s + w + 0.01, 0, 0.13, y, y + 0.4, wallC); } for (let k = 0; k < 3; k++) box(s - 0.01, s + w + 0.01, 0, 0.13, base + fh + k * 0.9, base + fh + k * 0.9 + 0.35, wallC); }
      } else if (look.ends === 'plain' || floors < 4) plain(0, L, stoneTop, deck, wallC);
      else {
        // Guess: a column of small windows and one coloured band.
        const w = Math.min(1.7, L * 0.2), y = deck - fh * 1.4; plain(0, c - w, stoneTop, deck, wallC); plain(c + w, L, stoneTop, deck, wallC); windows('low', c - w, c + w, stoneTop, y, wallC, 1); plain(c - w, c + w, y, deck, wallC); if (L > 6) box(L * 0.08, L * 0.24, 0, 0.08, stoneTop, deck - fh * 1.6, accent);
      }
    } else {
      const living = n[2] + 0.2 * n[0] > 0.1, face: Facade = look.grid ? 'grid' : living ? 'tower' : 'low', bays = Math.max(1, Math.round(L / 3.4));
      windows(face, 0, L, base, stoneTop, stoneC, bays); windows(face, 0, L, stoneTop, deck, wallC, bays);
      if (!look.grid) for (let f = 1; f <= floors; f++) { const y = base + f * fh; if (living) box(0, L, 0, 0.14, y - 0.12, y + 0.06, slab); }
      if (living && L > 8) {
        // Piers between homes, on the bay grid of the windows; dark slots where the photos show them.
        const homes = Math.max(1, Math.round(bays / 4)), step = Math.round(bays / homes) * (L / bays), hw = look.slots ? 0.55 : 0.28;
        for (let k = look.slots && homes > 1 ? 1 : 0; k <= homes; k++) { const s = k === homes ? L - hw : Math.min(L - hw, Math.max(hw, k * step)); box(s - hw, s + hw, 0, look.slots ? 0.18 : 0.32, base, look.slots ? top : deck, look.slots ? dark : look.pier === false ? wallC : accent); }
      } else if (!living && L > 10) {
        // Stairwells step out of the rear wall, one for every two homes.
        const cores = Math.max(1, Math.round(L / 26)), step = L / cores;
        for (let k = 0; k < cores; k++) { const c = (k + 0.5) * step; box(c - 1.6, c + 1.6, 0, 0.5, base, deck + 2.6, side); windows('low', c - 1.5, c + 1.5, base, deck - fh * 0.2, side, 1, 0.52); if (look.slots) box(c + 1.7, c + 2.7, 0, 0.12, base, top, dark); }
      }
    }
    plain(0, L, deck, top, look.slots ? side : wallC); box(-0.1, L + 0.1, -0.25, 0.22, top - 0.02, top + 0.14, slab);
    const [p, q] = [at(0, -0.2), at(L, -0.2)]; bufs.plain.quad([q[0], deck, q[1], q[0], top, q[1], p[0], top, p[1], p[0], deck, p[1]], [-n[0], 0, -n[2]], NO_UV, wallC, src);
  });
}
