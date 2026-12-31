import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { makeProjection } from '../src/geo/projection.ts';
import { sampleGrid } from '../src/terrain/heightfield.ts';
import { centroid, inPolygon, signedArea } from '../src/geo/polygon.ts';
import { WorldPhysics } from '../src/physics/world-physics.ts';
import { sunPosition } from '../src/environment/sun.ts';
import { buildBuildings } from '../src/buildings/generator.ts';
import { fromPan, toPov } from '../src/ui/streetview.ts';
import { buildDecks } from '../src/roads/deck-mesh.ts';
import { buildPaving, KERB } from '../src/roads/paving-mesh.ts';
import { centreline } from '../src/buildings/roofline.ts';
import { closestOnSegment } from '../src/geo/polygon.ts';
import { THINGS, streetThings, thingRing } from '../src/environment/street-things.ts';
import { pickBuilding, wholeBuilding } from '../src/ui/building-info.ts';
import * as THREE from 'three';
import { carRing, parkedCars } from '../src/environment/cars.ts';
import { loadLedger } from '../scripts/lib/region.ts';
import type { Building, ChunkData, Manifest } from '../src/geo/types.ts';

const near = (a: number, b: number, e: number) => assert.ok(Math.abs(a - b) <= e, `${a} vs ${b}`);
const box = (x0: number, z0: number, x1: number, z1: number) => [x0, z0, x1, z0, x1, z1, x0, z1];
const house = (rings: number[][]): Building => ({ id: 't', src: 'osm', kind: 'other', rings, h: 10, minH: 0, levels: 3, hs: 'osm-height', gMin: 0, gMean: 0 });
function flat(b: Building[]) { const p = new WorldPhysics(50, 100, 5); p.add('0_0', 0, 0, new Float32Array(441), b, []); return p; }

