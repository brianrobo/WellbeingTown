/** Raw downloads -> streamable world: public/world/<region>/{manifest.json, chunks/*.json}. */
import fs from 'node:fs';
import path from 'node:path';
import { checkHeight, loadLedger, loadRegion } from './lib/region.ts';
import { lineOf, polygonsOf, type OsmElement } from './lib/osm-geometry.ts';
import { Mask } from './lib/raster.ts';
import { parkCars, plantBanks, plantBeds, plantHedges, random } from './lib/planting.ts';
import { applyCuts, bareGround, demSampler, gradeRoads, type Cut } from './lib/terrain-build.ts';
import { SHOP, wallTone } from '../src/buildings/shape.ts';
import { arcade } from '../src/buildings/villa.ts';
import { THINGS } from '../src/environment/street-things.ts';
import { isSolid, propRing } from '../src/buildings/props.ts';
import { offsetLine } from '../src/roads/marking-mesh.ts';
import { sampleGrid } from '../src/terrain/heightfield.ts';
import { bounds, centroid, closestOnSegment, inPolygon, signedArea } from '../src/geo/polygon.ts';
import type { Area, Building, BuildingKind, BuildingUse, ChunkData, Deck, HeightSource, Look, Manifest, MapData, Place, Road, Walk } from '../src/geo/types.ts';

const { region, rawDir, outDir, proj } = loadRegion();
const read = (f: string) => JSON.parse(fs.readFileSync(path.join(rawDir, f), 'utf8'));
const osm = read('osm.json') as { elements: OsmElement[]; osm3s: { timestamp_osm_base: string } };
const demFile = read('dem.json');
const overture = fs.existsSync(path.join(rawDir, 'overture.json')) ? read('overture.json') : null;
const H = region.halfExtent, CS = region.chunkSize, NC = Math.round((2 * H) / CS);
const inside = (x: number, z: number) => Math.abs(x) < H && Math.abs(z) < H;
const num = (s?: string) => { const v = parseFloat(s ?? ''); return Number.isFinite(v) && v > 0 ? v : undefined; };

// ---------------------------------------------------------------- restricted sites
// The world is published, so sensitive sites are left blank: nothing inside them is exported.
const restricted = (t: Record<string, string>) => !!t.military || t.landuse === 'military' || t.power === 'plant' || t.power === 'substation'
  || /^(water_works|storage_tank|reservoir_covered)$/.test(t.man_made ?? '') || t.building === 'storage_tank' || /국가정보원|군부대|특공|변전소|배수지|정수장/.test(t.name ?? '');
const zone = new Mask(H + 200, 1);
for (const e of osm.elements) if (e.tags && restricted(e.tags)) for (const rings of polygonsOf(e, proj)) {
  zone.fill([rings[0]]); zone.stroke([...rings[0], rings[0][0], rings[0][1]], 4);
}
let restrictedDropped = 0;
/** Pieces of a line that lie outside restricted sites. */
function outside(pts: number[]) {
  const runs: number[][] = []; let run: number[] = [], hit = false;
  for (let k = 0; k + 3 < pts.length; k += 2) {
    const n = Math.max(1, Math.ceil(Math.hypot(pts[k + 2] - pts[k], pts[k + 3] - pts[k + 1]) / 2));
    for (let i = 0; i <= n; i++) {
      const x = pts[k] + ((pts[k + 2] - pts[k]) * i) / n, z = pts[k + 1] + ((pts[k + 3] - pts[k + 1]) * i) / n;
      if (zone.get(x, z)) { hit = true; if (run.length >= 4) runs.push(run); run = []; } else if (!i && run.length) continue; else run.push(x, z);
    }
  }
  if (run.length >= 4) runs.push(run);
  return hit ? runs : null;
}

