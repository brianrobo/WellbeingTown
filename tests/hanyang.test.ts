import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { Building } from '../src/geo/types.ts';
import { buildBuildings, buildLabels } from '../src/buildings/generator.ts';
import { partsOf } from '../src/buildings/hanyang.ts';
import { reverse, srgb } from '../src/buildings/shape.ts';
import { checkHeight } from '../scripts/lib/region.ts';
import { signedArea } from '../src/geo/polygon.ts';

const dir = new URL('../public/world/gwanggyo-wellbeing/chunks/', import.meta.url);
const blocks = [...new Map(fs.readdirSync(dir).flatMap(f => JSON.parse(fs.readFileSync(new URL(f, dir), 'utf8')).buildings as Building[]).filter(b => b.look?.ends === 'glazed').map(b => [b.id, b])).values()];
const ring = (b: Building) => signedArea(b.rings[0]) > 0 ? b.rings[0] : reverse(b.rings[0]), wallsOf = (id: string) => partsOf(ring(blocks.find(b => b.id === id)!));
const outward = (e: { ax: number; az: number; bx: number; bz: number; L: number }) => [(e.bz - e.az) / e.L, -(e.bx - e.ax) / e.L];

test('Hanyang Sujain: the walls of block 8204 are what the photos show', () => {
  const main = wallsOf('way/597941211'), wing = wallsOf('relation/8383041'), only = (w: typeof main, p: string) => { const q = w.filter(e => e.part === p); assert.equal(q.length, 1, p); return q[0]; };
  // The end wall with the number and the stair tower both look at the street in the west.
  for (const p of ['end', 'stairs']) assert.ok(outward(only(main, p))[0] < -0.7, p);
  assert.ok(outward(only(main, 'corner'))[1] > 0.7); assert.ok(main.filter(e => e.part === 'return' && outward(e)[0] < -0.7).length >= 2);
  // The navy edge wraps the north end of the wing.
  const navy = wing.filter(e => e.part === 'navy'); assert.equal(navy.length, 3); assert.ok(Math.max(...navy.map(e => e.az)) < Math.min(...wing.filter(e => e.part === 'return').map(e => e.az)));
  // Blocks 8201 and 8203 have the same plan: one stair tower each.
  for (const id of ['way/597941203', 'way/597941205']) only(wallsOf(id), 'stairs');
});

test('Hanyang Sujain: the wing of 8204 has the storeys counted on the photos', () => {
  const main = blocks.find(b => b.id === 'way/597941211')!, wing = blocks.find(b => b.id === 'relation/8383041')!;
  assert.deepEqual([main.levels, wing.levels, wing.hs], [15, 12, 'counted']); const drop = (main.gMean + main.h - wing.gMean - wing.h) / 2.97; assert.ok(drop > 2.5 && drop < 3.5, String(drop));
  assert.ok(blocks.filter(b => b !== wing).every(b => b.hs !== 'counted'), 'other blocks were not counted');
});

test('Hanyang Sujain: every end wall has its navy edge at the rear corner, and nothing strays from the outline', () => {
  let ends = 0;
  for (const b of blocks.filter(b => !b.hidden)) {
    const mesh = buildBuildings([b]), plain = mesh.find(m => m.facade === 'plain')!, c = srgb(b.look!.accent!), xs = b.rings[0].filter((_, i) => i % 2 === 0), zs = b.rings[0].filter((_, i) => i % 2);
    for (const m of mesh) for (let i = 0; i < m.position.length; i += 3) {
      const [x, y, z] = m.position.subarray(i, i + 3); assert.ok([x, y, z].every(Number.isFinite));
      assert.ok(x > Math.min(...xs) - 1 && x < Math.max(...xs) + 1 && z > Math.min(...zs) - 1 && z < Math.max(...zs) + 1 && y < b.gMean + b.h + 9, `${b.id} ${x} ${y} ${z}`);
    }
    for (const e of partsOf(ring(b)).filter(e => e.part === 'end')) {
      const near = (x: number, z: number) => { let n = 0; for (let i = 0; i < plain.position.length; i += 3) if (Math.abs(plain.color[i] - c[0]) < 1e-4 && Math.abs(plain.color[i + 2] - c[2]) < 1e-4 && Math.hypot(plain.position[i] - x, plain.position[i + 2] - z) < 1.3) n++; return n; };
      const a = near(e.ax, e.az), z = near(e.bx, e.bz), rearAtB = -(e.bz - e.az) - 0.2 * (e.bx - e.ax) > 0; ends++;
      assert.ok((rearAtB ? z : a) > 0 && (rearAtB ? a : z) === 0, `${b.id} ${a} ${z}`);
    }
  }
  assert.ok(ends >= 7, String(ends));
});