test('projection round-trips and matches the WGS84 degree length', () => {
  const p = makeProjection(37.3065, 127.047), q = p.toLocal(37.31, 127.05), r = p.toLatLon(q.x, q.z);
  near(r.lat, 37.31, 1e-9); near(r.lon, 127.05, 1e-9);
  near(-p.toLocal(38.3065, 127.047).z, 110985, 30); near(p.toLocal(37.3065, 128.047).x, 88620, 60);
});
test('terrain sampling hits grid nodes and stays on the drawn triangles', () => {
  const h = [0, 1, 2, 5];
  assert.equal(sampleGrid(h, 2, 1, 1), 5); near(sampleGrid(h, 2, 0.5, 0.5), 1.5, 1e-9);
});
test('polygon helpers', () => {
  const r = box(0, 0, 10, 4); assert.equal(Math.abs(signedArea(r)), 40); assert.deepEqual(centroid(r), { x: 5, z: 2 });
  assert.equal(inPolygon(5, 2, [r, box(4, 1, 6, 3)]), false);
});
test('no wall can be crossed from any direction, even at flying speed', () => {
  const p = flat([house([box(-10, -5, 10, 5)])]);
  for (let a = 0; a < 360; a += 7) for (const step of [0.05, 1.5, 40]) {
    const t = (a * Math.PI) / 180, b = { x: Math.cos(t) * 25, y: 0, z: Math.sin(t) * 25 };
    for (let i = 0; i < 60 / step; i++) { p.move(b, -Math.cos(t) * step, -Math.sin(t) * step, 0.35); assert.ok(!inPolygon(b.x, b.z, [box(-10, -5, 10, 5)]), `angle ${a} step ${step}`); }
  }
});
test('walls keep the body its own radius away, so the camera never dips into them', () => {
  const p = flat([house([box(-10, -10, 10, 10)])]);
  for (let k = 0; k < 24; k++) {
    const a = (k / 24) * Math.PI * 2, b = { x: Math.sin(a) * 20, y: 0, z: Math.cos(a) * 20 }; for (let i = 0; i < 100; i++) p.move(b, -Math.sin(a) * 0.3, -Math.cos(a) * 0.3, 0.35);
    const gap = Math.hypot(Math.max(Math.abs(b.x) - 10, 0), Math.max(Math.abs(b.z) - 10, 0)); assert.ok(gap >= 0.349, `${gap.toFixed(3)} m from the wall, coming from ${k * 15} degrees`);
  }
});
test('courtyards are walkable and enclosed', () => {
  const p = flat([house([box(-10, -10, 10, 10), box(-5, -5, 5, 5)])]), b = { x: 0, y: 0, z: 0 };
  p.move(b, 3, 0, 0.35); near(b.x, 3, 1e-6); p.move(b, 20, 0, 0.35); near(b.x, 4.65, 0.01);
});
test('roofs carry a body that is above them', () => { const p = flat([house([box(-10, -10, 10, 10)])]); near(p.floor(0, 0, 12)!, 10, 1e-6); near(p.floor(0, 0, 0)!, 0, 1e-6); });
test('sun: noon is south and high in May, night is below the horizon', () => {
  const s = sunPosition(37.3, 127.05, 9, 135, 12.5); near(s.elevation, 71.5, 1.5); assert.ok(s.z > 0);
  assert.ok(sunPosition(37.3, 127.05, 9, 135, 0).elevation < -20); assert.ok(sunPosition(37.3, 127.05, 9, 135, 8).x > 0);
});
test('every building triangle is wound towards its normal, including parapets and roof rooms', () => {
  for (const kind of ['apartment', 'commercial', 'civic', 'house', 'roof'] as const) for (const m of buildBuildings([{ ...house([box(0, 0, 40, 14), box(15, 4, 25, 9)]), id: 'way/1', kind, h: 40, levels: 13 }])) for (let i = 0; i < m.index.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map(k => [...m.position.slice(m.index[i + k] * 3, m.index[i + k] * 3 + 3)]), u = b.map((v, k) => v - a[k]), v = c.map((w, k) => w - a[k]), n = m.normal.slice(m.index[i] * 3, m.index[i] * 3 + 3);
    assert.ok((u[1] * v[2] - u[2] * v[1]) * n[0] + (u[2] * v[0] - u[0] * v[2]) * n[1] + (u[0] * v[1] - u[1] * v[0]) * n[2] > 0, `${kind} ${m.facade}`);
  }
});
test('stepped fronts have windows, only end walls are blank; terraced housing is wound outwards with shops at street level', () => {
  // 8304: a 30 m slab whose front is broken into short pieces by two recesses.
  const ring = [30, 0, 30, -15, 0, -15, 0, 0, 6, 0, 6, -2, 10, -2, 10, 0, 20, 0, 20, -2, 25, -2, 25, 0], slab: Building = { ...house([ring]), kind: 'apartment', name: '8304', h: 13.5, levels: 4, gMin: 0, gMean: 0 };
  const frontOf = (b: Building, f: string) => { const a = buildBuildings([b]).find(q => q.facade === f); let n = 0; if (a) for (let i = 0; i < a.normal.length; i += 12) if (a.normal[i + 2] > 0.9) n++; return n; };
  assert.equal(frontOf(slab, 'apartment') >= 5, true);
  // An L of two wings: the two wing ends are blank, whichever wing is longer.
  const ell: Building = { ...slab, name: undefined, h: 45, levels: 15, rings: [[0, 0, 40, 0, 40, 10, 10, 10, 10, 45, 0, 45]] }, stair = buildBuildings([ell]).find(q => q.facade === 'low')!;
  assert.deepEqual([...new Set(Array.from({ length: stair.normal.length / 3 }, (_, i) => `${Math.round(stair.normal[3 * i]) + 0},${Math.round(stair.normal[3 * i + 2]) + 0}`))].sort(), ['0,1', '1,0']);
  const t: Building = { ...slab, h: 17.5, look: { type: 'terrace', wall: 0xffffff, stone: 0xffffff, terraces: true, attics: true }, street: { nx: 0, nz: 1, x: 15, z: 20, y: 0, slope: 0.04, shops: [['가게', 2, 1]] } };
  assert.equal(frontOf(t, 'terrace'), 5); assert.ok(frontOf(t, 'shop') >= 5); assert.equal(frontOf({ ...t, street: undefined }, 'shop'), 0);
  for (const a of buildBuildings([t])) for (let i = 0; i < a.index.length; i += 3) {
    const [p, q, r] = [a.index[i], a.index[i + 1], a.index[i + 2]].map(k => [a.position[3 * k], a.position[3 * k + 1], a.position[3 * k + 2]]), u = q.map((v, k) => v - p[k]), w = r.map((v, k) => v - p[k]);
    const c = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], k = 3 * a.index[i]; assert.ok(c[0] * a.normal[k] + c[1] * a.normal[k + 1] + c[2] * a.normal[k + 2] > 0, `${a.facade} triangle ${i / 3}`);
  }
});
test('building walls and roofs face outwards', () => {
  for (const ring of [box(0, 0, 10, 6), [0, 0, 0, 6, 10, 6, 10, 0]]) for (const m of buildBuildings([{ ...house([ring]), h: 6 }])) for (let i = 0; i < m.index.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map(k => [...m.position.slice(m.index[i + k] * 3, m.index[i + k] * 3 + 3)]), u = b.map((v, k) => v - a[k]), v = c.map((w, k) => w - a[k]);
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], mid = [0, 1, 2].map(k => (a[k] + b[k] + c[k]) / 3 - [5, 3, 3][k]);
    assert.ok(n[0] * mid[0] + n[1] * mid[1] + n[2] * mid[2] > 0);
  }
});
test('every built world: chunks exist, borders match, spawn is free, height sources are labelled', () => {
  for (const id of fs.readdirSync('public/world')) {
    const dir = `public/world/${id}`, m: Manifest = JSON.parse(fs.readFileSync(`${dir}/manifest.json`, 'utf8'));
    const c = new Map(m.chunks.map(k => [k, JSON.parse(fs.readFileSync(`${dir}/chunks/${k}.json`, 'utf8')) as ChunkData])), n = m.chunkSize / m.terrainCell + 1;
    const p = new WorldPhysics(m.halfExtent, m.chunkSize, m.terrainCell);
    for (const [k, d] of c) {
      assert.equal(d.heights.length, n * n); p.add(k, d.cx, d.cz, d.heights.map(v => v / 100), d.buildings, d.decks);
      const e = c.get(`${d.cx + 1}_${d.cz}`), s = c.get(`${d.cx}_${d.cz + 1}`);
      for (let i = 0; i < n; i++) { if (e) assert.equal(d.heights[i * n + n - 1], e.heights[i * n]); if (s) assert.equal(d.heights[(n - 1) * n + i], s.heights[i]); }
      for (const b of d.buildings) { assert.ok(b.h > 0 && b.h < 400 && b.rings[0].length >= 6, b.id); assert.ok(b.hs); }
    }
    const named = [...m.places.map(q => q.name), ...[...c.values()].flatMap(d => [...d.buildings, ...d.roads].map(o => o.name ?? ''))];
    assert.deepEqual(named.filter(s => /정보원|부대|특공|변전|배수지|정수장|지역난방/.test(s)), [], 'restricted sites must not be published');
    assert.equal(p.blocked(m.spawn.x, m.spawn.z, p.terrain(m.spawn.x, m.spawn.z)!, 0.35), false);
  }
});