// ---------------------------------------------------------------- buildings
const kindOf = (t: Record<string, string>): BuildingKind => {
  const b = t.building ?? t['building:part'] ?? 'yes';
  // Korean apartment blocks are often mapped as building=yes plus a 3-4 digit block number.
  if (['yes', 'residential'].includes(b) && /^\d{3,4}(동)?$/.test(t.name ?? '')) return 'apartment';
  if (b === 'apartments' || b === 'dormitory') return 'apartment';
  if (['house', 'detached', 'residential', 'terrace', 'semidetached_house'].includes(b)) return 'house';
  if (['commercial', 'retail', 'office', 'industrial', 'hotel'].includes(b) || t.shop || t.office) return 'commercial';
  if (['school', 'university', 'public', 'church', 'temple', 'kindergarten', 'government', 'fire_station', 'religious', 'train_station', 'hospital'].includes(b)
    || /school|university|library|place_of_worship|townhall|police/.test(t.amenity ?? '')) return 'civic';
  return b === 'roof' ? 'roof' : 'other';
};
type Draft = Building & { cx: number; cz: number; area: number };
const drafts: Draft[] = [];
function addBuilding(id: string, src: 'osm' | 'overture', kind: BuildingKind, name: string | undefined, rings: number[][],
  height: number | undefined, levels: number | undefined, minH: number, tagged: HeightSource, part = false) {
  const c = centroid(rings[0]);
  if (!inside(c.x, c.z)) return;
  if (zone.get(c.x, c.z) || rings[0].some((_, i) => i % 2 === 0 && zone.get(rings[0][i], rings[0][i + 1]))) { restrictedDropped++; return; }
  const hs: HeightSource = height ? tagged : levels ? (src === 'osm' ? 'osm-levels' : 'overture') : 'est-default';
  drafts.push({ id, src, kind, name, rings, h: height ?? (levels ? levels * 3 + (kind === 'apartment' ? 1.5 : 0.5) : 0),
    ks: kind === 'other' ? undefined : 'tag', minH, levels: levels ?? 0, hs, gMin: 0, gMean: 0, part: part || undefined, cx: c.x, cz: c.z, area: Math.abs(signedArea(rings[0])) });
}
for (const e of osm.elements) {
  const t = e.tags;
  if (!t || !(t.building || t['building:part']) || t.building === 'no' || t.location === 'underground') continue;
  const lv = num(t['building:levels']), h = num(t.height);
  const minH = num(t.min_height) ?? (num(t['building:min_level']) ?? 0) * 3;
  polygonsOf(e, proj).forEach((rings, i) =>
    addBuilding(`${e.type}/${e.id}${i ? `#${i}` : ''}`, 'osm', kindOf(t), t.name ?? (/^\d{2,4}동$/.test(t['addr:unit'] ?? '') ? t['addr:unit'] : undefined), rings, h, lv, minH, 'osm-height', !t.building));
}
// An outline whose parts cover most of it is drawn through the parts.
// The centre of an L or V shape can lie outside it, so equal shapes are matched by centre and area.
const parts = drafts.filter(d => d.part), within = (p: Draft, d: Draft) => inPolygon(p.cx, p.cz, d.rings) || Math.hypot(p.cx - d.cx, p.cz - d.cz) < 1 && Math.abs(p.area - d.area) < d.area * 0.05;
for (const d of drafts) if (!d.part) {
  const cover = parts.filter(p => within(p, d) && p.minH < 3).reduce((s, p) => s + p.area, 0);
  if (cover > d.area * 0.6) d.hidden = true;
}
// Overture only fills gaps: a footprint is added when it does not touch an OSM building.
const footprint = new Mask(H + 60, 1);
for (const d of drafts) footprint.fill(d.rings);
const overtureLicences: Record<string, number> = {};
const carriageway = new Mask(H + 60, 1);
for (const e of osm.elements) if (e.type === 'way' && e.tags?.highway && !e.tags.tunnel && !/^(footway|path|cycleway|steps|track|service|pedestrian)$/.test(e.tags.highway)) carriageway.stroke(lineOf(e.geometry, proj), 4);
let overtureOnRoad = 0;
for (const o of overture?.buildings ?? []) {
  if (o.datasets[0] === 'OpenStreetMap') continue;
  for (const poly of o.geom.type === 'Polygon' ? [o.geom.coordinates] : o.geom.coordinates) {
    const rings = poly.map((r: number[][]) => r.slice(0, -1).flatMap(([lon, lat]) => { const p = proj.toLocal(lat, lon); return [p.x, p.z]; }));
    const area = Math.abs(signedArea(rings[0]));
    if (area < 20) continue;
    const b = bounds(rings[0]); let hit = 0;
    for (let x = b.x0; x <= b.x1 && !hit; x++) for (let z = b.z0; z <= b.z1; z++) if (footprint.get(x, z) && inPolygon(x, z, rings)) { hit = 1; break; }
    if (hit) continue;
    // Machine-detected footprints that sit on a surveyed street are detection errors.
    for (let x = b.x0; x <= b.x1 && !hit; x++) for (let z = b.z0; z <= b.z1; z++) if (carriageway.get(x, z) && inPolygon(x, z, rings)) { hit = 1; break; }
    if (hit) { overtureOnRoad++; continue; }
    overtureLicences[o.datasets[0]] = (overtureLicences[o.datasets[0]] ?? 0) + 1;
    addBuilding(`overture/${o.id}`, 'overture', kindOf({ building: o.class ?? 'yes' }), o.name ?? undefined, rings, o.height ?? undefined, o.num_floors ?? undefined, 0, 'overture');
    footprint.fill(rings);
  }
}
// Estates, schools and campuses mapped as areas tell what stands on them.
const USE: Record<string, BuildingUse> = { school: 'school', kindergarten: 'school', university: 'university', college: 'university', railway: 'plant', residential: 'annex' };
const sites = osm.elements.flatMap(e => {
  const t = e.tags, what = !t || e.type === 'node' || t.building ? '' : t.amenity ?? t.landuse ?? '', use = USE[what];
  return use && t!.name ? polygonsOf(e, proj).map(rings => ({ id: `${e.type}/${e.id}`, name: t!.name, use, rings })) : [];
});
for (const d of drafts) {
  const s = sites.find(q => inPolygon(d.cx, d.cz, q.rings)); if (!s) continue; d.site = s.name;
  if (d.kind === 'civic' || d.kind === 'commercial') { if (s.use !== 'annex') d.use = s.use; continue; }
  if (d.kind !== 'other') continue;
  d.ks = 'site'; d.use = s.use; if (s.use === 'plant') d.kind = 'commercial'; else if (s.use !== 'annex') d.kind = 'civic';
}
for (const e of osm.elements) if (e.tags?.building === 'industrial') for (const d of drafts) if (d.id.replace(/#.*/, '') === `${e.type}/${e.id}`) d.use = 'plant';
// Missing heights: storeys of nearby apartments first, then a default per type and size.
const known = drafts.filter(d => d.kind === 'apartment' && d.hs === 'osm-height' || d.hs === 'osm-levels');
for (const d of drafts) if (d.hs === 'est-default') {
  if (d.kind === 'apartment') {
    const near = known.filter(k => k.kind === 'apartment' && k.levels && Math.hypot(k.cx - d.cx, k.cz - d.cz) < 150).map(k => k.levels).sort((a, b) => a - b);
    if (near.length) { d.levels = near[near.length >> 1]; d.hs = 'est-neighbour'; }
    else d.levels = 5;
  } else d.levels = d.kind === 'house' ? 2 : d.kind === 'roof' ? 1 : d.kind === 'civic' ? (d.area > 500 ? 4 : 2) : d.kind === 'commercial' ? (d.area > 600 ? 4 : 3) : d.area > 400 ? 3 : d.area > 90 ? 2 : 1;
  d.h = d.levels * 3.2 + 0.5;
} else if (!d.levels) d.levels = Math.max(1, Math.round((d.h - d.minH) / 3));

// ---------------------------------------------------------------- roads
const WIDTH: Record<string, number> = { motorway: 3, motorway_link: 1, trunk: 3, trunk_link: 1, primary: 3, primary_link: 1, secondary: 3, secondary_link: 1, tertiary: 2, tertiary_link: 1, residential: 2, unclassified: 2, living_street: 1.6, service: 1.4 };
const PATHS: Record<string, number> = { footway: 2, path: 1.6, cycleway: 2.6, pedestrian: 5, steps: 2.2, track: 2.6, bridleway: 2 };
interface RawRoad extends Road { layer: number; tunnel: boolean; nodes: number[]; id: number }
const raw: RawRoad[] = [];
const areas: Area[] = [];
for (const e of osm.elements) {
  const t = e.tags;
  if (e.type !== 'way' || !t || !(t.highway || t.railway === 'rail')) continue;
  const cls = t.highway ?? 'rail', pts = lineOf(e.geometry, proj);
  if (pts.length < 4 || ['construction', 'proposed', 'platform', 'corridor', 'elevator'].includes(cls)) continue;
  if (t.area === 'yes') { polygonsOf(e, proj).forEach(rings => areas.push({ cls: 'plaza', rings })); continue; }
  const oneway = t.oneway === 'yes' || cls === 'motorway' || cls.endsWith('_link');
  const tagLanes = num(t.lanes), tagW = num(t.width);
  // Two-way roads need the default for both directions.
  const lanes = tagLanes ?? (WIDTH[cls] ? Math.max(1, Math.round(WIDTH[cls] * (oneway || WIDTH[cls] <= 2 ? 1 : 1.35))) : 0);
  const w = tagW ?? (cls === 'rail' ? 3 : PATHS[cls] ?? (tagLanes ? tagLanes * 3.25 + 0.8 : (WIDTH[cls] ?? 1.5) * (oneway || (WIDTH[cls] ?? 0) <= 2 ? 1 : 1.35) * 3.25 + 0.5));
  const bridge = !!t.bridge && t.bridge !== 'no', tunnel = (!!t.tunnel && t.tunnel !== 'no') || t.covered === 'yes' && (num(t.layer) ?? 0) < 0;
  const road = { cls, name: t.name, w, wEst: !tagW, lanes, oneway, bridge, tunnel, layer: parseInt(t.layer ?? (bridge ? '1' : tunnel ? '-1' : '0')) || 0, id: e.id };
  // Public through roads stay even where a site boundary is drawn across them.
  const cut = /^(motorway|trunk|primary|secondary|tertiary|rail)/.test(cls) ? null : outside(pts);
  if (cut) for (const p of cut) raw.push({ ...road, pts: p, nodes: [] }); else raw.push({ ...road, pts, nodes: e.nodes ?? [] });
}
const surface = raw.filter(r => !r.tunnel);
const vehicular = (r: Road) => r.cls in WIDTH || r.cls === 'rail';

// Some road bridges are mapped so short that they end at the kerb of the road they cross, which leaves no room to sink it.
// Such a bridge takes over the first metres of its approach road.
let bridgesExtended = 0;
for (const b of surface) if (b.bridge && b.cls in WIDTH) for (const end of [0, 1]) {
  const node = end ? b.nodes.at(-1) : b.nodes[0], ex = b.pts.at(end ? -2 : 0)!, ez = b.pts.at(end ? -1 : 1)!, joined = surface.filter(o => o !== b && o.nodes.includes(node!));
  if (joined.length !== 1 || joined[0].bridge || joined[0].cls !== b.cls || joined[0].nodes.length * 2 !== joined[0].pts.length) continue;
  const o = joined[0], first = o.nodes[0] === node; if (!first && o.nodes.at(-1) !== node) continue;
  let need = 0;
  const crosses = (r: RawRoad) => { for (let i = 0; i + 3 < b.pts.length; i += 2) for (let k = 0; k + 3 < r.pts.length; k += 2) {
    const [ax, az, bx, bz] = b.pts.slice(i, i + 4), [px, pz, qx, qz] = r.pts.slice(k, k + 4), D = (bx - ax) * (qz - pz) - (bz - az) * (qx - px); if (Math.abs(D) < 1e-9) continue;
    const t = ((px - ax) * (qz - pz) - (pz - az) * (qx - px)) / D, u = ((px - ax) * (bz - az) - (pz - az) * (bx - ax)) / D; if (t >= 0 && t <= 1 && u >= 0 && u <= 1) return true;
  } return false; };
  for (const r of surface) if (r !== b && r !== o && r.layer < b.layer && vehicular(r) && !r.nodes.some(q => b.nodes.includes(q) || o.nodes.includes(q)) && crosses(r)) for (let k = 0; k + 3 < r.pts.length; k += 2) need = Math.max(need, r.w / 2 + b.w / 2 + 11 - closestOnSegment(ex, ez, r.pts[k], r.pts[k + 1], r.pts[k + 2], r.pts[k + 3]).d);
  if (need < 1) continue;
  const line = Array.from({ length: o.nodes.length }, (_, i) => ({ x: o.pts[2 * i], z: o.pts[2 * i + 1], id: o.nodes[i] })); if (!first) line.reverse();
  const taken: typeof line = []; let run = 0, i = 1;
  for (; i < line.length; i++) { if (run >= need) break; const L = Math.hypot(line[i].x - line[i - 1].x, line[i].z - line[i - 1].z); if (run + L > need + 5) { const t = (need - run) / L; taken.push({ x: line[i - 1].x + (line[i].x - line[i - 1].x) * t, z: line[i - 1].z + (line[i].z - line[i - 1].z) * t, id: -(b.id * 2 + end) }); break; } run += L; taken.push(line[i]); }
  if (i >= line.length || taken.slice(0, -1).some(q => surface.some(r => r !== o && r.nodes.includes(q.id)))) continue;
  const rest = [taken.at(-1)!, ...line.slice(i)]; if (!first) rest.reverse();
  o.pts = rest.flatMap(q => [q.x, q.z]); o.nodes = rest.map(q => q.id); if (!end) taken.reverse();
  const pts = taken.flatMap(q => [q.x, q.z]), ids = taken.map(q => q.id);
  b.pts = end ? [...b.pts, ...pts] : [...pts, ...b.pts]; b.nodes = end ? [...b.nodes, ...ids] : [...ids, ...b.nodes]; bridgesExtended++;
}

// Lane lines stop where another street joins or crosses.
const legs = new Map<number, { r: RawRoad; n: number }[]>();
const street = (r: Road) => r.cls in WIDTH && r.cls !== 'service';
for (const r of surface) if (street(r)) r.nodes.forEach((id, i) => { const l = legs.get(id) ?? []; l.push({ r, n: i && i < r.nodes.length - 1 ? 2 : 1 }); legs.set(id, l); });
for (const r of surface) if (street(r) && r.nodes.length * 2 === r.pts.length) {
  const gaps: number[] = []; let s = 0;
  r.nodes.forEach((id, i) => {
    if (i) s += Math.hypot(r.pts[2 * i] - r.pts[2 * i - 2], r.pts[2 * i + 1] - r.pts[2 * i - 1]);
    const l = legs.get(id)!; if (l.reduce((a, b) => a + b.n, 0) < 3) return;
    const others = l.filter(o => o.r !== r && o.r.name !== r.name), w = Math.max(...(others.length ? others : l).map(o => o.r.w)) / 2 + 1; gaps.push(Math.round((s - w) * 10) / 10, Math.round((s + w) * 10) / 10);
  });
  if (gaps.length) r.gaps = gaps;
}

// ---------------------------------------------------------------- terrain
const demAt = demSampler(demFile.tiles, proj);
const M = H + 200, bMask = new Mask(M, 5);
for (const d of drafts) { bMask.fill(d.rings); bMask.stroke([...d.rings[0], d.rings[0][0], d.rings[0][1]], d.h > 15 ? 40 : 16); }
const bare = bareGround(demAt, bMask, M, 10);
const bareAt = (x: number, z: number) => {
  const gx = Math.max(0, Math.min(bare.n - 1.001, (x + M) / 10)), gz = Math.max(0, Math.min(bare.n - 1.001, (z + M) / 10));
  const i = Math.floor(gx), j = Math.floor(gz), u = gx - i, v = gz - j, k = j * bare.n + i;
  return (bare.h[k] * (1 - u) + bare.h[k + 1] * u) * (1 - v) + (bare.h[k + bare.n] * (1 - u) + bare.h[k + bare.n + 1] * u) * v;
};
const TC = region.terrainCell, TN = Math.round((2 * H) / TC) + 1, ground = new Float64Array(TN * TN);
for (let j = 0; j < TN; j++) for (let i = 0; i < TN; i++) ground[j * TN + i] = bareAt(i * TC - H, j * TC - H);
const groundAt = (x: number, z: number) => sampleGrid(ground, TN, (x + H) / TC, (z + H) / TC);

// Bridge chains: consecutive bridge ways share one straight grade between their two ends.
const bridges = surface.filter(r => r.bridge);
const used = new Set<RawRoad>();
interface Chain { lanes: number; oneway: boolean; pts: number[]; w: number; cls: string; layer: number; ys: number[]; nodes: Set<number>; over?: boolean }
const chains: Chain[] = [];
for (const b of bridges) {
  if (used.has(b)) continue;
  used.add(b);
  let pts = b.pts.slice(); const nodes = b.nodes.slice(), all = new Set(b.nodes);
  for (let grown = true; grown;) {
    grown = false;
    for (const o of bridges) {
      if (used.has(o) || o.cls !== b.cls || o.layer !== b.layer) continue;
      if (o.nodes[0] === nodes.at(-1)) { pts = pts.concat(o.pts.slice(2)); nodes.push(...o.nodes.slice(1)); }
      else if (o.nodes.at(-1) === nodes[0]) { pts = o.pts.slice(0, -2).concat(pts); nodes.unshift(...o.nodes.slice(0, -1)); }
      else continue;
      o.nodes.forEach(n => all.add(n)); used.add(o); grown = true;
    }
  }
  const dense: number[] = [];
  for (let k = 0; k + 3 < pts.length; k += 2) {
    const L = Math.hypot(pts[k + 2] - pts[k], pts[k + 3] - pts[k + 1]), s = Math.max(1, Math.ceil(L / 6));
    for (let q = 0; q < s; q++) dense.push(pts[k] + ((pts[k + 2] - pts[k]) * q) / s, pts[k + 1] + ((pts[k + 3] - pts[k + 1]) * q) / s);
  }
  dense.push(pts.at(-2)!, pts.at(-1)!);
  if (!inside(dense[0], dense[1]) || !inside(dense.at(-2)!, dense.at(-1)!)) continue;
  chains.push({ pts: dense, w: b.w, cls: b.cls, layer: b.layer, ys: [], nodes: all, lanes: b.lanes, oneway: b.oneway });
}
const CLEAR = 5.2, cuts: Cut[] = [];
let humps = 0;
for (const c of chains) {
  const n = c.pts.length / 2, s = [0];
  for (let i = 1; i < n; i++) s.push(s[i - 1] + Math.hypot(c.pts[2 * i] - c.pts[2 * i - 2], c.pts[2 * i + 1] - c.pts[2 * i - 1]));
  const L = s[n - 1], y0 = groundAt(c.pts[0], c.pts[1]), y1 = groundAt(c.pts[2 * n - 2], c.pts[2 * n - 1]);
  c.ys = s.map((d, i) => Math.max(y0 + ((y1 - y0) * d) / L, groundAt(c.pts[2 * i], c.pts[2 * i + 1])));
  let raise = 0;
  for (const r of surface) {
    if (r.layer >= c.layer || r.nodes.some(q => c.nodes.has(q))) continue;
    for (let i = 0; i + 1 < n; i++) for (let k = 0; k + 3 < r.pts.length; k += 2) {
      const ax = c.pts[2 * i], az = c.pts[2 * i + 1], bx = c.pts[2 * i + 2], bz = c.pts[2 * i + 3];
      const px = r.pts[k], pz = r.pts[k + 1], qx = r.pts[k + 2], qz = r.pts[k + 3];
      const D = (bx - ax) * (qz - pz) - (bz - az) * (qx - px);
      if (Math.abs(D) < 1e-9) continue;
      const t = ((px - ax) * (qz - pz) - (pz - az) * (qx - px)) / D, u = ((px - ax) * (bz - az) - (pz - az) * (bx - ax)) / D;
      if (t < 0 || t > 1 || u < 0 || u > 1) continue;
      if (vehicular(r)) c.over = true;
      const x = ax + (bx - ax) * t, z = az + (bz - az) * t;
      const need = (vehicular(r) ? CLEAR : 3) - (c.ys[i] - groundAt(x, z));
      if (need < 0.3) continue;
      // Road bridges: the lower road is sunk. Foot/cycle bridges: the deck is arched instead.
      if (c.cls in PATHS) raise = Math.max(raise, need); else cuts.push({ pts: r.pts, w: r.w, x, z, depth: Math.min(6, need),
        keep: surface.filter(o => o !== r && !o.bridge && vehicular(o) && !(vehicular(r) && (o.name && o.name === r.name || o.nodes.some(q => r.nodes.includes(q))))) });
    }
  }
  if (raise) { humps++; c.ys = c.ys.map((y, i) => y + raise * Math.min(1, Math.sin((Math.PI * s[i]) / L) * 1.25)); }
}
applyCuts(ground, TN, TC, H, cuts);
const roadMask = new Mask(H + 10, 2.5);
for (const r of surface) if (r.cls in WIDTH && r.cls !== 'service' && !r.bridge) roadMask.stroke(r.pts, r.w + 4);
gradeRoads(ground, TN, TC, H, roadMask);
// Terraced complexes. Where a shop is mapped at the wall, the ground in front is levelled to the street
// (the 30 m elevation model shows a slope there) and the housing storeys stand above the shops.
const trade = (t: Record<string, string>) => !!t.shop || !!t.office || /^(cafe|restaurant|fast_food|bank|pharmacy|clinic|dentist|bar|pub|ice_cream|fuel)$/.test(t.amenity ?? '');
const hex = (s: string) => parseInt(s.slice(1), 16);
for (const d of drafts) {
  const c = region.complexes?.find(q => q.match && new RegExp(q.match).test(d.name ?? '') || q.ids?.includes(d.id.replace(/[#~].*/, '')) || q.site && !d.part && d.area >= (q.minArea ?? 0) && sites.some(s => s.id === q.site && inPolygon(d.cx, d.cz, s.rings))); if (!c) continue;
  d.basis = c.basis; if (c.basis === 'photo') d.check = 'partial'; if (c.basis === 'guess' && d.src === 'overture') d.check = 'guess'; if (d.use === 'annex') d.use = undefined; d.ks ??= 'site';
  const { match: _m, ids: _i, site: _s, minArea: _a, name: _n, basis: _b, storeys, wall, stone, accent, dark, side, ...rest } = c, tone = (s?: string) => s ? hex(s) : undefined; d.kind = 'apartment';
  d.look = { ...rest, wall: hex(wall), stone: hex(stone), accent: tone(accent), dark: tone(dark), side: tone(side) }; if (storeys && /^est/.test(d.hs)) { d.levels = storeys; d.h = storeys * 3 + 1.5; d.hs = 'published'; }
}
// The ledger has the last word on single buildings.
const ledger = loadLedger(region.id), settled = new Set<Draft>();
for (const [id, e] of ledger) {
  const own = drafts.filter(d => d.id === id || d.id.startsWith(`${id}#`)); if (!own.length) throw new Error(`ledger: no building ${id} in this world`);
  // A height belongs to the outlines that are drawn themselves, not to those drawn through their parts.
  const innerOf = (d: Draft) => d.part ? [] : parts.filter(p => p !== d && within(p, d)), drawn = own.filter(d => !innerOf(d).length);
  if (e.levels || e.h) checkHeight(id, own.map(d => ({ id: d.id, hidden: !!d.hidden, parts: innerOf(d).map(p => p.id) })));
  for (const d of own) {
    const inner = innerOf(d);
    if (e.kind && e.kind !== 'apartment' && !e.look) d.look = undefined;
    if (e.kind) for (const p of inner) { p.kind = e.kind; p.ks = 'ledger'; settled.add(p); }
    if (e.kind) { d.kind = e.kind; d.ks = 'ledger'; settled.add(d); } if (e.use) d.use = e.use; if (e.name) d.name = e.name;
    if ((e.levels || e.h) && drawn.includes(d)) { d.levels = e.levels ?? Math.max(1, Math.round(e.h! / 3)); d.h = e.h ?? d.levels * 3 + (d.kind === 'apartment' ? 1.5 : 0.5); d.hs = e.hs!; }
    if (e.look) { const own = Object.fromEntries(Object.entries(e.look).map(([k, v]) => [k, typeof v === 'string' && v[0] === '#' ? hex(v) : v])); d.look = { type: 'plain', wall: 0xe9e2d3, stone: 0xb3a898, ...d.look, ...own } as Look; }
    if (e.check) d.check = e.check; d.note = { updated: e.updated, evidence: e.evidence, needs: e.needs };
  }
}
for (const d of drafts) d.check ??= /^est/.test(d.hs) ? 'guess' : 'partial';
// Parts of a block share its design.
for (const d of drafts) if (d.look && !d.part) for (const p of parts) if (!p.look && within(p, d)) { p.look = d.look; p.kind = d.kind; p.use = undefined; p.basis = d.basis; }
for (const e of osm.elements) if (e.type === 'node' && e.tags?.name && trade(e.tags)) {
  const p = proj.toLocal(e.lat!, e.lon!), edge = (r: number[]) => { let q = 99; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) q = Math.min(q, closestOnSegment(p.x, p.z, r[j], r[j + 1], r[i], r[i + 1]).d); return q; };
  const d = drafts.find(o => o.look && Math.hypot(o.cx - p.x, o.cz - p.z) < 60 && edge(o.rings[0]) < 4); if (!d) continue;
  if (d.street) { d.street.shops.push([e.tags.name, p.x, p.z]); continue; }
  let best = 30, w = 0, qx = 0, qz = 0;
  for (const r of surface) if (street(r) && !r.bridge) for (let k = 0; k + 3 < r.pts.length; k += 2) { const q = closestOnSegment(p.x, p.z, r.pts[k], r.pts[k + 1], r.pts[k + 2], r.pts[k + 3]); if (q.d < best) { best = q.d; w = r.w; qx = q.x; qz = q.z; } }
  if (best >= 30) continue;
  const nx = (qx - p.x) / best, nz = (qz - p.z) / best, tx = -nz, tz = nx, us: number[] = [], vs: number[] = []; for (let i = 0; i < d.rings[0].length; i += 2) { const dx = d.rings[0][i] - qx, dz = d.rings[0][i + 1] - qz; us.push(dx * tx + dz * tz); vs.push(-dx * nx - dz * nz); }
  const u0 = Math.min(...us), u1 = Math.max(...us), v0 = Math.min(...vs), um = (u0 + u1) / 2, x = qx + tx * um, z = qz + tz * um, y0 = groundAt(qx + tx * u0, qz + tz * u0), y1 = groundAt(qx + tx * u1, qz + tz * u1), slope = (y1 - y0) / (u1 - u0), shot = region.photos?.find(q => q.building === d.name);
  d.street = { nx, nz, x, z, y: (y0 + y1) / 2, slope: shot ? shot.slope * Math.sign(tx) : slope, shops: [[e.tags.name, p.x, p.z]] };
  for (let j = 0; j < TN; j++) for (let i = 0; i < TN; i++) { const dx = i * TC - H - x, dz = j * TC - H - z, u = dx * tx + dz * tz, v = -dx * nx - dz * nz; if (Math.abs(u) < (u1 - u0) / 2 + 3 && v > w / 2 && v < v0 + 8) ground[j * TN + i] = d.street.y + u * d.street.slope; }
  const at = (u: number, v: number) => [x + tx * u - nx * v, z + tz * u - nz * v], h = (u1 - u0) / 2; areas.push({ cls: 'plaza', rings: [[...at(-h, w / 2), ...at(h, w / 2), ...at(h, v0 + 3), ...at(-h, v0 + 3)]] });
}
// Streets measured in site photos: their levels replace the elevation model, which still contains the houses beside them.
const paved = (region.streets ?? []).map(s => ({ ...s, file: path.join(outDir, 'photo', `${s.model}.json`) })).filter(s => fs.existsSync(s.file)).map(s => ({ ...s, ...(JSON.parse(fs.readFileSync(s.file, 'utf8')) as { floors: number[][]; solids: { ring: number[]; y: number; h: number }[]; under: number[][]; area: number[]; lampLines: number[] }) }));
for (const s of paved) {
  for (const [x, z, y, k] of s.under) { const i = Math.round((z + H) / TC) * TN + Math.round((x + H) / TC); ground[i] += (y - ground[i]) * k; }
  for (const name of s.fronts ?? []) {
    const d = drafts.find(o => o.name === name && o.look && !o.part); if (!d) continue;
    const q = bounds(d.rings[0]), x = (q.x0 + q.x1) / 2, f = s.floors.find(o => x >= o[0] && x <= o[2] && q.z1 >= o[1] && q.z1 <= o[3]); if (!f) continue;
    const slope = (f[5] - f[4]) / (f[2] - f[0]); d.street = { nx: 0, nz: 1, x, z: q.z1, y: f[4] + slope * (x - f[0]), slope: -slope, shops: [] };
  }
}
// Squares inside a complex: level ground as seen in site photos, easing into the elevation model around it.
for (const s of region.squares ?? []) for (const [x0, z0, x1, z1, y, fade] of s.levels) for (let j = 0; j < TN; j++) for (let i = 0; i < TN; i++) {
  const x = i * TC - H, z = j * TC - H, d = Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1)); if (d < fade) { const k = 1 - d / fade; ground[j * TN + i] += (y - ground[j * TN + i]) * k * k * (3 - 2 * k); }
}
// Grading may shift the abutments slightly: tilt each deck to meet them again; downwards only a little where a road below must stay clear.
for (const c of chains) {
  const n = c.ys.length, a = groundAt(c.pts[0], c.pts[1]) - c.ys[0], b = groundAt(c.pts[2 * n - 2], c.pts[2 * n - 1]) - c.ys[n - 1], lim = (v: number) => Math.max(c.over ? -1.5 : -4, Math.min(6, v));
  c.ys = c.ys.map((y, i) => y + lim(a) + ((lim(b) - lim(a)) * i) / (n - 1));
}
// Banks that would stick out through a deck are cut down to just below it, gently at the ends where the deck meets its road.
for (const c of chains) {
  const reach = c.w / 2 + 0.5 + TC * 1.1, b = bounds(c.pts), idx = (v: number) => Math.max(0, Math.min(TN - 1, Math.round((v + H) / TC)));
  for (let j = idx(b.z0 - reach); j <= idx(b.z1 + reach); j++) for (let i = idx(b.x0 - reach); i <= idx(b.x1 + reach); i++) {
    const x = i * TC - H, z = j * TC - H; let best = reach, y = NaN, near = 0;
    for (let k = 0; k + 1 < c.ys.length; k++) {
      const ax = c.pts[2 * k], az = c.pts[2 * k + 1], dx = c.pts[2 * k + 2] - ax, dz = c.pts[2 * k + 3] - az, l = dx * dx + dz * dz, t = l ? ((x - ax) * dx + (z - az) * dz) / l : 0;
      if ((k === 0 && t < 0) || (k + 2 === c.ys.length && t > 1)) continue;
      const u = Math.max(0, Math.min(1, t)), d = Math.hypot(x - ax - dx * u, z - az - dz * u); if (d < best) { best = d; y = c.ys[k] + (c.ys[k + 1] - c.ys[k]) * u; near = Math.min(Math.hypot(x - c.pts[0], z - c.pts[1]), Math.hypot(x - c.pts.at(-2)!, z - c.pts.at(-1)!)); }
    }
    const over = ground[j * TN + i] - (y - 0.15); if (over > 0 && over < 4) ground[j * TN + i] -= over * Math.max(0, Math.min(1, (near - 1.5) / 3));
  }
}

// Open streams are painted like roads; mapped streams carry no width.
for (const e of osm.elements) if (e.type === 'way' && e.tags?.waterway && /^(stream|river|canal)$/.test(e.tags.waterway) && !e.tags.tunnel)
  surface.push({ cls: 'stream', name: e.tags.name, w: num(e.tags.width) ?? (e.tags.waterway === 'river' ? 10 : 3), wEst: !num(e.tags.width), lanes: 0, oneway: true, pts: lineOf(e.geometry, proj), layer: 0, tunnel: false, nodes: [], id: e.id });

// The outer 100 m eases into the coarse far terrain so that the border has no step.
const FC = region.farCell, FH = region.farHalfExtent, FN = Math.round((2 * FH) / FC) + 1, far: number[] = [];
for (let j = 0; j < FN; j++) for (let i = 0; i < FN; i++) {
  const x = i * FC - FH, z = j * FC - FH;
  if (Math.abs(x) <= H && Math.abs(z) <= H) { far.push(bareAt(x, z)); continue; }
  let s = 0; for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) s += demAt(x + a * 30, z + b * 30);
  far.push(s / 9);
}
for (let j = 0; j < TN; j++) for (let i = 0; i < TN; i++) {
  const x = i * TC - H, z = j * TC - H, e = H - Math.max(Math.abs(x), Math.abs(z));
  if (e >= 100) continue;
  const f = sampleGrid(far, FN, (x + FH) / FC, (z + FH) / FC), t = e / 100, k = t * t * (3 - 2 * t);
  ground[j * TN + i] = f + (ground[j * TN + i] - f) * k;
}
for (const d of drafts) {
  let lo = Infinity, sum = 0, n = 0; const r = d.rings[0];
  for (let i = 0; i < r.length; i += 2) { const g = groundAt(r[i], r[i + 1]); lo = Math.min(lo, g); sum += g; n++; }
  d.gMin = lo; d.gMean = sum / n; if (d.street) d.h += d.street.y + SHOP - d.gMean;
}
// Photographed buildings bring their own mesh; its columns and shop fronts block the way like walls do.
for (const q of region.photos ?? []) {
  const d = drafts.find(o => o.name === q.building && !o.part), file = path.join(outDir, 'photo', `${q.model}.json`); if (!d || !fs.existsSync(file)) continue; d.photo = q.model;
  (JSON.parse(fs.readFileSync(file, 'utf8')).solids as number[][]).forEach((r, i) => drafts.push({ ...d, id: `${d.id}~${i}`, name: undefined, photo: undefined, street: undefined, look: undefined, hidden: true, rings: [r], cx: (r[0] + r[4]) / 2, cz: (r[1] + r[5]) / 2 }));
}
// Arcade columns in front of drawn shop fronts block the way too.
for (const d of drafts.slice()) if (d.look?.type === 'villa' && d.street && !d.photo && !d.hidden) arcade(d, signedArea(d.rings[0]) > 0 ? d.rings[0] : d.rings[0].reduce<number[]>((l, _, i) => i % 2 ? l : [d.rings[0][i], d.rings[0][i + 1], ...l], [])).forEach((r, i) => drafts.push({ ...d, id: `${d.id}~${i}`, name: undefined, street: undefined, look: undefined, hidden: true, rings: [r], h: SHOP - 1, cx: (r[0] + r[4]) / 2, cz: (r[1] + r[5]) / 2 }));
// Parts of one building stand on the outline's ground, not each on their own.
for (const p of parts) { const o = drafts.find(d => !d.part && within(p, d)); if (o) { p.gMin = o.gMin; p.gMean = o.gMean; } }

// ---------------------------------------------------------------- land cover, scatter
const AREA: [string, (t: Record<string, string>) => boolean][] = [
  ['wood', t => t.natural === 'wood' || t.landuse === 'forest'], ['water', t => t.natural === 'water' || t.waterway === 'riverbank'],
  ['farmland', t => t.landuse === 'farmland' || t.landuse === 'orchard'], ['grass', t => ['grass', 'cemetery', 'village_green', 'recreation_ground'].includes(t.landuse) || ['heath', 'grassland', 'scrub'].includes(t.natural)],
  ['residential', t => t.landuse === 'residential'], ['commercial', t => ['commercial', 'retail', 'industrial', 'railway', 'construction'].includes(t.landuse)],
  ['campus', t => /^(school|kindergarten)$/.test(t.amenity ?? '')], ['university', t => /^(university|college)$/.test(t.amenity ?? '')], ['park', t => t.leisure === 'park' || t.leisure === 'garden'],
  ['parking', t => t.amenity === 'parking' && t.parking !== 'underground' && t.parking !== 'multi-storey'], ['playground', t => t.leisure === 'playground'], ['pitch', t => t.leisure === 'pitch']];
const mapped: { kind: 'stop' | 'signal' | 'pole' | 'bench'; x: number; z: number; shelter: boolean }[] = [];
const places: Place[] = [], lamps: number[] = [], crossings: number[] = [], treeNodes: number[] = [];
for (const e of osm.elements) {
  const t = e.tags;
  if (!t) continue;
  if (e.type === 'node') {
    const p = proj.toLocal(e.lat!, e.lon!);
    if (!inside(p.x, p.z) || zone.get(p.x, p.z)) continue;
    if (t.highway === 'street_lamp') lamps.push(p.x, p.z);
    if (t.highway === 'crossing') crossings.push(p.x, p.z);
    if (t.natural === 'tree') treeNodes.push(p.x, p.z);
    const kind = t.highway === 'bus_stop' ? 'stop' : t.highway === 'crossing' && t.crossing === 'traffic_signals' ? 'signal' : t.man_made === 'utility_pole' ? 'pole' : t.amenity === 'bench' ? 'bench' : null; if (kind) mapped.push({ kind, x: p.x, z: p.z, shelter: t.shelter !== 'no' });
    const type = t.amenity ?? t.shop ?? t.railway ?? t.tourism ?? t.leisure ?? t.natural ?? (t.highway === 'bus_stop' ? 'bus_stop' : undefined);
    if (t.name && type) places.push({ name: t.name, type, ...p });
    continue;
  }
  if (restricted(t)) continue;
  const polys = (t.building || t.highway ? [] : polygonsOf(e, proj)).filter(r => { const c = centroid(r[0]); return t.natural || t.landuse === 'forest' || !zone.get(c.x, c.z); });
  for (const [cls, test] of AREA) if (test(t)) { polys.forEach(rings => areas.push({ cls, rings })); break; }
  if (t.name && !/^\d+(동)?$/.test(t.name) && (t.building || t.landuse || t.leisure || t.amenity)) {
    const o = polygonsOf(e, proj)[0]; if (!o) continue;
    const c = centroid(o[0]);
    if (inside(c.x, c.z) && !zone.get(c.x, c.z)) places.push({ name: t.name, type: t.amenity ?? t.leisure ?? t.landuse ?? 'building', ...c });
  }
}
// Tall unspecified buildings on residential land are apartment blocks.
for (const d of drafts) if (!settled.has(d) && d.kind === 'other' && d.levels >= 5 && areas.some(a => a.cls === 'residential' && inPolygon(d.cx, d.cz, a.rings))) { d.kind = 'apartment'; d.ks ??= 'site'; }
// A building with a mapped shop, restaurant or office inside or at its door is commercial.
for (const e of osm.elements) if (e.type === 'node' && e.tags && trade(e.tags)) {
  const p = proj.toLocal(e.lat!, e.lon!); let best = 9, hit: Draft | null = null;
  for (const d of drafts) if (!d.part && Math.hypot(d.cx - p.x, d.cz - p.z) < 90) { let q = inPolygon(p.x, p.z, d.rings) ? 0 : 99; const r = d.rings[0]; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) q = Math.min(q, closestOnSegment(p.x, p.z, r[j], r[j + 1], r[i], r[i + 1]).d); if (q < best) { best = q; hit = d; } }
  if (hit && !settled.has(hit) && hit.kind !== 'apartment' && hit.kind !== 'civic') { hit.kind = 'commercial'; hit.ks ??= 'site'; }
}
for (const d of drafts) if (!settled.has(d) && d.kind === 'other' && areas.some(a => a.cls === 'commercial' && inPolygon(d.cx, d.cz, a.rings))) { d.kind = 'commercial'; d.ks ??= 'site'; }
const order = AREA.map(a => a[0]).concat('plaza');
areas.sort((a, b) => order.indexOf(a.cls) - order.indexOf(b.cls));

const blocked = new Mask(H, 1);
for (const d of drafts) { blocked.fill(d.rings); blocked.stroke([...d.rings[0], d.rings[0][0], d.rings[0][1]], 5); }
for (const r of surface) blocked.stroke(r.pts, r.w + (vehicular(r) ? 3 : 1.6));
for (const a of areas) if (['water', 'parking', 'pitch', 'playground', 'plaza', 'farmland'].includes(a.cls)) blocked.fill(a.rings);
const cover = new Mask(H, 2);
for (const a of areas) { const v = { residential: 1, campus: 1, university: 1, park: 2, wood: 3 }[a.cls]; if (v) cover.fill(a.rings, v); }
// Wood polygons are listed first but must not be erased by a park drawn over them.
for (const a of areas) if (a.cls === 'wood') cover.fill(a.rings, 3);
// Lamps are mapped to a metre or two, road widths are estimated: move lamps to the kerb.
let lampsMoved = 0;
for (let i = 0; i < lamps.length; i += 2) for (let pass = 0; pass < 2; pass++) for (const r of surface) if (r.cls in WIDTH) for (let k = 0; k + 3 < r.pts.length; k += 2) {
  const q = closestOnSegment(lamps[i], lamps[i + 1], r.pts[k], r.pts[k + 1], r.pts[k + 2], r.pts[k + 3]), out = r.w / 2 + (r.bridge ? 1.2 : 0.6);
  if (q.d >= out) continue;
  const dx = r.pts[k + 2] - r.pts[k], dz = r.pts[k + 3] - r.pts[k + 1], l = Math.hypot(dx, dz) || 1, ux = q.d > 0.01 ? (lamps[i] - q.x) / q.d : -dz / l, uz = q.d > 0.01 ? (lamps[i + 1] - q.z) / q.d : dx / l;
  lamps[i] = q.x + ux * out; lamps[i + 1] = q.z + uz * out; if (!pass) lampsMoved++;
}
for (const s of paved) for (let i = 0; i < lamps.length; i += 2) if (lamps[i] > s.area[0] && lamps[i] < s.area[2] && lamps[i + 1] > s.area[1] && lamps[i + 1] < s.area[3]) lamps[i + 1] = s.lampLines.reduce((a, b) => (Math.abs(b - lamps[i + 1]) < Math.abs(a - lamps[i + 1]) ? b : a));
const forest: number[] = [], planted: number[] = treeNodes.slice();
const STEP = 5.5;
for (let z = -H; z < H; z += STEP) for (let x = -H; x < H; x += STEP) {
  const rnd = random(x, z), px = x + rnd() * STEP, pz = z + rnd() * STEP, r = rnd();
  if (!inside(px, pz) || blocked.get(px, pz)) continue;
  const c = cover.get(px, pz);
  if (c === 3 ? r < 0.85 : c === 2 ? r < 0.22 : c === 1 && r < (region.pavements && Math.hypot(px, pz) < region.playRadius ? 0.2 : 0.13)) (c === 3 ? forest : planted).push(px, pz);
}
for (const r of surface) if (['secondary', 'tertiary', 'residential', 'primary'].includes(r.cls) && !r.bridge && r.name) {
  let carry = 4;
  for (let k = 0; k + 3 < r.pts.length; k += 2) {
    const dx = r.pts[k + 2] - r.pts[k], dz = r.pts[k + 3] - r.pts[k + 1], L = Math.hypot(dx, dz);
    for (; carry < L; carry += 9) for (const side of [-1, 1]) {
      const off = (r.w / 2 + 1.9) * side, x = r.pts[k] + (dx / L) * carry - (dz / L) * off, z = r.pts[k + 1] + (dz / L) * carry + (dx / L) * off;
      if (inside(x, z) && !blocked.get(x, z) && !(region.pavements && Math.hypot(x, z) < region.playRadius)) planted.push(x, z);
    }
    carry -= L;
  }
}
// ---------------------------------------------------------------- pavements and planting
// Raised pavements run beside the streets and stop where another carriageway, a building, a stream or a
// photographed stretch is in the way. Which streets have one, and its width, is an estimate.
const walks: Walk[] = [], leafless: number[] = [], shrubs: number[] = [], WALK = 2.2, solid = new Mask(H, 0.5); for (const d of drafts) if (!d.part && d.kind !== 'roof') solid.stroke([...d.rings[0], d.rings[0][0], d.rings[0][1]], 1); for (const d of drafts) if (!d.part && d.kind !== 'roof') solid.fill(d.rings);
const street0 = planted.length;
if (region.pavements) {
  const carriage = surface.filter(r => vehicular(r) || r.cls === 'stream'), hedged = region.pavements.hedge ? new RegExp(region.pavements.hedge) : null, WALKED = /^(secondary|tertiary|residential)$/;
  const boxes = carriage.map(r => bounds(r.pts)), nearBuilt = (x: number, z: number) => Math.hypot(x, z) < region.playRadius;
  const clear = (x: number, z: number, need: number) => carriage.every((r, i) => { const b = boxes[i], m = r.w / 2 + need; if (x < b.x0 - m || x > b.x1 + m || z < b.z0 - m || z > b.z1 + m) return true; for (let k = 0; k + 3 < r.pts.length; k += 2) if (closestOnSegment(x, z, r.pts[k], r.pts[k + 1], r.pts[k + 2], r.pts[k + 3]).d < m) return false; return true; });
  const free = (x: number, z: number) => inside(x, z) && !solid.get(x, z) && !zone.get(x, z) && !paved.some(s => x > s.area[0] - 1 && x < s.area[2] + 1 && z > s.area[1] - 1 && z < s.area[3] + 1);
  for (const r of surface) if (WALKED.test(r.cls) && !r.bridge) for (const side of r.oneway ? [1] as const : [1, -1] as const) {
    const hedge = !!hedged?.test(r.name ?? ''), off = r.w / 2 + 0.05 + (hedge ? 1.05 : 0) + WALK / 2, line = offsetLine(r.pts, off * side), dense: number[] = [];
    for (let k = 0; k + 3 < line.length; k += 2) { const L = Math.hypot(line[k + 2] - line[k], line[k + 3] - line[k + 1]), n = Math.max(1, Math.round(L)); for (let i = 0; i < n; i++) dense.push(line[k] + ((line[k + 2] - line[k]) * i) / n, line[k + 1] + ((line[k + 3] - line[k + 1]) * i) / n); } dense.push(...line.slice(-2));
    let run: number[] = []; const close = () => {
      let L = 0; for (let i = 2; i < run.length; i += 2) L += Math.hypot(run[i] - run[i - 2], run[i + 1] - run[i - 1]);
      if (L > 4) {
        // Points on a straight line are dropped.
        const pts = [run[0], run[1]]; for (let i = 2; i + 2 < run.length; i += 2) { const a = pts.length - 2; let far = 0; for (let q = 2; q <= i; q += 2) far = Math.max(far, closestOnSegment(run[q], run[q + 1], pts[a], pts[a + 1], run[i + 2], run[i + 3]).d * (Math.hypot(run[q] - pts[a], run[q + 1] - pts[a + 1]) > 0 ? 1 : 0)); if (far > 0.04 && Math.hypot(run[i] - pts[a], run[i + 1] - pts[a + 1]) > 0.5) pts.push(run[i], run[i + 1]); } pts.push(...run.slice(-2));
        walks.push({ pts, w: WALK, side, ...(hedge && L > 8 ? { hedge: true } : {}) });
        for (let i = 6, s = 0; i + 6 < run.length; i += 2, s++) if (s % 9 === 0) { const dx = run[i + 2] - run[i], dz = run[i + 3] - run[i + 1], l = Math.hypot(dx, dz) || 1, o = hedge ? WALK / 2 + 0.5 : WALK / 2 - 0.35; (hedge ? leafless : planted).push(run[i] + (dz / l) * o * side, run[i + 1] - (dx / l) * o * side); }
      } run = [];
    };
    for (let i = 0; i < dense.length; i += 2) { const x = dense[i], z = dense[i + 1]; if (nearBuilt(x, z) && free(x, z) && clear(x, z, WALK / 2 - 0.1)) run.push(x, z); else close(); } close();
  }
}
// Bushes along the foot of the blocks: invented planting.
for (const d of drafts) if (d.look && !d.part && !d.id.includes('~') && !d.photo) { const rnd = random(d.rings[0][0], d.rings[0][1]), r = signedArea(d.rings[0]) > 0 ? d.rings[0] : null; for (let i = 0; i < d.rings[0].length; i += 2) { const j = (i + 2) % d.rings[0].length, ax = d.rings[0][i], az = d.rings[0][i + 1], dx = d.rings[0][j] - ax, dz = d.rings[0][j + 1] - az, L = Math.hypot(dx, dz), s = r ? 1 : -1; for (let q = 0.8; q < L - 0.6; q += 1.25) { const o = 1.5 + rnd() * 0.8, x = ax + (dx / L) * q + (dz / L) * o * s, z = az + (dz / L) * q - (dx / L) * o * s; if (rnd() < 0.62 && inside(x, z) && !solid.get(x, z) && !d.street) shrubs.push(x, z); } } }
const onWalk = new Mask(H, 0.5); for (const w of walks) onWalk.stroke(w.pts, w.w + 0.6); for (const r of surface) if (vehicular(r)) onWalk.stroke(r.pts, r.w + 1);
for (const s of region.squares ?? []) { for (const y of s.yards) onWalk.fill([y.ring]); leafless.push(...s.bareTrees); }
for (let i = street0 - 2; i >= treeNodes.length; i -= 2) if (onWalk.get(planted[i], planted[i + 1])) planted.splice(i, 2);
for (let i = shrubs.length - 2; i >= 0; i -= 2) if (onWalk.get(shrubs[i], shrubs[i + 1])) shrubs.splice(i, 2);
for (const s of region.squares ?? []) for (let i = planted.length - 2; i >= 0; i -= 2) if (s.yards.some(y => inPolygon(planted[i], planted[i + 1], [y.ring])) || s.props.some(p => Math.hypot(p.x - planted[i], p.z - planted[i + 1]) < Math.max(p.w, p.d) / 2 + 1.5)) planted.splice(i, 2);
// Paved surrounds of the blocks and a path from each to the nearest street, painted on the ground.
for (const d of drafts.slice()) if (d.look && !d.part && !d.id.includes('~') && !d.photo) {
  areas.push({ cls: 'apron', rings: [d.rings[0]] });
  let best = 90, q = null as null | { x: number; z: number }; for (const r of surface) if ((vehicular(r) && r.cls !== 'rail' && !/motorway|trunk/.test(r.cls) || /^(footway|path|pedestrian)$/.test(r.cls)) && !r.bridge) for (let k = 0; k + 3 < r.pts.length; k += 2) { const c = closestOnSegment(d.cx, d.cz, r.pts[k], r.pts[k + 1], r.pts[k + 2], r.pts[k + 3]); if (c.d < best) { best = c.d; q = c; } }
  if (!q) continue; const dx = (q.x - d.cx) / best, dz = (q.z - d.cz) / best; let hit = false; for (let s = 0; s < best; s += 1) { const x = d.cx + dx * s, z = d.cz + dz * s; if (drafts.some(o => o !== d && !o.part && !o.hidden && inPolygon(x, z, o.rings))) hit = true; } if (!hit) areas.push({ cls: 'lane', rings: [[d.cx, d.cz, q.x, q.z]] });
}
for (const d of drafts) if (!d.look && !d.part && !d.hidden && !d.photo && !d.id.includes('~') && d.kind !== 'roof') areas.push({ cls: 'court', rings: [d.rings[0]] });
// Beds, hedges, stream banks and parked cars: invented fittings on mapped ground.
const cars: number[] = [];
if (region.pavements) {
  const reach = region.playRadius, off = new Mask(H, 0.5), estate = new Mask(H, 1), keepOut = new Mask(H, 0.5);
  for (const a of areas) if (/^(residential|university)$/.test(a.cls)) estate.fill(a.rings);
  for (const a of areas) if (/^(apron|court)$/.test(a.cls)) off.stroke([...a.rings[0], a.rings[0][0], a.rings[0][1]], a.cls === 'apron' ? 11.4 : 6.4); else if (a.cls === 'lane') off.stroke(a.rings[0], 3.8);
  for (const s of region.squares ?? []) { for (const y of s.yards) keepOut.fill([y.ring]); for (const p of s.props) keepOut.stroke([p.x, p.z, p.x + 0.1, p.z], Math.max(p.w, p.d) + 2); }
  for (const s of paved) keepOut.fill([[s.area[0], s.area[1], s.area[2], s.area[1], s.area[2], s.area[3], s.area[0], s.area[3]]]);
  const open = (x: number, z: number) => inside(x, z) && !solid.get(x, z) && !onWalk.get(x, z) && !keepOut.get(x, z) && !zone.get(x, z);
  const hard = new Mask(H, 0.5); for (const a of areas) if (['water', 'parking', 'pitch', 'playground', 'plaza', 'farmland'].includes(a.cls)) hard.fill(a.rings);
  const drives = new Mask(H, 0.5); for (const r of surface) if (r.cls !== 'stream') drives.stroke(r.pts, r.w + 0.7);
  const bed = plantBeds((x, z) => estate.get(x, z) === 1 && !blocked.get(x, z) && !off.get(x, z) && open(x, z), reach);
  areas.push(...bed.beds); shrubs.push(...bed.shrubs); planted.push(...bed.trees);
  shrubs.push(...plantHedges(surface.filter(r => /^(footway|path|service|pedestrian)$/.test(r.cls) && !r.bridge), (x, z) => estate.get(x, z) === 1 && !hard.get(x, z) && !drives.get(x, z) && !off.get(x, z) && open(x, z)));
  shrubs.push(...plantBanks(surface.filter(r => r.cls === 'stream'), (x, z) => Math.hypot(x, z) < reach && !hard.get(x, z) && !drives.get(x, z) && open(x, z)));
  const lots = parkCars(areas.filter(a => a.cls === 'parking'), (x, z) => !open(x, z) || !!drives.get(x, z)); areas.push(...lots.bays); cars.push(...lots.cars);
}
const r2 = (v: number) => Math.round(v * 100) / 100;
// Mapped bus stops, signals, poles and benches, moved from the mapped point to the edge of the nearest street.
const things: { kind: (typeof THINGS)[number]; x: number; z: number; a: number }[] = [];
{
  const lanes = new Mask(H, 0.5); for (const r of surface) if (vehicular(r)) lanes.stroke(r.pts, r.w);
  const free = (x: number, z: number) => inside(x, z) && !solid.get(x, z) && !lanes.get(x, z) && !paved.some(s => x > s.area[0] && x < s.area[2] && z > s.area[1] && z < s.area[3]);
  const put = (kind: (typeof THINGS)[number], x: number, z: number, nx: number, nz: number) => { if (free(x, z)) things.push({ kind, x, z, a: Math.round((Math.atan2(-nz, nx) * 180) / Math.PI) }); };
  for (const m of mapped) {
    let best = 30, hit = null as null | { r: (typeof surface)[number]; x: number; z: number; dx: number; dz: number };
    for (const r of surface) if ((m.kind === 'bench' ? true : street(r)) && r.cls !== 'stream' && r.cls !== 'rail' && !r.bridge) for (let k = 0; k + 3 < r.pts.length; k += 2) { const q = closestOnSegment(m.x, m.z, r.pts[k], r.pts[k + 1], r.pts[k + 2], r.pts[k + 3]), l = Math.hypot(r.pts[k + 2] - r.pts[k], r.pts[k + 3] - r.pts[k + 1]); if (l && q.d < best) { best = q.d; hit = { r, x: q.x, z: q.z, dx: (r.pts[k + 2] - r.pts[k]) / l, dz: (r.pts[k + 3] - r.pts[k + 1]) / l }; } }
    if (!hit) { if (m.kind === 'pole') put('pole', m.x, m.z, 1, 0); continue; }
    const { r, dx, dz } = hit, hedge = region.pavements?.hedge && new RegExp(region.pavements.hedge).test(r.name ?? '') ? 1.05 : 0;
    // Side of the street the point lies on; on the centre line, the right-hand side.
    const side = best > 0.4 ? Math.sign((m.x - hit.x) * -dz + (m.z - hit.z) * dx) || 1 : 1, ux = -dz * side, uz = dx * side, edge = r.w / 2, at = (o: number, along = 0) => [hit!.x + ux * o + dx * along, hit!.z + uz * o + dz * along] as const;
    if (m.kind === 'stop') { put('sign', ...at(edge + 0.45 + hedge), -ux, -uz); if (m.shelter) put('shelter', ...at(edge + 2.95 + hedge, -3), -ux, -uz); }
    else if (m.kind === 'signal') for (const way of r.oneway ? [1] : [1, -1]) {
      // On the right just behind the crossing; moved on while a side street is in the way.
      for (const on of [2.8, 5, 8, 11]) { const x = hit.x - dz * way * (edge + 0.5) + dx * way * on, z = hit.z + dx * way * (edge + 0.5) + dz * way * on; if (free(x, z)) { put('signal', x, z, dz * way, -dx * way); break; } }
    } else { const o = Math.max(best, edge + (m.kind === 'pole' ? 0.5 : 0.7)); put(m.kind, ...at(o), -ux, -uz); }
  }
  // Few signals are mapped. Junctions of main streets (by class, or four lanes) inside the play area get signals and zebra crossings too: an estimate.
  const MAIN = /^(primary|secondary|tertiary)$/, done: number[][] = [];
  if (region.pavements) for (const [id, l] of legs) {
    const main = l.filter(q => (MAIN.test(q.r.cls) || q.r.lanes >= 4) && !q.r.bridge); if (main.reduce((n, q) => n + q.n, 0) < 3) continue;
    // Three clearly different directions; a street that only splits into two one-way halves is no junction.
    const ways: number[][] = [];
    for (const { r } of main) for (const step of [1, -1]) {
      let i = r.nodes.indexOf(id), run = 0; const ax = r.pts[2 * i], az = r.pts[2 * i + 1]; while (run < 25 && i + step >= 0 && i + step < r.nodes.length) { run += Math.hypot(r.pts[2 * (i + step)] - r.pts[2 * i], r.pts[2 * (i + step) + 1] - r.pts[2 * i + 1]); i += step; }
      const dx = r.pts[2 * i] - ax, dz = r.pts[2 * i + 1] - az, L = Math.hypot(dx, dz); if (L > 1 && ways.every(w => w[0] * (dx / L) + w[1] * (dz / L) < 0.7)) ways.push([dx / L, dz / L]);
    }
    if (ways.length < 3) continue;
    const i0 = main[0].r.nodes.indexOf(id), jx = main[0].r.pts[2 * i0], jz = main[0].r.pts[2 * i0 + 1];
    if (Math.hypot(jx, jz) > region.playRadius || zone.get(jx, jz) || mapped.some(m => m.kind === 'signal' && Math.hypot(m.x - jx, m.z - jz) < 45) || done.some(d => Math.hypot(d[0] - jx, d[1] - jz) < 45)) continue;
    done.push([jx, jz]); const across = Math.max(...main.map(q => q.r.w));
    for (const { r } of main) for (const step of [1, -1]) {
      // Walk along the leg to a point clear of the crossing street.
      let i = r.nodes.indexOf(id), left = across / 2 + 4.5; 
      while (i + step >= 0 && i + step < r.nodes.length) {
        const ax = r.pts[2 * i], az = r.pts[2 * i + 1], bx = r.pts[2 * (i + step)], bz = r.pts[2 * (i + step) + 1], L = Math.hypot(bx - ax, bz - az); if (L < left) { left -= L; i += step; continue; }
        const ux = (bx - ax) / L, uz = (bz - az) / L, x = ax + ux * left, z = az + uz * left; if (!paved.some(s => x > s.area[0] - 2 && x < s.area[2] + 2 && z > s.area[1] - 2 && z < s.area[3] + 2) && !crossings.some((_, k) => k % 2 === 0 && Math.hypot(crossings[k] - x, crossings[k + 1] - z) < 12)) crossings.push(x, z);
        // Cars come towards the junction (-u) and keep right; the signal stands just past the crossing, in sight of the stop line.
        if (!(r.oneway && step === 1)) { const o = r.w / 2 + 0.5, sx = x - ux * 2.8 + uz * o, sz = z - uz * 2.8 - ux * o; put('signal', sx, sz, -uz, ux); }
        break;
      }
    }
  }
  // Lane lines stop at crossings, and between a crossing and the junction behind it.
  for (let i = 0; i < crossings.length; i += 2) {
    let best = 3, hit: (typeof surface)[number] | null = null, s = 0;
    for (const r of surface) if (r.cls in WIDTH && !r.bridge) for (let k = 0, run = 0; k + 3 < r.pts.length; k += 2) { const q = closestOnSegment(crossings[i], crossings[i + 1], r.pts[k], r.pts[k + 1], r.pts[k + 2], r.pts[k + 3]), L = Math.hypot(r.pts[k + 2] - r.pts[k], r.pts[k + 3] - r.pts[k + 1]); if (q.d < best) { best = q.d; hit = r; s = run + L * q.t; } run += L; }
    if (hit) (hit.gaps ??= []).push(r2(s - 4.1), r2(s + 4.1));
  }
  for (const r of surface) if (r.gaps) {
    const l = Array.from({ length: r.gaps.length / 2 }, (_, i) => [r.gaps![2 * i], r.gaps![2 * i + 1]]).sort((a, b) => a[0] - b[0]), out: number[][] = [];
    for (const g of l) { const last = out[out.length - 1]; if (last && g[0] - last[1] < 6) last[1] = Math.max(last[1], g[1]); else out.push(g); } r.gaps = out.flat();
  }
  const wide = { shelter: 3.4, sign: 0.9, signal: 1.2, pole: 1.2, bench: 1.6 }, crowded = (l: number[]) => { for (let i = l.length - 2; i >= 0; i -= 2) if (things.some(t => Math.hypot(t.x - l[i], t.z - l[i + 1]) < wide[t.kind])) l.splice(i, 2); };
  for (const l of [planted, shrubs, leafless]) crowded(l);
  // Drivers must see the signal: invented trees on the last metres before it are left out.
  for (const t of things) if (t.kind === 'signal') {
    const fx = Math.sin((t.a * Math.PI) / 180), fz = Math.cos((t.a * Math.PI) / 180);
    for (const [l, from] of [[planted, treeNodes.length], [leafless, 0]] as const) for (let i = l.length - 2; i >= from; i -= 2) { const dx = l[i] - t.x, dz = l[i + 1] - t.z, along = dx * fx + dz * fz; if (along > -20 && along < 1.5 && Math.abs(dx * fz - dz * fx) < 4) l.splice(i, 2); }
  }
  // Hedges leave the kerb open at bus stops and crossings.
  const doors = things.filter(t => t.kind === 'sign').map(t => ({ x: t.x, z: t.z, reach: 3, half: 6 }));
  for (let i = 0; i < crossings.length; i += 2) {
    let best = 3, on: (typeof surface)[number] | null = null; for (const r of surface) if (street(r)) for (let k = 0; k + 3 < r.pts.length; k += 2) { const q = closestOnSegment(crossings[i], crossings[i + 1], r.pts[k], r.pts[k + 1], r.pts[k + 2], r.pts[k + 3]); if (q.d < best) { best = q.d; on = r; } }
    if (on) doors.push({ x: crossings[i], z: crossings[i + 1], reach: on.w / 2 + 4, half: 2.2 });
  }
  for (const w of walks.splice(0)) {
    if (!w.hedge) { walks.push(w); continue; }
    const s = [0]; for (let i = 2; i < w.pts.length; i += 2) s.push(s.at(-1)! + Math.hypot(w.pts[i] - w.pts[i - 2], w.pts[i + 1] - w.pts[i - 1]));
    const L = s.at(-1)!, open: number[][] = [];
    for (const d of doors) { let best = d.reach, at = -1; for (let k = 0; k + 3 < w.pts.length; k += 2) { const q = closestOnSegment(d.x, d.z, w.pts[k], w.pts[k + 1], w.pts[k + 2], w.pts[k + 3]); if (q.d < best && (q.t > 0 || k) && (q.t < 1 || k + 4 < w.pts.length)) { best = q.d; at = s[k / 2] + q.t * (s[k / 2 + 1] - s[k / 2]); } } if (at >= 0) open.push([Math.max(0, at - d.half), Math.min(L, at + d.half)]); }
    const point = (d: number) => { let k = 0; while (k + 2 < s.length && s[k + 1] < d) k++; const t = (d - s[k]) / (s[k + 1] - s[k] || 1); return [w.pts[2 * k] + (w.pts[2 * k + 2] - w.pts[2 * k]) * t, w.pts[2 * k + 1] + (w.pts[2 * k + 3] - w.pts[2 * k + 1]) * t]; };
    const piece = (a: number, b: number, hedge: boolean) => { if (b - a < 0.05) return; const pts = point(a); s.forEach((d, i) => { if (d > a + 0.05 && d < b - 0.05) pts.push(w.pts[2 * i], w.pts[2 * i + 1]); }); pts.push(...point(b)); walks.push({ pts, w: w.w, side: w.side, ...(hedge && b - a > 2 ? { hedge: true } : {}) }); };
    let at = 0; for (const [a, b] of open.sort((p, q) => p[0] - q[0])) { if (b <= at) continue; const from = Math.max(at, a); piece(at, from, true); piece(from, b, false); at = b; } piece(at, L, true);
  }
}
// Photographed streets bring their own trees.
for (const s of paved) { for (const l of [forest, planted]) for (let i = l.length - 2; i >= 0; i -= 2) if (l[i] > s.area[0] && l[i] < s.area[2] && l[i + 1] > s.area[1] && l[i + 1] < s.area[3]) l.splice(i, 2); }

// ---------------------------------------------------------------- chunks
const chunkOf = (v: number) => Math.max(0, Math.min(NC - 1, Math.floor((v + H) / CS)));
const chunks: ChunkData[] = [];
for (let cz = 0; cz < NC; cz++) for (let cx = 0; cx < NC; cx++) {
  const heights: number[] = [], per = CS / TC;
  for (let j = 0; j <= per; j++) for (let i = 0; i <= per; i++) heights.push(Math.round(ground[(cz * per + j) * TN + cx * per + i] * 100));
  chunks.push({ cx, cz, heights, buildings: [], roads: [], areas: [], decks: [], treesForest: [], treesPlanted: [], lamps: [], crossings: [], lampDirs: [], glow: [] });
}
const at = (x: number, z: number) => chunks[chunkOf(z) * NC + chunkOf(x)];
/** Adds an item to every chunk its padded bounding box touches (geometry is not clipped). */
const spread = (l: number[], pad: number, add: (c: ChunkData) => void) => {
  const b = bounds(l);
  if (b.x1 + pad < -H || b.x0 - pad > H || b.z1 + pad < -H || b.z0 - pad > H) return;
  for (let j = chunkOf(b.z0 - pad); j <= chunkOf(b.z1 + pad); j++) for (let i = chunkOf(b.x0 - pad); i <= chunkOf(b.x1 + pad); i++) add(chunks[j * NC + i]);
};
const heightSources: Record<string, number> = {};
for (const { cx, cz, area: _a, ...b } of drafts) {
  if (!b.part) heightSources[b.hs] = (heightSources[b.hs] ?? 0) + 1;
  at(cx, cz).buildings.push({ ...b, rings: b.rings.map(r => r.map(r2)), h: r2(b.h), gMin: r2(b.gMin), gMean: r2(b.gMean) });
}
for (const s of paved) {
  const [x0, z0, x1, z1] = s.area; (at((x0 + x1) / 2, (z0 + z1) / 2).models ??= []).push(s.model);
  for (const f of s.floors) (at((f[0] + f[2]) / 2, (f[1] + f[3]) / 2).floors ??= []).push(f);
  // Hedges, walls and posts block the way but are drawn by the model.
  s.solids.forEach((o, i) => at(o.ring[0], o.ring[1]).buildings.push({ id: `${s.model}~${i}`, src: 'osm', kind: 'other', rings: [o.ring], h: o.h, minH: 0, levels: 1, hs: 'est-default', gMin: o.y, gMean: o.y, hidden: true }));
}
for (const { layer: _l, tunnel: _t, nodes: _n, id: _i, ...r } of surface) { const o: Road = { ...r, w: r2(r.w), pts: r.pts.map(r2) }; spread(r.pts, r.w + 4, c => c.roads.push(o)); }
for (const a of areas) { const o: Area = { cls: a.cls, rings: a.rings.map(r => r.map(r2)) }; spread(a.rings[0], /^(apron|court)$/.test(a.cls) ? 6 : 1.5, c => c.areas.push(o)); }
for (const c of chains) {
  let piece: Deck | null = null, home: ChunkData | null = null;
  for (let i = 0; i + 1 < c.ys.length; i++) {
    const a = [c.pts[2 * i], c.ys[i], c.pts[2 * i + 1]].map(r2), b = [c.pts[2 * i + 2], c.ys[i + 1], c.pts[2 * i + 3]].map(r2), to = at((a[0] + b[0]) / 2, (a[2] + b[2]) / 2);
    if (to !== home || !piece) { piece = { w: r2(c.w + 1), cls: c.cls, pts: a, ...(c.lanes > 1 && c.cls in WIDTH ? { lanes: c.lanes, ...(c.oneway ? { oneway: true } : {}) } : {}) }; home = to; to.decks.push(piece); }
    piece.pts.push(...b);
  }
}
for (let i = 0; i < cars.length; i += 4) { const c = at(cars[i], cars[i + 1]); (c.cars ??= []).push(Math.round((cars[i] + H - c.cx * CS) * 10), Math.round((cars[i + 1] + H - c.cz * CS) * 10), cars[i + 2], cars[i + 3]); }
for (const t of things) { const c = at(t.x, t.z); (c.things ??= []).push(THINGS.indexOf(t.kind), Math.round((t.x + H - c.cx * CS) * 10), Math.round((t.z + H - c.cz * CS) * 10), t.a); }
for (const w of walks) { const o: Walk = { ...w, pts: w.pts.map(r2) }; spread(w.pts, 3, c => (c.walks ??= []).push(o)); }
for (const s of region.squares ?? []) {
  for (const y of s.yards) spread(y.ring, 0, c => (c.yards ??= []).push(y));
  s.props.forEach((p, i) => {
    (at(p.x, p.z).props ??= []).push(p); const g = p.at ?? groundAt(p.x, p.z);
    if (isSolid(p)) at(p.x, p.z).buildings.push({ id: `prop~${i}`, src: 'osm', kind: 'other', rings: [propRing(p).map(r2)], h: r2((p.y ?? 0) + p.h), minH: 0, levels: 1, hs: 'est-default', gMin: r2(g), gMean: r2(g), hidden: true });
    // Steps are walked on as one sloping surface; only stairs along the x or z axis are supported.
    if (p.t === 'stairs') (at(p.x, p.z).floors ??= []).push(...Array.from({ length: 24 }, (_, k): number[] => { const f = (k + 1) / 24, a = ((p.a ?? 0) * Math.PI) / 180, sx = Math.round(Math.sin(a)), sz = Math.round(Math.cos(a)), run = p.d / 24, o = p.d / 2 - run * (k + 0.5), x = p.x + sx * o, z = p.z + sz * o, hx = sx ? run / 2 : p.w / 2, hz = sz ? run / 2 : p.w / 2, y = r2(g + (p.y ?? 0) + p.h * f); return [r2(x - hx), r2(z - hz), r2(x + hx), r2(z + hz), y, y]; }));
  });
}
const scatter = (l: number[], key: 'treesForest' | 'treesPlanted' | 'lamps' | 'crossings' | 'shrubs' | 'treesBare' | 'treesPine') => {
  for (let i = 0; i < l.length; i += 2) { const c = at(l[i], l[i + 1]); (c[key] ??= []).push(Math.round((l[i] + H - c.cx * CS) * 10), Math.round((l[i + 1] + H - c.cz * CS) * 10)); }
};
scatter(forest, 'treesForest'); scatter(planted, 'treesPlanted'); scatter(lamps, 'lamps'); scatter(crossings, 'crossings'); scatter(shrubs, 'shrubs'); scatter(leafless, 'treesBare'); for (const s of region.squares ?? []) scatter(s.pines ?? [], 'treesPine');
for (let i = 0; i < lamps.length; i += 2) {
  // Lamp arms reach over the nearest street or path.
  let best = 25, dir = 0, low = 1; for (const r of surface) if (street(r)) for (let k = 0; low && k + 3 < r.pts.length; k += 2) if (closestOnSegment(lamps[i], lamps[i + 1], r.pts[k], r.pts[k + 1], r.pts[k + 2], r.pts[k + 3]).d < r.w / 2 + 5) low = 0;
  for (const r of surface) if (r.cls !== 'stream' && r.cls !== 'rail') for (let k = 0; k + 3 < r.pts.length; k += 2) { const q = closestOnSegment(lamps[i], lamps[i + 1], r.pts[k], r.pts[k + 1], r.pts[k + 2], r.pts[k + 3]); if (q.d < best && q.d > 0.05) { best = q.d; dir = (Math.atan2(-(q.z - lamps[i + 1]), q.x - lamps[i]) * 180) / Math.PI; } }
  at(lamps[i], lamps[i + 1]).lampDirs.push(Math.round(dir)); (at(lamps[i], lamps[i + 1]).lampLow ??= []).push(low);
  spread([lamps[i], lamps[i + 1]], 14, c => c.glow.push(Math.round((lamps[i] + H - c.cx * CS) * 10), Math.round((lamps[i + 1] + H - c.cz * CS) * 10)));
}

// ---------------------------------------------------------------- spawn, manifest
const want = proj.toLocal(region.spawn.lat, region.spawn.lon);
let spawn = { x: want.x, z: want.z, yaw: (-region.spawn.headingDeg * Math.PI) / 180 }, best = Infinity;
for (const r of surface) if (r.name && r.cls in WIDTH && !r.bridge && !/motorway|trunk/.test(r.cls)) for (let k = 0; k + 3 < r.pts.length; k += 2) {
  const mx = (r.pts[k] + r.pts[k + 2]) / 2, mz = (r.pts[k + 1] + r.pts[k + 3]) / 2, d = Math.hypot(mx - want.x, mz - want.z);
  // yaw 0 looks north (-z); positive turns left.
  if (!region.spawn.exact && d < best) { best = d; spawn = { x: r2(mx), z: r2(mz), yaw: Math.atan2(-(r.pts[k + 2] - r.pts[k]), -(r.pts[k + 3] - r.pts[k + 1])) }; }
}
const base: number[] = [], BC = 50, BN = Math.round((2 * H) / BC) + 1;
for (let j = 0; j < BN; j++) for (let i = 0; i < BN; i++) base.push(r2(groundAt(i * BC - H, j * BC - H)));
// Land cover for the low-detail stand-ins, one digit per 25 m cell.
let coverGrid = '';
for (let z = -H + 12.5; z < H; z += 25) for (let x = -H + 12.5; x < H; x += 25) coverGrid += cover.get(x, z);
for (const l of region.landmarks ?? []) places.push({ name: l.name, type: 'address', ...proj.toLocal(l.lat, l.lon) });
const seen = new Set<string>();
const uniq = places.filter(p => { const k = `${p.name}|${Math.round(p.x / 40)}|${Math.round(p.z / 40)}`; return !seen.has(k) && !!seen.add(k); })
  .map(p => ({ ...p, x: r2(p.x), z: r2(p.z) })).sort((a, b) => a.name.localeCompare(b.name, 'ko'));
const stats = { buildings: drafts.filter(d => !d.part && !d.id.includes('~')).length, buildingsOverture: drafts.filter(d => d.src === 'overture').length,
  ...Object.fromEntries(Object.entries(heightSources).map(([k, v]) => [`height:${k}`, v])),
  roads: raw.filter(r => !r.tunnel).length, roadsWidthTagged: surface.filter(r => !r.wEst).length, tunnelsSkipped: raw.filter(r => r.tunnel).length, bridges: chains.length, bridgesExtended, bridgesArched: humps, overtureOnRoad, lampsMoved, restrictedDropped, cuts: cuts.length,
  treesMapped: treeNodes.length / 2, treesEstimated: (forest.length + planted.length - treeNodes.length) / 2, shrubs: shrubs.length / 2, parkedCars: cars.length / 4, busStops: things.filter(t => t.kind === 'sign').length, signals: things.filter(t => t.kind === 'signal').length, lamps: lamps.length / 2, places: uniq.length };
const KINDS: BuildingKind[] = ['apartment', 'house', 'commercial', 'civic', 'roof', 'other'];
const skyline: Record<string, number[][]> = {}, tones = [...new Set(drafts.map(d => d.look?.wall ?? wallTone(d)))];
for (const d of drafts) if (!d.hidden && d.kind !== 'roof' && d.h >= 5)
  (skyline[`${chunkOf(d.cx)}_${chunkOf(d.cz)}`] ??= []).push([r2(d.gMean), r2(d.h), KINDS.indexOf(d.kind) + 10 * (tones.indexOf(d.look?.wall ?? wallTone(d)) + 1), ...d.rings[0].map(v => Math.round(v * 10) / 10)]);
const r1 = (l: number[]) => l.map(v => Math.round(v * 10) / 10), touches = (l: number[]) => { const b = bounds(l); return b.x1 > -H && b.x0 < H && b.z1 > -H && b.z0 < H; };
const mapData: MapData = {
  roads: surface.filter(r => touches(r.pts)).map(r => ({ cls: r.cls, name: r.name, w: r2(r.w), pts: r1(r.pts) })), areas: areas.filter(a => !/^(apron|court|lane|bed|bay)$/.test(a.cls) && touches(a.rings[0])).map(a => ({ cls: a.cls, rings: a.rings.map(r1) })),
  buildings: drafts.filter(d => !d.part && !d.id.includes('~')).flatMap(d => d.rings.map(r1)), labels: uniq.filter(p => p.type !== 'bus_stop').map((p): [string, number, number, boolean] => [p.name, p.x, p.z, /park|residential|school|university|library|station/.test(p.type)]).sort((a, b) => +b[3] - +a[3]),
  numbers: drafts.filter(d => !d.part && /^\d{3,4}(동)?$/.test(d.name ?? '')).map(d => [d.name!, r2(d.cx), r2(d.cz)]) };
fs.writeFileSync(path.join(outDir, 'map.json'), JSON.stringify(mapData));
const manifest: Manifest = { id: region.id, name: region.name, utcOffset: region.utcOffset, skyline, tones, looks: region.complexes?.map(c => ({ name: c.name, basis: c.basis })), ...(region.pavements || region.squares ? { paving: [...new Set(['walk', 'hedge', ...(region.squares ?? []).flatMap(s => s.yards.map(y => y.tile))])] } : {}), center: region.center, halfExtent: H, playRadius: region.playRadius, chunkSize: CS, terrainCell: TC,
  far: { half: FH, cell: FC, heights: far.map(v => Math.round(v * 10) / 10) }, base: { cell: BC, heights: base }, spawn,
  cover: coverGrid,
  numbered: drafts.filter(d => /^\d{2,4}(동)?$/.test(d.name ?? '')).map((d): [string, number, number] => [d.name!.replace('동', ''), r2(d.cx), r2(d.cz)]).sort((a, b) => a[0].localeCompare(b[0])),
  chunks: chunks.map(c => `${c.cx}_${c.cz}`), places: uniq,
  sources: { osm: osm.osm3s.timestamp_osm_base, dem: demFile.source, overture: overture?.release ?? null }, stats };
fs.mkdirSync(path.join(outDir, 'chunks'), { recursive: true });
let bytes = 0;
for (const c of chunks) { const s = JSON.stringify(c); bytes += s.length; fs.writeFileSync(path.join(outDir, 'chunks', `${c.cx}_${c.cz}.json`), s); }
fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest));
let lo = Infinity, hi = -Infinity; for (const v of ground) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
console.log(stats, overtureLicences);
console.log(`terrain ${lo.toFixed(1)}..${hi.toFixed(1)} m, DEM masked ${(bare.maskedShare * 100).toFixed(1)}%, ${chunks.length} chunks, ${(bytes / 1e6).toFixed(1)} MB; spawn`, spawn);