/** Corners of every drawn face as [distance along the wall, distance out of it, height above the block's ground], with its colour. */
function onWall(b: Building, e: { ax: number; az: number; bx: number; bz: number; L: number }, facade: string) {
  const m = buildBuildings([b]).find(q => q.facade === facade)!, tx = (e.bx - e.ax) / e.L, tz = (e.bz - e.az) / e.L, out: { s: number; o: number; y: number; c: number[]; face: number }[] = [];
  for (let i = 0; i < m.position.length; i += 3) { const x = m.position[i] - e.ax, z = m.position[i + 2] - e.az; out.push({ s: x * tx + z * tz, o: x * tz - z * tx, y: m.position[i + 1] - b.gMean, c: [...m.color.subarray(i, i + 3)], face: Math.floor(i / 12) }); }
  return out;
}
const main = blocks.find(b => b.id === 'way/597941211')!, part = (p: string) => wallsOf(main.id).find(e => e.part === p)!, fh = (main.h - 0.9) / main.levels, same = (a: number[], hex: number) => srgb(hex).every((v, i) => Math.abs(v - a[i]) < 1e-4);

test('Hanyang Sujain: end wall with a window on every storey, the fourth from the top set back behind an opening', () => {
  const e = part('end'), glass = onWall(main, e, 'band').filter(v => v.s > 2.5 && v.s < e.L && v.o > -1.5 && v.o < 0.5), rows = new Map<number, number>();
  for (const v of glass) rows.set(Math.floor(v.y / fh), v.o); assert.equal(rows.size, main.levels);
  for (const [f, o] of rows) assert.ok(f === main.levels - 4 ? o < -1 : o > 0, `storey ${f + 1}: ${o}`);
  // Nothing may close the opening.
  const faces = new Map<number, { s: number; y: number }[]>(), y = (main.levels - 3.5) * fh, mid = e.L * 0.55;
  for (const v of onWall(main, e, 'plain').filter(v => Math.abs(v.o) < 0.3)) faces.set(v.face, [...faces.get(v.face) ?? [], v]);
  assert.ok([...faces.values()].every(q => q.length < 4 || Math.min(...q.map(v => v.s)) > mid || Math.max(...q.map(v => v.s)) < mid || Math.min(...q.map(v => v.y)) > y || Math.max(...q.map(v => v.y)) < y));
  // The navy fin stands on the stone base.
  const navy = onWall(main, e, 'plain').filter(v => same(v.c, main.look!.accent!) && v.s > -1 && v.s < e.L + 1 && Math.abs(v.o) < 0.5); assert.ok(navy.length && Math.min(...navy.map(v => v.y)) > 1.9 * fh);
});

test('Hanyang Sujain: the corner bay is open over the second and third storey from the top', () => {
  const e = part('corner'), glass = onWall(main, e, 'band').filter(v => v.s > 0 && v.s < e.L && Math.abs(v.o) < 0.5), rows = new Set(glass.map(v => Math.floor(v.y / fh)));
  assert.deepEqual([...Array(main.levels).keys()].filter(f => !rows.has(f)), [main.levels - 3, main.levels - 2]);
  assert.ok(onWall(main, e, 'plain').some(v => v.o < -1.2 && v.o > -1.4 && v.s > 0.5 && v.s < e.L && v.y > (main.levels - 3) * fh && v.y < (main.levels - 1) * fh));
});

