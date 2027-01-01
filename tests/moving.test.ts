/** The player in the real town: cars, roofs, late chunks, bridges, the edge of the map. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { Player } from '../src/player/controller.ts';
import { DEFAULTS, type Settings } from '../src/player/settings.ts';
import { WorldPhysics } from '../src/physics/world-physics.ts';
import { smallSolids } from '../src/environment/solids.ts';
import { sampleGrid } from '../src/terrain/heightfield.ts';
import { centroid, inPolygon } from '../src/geo/polygon.ts';
import type { ChunkData, Manifest } from '../src/geo/types.ts';
import type { Input } from '../src/player/input.ts';

const DIR = 'public/world/gwanggyo-wellbeing', H = 1250, S = 250;
const all = (JSON.parse(fs.readFileSync(`${DIR}/manifest.json`, 'utf8')) as Manifest).chunks.map(k => ({ k, c: JSON.parse(fs.readFileSync(`${DIR}/chunks/${k}.json`, 'utf8')) as ChunkData }));
const load = (ph: WorldPhysics, { k, c }: (typeof all)[number]) => { const h = c.heights.map(v => v / 100), ox = c.cx * S - H, oz = c.cz * S - H; ph.add(k, c.cx, c.cz, h, c.buildings.concat(smallSolids(c, k, ox, oz, (x, z) => sampleGrid(h, S / 5 + 1, (x - ox) / 5, (z - oz) / 5))), c.decks, c.floors, c.walks); };
const town = new WorldPhysics(H, S, 5); all.forEach(q => load(town, q));
const houses = all.flatMap(q => q.c.buildings).filter(b => !b.part && b.kind !== 'roof' && b.minH < 2.2 && !b.id.includes('~'));
const keys = (o: object = {}) => ({ look: { x: 0, y: 0 }, move: { x: 0, y: 0 }, run: false, up: false, down: false, hop: false, sticking: false, zoom: 0, ...o }) as unknown as Input;
const start = (x: number, z: number, yaw = 0, s: Partial<Settings> = {}, ph = town) => { const p = new Player(ph, H, { ...DEFAULTS, ...s }); p.teleport(x, z, yaw, false); p.update(1 / 60, keys()); return p; };
const run = (p: Player, i: Input, seconds: number) => { for (let k = 0; k < seconds * 60; k++) p.update(1 / 60, i); return p; };
const ahead = keys({ move: { x: 0, y: 1 } });

test('who runs into parked cars and stops there can always walk out again', () => {
  const stuck: string[] = []; let inside = 0, n = 0;
  for (const { k, c } of all) for (const b of smallSolids(c, k, c.cx * S - H, c.cz * S - H, () => 0).filter((_, i) => i % 5 === 0)) for (const gait of ['sprint', 'rapid'] as const) {
    const m = centroid(b.rings[0]), yaw = n++ * 2.4, away = gait === 'sprint' ? 15 : 30, p = start(m.x + Math.sin(yaw) * away, m.z + Math.cos(yaw) * away, yaw, { gait }); if (town.indoors(p.pos.x, p.pos.z)) continue;
    for (let i = 0; i < 300 && Math.hypot(p.pos.x - m.x, p.pos.z - m.z) > 1; i++) p.update(1 / 60, ahead); run(p, keys(), 0.6); if (inPolygon(p.pos.x, p.pos.z, b.rings)) inside++;
    const from = p.pos.clone(); let far = 0; for (let a = 0; a < 8 && far < 1.5; a++) { p.pos.copy(from); p.vel.set(0, 0, 0); p.yaw = (a * Math.PI) / 4; run(p, ahead, 0.8); far = Math.max(far, Math.hypot(p.pos.x - from.x, p.pos.z - from.z)); }
    if (far < 1.5) stuck.push(`${b.id} ${from.x.toFixed(1)},${from.z.toFixed(1)}`);
  }
  assert.ok(inside > 30, `${inside}`); assert.deepEqual(stuck, []);
});

test('getting on the bicycle beside a car does not open a way through it, nor does hopping off its roof', () => {
  let n = 0; for (const { k, c } of all) for (const b of smallSolids(c, k, c.cx * S - H, c.cz * S - H, () => 0).filter(q => q.id.startsWith('car')).slice(0, 6)) { const r = b.rings[0], m = centroid(r);
    for (let i = 0; i < 8; i += 2) { const ex = (r[i] + r[(i + 2) % 8]) / 2 - m.x, ez = (r[i + 1] + r[(i + 3) % 8]) / 2 - m.z, l = Math.hypot(ex, ez), yaw = Math.atan2(ex, ez), at = l + 0.352; const p = start(m.x + (ex / l) * at, m.z + (ez / l) * at, yaw); if (Math.hypot(p.pos.x - m.x, p.pos.z - m.z) > at + 0.02 || town.blocked(p.pos.x, p.pos.z, p.pos.y, 0.45) && !town.resolve(p.pos.clone(), 0.45)) continue;
      p.setMode('bike'); for (let t = 0; t < 120; t++) { p.update(1 / 60, ahead); assert.ok(!inPolygon(p.pos.x, p.pos.z, b.rings), `${b.id} bike`); } n++;
      const q = start(m.x, m.z); q.pos.set(m.x, town.terrain(m.x, m.z)! + 1.6, m.z); q.yaw = yaw + Math.PI; run(q, keys(), 0.2); for (let t = 0; t < 120 && inPolygon(q.pos.x, q.pos.z, b.rings); t++) q.update(1 / 60, ahead); q.yaw = yaw; if (town.resolve(q.pos.clone(), 0.35)) { let low = false; for (let t = 0; t < 120; t++) { q.update(1 / 60, ahead); low ||= q.pos.y < town.terrain(m.x, m.z)! + 0.8 && inPolygon(q.pos.x, q.pos.z, b.rings); } assert.ok(!low, `${b.id} roof`); } } }
  assert.ok(n > 60, `${n}`);
});

test('walkers are still stopped by cars', () => {
  let n = 0; for (const { k, c } of all) for (const b of smallSolids(c, k, c.cx * S - H, c.cz * S - H, () => 0).filter(q => q.id.startsWith('car')).slice(0, 2)) { const m = centroid(b.rings[0]), p = start(m.x + 6, m.z, Math.PI / 2); if (town.blocked(p.pos.x, p.pos.z, p.pos.y, 0.35)) continue; for (let i = 0; i < 180; i++) { p.update(1 / 60, ahead); assert.ok(!inPolygon(p.pos.x, p.pos.z, b.rings), b.id); } n++; }
  assert.ok(n > 20, `${n}`);
});

test('diving onto a roof ends on the roof at every speed', () => {
  const roofs = houses.filter(b => b.h > 12).map(b => ({ b, m: centroid(b.rings[0]) })).filter(({ b, m }) => inPolygon(m.x, m.z, b.rings) && (town.floor(m.x, m.z, 1e4) ?? 0) === b.gMean + b.h).filter((_, i) => i % 3 === 0); assert.ok(roofs.length > 30, `${roofs.length}`);
  for (const fly of [30, 60, 100]) for (const { b, m } of roofs) {
    const p = start(m.x, m.z, 0, { fly }); p.setMode('fly'); p.pos.set(m.x, b.gMean + b.h + 40, m.z); run(p, keys({ down: true }), 4);
    assert.ok(Math.abs(p.pos.y - (b.gMean + b.h)) < 0.5 && Math.hypot(p.pos.x - m.x, p.pos.z - m.z) < 0.1, `${b.id} ${fly} m/s: ${(p.pos.y - b.gMean - b.h).toFixed(1)}`);
  }
});

test('arrivals are never indoors, even when the neighbouring chunks come late', () => {
  let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, bad: string[] = [], byKey = new Map(all.map(q => [q.k, q]));
  // Half of the places lie right beside a chunk border, where the house belongs to the next chunk.
  const places = Array.from({ length: 400 }, (_, i) => { const a = rnd() * 2200 - 1100, b = i % 2 ? rnd() * 2200 - 1100 : Math.round((rnd() * 8 - 4)) * S + rnd() * 40 - 20; return i % 4 < 2 ? [a, b] : [b, a]; }); places.push([264, 164], [-776, 152]);
  // Towers beside a chunk border, reached in the air: 40 m up is still inside them.
  for (const b of houses) if (b.h > 45) for (let i = 0; i < b.rings[0].length; i += 2) { const m = centroid(b.rings[0]), x = b.rings[0][i] * 0.9 + m.x * 0.1, z = b.rings[0][i + 1] * 0.9 + m.z * 0.1; if (Math.max(Math.abs(x), Math.abs(z)) < H - 5 && (Math.floor((x + H) / S) !== Math.floor((m.x + H) / S) || Math.floor((z + H) / S) !== Math.floor((m.z + H) / S))) places.push([x, z, 1]); }
  assert.ok(places.filter(q => q[2]).length > 10);
  for (const [x, z, air] of places) {
    const ph = new WorldPhysics(H, S, 5), ci = Math.floor((x + H) / S), cj = Math.floor((z + H) / S), p = new Player(ph, H, { ...DEFAULTS }); if (air) p.setMode('fly'); p.teleport(x, z); load(ph, byKey.get(`${ci}_${cj}`)!); p.update(1 / 60, keys()); const within = () => town.indoors(p.pos.x, p.pos.z) && town.blocked(p.pos.x, p.pos.z, p.pos.y, 0.01), early = !p.waiting && within();
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const q = byKey.get(`${ci + a}_${cj + b}`); if (q && (a || b)) load(ph, q); } p.update(1 / 60, keys());
    // A low house dug into a slope may lie wholly below the grass; standing on that is fine, so the wall has to be in the way too.
    if (p.waiting || early || within()) bad.push(`${x.toFixed(0)},${z.toFixed(0)}`);
  }
  assert.deepEqual(bad, []);
  // A neighbour that never loads must not keep anyone waiting for ever.
  const ph = new WorldPhysics(H, S, 5), p = new Player(ph, H, { ...DEFAULTS }); load(ph, byKey.get('5_5')!); p.teleport(5, 5); run(p, keys(), 2); assert.ok(p.waiting); run(p, keys(), 5); assert.ok(!p.waiting);
});

test('landing on a car stays there, landing on a house goes in front of it, nobody is put beyond the edge', () => {
  let cars = 0; for (const { k, c } of all) for (const b of smallSolids(c, k, c.cx * S - H, c.cz * S - H, () => 0).slice(0, 2)) { const m = centroid(b.rings[0]); if (town.indoors(m.x, m.z)) continue; const p = new Player(town, H, { ...DEFAULTS }); p.teleport(m.x, m.z, 0, true, 'house'); p.update(1 / 60, keys()); assert.ok(Math.hypot(p.pos.x - m.x, p.pos.z - m.z) < 15, b.id); cars++; } assert.ok(cars > 30);
  for (const b of houses) { const m = centroid(b.rings[0]); if (Math.max(Math.abs(m.x), Math.abs(m.z)) > H - 5) continue; const v = town.viewSpot(m.x, m.z, 0.35), f = town.findFree(m.x, m.z, 0.35); for (const q of [v, f]) if (q) assert.ok(Math.max(Math.abs(q.x), Math.abs(q.z)) <= H - 5, b.id); }
});

test('a place saved on a bridge leads back onto the bridge', () => {
  let n = 0; for (const { c } of all) for (const d of c.decks) { const k = Math.floor(d.pts.length / 6) * 3, [x, y, z] = d.pts.slice(k, k + 3), g = town.terrain(x, z); if (g === null || y - g < 3 || Math.max(Math.abs(x), Math.abs(z)) > H - 10) continue; const p = new Player(town, H, { ...DEFAULTS }), on = town.floor(x, z, y + 0.3)!; if (Math.abs(on - y) > 0.5) continue; p.teleport(x, z, 0, true, false, on); run(p, keys(), 0.5); assert.ok(Math.abs(p.pos.y - on) < 0.3, `${x} ${z}: ${p.pos.y} ${on}`); n++; } assert.ok(n > 10, `${n}`);
});

test('jumping under a bridge ends below it, jumping on a bridge ends on it, also at a run', () => {
  let under = 0, on = 0, nth = 0; const bad: string[] = [];
  for (const { c } of all) for (const d of c.decks) for (let k = 0; k + 5 < d.pts.length; k += 3) for (const t of [0.2, 0.7]) {
    const at = (i: number) => d.pts[k + i] + (d.pts[k + 3 + i] - d.pts[k + i]) * t, x = at(0), y = at(1) + 0.1, z = at(2), g = town.terrain(x, z); if (g === null || Math.max(Math.abs(x), Math.abs(z)) > H - 40) continue; const along = Math.atan2(d.pts[k] - d.pts[k + 3], d.pts[k + 2] - d.pts[k + 5]);
    if (y - g > 1.3 && y - g < 4 && !town.blocked(x, z, g, 0.35) && town.floor(x, z, g)! < g + 0.3) { const p = start(x, z); p.grounded = true; p.update(1 / 60, keys({ hop: true })); run(p, keys(), 1.2); if (p.pos.y > g + 0.3) bad.push(`under ${x.toFixed(0)},${z.toFixed(0)} ${(y - g).toFixed(1)}`); under++; }
    if (y - g > 3 && nth++ % 6 === 0 && Math.abs(town.floor(x, z, y)! - y) < 0.2) for (const gait of ['walk', 'rapid'] as const) for (const fps of [20, 60]) { const p = new Player(town, H, { ...DEFAULTS, gait }); p.teleport(x, z, along, false, false, y); for (let i = 0; i < 4; i++) p.update(1 / fps, ahead); if (!p.grounded || town.floor(p.pos.x, p.pos.z, p.pos.y)! < town.terrain(p.pos.x, p.pos.z)! + 2) continue; p.update(1 / fps, keys({ move: { x: 0, y: 1 }, hop: true })); let fell = false; for (let i = 0; i < 1.3 * fps; i++) { const q = p.pos, deck = town.floor(q.x, q.z, q.y + 0.9, 0.9)!; p.update(1 / fps, ahead); fell ||= deck > town.terrain(q.x, q.z)! + 2 && q.y < deck - 0.6; } if (fell) bad.push(`through ${gait} ${fps} ${x.toFixed(0)},${z.toFixed(0)}`); on++; }
  }
  assert.ok(under > 30 && on > 100, `${under} ${on}`); assert.deepEqual(bad, []);
});

test('nobody stands in the air above a bench', () => {
  let n = 0; for (const { k, c } of all) for (const b of smallSolids(c, k, c.cx * S - H, c.cz * S - H, (x, z) => town.terrain(x, z) ?? 0).filter(q => q.id.startsWith('thing') && q.h < 2)) { const m = centroid(b.rings[0]), p = start(m.x, m.z), g = town.terrain(m.x, m.z)!; p.pos.y = g + 2.3; run(p, keys(), 1); assert.ok(p.pos.y < g + 1, `${b.id} ${p.pos.y - g}`); assert.ok(town.blocked(m.x, m.z, g, 0.35), b.id); n++; } assert.ok(n >= 8, `${n}`);
});

test('with the back against a wall the camera stays out of the wall', () => {
  const cam = new THREE.PerspectiveCamera(); let n = 0;
  for (const b of houses.filter(q => q.h > 8).filter((_, i) => i % 4 === 0)) { const r = b.rings[0], ex = r[2] - r[0], ez = r[3] - r[1], l = Math.hypot(ex, ez); if (l < 4) continue; let nx = ez / l, nz = -ex / l; const mx = (r[0] + r[2]) / 2, mz = (r[1] + r[3]) / 2; if (inPolygon(mx + nx, mz + nz, b.rings)) { nx = -nx; nz = -nz; }
    const p = start(mx + nx * 0.4, mz + nz * 0.4, Math.atan2(-nx, -nz)); if (town.indoors(p.pos.x, p.pos.z) || Math.hypot(p.pos.x - mx, p.pos.z - mz) > 0.6) continue; for (let i = 0; i < 60; i++) { p.update(1 / 60, keys()); p.apply(cam, 1 / 60); } assert.ok(!town.indoors(cam.position.x, cam.position.z), b.id); n++; }
  assert.ok(n > 30, `${n}`);
});

test('pressing overview again does not drift away', () => {
  const p = start(0, 0); p.overview(); run(p, keys(), 1.5); const at = p.pos.clone(); p.overview(); run(p, keys(), 1.5); assert.ok(p.pos.distanceTo(at) < 1, `${p.pos.distanceTo(at)}`);
});
