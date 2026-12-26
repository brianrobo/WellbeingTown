/**
 * Footprint -> extruded volume. Pure functions (no three.js) so they run in a worker.
 * Shape and height come from map data; facade pattern and colour are procedural.
 */
import earcut from 'earcut';
import type { Building, HeightSource } from '../geo/types.ts';
import { signedArea } from '../geo/polygon.ts';

export const FACADES = ['apartment', 'glass', 'low', 'plain'] as const;
export type Facade = (typeof FACADES)[number];
export interface BuildingArrays { facade: Facade; position: Float32Array; normal: Float32Array; uv: Float32Array; color: Float32Array; srcColor: Float32Array; index: Uint32Array }
export interface LabelQuads { position: Float32Array; normal: Float32Array; uv: Float32Array; index: Uint32Array; atlas: ImageBitmap }

/** Facade textures repeat every 8 bays by 8 storeys. */
export const TILE = 8;
type RGB = [number, number, number];
const srgb = (hex: number): RGB => [16, 8, 0].map(s => Math.pow(((hex >> s) & 255) / 255, 2.2)) as RGB;
export const SOURCE_HEX: Record<HeightSource, number> = { 'osm-height': 0x2fa36b, 'osm-levels': 0x58a7e0, overture: 0x8a6fd1, 'est-neighbour': 0xe8b23a, 'est-default': 0xdd6b4d };
const SOURCE = Object.fromEntries(Object.entries(SOURCE_HEX).map(([k, v]) => [k, srgb(v)])) as Record<HeightSource, RGB>;
const PALETTE: Record<string, number[]> = {
  apartment: [0xefe9dd, 0xe9e2d3, 0xf1eee8, 0xe4dccd], house: [0xe3d6c2, 0xc99f82, 0xd8d3c8, 0xb98a6d], commercial: [0xd5d8da, 0xc8c2b8, 0xe0ddd6],
  civic: [0xd9c7ae, 0xcfc9be, 0xc6a78c], other: [0xd6d0c4, 0xc9c4ba, 0xdcd3c3], roof: [0xb8bdc2],
};
const hash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };
/** Buildings of one numbered complex (8701, 8702, ...) share a colour. */
const colourKey = (b: Building) => (/^\d{3,4}$/.test(b.name ?? '') ? b.name!.slice(0, -2) : b.id);