test('Hanyang Sujain: raised stair tower, dark return walls and a roof edge clear of the parapet', () => {
  const s = part('stairs'), tower = onWall(main, s, 'plain').filter(v => same(v.c, main.look!.side!) && v.s > -0.5 && v.s < s.L + 0.5 && v.o > -5 && v.o < 0.5); assert.ok(Math.max(...tower.map(v => v.y)) > main.h + 1.9 * fh);
  for (const e of wallsOf(main.id).filter(e => e.part === 'return')) { const w = onWall(main, e, 'plain').filter(v => Math.abs(v.o) < 0.01 && v.s > -0.01 && v.s < e.L + 0.01 && v.y > main.h - 0.01 && v.y < main.h + 0.01 && same(v.c, main.look!.dark!)); assert.ok(w.length >= 2, 'dark wall up to the top'); }
  const e = wallsOf(main.id).filter(e => e.part === 'front').sort((a, b) => b.L - a.L)[0], edge = onWall(main, e, 'plain').filter(v => v.s > 1 && v.s < e.L + 0.5 && v.o > 0.4 && v.o < 0.6 && v.y > main.h); assert.ok(edge.length && Math.min(...edge.map(v => v.y)) > main.h + 0.5);
  // Windows of the rear wall lie in front of it, not behind.
  const r = wallsOf(main.id).filter(e => e.part === 'rear').sort((a, b) => b.L - a.L)[0]; assert.ok(onWall(main, r, 'plain').some(v => Math.abs(v.o) < 0.01 && Math.abs(v.s) < 0.01 && Math.abs(v.y - main.h) < 0.01));
});

test('Hanyang Sujain: numbers stand on the pale panel of the end walls only', () => {
  const ctx = new Proxy({}, { get: () => () => ({}), set: () => true });
  (globalThis as Record<string, unknown>).OffscreenCanvas = class { width: number; height: number; constructor(w: number, h: number) { this.width = w; this.height = h; } getContext() { return ctx; } transferToImageBitmap() { return null; } };
  try {
    const walls = blocks.flatMap(b => partsOf(ring(b)).filter(e => e.part === 'end')), l = buildLabels(blocks)!; let n = 0;
    for (let i = 0; i < l.position.length; i += 12) {
      const x = (l.position[i] + l.position[i + 6]) / 2, z = (l.position[i + 2] + l.position[i + 8]) / 2; n++;
      assert.ok(walls.some(e => { const tx = (e.bx - e.ax) / e.L, tz = (e.bz - e.az) / e.L, s = (x - e.ax) * tx + (z - e.az) * tz, o = (x - e.ax) * tz - (z - e.az) * tx, rear = -(e.bz - e.az) - 0.2 * (e.bx - e.ax) > 0 ? e.L - s : s; return Math.abs(o - 0.12) < 0.02 && rear > 0.95 && rear < 2.5; }), `${x} ${z}`);
    }
    assert.ok(n >= 6, String(n));
  } finally { delete (globalThis as Record<string, unknown>).OffscreenCanvas; }
});

test('a height in the ledger never passes over a visible outline in silence', () => {
  const o = (id: string, hidden: boolean, parts: string[]) => ({ id, hidden, parts });
  checkHeight('a', [o('a', false, []), o('a#1', true, ['p'])]); checkHeight('a', [o('a', false, [])]);
  assert.throws(() => checkHeight('a', [o('a', true, ['p'])]), /p/); assert.throws(() => checkHeight('a', [o('a', false, []), o('a#1', false, ['p'])]), /p/);
});
