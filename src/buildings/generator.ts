/**
 * Footprint -> extruded volume. Pure functions (no three.js) so they run in a worker.
 * Shape and height come from map data; facade pattern and colour are procedural.
 */
import earcut from 'earcut';
import type { Building, HeightSource, Prop } from '../geo/types.ts';
import { eachEdge, FACADES, SHOP, Buf, hash, isGable, reverse, srgb, TILE, wallTone, type Facade, type RGB } from './shape.ts';
import { buildCommon } from './common.ts';
import { buildTerrace } from './terrace.ts';
import { buildTower } from './tower.ts';
import { buildHanyang, rearAtEnd } from './hanyang.ts';
import { buildVilla } from './villa.ts';
import { buildProps } from './props.ts';
import { bounds, centroid, closestOnSegment, inPolygon, signedArea } from '../geo/polygon.ts';

export interface BuildingArrays { facade: Facade; position: Float32Array; normal: Float32Array; uv: Float32Array; color: Float32Array; srcColor: Float32Array; index: Uint32Array }
export interface LabelQuads { position: Float32Array; normal: Float32Array; uv: Float32Array; index: Uint32Array; atlas: ImageBitmap }

export const SOURCE_HEX: Record<HeightSource, number> = { 'osm-height': 0x2fa36b, 'osm-levels': 0x58a7e0, overture: 0x8a6fd1, published: 0x3fb7b0, register: 0x2f8f9e, counted: 0xc56fb0, 'est-neighbour': 0xe8b23a, 'est-default': 0xdd6b4d };
const SOURCE = Object.fromEntries(Object.entries(SOURCE_HEX).map(([k, v]) => [k, srgb(v)])) as Record<HeightSource, RGB>;
/** Buildings of one numbered complex (8701, 8702, ...) share a colour. */
const colourKey = (b: Building) => (/^\d{3,4}$/.test(b.name ?? '') ? b.name!.slice(0, -2) : b.id);