class Buf {
  p: number[] = []; n: number[] = []; u: number[] = []; c: number[] = []; s: number[] = []; i: number[] = [];
  quad(v: number[], n: RGB, u: number[], c: RGB, s: RGB) {
    const k = this.p.length / 3;
    this.p.push(...v); this.u.push(...u);
    for (let q = 0; q < 4; q++) { this.n.push(...n); this.c.push(...c); this.s.push(...s); }
    this.i.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
}

export function buildBuildings(list: Building[]) {
  const bufs = Object.fromEntries(FACADES.map(f => [f, new Buf()])) as Record<Facade, Buf>;
  for (const b of list) {
    if (b.hidden) continue;
    const pal = PALETTE[b.kind], tint = srgb(pal[hash(colourKey(b)) % pal.length]), src = SOURCE[b.hs];
    const roofTint = b.kind === 'house' ? srgb([0x7b5a49, 0x5d6468, 0x6f7a5c][hash(b.id) % 3]) : srgb(b.kind === 'apartment' ? 0x9aa08f : 0xa7a59f);
    const top = b.gMean + b.h, bottom = b.minH > 0 ? b.gMean + b.minH : b.gMin - 1.5;
    const storey = Math.max(2.4, (b.h - b.minH) / Math.max(1, b.levels - Math.round(b.minH / 3)));
    const main: Facade = b.kind === 'apartment' ? 'apartment' : b.kind === 'commercial' ? 'glass' : b.kind === 'roof' ? 'plain' : 'low';
    const rings = b.rings.map((r, i) => (signedArea(r) > 0 === (i === 0) ? r : reverse(r)));
    let longest = 0; eachEdge(rings[0], (_a, _b, _c, _d, L) => { longest = Math.max(longest, L); });
    if (b.kind !== 'roof') for (const r of rings) eachEdge(r, (ax, az, bx, bz, L) => {
      // Gable ends of slab blocks are blank walls in Korean apartment blocks.
      const blank = L < 2.2 || (b.kind === 'apartment' && L < longest * 0.45 && L < 15);
      const f = blank ? 'plain' : main, bay = f === 'glass' ? 3 : 3.4, bays = Math.max(1, Math.round(L / bay)) / TILE;
      const v0 = (bottom - b.gMean) / storey / TILE, v1 = (top - b.gMean) / storey / TILE;
      bufs[f].quad([ax, bottom, az, ax, top, az, bx, top, bz, bx, bottom, bz], [(bz - az) / L, 0, -(bx - ax) / L],
        f === 'plain' ? [0, 0, 0, 0, 0, 0, 0, 0] : [0, v0, 0, v1, bays, v1, bays, v0], tint, src);
    });
    roof(bufs.plain, rings, top, roofTint, src);
    if (b.kind === 'roof') roof(bufs.plain, rings, top - 0.4, roofTint, src, true);
  }
  return FACADES.filter(f => bufs[f].i.length).map((facade): BuildingArrays => {
    const b = bufs[facade];
    return { facade, position: new Float32Array(b.p), normal: new Float32Array(b.n), uv: new Float32Array(b.u), color: new Float32Array(b.c), srcColor: new Float32Array(b.s), index: new Uint32Array(b.i) };
  });
}
function reverse(r: number[]) { const o: number[] = []; for (let i = r.length - 2; i >= 0; i -= 2) o.push(r[i], r[i + 1]); return o; }
function eachEdge(r: number[], f: (ax: number, az: number, bx: number, bz: number, L: number) => void) {
  for (let i = 0; i < r.length; i += 2) {
    const j = (i + 2) % r.length, L = Math.hypot(r[j] - r[i], r[j + 1] - r[i + 1]);
    if (L > 0.05) f(r[i], r[i + 1], r[j], r[j + 1], L);
  }
}
function roof(b: Buf, rings: number[][], y: number, c: RGB, s: RGB, down = false) {
  const flat = rings.flat(), holes: number[] = []; let k = 0;
  rings.forEach((r, i) => { if (i) holes.push(k); k += r.length / 2; });
  const start = b.p.length / 3, t = earcut(flat, holes);
  for (let i = 0; i < flat.length; i += 2) { b.p.push(flat[i], y, flat[i + 1]); b.n.push(0, down ? -1 : 1, 0); b.u.push(0, 0); b.c.push(...c); b.s.push(...s); }
  for (let i = 0; i < t.length; i += 3) {
    const [p, q, r] = [t[i] * 2, t[i + 1] * 2, t[i + 2] * 2];
    const cross = (flat[q] - flat[p]) * (flat[r + 1] - flat[p + 1]) - (flat[q + 1] - flat[p + 1]) * (flat[r] - flat[p]);
    // In x/z a positive area faces down, so those triangles are flipped for a roof.
    const flip = (cross > 0) !== down;
    b.i.push(start + t[i], start + t[i + (flip ? 2 : 1)], start + t[i + (flip ? 1 : 2)]);
  }
}

/** Real building numbers and names from the map, painted high on the walls. */
export function buildLabels(list: Building[]): LabelQuads | null {
  const items = list.filter(b => b.name && !b.part && b.kind !== 'roof').map(b => ({ b, number: /^\d{2,4}(동)?$/.test(b.name!) }));
  if (!items.length) return null;
  const W = 512, CH = 64, cv = new OffscreenCanvas(W, Math.pow(2, Math.ceil(Math.log2(items.length * CH)))), g = cv.getContext('2d')!;
  const p: number[] = [], n: number[] = [], u: number[] = [], idx: number[] = [];
  g.textAlign = 'center'; g.textBaseline = 'middle';
  items.forEach(({ b, number }, row) => {
    const y = row * CH, cw = number ? 160 : W;
    if (!number) { g.fillStyle = '#26323a'; g.fillRect(0, y, W, CH); }
    g.fillStyle = number ? '#3b4a55' : '#ffffff';
    g.font = `bold ${number ? 56 : 40}px "Malgun Gothic","Apple SD Gothic Neo","Noto Sans KR",sans-serif`;
    g.fillText(b.name!, cw / 2, y + CH / 2 + 3, cw - 12);
    const ring = signedArea(b.rings[0]) > 0 ? b.rings[0] : reverse(b.rings[0]);
    const edges: number[][] = [];
    eachEdge(ring, (ax, az, bx, bz, L) => edges.push([ax, az, bx, bz, L]));
    const longest = Math.max(...edges.map(e => e[4])), gables = edges.filter(e => e[4] > 5 && e[4] < Math.min(15, longest * 0.45));
    const pick = (number && gables.length ? gables : edges).sort((a, c) => c[4] - a[4]).slice(0, number ? 3 : 2);
    for (const [ax, az, bx, bz, L] of pick) {
      const w = Math.min(L * 0.85, number ? (b.h > 20 ? 6.5 : 4) : 13), h = (w * CH) / cw, nx = (bz - az) / L, nz = -(bx - ax) / L;
      const cx = (ax + bx) / 2 + nx * 0.12, cz = (az + bz) / 2 + nz * 0.12, dx = ((bx - ax) / L) * w / 2, dz = ((bz - az) / L) * w / 2;
      const t = b.gMean + b.h - (b.h > 8 ? 1.2 : 0.4), k = p.length / 3, u1 = cw / W, v0 = y / cv.height, v1 = (y + CH) / cv.height;
      // Seen from outside, the edge runs right to left.
      p.push(cx - dx, t - h, cz - dz, cx - dx, t, cz - dz, cx + dx, t, cz + dz, cx + dx, t - h, cz + dz);
      u.push(u1, v1, u1, v0, 0, v0, 0, v1);
      for (let q = 0; q < 4; q++) n.push(nx, 0, nz);
      idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
    }
  });
  return { position: new Float32Array(p), normal: new Float32Array(n), uv: new Float32Array(u), index: new Uint32Array(idx), atlas: cv.transferToImageBitmap() };
}