test('street view faces the same way as the 3D camera, at the same scale', () => {
  // Yaw grows to the left from north, pan to the right.
  near(toPov(0, 0, 70, 1280, 720).pan, 0, 1e-9); near(toPov(Math.PI / 2, 0, 70, 1280, 720).pan, -90, 1e-9); near(toPov(-Math.PI / 4, 0.2, 70, 1280, 720).pan, 45, 1e-9); near(toPov(0, 0.2, 70, 1280, 720).tilt, 11.46, 0.01);
  for (const y of [-3, -1.2, 0, 0.7, 2.9, 7]) near(Math.sin(fromPan(toPov(y, 0, 70, 1280, 720).pan) - y), 0, 1e-9);
  // Wide screens hit the viewer's limit; upright phones are widened to keep the walking arrow in view.
  assert.equal(toPov(0, 0, 70, 390, 844).fov, 98); near(toPov(0, 0, 40, 1000, 500).fov, 72.1, 0.1); assert.equal(toPov(0, 0, 70, 1920, 1080).fov, 100);
});

test('the photographed building has a sound mesh and columns that block the way', () => {
  const dir = 'public/world/gwanggyo-wellbeing', m = JSON.parse(fs.readFileSync(`${dir}/photo/8304.json`, 'utf8')), n = m.position.length / 3;
  assert.equal(m.normal.length, n * 3); assert.equal(m.uv.length, n * 2); assert.ok(m.index.every((i: number) => i >= 0 && i < n)); assert.ok(m.uv.every((v: number) => v >= 0 && v <= 1));
  for (const f of ['.webp', '-night.webp', '-source.png']) assert.ok(fs.statSync(`${dir}/photo/8304${f}`).size < 1.5e6);
  const c: ChunkData = JSON.parse(fs.readFileSync(`${dir}/chunks/5_5.json`, 'utf8')), b = c.buildings.find(q => q.name === '8304')!, solids = c.buildings.filter(q => q.id.startsWith(`${b.id}~`));
  assert.equal(b.photo, '8304'); assert.equal(solids.length, m.solids.length); assert.ok(solids.every(q => q.hidden));
  // The outline is not drawn a second time.
  assert.equal(buildBuildings([b, ...solids]).length, 0);
  // Photo phones, faces and originals must stay private.
  assert.match(fs.readFileSync('.gitignore', 'utf8'), /^photos\/$/m);
});

test('the photographed street can be walked: kerb, steps and hedge behave like the real ones', () => {
  const dir = 'public/world/gwanggyo-wellbeing', m = JSON.parse(fs.readFileSync(`${dir}/photo/wellbeing-ro.json`, 'utf8')), n = m.position.length / 3;
  assert.equal(m.normal.length, n * 3); assert.equal(m.uv.length, n * 2); assert.ok(m.index.every((i: number) => i >= 0 && i < n) && m.split < m.index.length); assert.ok(m.uv.every((v: number) => v >= 0 && v <= 1));
  const c: ChunkData = JSON.parse(fs.readFileSync(`${dir}/chunks/5_5.json`, 'utf8')), p = new WorldPhysics(1250, 250, 5);
  p.add('5_5', c.cx, c.cz, c.heights.map(v => v / 100), c.buildings, c.decks, c.floors); assert.deepEqual(c.models, ['wellbeing-ro']);
  const y = (x: number, z: number) => p.floor(x, z, 77.4)!;
  near(y(150, 117) - y(150, 122), 0.15, 0.001); assert.ok(y(150, 117) - y(150, 112) > 0.5, 'the forecourt lies below the pavement');
  // Nowhere does the terrain show through, and no single step is higher than a stair.
  for (let x = 91; x < 209; x += 0.5) for (let z = 108.5; z < 137; z += 0.25) if ((x < 177.5 || z > 116) && [0, 0.25].every(d => !p.blocked(x, z + d, 77.4, 0.05))) { const t = p.terrain(x, z)!; assert.ok(y(x, z) - t > 0.005, `terrain at ${x}, ${z}`); assert.ok(Math.abs(y(x, z + 0.25) - y(x, z)) < 0.2, `step at ${x}, ${z}`); }
  assert.equal(p.blocked(130, 118.7, y(130, 118.7), 0.3), true); assert.equal(p.blocked(130, 117, y(130, 117), 0.3), false); assert.equal(p.blocked(130, 122, y(130, 122), 0.3), false);
});