export function buildBuildings(list: Building[], props: Prop[] = [], ground: (x: number, z: number) => number = () => 0) {
  const bufs = Object.fromEntries(FACADES.map(f => [f, new Buf()])) as Record<Facade, Buf>;
  for (const b of list) {
    if (b.hidden || b.photo) continue;
    const tint = srgb(b.look?.wall ?? wallTone(b)), src = SOURCE[b.hs];
    const roofTint = b.kind === 'house' ? srgb([0x7b5a49, 0x5d6468, 0x6f7a5c][hash(b.id) % 3]) : srgb(b.kind === 'apartment' ? 0x9aa08f : 0xa7a59f);
    const top = b.gMean + b.h, bottom = b.minH > 0 ? b.gMean + b.minH : b.gMin - 1.5;
    const storey = Math.max(2.4, (b.h - b.minH) / Math.max(1, b.levels - Math.round(b.minH / 3)));
    const main: Facade = b.kind === 'apartment' ? 'apartment' : b.kind === 'commercial' ? 'glass' : b.kind === 'roof' ? 'plain' : 'low';
    const rings = b.rings.map((r, i) => (signedArea(r) > 0 === (i === 0) ? r : reverse(r)));
    const high = b.h - b.minH > 7 && !b.part && b.kind !== 'house', deck = high ? top - 0.9 : top, accent = srgb([0xb9a58c, 0x8e9aa3, 0xa8907f, 0x9aa28f][hash(colourKey(b)) >> 3 & 3]);
    const mixed = (k: number): RGB => [0, 1, 2].map(i => tint[i] * (1 - k) + accent[i] * k) as RGB, low = mixed(0.75), gable = mixed(0.3);
    if (b.look?.type === 'villa') { buildVilla(bufs, b, rings, src); roof(bufs.plain, rings, top - 1.25, roofTint, src); continue; }
    // Stand-ins far away carry no map id and keep the plain volume.
    if (!b.look && !b.part && b.id.includes('/') && b.kind !== 'roof' && b.kind !== 'apartment') { if (buildCommon(bufs, b, rings, src)) continue; }
    else if (b.look?.type === 'terrace') buildTerrace(bufs, b, rings, src);
    else if (b.look?.type === 'tower' && b.h - b.minH > 7) (b.look.ends === 'glazed' ? buildHanyang : buildTower)(bufs, b, rings, src);
    else if (b.kind !== 'roof') for (const r of rings) eachEdge(r, (ax, az, bx, bz, L) => {
      // Gable ends of slab blocks are blank walls in Korean apartment blocks.
      const blank = L < 2.2 || (b.kind === 'apartment' && isGable(r, ax, az, bx, bz, L));
      const f = blank ? 'plain' : main, bay = f === 'glass' ? 3 : 3.4, bays = Math.max(1, Math.round(L / bay)), nrm: RGB = [(bz - az) / L, 0, -(bx - ax) / L];
      /** Wall piece between fractions s..t of the edge and heights y0..y1. */
      const wall = (face: Facade, s: number, t: number, y0: number, y1: number, c: RGB, nb = bays) => {
        const x0 = ax + (bx - ax) * s, z0 = az + (bz - az) * s, x1 = ax + (bx - ax) * t, z1 = az + (bz - az) * t, v = (y: number) => face === 'shop' ? (y - b.gMean) / SHOP : (y - b.gMean) / storey / TILE;
        bufs[face].quad([x0, y0, z0, x0, y1, z0, x1, y1, z1, x1, y0, z1], nrm, face === 'plain' ? [0, 0, 0, 0, 0, 0, 0, 0] : [0, v(y0), 0, v(y1), nb / TILE, v(y1), nb / TILE, v(y0)], c, src);
      };
      const shop = b.kind === 'commercial' && b.minH === 0 && b.h > 5 && L > 3, stone = b.kind === 'apartment' && b.minH === 0 && b.levels >= 6 ? b.gMean + storey * 2 : bottom, foot = shop ? b.gMean + SHOP : stone, lid = high ? top - 0.9 : top;
      if (shop) wall('shop', 0, 1, bottom, foot, [0.9, 0.9, 0.9]); else if (stone > bottom) wall(f, 0, 1, bottom, stone, low);
      if (blank && L > 8 && b.levels >= 6) {
        // Wide gables carry one column of stairwell windows below the block number.
        const w = 1.7 / L, y = top - storey * 2.2; wall('plain', 0, 0.5 - w, foot, y, gable); wall('low', 0.5 - w, 0.5 + w, foot, y, gable, 1); wall('plain', 0.5 + w, 1, foot, y, gable); wall('plain', 0, 1, y, lid, gable);
      } else wall(f, 0, 1, foot, lid, blank && b.kind === 'apartment' ? gable : tint);
      if (high) {
        wall('plain', 0, 1, lid, top, mixed(0.5)); const k = [ax - nrm[0] * 0.2, az - nrm[2] * 0.2, bx - nrm[0] * 0.2, bz - nrm[2] * 0.2];
        bufs.plain.quad([k[2], deck, k[3], k[2], top, k[3], k[0], top, k[1], k[0], deck, k[1]], [-nrm[0], 0, -nrm[2]], [0, 0, 0, 0, 0, 0, 0, 0], roofTint, src); bufs.plain.quad([ax, top, az, k[0], top, k[1], k[2], top, k[3], bx, top, bz], [0, 1, 0], [0, 0, 0, 0, 0, 0, 0, 0], mixed(0.5), src);
      }
    });
    roof(bufs.plain, rings, b.look?.type === 'tower' && b.h - b.minH > 7 ? top - 0.9 : deck, roofTint, src);
    if (high && b.id.includes('/') && !b.look?.attics) plant(bufs.plain, b, rings, deck, mixed(0.4), src);
    if (b.kind === 'roof') roof(bufs.plain, rings, top - 0.4, roofTint, src, true);
  }
  buildProps(bufs, props, ground, SOURCE['est-default']);
  return FACADES.filter(f => bufs[f].i.length).map((facade): BuildingArrays => {
    const b = bufs[facade];
    return { facade, position: new Float32Array(b.p), normal: new Float32Array(b.n), uv: new Float32Array(b.u), color: new Float32Array(b.c), srcColor: new Float32Array(b.s), index: new Uint32Array(b.i) };
  });
}
/** Lift machine rooms or cooling units: a procedural roofline, not surveyed. */
function plant(buf: Buf, b: Building, rings: number[][], y: number, c: RGB, s: RGB) {
  const r = rings[0], q = bounds(r), room = (x: number, z: number) => { let d = Infinity; for (const g of rings) for (let i = 0, j = g.length - 2; i < g.length; j = i, i += 2) d = Math.min(d, closestOnSegment(x, z, g[j], g[j + 1], g[i], g[i + 1]).d); return d; };
  let ux = 1, uz = 0, best = 0; eachEdge(r, (ax, az, bx, bz, L) => { if (L > best) { best = L; ux = (bx - ax) / L; uz = (bz - az) / L; } });
  const spots: [number, number, number][] = [], m = centroid(r); let k = hash(b.id);
  for (let i = 0; i < 40; i++) { k = Math.imul(k ^ (k >>> 13), 1540483477) >>> 0; const x = i ? q.x0 + ((k & 1023) / 1023) * (q.x1 - q.x0) : m.x, z = i ? q.z0 + (((k >>> 10) & 1023) / 1023) * (q.z1 - q.z0) : m.z; if (inPolygon(x, z, rings)) spots.push([x, z, room(x, z)]); }
  spots.sort((a, e) => e[2] - a[2]); const used: [number, number][] = [];
  for (const [x, z, d] of spots) {
    if (used.length >= (b.kind === 'apartment' ? Math.min(3, Math.ceil(best / 28)) : 2) || d < 2) break; if (used.some(([a, e]) => Math.hypot(a - x, e - z) < 14)) continue; used.push([x, z]);
    const big = b.kind === 'apartment' && b.look?.type !== 'terrace' && b.levels > 6, hw = Math.min(d * 0.7, big ? 3 : 1.8), hd = Math.min(d * 0.7, big ? 2.4 : 1.2), hh = big ? 3.6 : 1.7;
    const at = (i: number, j: number) => [x + ux * hw * i - uz * hd * j, z + uz * hw * i + ux * hd * j], ring = [...at(-1, -1), ...at(1, -1), ...at(1, 1), ...at(-1, 1)], o = signedArea(ring) > 0 ? ring : reverse(ring);
    eachEdge(o, (ax, az, bx, bz, L) => buf.quad([ax, y, az, ax, y + hh, az, bx, y + hh, bz, bx, y, bz], [(bz - az) / L, 0, -(bx - ax) / L], [0, 0, 0, 0, 0, 0, 0, 0], c, s)); roof(buf, [o], y + hh, c, s);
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
export function buildLabels(list: Building[], props: Prop[] = [], ground: (x: number, z: number) => number = () => 0): LabelQuads | null {
  const items = list.filter(b => b.name && !b.part && !b.photo && b.kind !== 'roof').map(b => ({ b, text: b.name!, number: /^\d{2,4}(동)?$/.test(b.name!), shop: null as [string, number, number] | null, prop: null as Prop | null }));
  // Mapped shops get their own name on the sign band.
  for (const b of list) if (!b.photo) for (const shop of b.street?.shops ?? []) items.push({ b, text: shop[0], number: false, shop, prop: null });
  for (const prop of props) if (prop.text) items.push({ b: list[0], text: prop.text, number: false, shop: null, prop });
  if (!items.length) return null;
  const W = 512, CH = 64, cv = new OffscreenCanvas(W, Math.pow(2, Math.ceil(Math.log2(items.length * CH)))), g = cv.getContext('2d')!;
  const p: number[] = [], n: number[] = [], u: number[] = [], idx: number[] = [];
  g.textAlign = 'center'; g.textBaseline = 'middle';
  items.forEach(({ b, text, number, shop, prop }, row) => {
    const y = row * CH, cw = number ? 160 : W;
    if (!number && !prop) { g.fillStyle = '#26323a'; g.fillRect(0, y, W, CH); }
    g.fillStyle = number ? '#3b4a55' : prop ? '#d8d2c4' : '#ffffff';
    g.font = `bold ${number ? 56 : 40}px "Malgun Gothic","Apple SD Gothic Neo","Noto Sans KR",sans-serif`;
    g.fillText(text, cw / 2, y + CH / 2 + 3, cw - 12);
    if (prop) {
      const a = ((prop.a ?? 0) * Math.PI) / 180, nx = Math.sin(a), nz = Math.cos(a), w = prop.w * 0.9, h = (w * CH) / cw, y0 = (prop.at ?? ground(prop.x, prop.z)) + (prop.y ?? 0) + prop.h / 2 - h / 2, cx = prop.x + nx * (prop.d / 2 + 0.05), cz = prop.z + nz * (prop.d / 2 + 0.05), dx = -nz * w / 2, dz = nx * w / 2, k = p.length / 3, v0 = y / cv.height, v1 = (y + CH) / cv.height;
      p.push(cx - dx, y0, cz - dz, cx - dx, y0 + h, cz - dz, cx + dx, y0 + h, cz + dz, cx + dx, y0, cz + dz); u.push(cw / W, v1, cw / W, v0, 0, v0, 0, v1); for (let q = 0; q < 4; q++) n.push(nx, 0, nz); idx.push(k, k + 1, k + 2, k, k + 2, k + 3); return;
    }
    const ring = signedArea(b.rings[0]) > 0 ? b.rings[0] : reverse(b.rings[0]);
    const edges: number[][] = [];
    eachEdge(ring, (ax, az, bx, bz, L) => edges.push([ax, az, bx, bz, L]));
    const gables = edges.filter(([ax, az, bx, bz, L]) => L > (b.look?.down ? 6 : 5) && isGable(ring, ax, az, bx, bz, L));
    if (shop) {
      const s = b.street!, [, x, z] = shop; let e = edges[0], best = Infinity;
      for (const q of edges) { const c = closestOnSegment(x, z, q[0], q[1], q[2], q[3]); if (((q[3] - q[1]) * s.nx - (q[2] - q[0]) * s.nz) / q[4] > 0.7 && c.d < best) { best = c.d; e = q; } }
      const [ax, az, bx, bz, L] = e, w = Math.min(4.8, L - 0.9), h = w * CH / cw, dx = (bx - ax) / L, dz = (bz - az) / L, at = Math.max(w / 2 + 0.45, Math.min(L - w / 2 - 0.45, (x - ax) * dx + (z - az) * dz)), cx = ax + dx * at + dz * 0.23, cz = az + dz * at - dx * 0.23, t = s.y + SHOP - 0.57 + h / 2, k = p.length / 3, v0 = y / cv.height, v1 = (y + CH) / cv.height;
      p.push(cx - dx * w / 2, t - h, cz - dz * w / 2, cx - dx * w / 2, t, cz - dz * w / 2, cx + dx * w / 2, t, cz + dz * w / 2, cx + dx * w / 2, t - h, cz + dz * w / 2); u.push(cw / W, v1, cw / W, v0, 0, v0, 0, v1);
      for (let q = 0; q < 4; q++) n.push(dz, 0, -dx); idx.push(k, k + 1, k + 2, k, k + 2, k + 3); return;
    }
    const pick = (number && (gables.length || b.look?.down) ? gables : edges).sort((a, c) => c[4] - a[4]).slice(0, number ? 3 : 2);
    for (const [ax, az, bx, bz, L] of pick) {
      // An outline drawn through its parts: write on the part behind this wall, at that part's own height.
      const behind = b.hidden ? list.filter(p => p.part && inPolygon((ax + bx) / 2 - (bz - az) / L, (az + bz) / 2 + (bx - ax) / L, p.rings)) : [], roofY = behind.length ? Math.max(...behind.map(p => p.gMean + p.h)) : b.gMean + b.h; if (b.hidden && !behind.length) continue;
      const w = Math.min(L * 0.85, number ? (b.h > 20 ? 6.5 : 4) : 13), h = (w * CH) / cw, nx = (bz - az) / L, nz = -(bx - ax) / L;
      const cx = (ax + bx) / 2 + nx * 0.12, cz = (az + bz) / 2 + nz * 0.12, dx = ((bx - ax) / L) * w / 2, dz = ((bz - az) / L) * w / 2;
      const t = roofY - (b.look?.drop ?? (b.h > 8 ? 1.7 : 0.4)), k = p.length / 3, u1 = cw / W, v0 = y / cv.height, v1 = (y + CH) / cv.height;
      if (b.look?.down && number) {
        // Turned a quarter: the text reads downwards on the pale panel beside the navy fin at the rear corner.
        const ux = (bx - ax) / L, uz = (bz - az) / L, len = 2.8, wide = (len * CH) / cw / 2, s = rearAtEnd(ax, az, bx, bz) ? L - 1.72 : 1.72, mx = ax + ux * s + nx * 0.12, mz = az + uz * s + nz * 0.12;
        p.push(mx - ux * wide, t - len, mz - uz * wide, mx - ux * wide, t, mz - uz * wide, mx + ux * wide, t, mz + uz * wide, mx + ux * wide, t - len, mz + uz * wide); u.push(u1, v0, 0, v0, 0, v1, u1, v1);
        for (let q = 0; q < 4; q++) n.push(nx, 0, nz); idx.push(k, k + 1, k + 2, k, k + 2, k + 3); continue;
      }
      // Seen from outside, the edge runs right to left.
      p.push(cx - dx, t - h, cz - dz, cx - dx, t, cz - dz, cx + dx, t, cz + dz, cx + dx, t - h, cz + dz);
      u.push(u1, v1, u1, v0, 0, v0, 0, v1);
      for (let q = 0; q < 4; q++) n.push(nx, 0, nz);
      idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
    }
  });
  return { position: new Float32Array(p), normal: new Float32Array(n), uv: new Float32Array(u), index: new Uint32Array(idx), atlas: cv.transferToImageBitmap() };
}