const WORLD = 'public/world/gwanggyo-wellbeing', chunksOf = () => (JSON.parse(fs.readFileSync(`${WORLD}/manifest.json`, 'utf8')) as Manifest).chunks.map(k => JSON.parse(fs.readFileSync(`${WORLD}/chunks/${k}.json`, 'utf8')) as ChunkData);
const uniqueBy = <T>(l: T[], key: (v: T) => string) => [...new Map(l.map(v => [key(v), v])).values()];
/** Within the width of any of these lines, widened by `more` metres. */
const onLine = (lines: { w: number; pts: number[] }[], x: number, z: number, more: number) => lines.some(r => { for (let k = 0; k + 3 < r.pts.length; k += 2) if (closestOnSegment(x, z, r.pts[k], r.pts[k + 1], r.pts[k + 2], r.pts[k + 3]).d < r.w / 2 + more) return true; return false; });
test('pavements lie a kerb above the ground, never on a carriageway or in a house, and hedges leave the brick free', () => {
  // The checks below take the height from the code itself, so hold it against a real kerb (0.15 m measured on site) first.
  assert.ok(KERB >= 0.05 && KERB <= 0.2, `kerb of ${KERB} m`);
  let tested = 0, hedges = 0;
  for (const c of chunksOf()) {
    if (!c.walks) continue; const ox = c.cx * 250 - 1250, oz = c.cz * 250 - 1250, h = c.heights.map(v => v / 100), p = new WorldPhysics(1250, 250, 5); p.add(`${c.cx}_${c.cz}`, c.cx, c.cz, h, c.buildings, c.decks, c.floors, c.walks);
    for (const m of buildPaving(c, h, 51, 5, ox, oz)) {
      const n = m.position.length / 3; assert.ok(m.index.every(i => i < n) && m.position.every(Number.isFinite) && m.uv.every(Number.isFinite)); assert.equal(m.lamp.length, n);
      // Every ground triangle faces up and rests on the terrain at its own lift.
      for (let i = 0; i < m.index.length; i += 3) { const [a, b, d] = [0, 1, 2].map(k => m.index[i + k] * 3), q = m.position; if (m.normal[a + 1] < 0.5) continue; const up = (q[b + 2] - q[a + 2]) * (q[d] - q[a]) - (q[b] - q[a]) * (q[d + 2] - q[a + 2]); assert.ok(up > -1e-3, `${m.tile} winding`); if (m.tile !== 'hedge') near(q[a + 1] - sampleGrid(h, 51, (q[a] - ox) / 5, (q[a + 2] - oz) / 5), m.tile === 'walk' ? KERB : 0.05, 0.02); }
    }
    for (const w of c.walks) for (let i = 0; i + 3 < w.pts.length; i += 2) {
      const x = (w.pts[i] + w.pts[i + 2]) / 2, z = (w.pts[i + 1] + w.pts[i + 3]) / 2; if (x < ox || z < oz || x >= ox + 250 || z >= oz + 250) continue; tested++; if (w.hedge) hedges++;
      for (const r of c.roads) if (/^(primary|secondary|tertiary|residential|service|living_street|unclassified)$/.test(r.cls) && !r.bridge) for (let k = 0; k + 3 < r.pts.length; k += 2) assert.ok(closestOnSegment(x, z, r.pts[k], r.pts[k + 1], r.pts[k + 2], r.pts[k + 3]).d > r.w / 2 + 0.7, `pavement on the road at ${x}, ${z}`);
      const y = p.terrain(x, z)!; near(p.floor(x, z, y)!, y + KERB, 0.02); assert.equal(p.blocked(x, z, y, 0.3), false, `blocked at ${x}, ${z}`);
    }
  }
  assert.ok(tested > 500 && hedges > 20, `${tested} ${hedges}`);
});
test('all complexes have their design, and pitched roofs cover the whole block', () => {
  const all = chunksOf().flatMap(c => c.buildings), named = all.filter(b => /^8[0-8]\d\d$/.test(b.name ?? '') && !b.id.includes('~')); assert.ok(named.length >= 74);
  for (const b of named) assert.ok(b.look, b.name);
  assert.ok(all.filter(b => b.hs === 'published').every(b => b.levels === (b.site === '광교역참누리포레스트' ? 7 : 4)) && all.some(b => b.hs === 'published'));
  for (const b of named.filter(q => q.look!.type === 'villa')) {
    const r = signedArea(b.rings[0]) > 0 ? b.rings[0] : b.rings[0].reduce<number[]>((l, _, i) => i % 2 ? l : [b.rings[0][i], b.rings[0][i + 1], ...l], []), l = centreline(r); assert.ok(l, `no ridge on ${b.name}`);
    for (let i = 0; i < r.length; i += 2) { let best = Infinity; for (let k = 0; k + 1 < l.length; k++) { const q = closestOnSegment(r[i], r[i + 1], l[k].x, l[k].z, l[k + 1].x, l[k + 1].z), s = l[k], side = (r[i] - q.x) * -s.dz + (r[i + 1] - q.z) * s.dx; best = Math.min(best, q.d - Math.max(...[k, k + 1].map(j => side > 0 ? l[j].a : l[j].b))); } assert.ok(best < 0.9, `${b.name} corner ${i / 2} sticks out ${best.toFixed(2)} m`); }
  }
});
test('the stairs of the inner square can be climbed and lead up to the next row', () => {
  const c: ChunkData = JSON.parse(fs.readFileSync(`${WORLD}/chunks/5_4.json`, 'utf8')), d: ChunkData = JSON.parse(fs.readFileSync(`${WORLD}/chunks/5_5.json`, 'utf8')), p = new WorldPhysics(1250, 250, 5); for (const q of [c, d]) p.add(`${q.cx}_${q.cz}`, q.cx, q.cz, q.heights.map(v => v / 100), q.buildings, q.decks, q.floors, q.walks);
  let y = p.floor(229.5, 4, 90)!; const y0 = y; for (let z = 4; z > -14; z -= 0.1) { const f = p.floor(229.5, z, y)!; assert.ok(Math.abs(f - y) < 0.45, `step of ${(f - y).toFixed(2)} at ${z}`); assert.equal(p.blocked(229.5, z, f, 0.35), false); y = f; } assert.ok(y - y0 > 1.8);
});
test('new block designs and site objects have no inside-out faces', () => {
  for (const c of chunksOf()) {
    const list = c.buildings, h = c.heights.map(v => v / 100), g = (x: number, z: number) => sampleGrid(h, 51, (x + 1250 - c.cx * 250) / 5, (z + 1250 - c.cz * 250) / 5); if (!list.length && !c.props) continue;
    for (const m of buildBuildings(list, c.props, g)) { let bad = 0; for (let i = 0; i < m.index.length; i += 3) { const [a, b, d] = [0, 1, 2].map(k => m.index[i + k] * 3), p = m.position, u = [0, 1, 2].map(k => p[b + k] - p[a + k]), v = [0, 1, 2].map(k => p[d + k] - p[a + k]), n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; if (n[0] * m.normal[a] + n[1] * m.normal[a + 1] + n[2] * m.normal[a + 2] < -1e-3) bad++; } assert.equal(bad, 0, `${m.facade} in ${c.cx}_${c.cz}`); }
  }
});
test('every building says what is known about it, and the ledger names only buildings that exist', () => {
  const all = chunksOf().flatMap(c => c.buildings).filter(b => !b.id.includes('~') && b.id.includes('/')), ids = new Set(all.map(b => b.id)), ledger = loadLedger('gwanggyo-wellbeing');
  for (const b of all) { assert.ok(['guess', 'partial', 'site'].includes(b.check!), b.id); if (b.kind === 'other') assert.ok(b.ks !== 'tag', b.id); if (b.check === 'guess') assert.ok(/^est/.test(b.hs) || b.src === 'overture', b.id); }
  assert.ok(ledger.size > 0); for (const [id, e] of ledger) { assert.ok(ids.has(id), id); const b = all.find(b => b.id === id)!; assert.equal(b.note?.updated, e.updated); if (e.hs) assert.equal(b.hs, e.hs); if (e.kind) assert.equal(b.kind, e.kind); }
  // Only the owner can confirm a building; nothing generated may claim it.
  for (const b of all.filter(b => b.check === 'site')) assert.equal(ledger.get(b.id)?.check, 'site', b.id);
  assert.ok(all.filter(b => b.site?.includes('웨스트힐') && b.look).length > 30);
});
test('buildings without a design are drawn by their use, with a wall on every side and a closed roof', () => {
  const make = (kind: Building['kind'], use: Building['use'], w: number, d: number, levels: number): Building => ({ ...house([box(0, 0, w, d)]), id: 'way/1', kind, use, levels, h: levels * 3.2 + 0.5 });
  for (const b of [make('house', undefined, 14, 10, 2), make('other', undefined, 16, 11, 3), make('commercial', undefined, 30, 14, 4), make('commercial', undefined, 60, 25, 10), make('civic', 'school', 70, 14, 4), make('commercial', 'plant', 90, 40, 3), make('other', 'annex', 3, 3, 1)]) {
    const m = buildBuildings([b]); let up = 0; const sides = new Set<string>(); let top = -Infinity;
    for (const g of m) for (let i = 0; i < g.index.length; i += 3) { const [p, q, r] = [0, 1, 2].map(k => g.index[i + k] * 3), P = g.position; for (const k of [p, q, r]) top = Math.max(top, P[k + 1]); if (g.normal[p + 1] > 0.3) up += Math.abs((P[q] - P[p]) * (P[r + 2] - P[p + 2]) - (P[r] - P[p]) * (P[q + 2] - P[p + 2])) / 2; else if (g.normal[p + 1] === 0) sides.add([0, 2].map(k => Math.round(g.normal[p + k])).join()); }
    const x = b.rings[0]; assert.equal(sides.size, 4, b.kind); assert.ok(up >= (x[2] - x[0]) * (x[5] - x[1]) - 0.01, `${b.kind} roof ${up}`); assert.ok(top < b.h + 3 && top > b.h - 0.6, `${b.kind} ${top}`);
  }
});
test('parked cars lie wholly inside car parks, clear of roads, houses and each other; what is drawn is what blocks', () => {
  const all = chunksOf(), S = 250, H = 1250, roads = uniqueBy(all.flatMap(c => c.roads.filter(r => !r.bridge && r.cls !== 'stream' && r.cls !== 'rail')), r => r.pts.join()), lots = uniqueBy(all.flatMap(c => c.areas.filter(a => a.cls === 'parking')), a => a.rings[0].join()), solid = all.flatMap(c => c.buildings.filter(b => !b.part && b.kind !== 'roof'));
  const cars = all.flatMap(c => Array.from({ length: (c.cars ?? []).length / 4 }, (_, i) => { const [x, z, deg] = c.cars!.slice(4 * i); return { x: c.cx * S - H + x / 10, z: c.cz * S - H + z / 10, deg }; })).map(c => ({ ...c, ring: carRing(c.x, c.z, c.deg) }));
  assert.ok(cars.length > 300);
  const dots = (r: number[]) => Array.from({ length: 4 }, (_, i) => [[r[2 * i], r[2 * i + 1]], [(r[2 * i] + r[(2 * i + 2) % 8]) / 2, (r[2 * i + 1] + r[(2 * i + 3) % 8]) / 2]]).flat();
  for (const [i, c] of cars.entries()) for (const [x, z] of [...dots(c.ring), [c.x, c.z]]) {
    // Parking rows are 4.2 m deep at least, a car is 4.6 m long: bumpers may reach 0.5 m over the edge.
    const k = 0.5 / 2.3, ix = x + (c.x - x) * k, iz = z + (c.z - z) * k; assert.ok(lots.some(l => inPolygon(ix, iz, l.rings)), `car sticks out of its car park at ${x}, ${z}`);
    assert.ok(!solid.some(b => Math.abs(b.rings[0][0] - x) < 150 && Math.abs(b.rings[0][1] - z) < 150 && inPolygon(x, z, b.rings)), `car in a house at ${x}, ${z}`);
    assert.ok(!onLine(roads, x, z, -0.3), `car on a road at ${x}, ${z}`);
    for (let j = 0; j < i; j++) if (Math.hypot(cars[j].x - c.x, cars[j].z - c.z) < 5) assert.ok(!inPolygon(x, z, [cars[j].ring]), `two cars at ${x}, ${z}`);
  }
  // The drawn body against the collision outline, on level ground.
  const m = new THREE.Matrix4(), v = new THREE.Vector3();
  for (const deg of [0, 37, 90, 200]) for (const x of [0, 1]) {
    const [paint] = parkedCars([x, 0, deg, 0], 100, 50, () => 0), ring = carRing(100 + x / 10, 50, deg), p = paint.geometry.attributes.position; paint.getMatrixAt(0, m); let far = 0;
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p as THREE.BufferAttribute, i).applyMatrix4(m); if (!inPolygon(v.x, v.z, [ring])) for (let k = 0, d = Infinity; k < 8; k += 2) { d = Math.min(d, closestOnSegment(v.x, v.z, ring[k], ring[k + 1], ring[(k + 2) % 8], ring[(k + 3) % 8]).d); if (k === 6) far = Math.max(far, d); } }
    assert.ok(far < 0.06, `car drawn ${far} m outside its outline`);
    // Outward faces: the signed volume of a closed body is positive, and every normal agrees with its winding.
    let volume = 0; const q = [0, 1, 2].map(() => new THREE.Vector3()), n = paint.geometry.attributes.normal as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i += 3) { q.forEach((w, k) => w.fromBufferAttribute(p as THREE.BufferAttribute, i + k)); volume += q[0].dot(v.crossVectors(q[1], q[2])) / 6; assert.ok(v.crossVectors(q[1].clone().sub(q[0]), q[2].clone().sub(q[0])).dot(new THREE.Vector3().fromBufferAttribute(n, i)) >= 0); }
    assert.ok(volume > 3 && volume < 12, `car volume ${volume}`);
  }
});
test('bushes keep off roads, paths, car parks, sports grounds, water, houses and cars', () => {
  const all = chunksOf(), S = 250, H = 1250; let n = 0; const bad: string[] = [];
  for (const c of all) {
    // Everything that reaches into a chunk is stored with it, except cars.
    const hard = c.areas.filter(a => /^(water|parking|pitch|playground|plaza)$/.test(a.cls)), roads = c.roads.filter(r => !r.bridge), solid = c.buildings.filter(b => !b.part && b.kind !== 'roof'), s = c.shrubs ?? [];
    for (let i = 0; i < s.length; i += 2) {
      const x = c.cx * S - H + s[i] / 10, z = c.cz * S - H + s[i + 1] / 10; n++;
      if (hard.some(a => inPolygon(x, z, a.rings))) bad.push(`area ${x}, ${z}`); else if (onLine(roads, x, z, -0.15)) bad.push(`road ${x}, ${z}`); else if (solid.some(b => inPolygon(x, z, b.rings))) bad.push(`house ${x}, ${z}`);
    }
  }
  // Masks are drawn on a half-metre grid, so a few stand a hand's breadth inside an edge.
  assert.ok(n > 10_000); assert.ok(bad.length < n * 0.002, `${bad.length} of ${n}: ${bad.slice(0, 5).join(' | ')}`);
});
test('stops open onto the street, signals are in sight and stand at the three junctions the README names', () => {
  const all = chunksOf(), S = 250, H = 1250, things = all.flatMap(c => Array.from({ length: (c.things ?? []).length / 4 }, (_, i) => ({ kind: THINGS[c.things![4 * i]], x: c.cx * S - H + c.things![4 * i + 1] / 10, z: c.cz * S - H + c.things![4 * i + 2] / 10, a: c.things![4 * i + 3] * Math.PI / 180 })));
  const walks = all.flatMap(c => c.walks ?? []), away = (w: { pts: number[] }, x: number, z: number) => { let d = Infinity; for (let k = 0; k + 3 < w.pts.length; k += 2) d = Math.min(d, closestOnSegment(x, z, w.pts[k], w.pts[k + 1], w.pts[k + 2], w.pts[k + 3]).d); return d; };
  let open = 0; for (const t of things) if (t.kind === 'sign' && walks.some(w => w.hedge && away(w, t.x, t.z) < 12)) { open++; assert.ok(!walks.some(w => w.hedge && away(w, t.x, t.z) < 4), `hedge at the stop ${t.x}, ${t.z}`); assert.ok(walks.some(w => !w.hedge && away(w, t.x, t.z) < 2.5), `no pavement at the stop ${t.x}, ${t.z}`); }
  assert.ok(open > 1, `${open} stops beside hedges`);
  const trees = all.flatMap(c => [c.treesPlanted, c.treesBare ?? []].flatMap(l => Array.from({ length: l.length / 2 }, (_, i) => [c.cx * S - H + l[2 * i] / 10, c.cz * S - H + l[2 * i + 1] / 10]))), junctions: number[][] = [];
  for (const t of things) if (t.kind === 'signal' && Math.hypot(t.x, t.z) < 900) {
    const f = [Math.sin(t.a), Math.cos(t.a)]; assert.ok(!trees.some(q => { const dx = q[0] - t.x, dz = q[1] - t.z, on = dx * f[0] + dz * f[1]; return on > -19 && on < 1 && Math.abs(dx * f[1] - dz * f[0]) < 3.8; }), `tree before the signal ${t.x}, ${t.z}`);
    if (!junctions.some(j => Math.hypot(j[0] - t.x, j[1] - t.z) < 60)) junctions.push([t.x, t.z]);
  }
  assert.equal(junctions.length, 3); assert.match(fs.readFileSync('README.md', 'utf8'), /교차로 3곳/);
});
test('road bridges in the play area meet their roads and clear the streets below', () => {
  const all = chunksOf(), index = new Map(all.map(c => [`${c.cx}_${c.cz}`, c])), groundOf = (x: number, z: number) => { const cx = Math.floor((x + 1250) / 250), cz = Math.floor((z + 1250) / 250); return sampleGrid(index.get(`${cx}_${cz}`)!.heights, 51, (x + 1250 - cx * 250) / 5, (z + 1250 - cz * 250) / 5) / 100; };
  const ways = all.flatMap(c => c.roads.filter(r => /^(trunk|primary|secondary|tertiary|residential)$/.test(r.cls) && !r.bridge));
  let ends = 0, clear = 0, sides = 0;
  for (const c of all) for (const d of c.decks) if (/^(trunk|primary|secondary|tertiary|residential)$/.test(d.cls)) {
    for (const [x, y, z] of [d.pts.slice(0, 3), d.pts.slice(-3)]) if (Math.hypot(x, z) < 900 && ways.some(r => Math.min(Math.hypot(r.pts[0] - x, r.pts[1] - z), Math.hypot(r.pts.at(-2)! - x, r.pts.at(-1)! - z)) < 0.3)) { ends++; assert.ok(Math.abs(y - groundOf(x, z)) < 0.9, `step of ${(y - groundOf(x, z)).toFixed(1)} m at the end of a bridge at ${x}, ${z}`); }
    // The bank never sticks out through the deck, and a side high above the ground has its wall and rail.
    const v = buildDecks([d], groundOf)!.position, n = d.pts.length / 3, across = (i: number) => { const a = Math.max(0, i - 1) * 3, b = Math.min(n - 1, i + 1) * 3, dx = d.pts[b] - d.pts[a], dz = d.pts[b + 2] - d.pts[a + 2], l = Math.hypot(dx, dz) || 1; return [-dz / l * d.w / 2, dx / l * d.w / 2]; };
    for (let i = 0; i < n; i++) { const [x, y, z] = d.pts.slice(3 * i, 3 * i + 3), o = across(i); if (Math.hypot(x, z) > 900) continue;
      for (const q of [-0.9, -0.4, 0, 0.4, 0.9]) assert.ok(groundOf(x + o[0] * q, z + o[1] * q) - y - 0.1 < 0.3, `ground over the deck at ${x}, ${z}`);
      for (const q of [-1, 1]) if (y - groundOf(x + o[0] * q, z + o[1] * q) > 0.6) { sides++; let wall = false; for (let k = 0; k < v.length && !wall; k += 3) wall = Math.abs(v[k + 1] - y - 0.95) < 0.02 && Math.hypot(v[k] - x - o[0] * q, v[k + 2] - z - o[1] * q) < 0.02; assert.ok(wall, `open side at ${x}, ${z}`); } }
    for (let i = 0; i + 5 < d.pts.length; i += 3) for (const r of ways) if (r.cls !== d.cls) for (let k = 0; k + 3 < r.pts.length; k += 2) {
      const [ax, ay, az, bx, by, bz] = d.pts.slice(i, i + 6), [px, pz, qx, qz] = r.pts.slice(k, k + 4), D = (bx - ax) * (qz - pz) - (bz - az) * (qx - px); if (Math.abs(D) < 1e-9) continue;
      const t = ((px - ax) * (qz - pz) - (pz - az) * (qx - px)) / D, u = ((px - ax) * (bz - az) - (pz - az) * (bx - ax)) / D; if (t < 0 || t > 1 || u < 0 || u > 1) continue;
      const x = ax + (bx - ax) * t, z = az + (bz - az) * t; if (Math.hypot(x, z) > 900) continue; clear++; const room = ay + (by - ay) * t - 0.9 - groundOf(x, z); assert.ok(room > 3.5, `only ${room.toFixed(1)} m below the bridge at ${x.toFixed(0)}, ${z.toFixed(0)}`);
    }
  }
  assert.ok(ends > 6 && clear >= 6 && sides > 40, `${ends} ${clear} ${sides}`);
});
test('street furniture stands beside the street, turned towards it, and signals hang over the lanes they are for', () => {
  const all = chunksOf(), S = 250, H = 1250, roads = all.flatMap(c => c.roads.filter(r => /^(primary|secondary|tertiary|residential|unclassified)$/.test(r.cls) && !r.bridge)); let n = 0, signals = 0; const solid = all.flatMap(c => c.buildings.filter(b => !b.part && !b.hidden && b.kind !== 'roof'));
  const nearest = (x: number, z: number) => { let best = { gap: Infinity, dx: 0, dz: 0 }; for (const r of roads) for (let k = 0; k + 3 < r.pts.length; k += 2) { const q = closestOnSegment(x, z, r.pts[k], r.pts[k + 1], r.pts[k + 2], r.pts[k + 3]); if (q.d - r.w / 2 < best.gap) best = { gap: q.d - r.w / 2, dx: q.x - x, dz: q.z - z }; } return best; };
  for (const c of all) for (let i = 0, t = c.things ?? []; i < t.length; i += 4) {
    const x = c.cx * S - H + t[i + 1] / 10, z = c.cz * S - H + t[i + 2] / 10, kind = THINGS[t[i]], a = (t[i + 3] * Math.PI) / 180, near = nearest(x, z); n++;
    assert.ok(kind, `kind ${t[i]}`); assert.ok(near.gap > -0.1, `${kind} on the carriageway at ${x}, ${z}`);
    assert.ok(!solid.some(b => Math.abs(b.rings[0][0] - x) < 150 && Math.abs(b.rings[0][1] - z) < 150 && inPolygon(x, z, b.rings)), `${kind} in a house at ${x}, ${z}`);
    if (kind === 'signal') {
      // Drivers travel along the local z axis: the crossing they stop for comes before the signal, and on a one-way street they follow it.
      const ahead = [Math.sin(a), Math.cos(a)], zebra = all.flatMap(q => Array.from({ length: q.crossings.length / 2 }, (_, k) => [q.cx * S - H + q.crossings[2 * k] / 10 - x, q.cz * S - H + q.crossings[2 * k + 1] / 10 - z])).sort((p, q) => Math.hypot(...p) - Math.hypot(...q))[0];
      assert.ok(Math.hypot(...zebra) < 25 && zebra[0] * ahead[0] + zebra[1] * ahead[1] < 0, `signal before its crossing at ${x}, ${z}`);
      // A street that only begins or ends here is not beside the signal: the foot of the perpendicular must not lie past its end.
      const past = (r: { pts: number[] }, k: number) => { const n = r.pts.length / 2 - 2, dot = (i: number, j: number) => (x - r.pts[2 * i]) * (r.pts[2 * j] - r.pts[2 * i]) + (z - r.pts[2 * i + 1]) * (r.pts[2 * j + 1] - r.pts[2 * i + 1]); return (k === 0 && dot(0, 1) < 0) || (k === n && dot(n + 1, n) < 0); };
      const own = roads.filter(r => r.oneway).flatMap(r => Array.from({ length: r.pts.length / 2 - 1 }, (_, k) => ({ past: past(r, k), d: closestOnSegment(x, z, r.pts[2 * k], r.pts[2 * k + 1], r.pts[2 * k + 2], r.pts[2 * k + 3]).d - r.w / 2, dot: (r.pts[2 * k + 2] - r.pts[2 * k]) * ahead[0] + (r.pts[2 * k + 3] - r.pts[2 * k + 1]) * ahead[1] }))).filter(q => q.d < 0.8 && !q.past);
      assert.ok(own.every(q => q.dot > 0), `signal against a one-way street at ${x}, ${z}`);
    }
    if (kind === 'signal') { signals++; const end = nearest(x + Math.cos(a) * 4.5, z - Math.sin(a) * 4.5); assert.ok(end.gap < 0, `signal arm misses the street at ${x}, ${z}`); }
    if (kind === 'shelter' && near.gap < 6) assert.ok(Math.cos(a) * near.dx - Math.sin(a) * near.dz > 0, `shelter turned away at ${x}, ${z}`);
  }
  assert.ok(n > 60 && signals > 8);
  // Lit lamps lie on the face turned to the drivers (-z), and the drawn back wall of a shelter is what blocks the way.
  const corners = (m: THREE.InstancedMesh) => { const p = m.geometry.attributes.position as THREE.BufferAttribute, t = new THREE.Matrix4(); m.getMatrixAt(0, t); return Array.from({ length: p.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(p, i).applyMatrix4(t)); };
  const [mast, lit] = streetThings([THINGS.indexOf('signal'), 0, 0, 0], 0, 0, () => 0).map(corners), high = (l: THREE.Vector3[]) => Math.min(...l.filter(v => v.y > 5).map(v => v.z)); assert.ok(high(lit) < high(mast));
  for (const deg of [0, 50, 200]) { const [, glass] = streetThings([THINGS.indexOf('shelter'), 0, 0, deg], 10, 20, () => 0).map(corners), ring = thingRing(THINGS.indexOf('shelter'), 10, 20, deg)!, c = Math.cos((deg * Math.PI) / 180), q = Math.sin((deg * Math.PI) / 180); for (const v of glass) if ((v.x - 10) * c - (v.z - 20) * q < -0.55) assert.ok(inPolygon(v.x, v.z, [ring]), `glass outside its outline at ${deg}`); }
});
test('the building in the middle of the view is the one that is reported', () => {
  const b = (id: string, x: number, h: number): Building => ({ ...house([box(x, -5, x + 10, 5)]), id, h, gMin: 0, gMean: 0 }), row = [b('back', 60, 30), b('front', 20, 8), b('side', -40, 8)], flatGround = () => 0;
  const look = (y: number, dx: number, dy: number, ground: (x: number, z: number) => number = flatGround) => { const l = Math.hypot(dx, dy); return pickBuilding(row, { x: 0, y, z: 0 }, { x: dx / l, y: dy / l, z: 0 }, ground)?.id; };
  assert.equal(look(1.7, 1, 0), 'front'); assert.equal(look(1.7, 1, 0.4), 'back', 'over the low roof'); assert.equal(look(40, 25, -32), 'front', 'down onto a roof'); assert.equal(look(1.7, -1, 0), 'side'); assert.equal(look(1.7, 0, 1), undefined);
  // A block drawn through parts is reported as one building with the storeys of its tallest part.
  const outline = { ...b('block', 100, 45), hidden: true, levels: 14 }, low = { ...b('low', 100, 3.5), part: true, levels: 1, hs: 'osm-levels' as const, rings: [box(100, -5, 104, 5)] }, high = { ...b('high', 104, 9.5), part: true, levels: 3, hs: 'osm-levels' as const, rings: [box(104, -5, 110, 5)] };
  const seen = pickBuilding([outline, low, high], { x: 90, y: 1.7, z: 0 }, { x: 1, y: 0, z: 0 }, flatGround)!; assert.equal(seen.id, 'low'); const whole = wholeBuilding(seen, [outline, low, high]); assert.deepEqual([whole.id, whole.levels, whole.h, whole.hs], ['block', 3, 9.5, 'osm-levels']);
  // Real L-shaped blocks, whose middle lies outside their outline, keep their names.
  for (const name of ['8201', '8202', '8204']) { const c = chunksOf().find(q => q.buildings.some(k => k.name === name))!, o = c.buildings.find(k => k.name === name)!; if (o.hidden) assert.ok(c.buildings.some(k => k.part && wholeBuilding(k, c.buildings).id === o.id), name); }
  assert.equal(look(1.7, 1, 0, x => (x > 10 && x < 15 ? 9 : 0)), undefined, 'behind a hill');
});
