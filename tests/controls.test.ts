import test from 'node:test';
import assert from 'node:assert/strict';
import { Player } from '../src/player/controller.ts';
import { DEFAULTS, LIMITS, GAITS, faster, gaitSpeed, readOld, readSettings, spread, type Settings } from '../src/player/settings.ts';
import { remarksText } from '../src/ui/saved.ts';
import type { Input } from '../src/player/input.ts';
import type { WorldPhysics } from '../src/physics/world-physics.ts';

/** Flat open ground at height 50, with an optional wall at x >= wall. */
const flat = (wall = Infinity) => ({ ready: () => true, terrain: () => 50, floor: () => 50, solid: () => false, readyAround: () => true, indoors: () => false, blocked: () => false, amongSmall: () => false, findFree: (x: number, z: number) => ({ x, z }), viewSpot: () => null,
  move: (p: { x: number; z: number }, dx: number, dz: number) => { p.x = Math.min(wall, p.x + dx); p.z += dz; } }) as unknown as WorldPhysics;
const keys = (o: object = {}) => ({ look: { x: 0, y: 0 }, move: { x: 0, y: 0 }, run: false, up: false, down: false, sticking: false, zoom: 0, ...o }) as unknown as Input;
const player = (s: Partial<Settings> = {}, wall?: number) => { const p = new Player(flat(wall), 1250, { ...DEFAULTS, ...s }); p.far = () => 50; p.teleport(0, 0, 0); p.update(0, keys()); return p; };
const run = (p: Player, i: Input, seconds: number, fps = 60) => { for (let k = 0; k < Math.round(seconds * fps); k++) p.update(1 / fps, i); return p; };

test('each pace reaches its speed, diagonals are no faster, and the body points where it goes', () => {
  for (const [gait, v] of [['walk', 2.4], ['run', 7], ['sprint', 14], ['rapid', 30]] as const) {
    const p = run(player({ gait }), keys({ move: { x: 0, y: 1 } }), 2); assert.ok(Math.abs(p.speed - v) < v * 0.02, `${gait} ${p.speed}`); assert.ok(p.pos.z < 0);
  }
  const d = run(player(), keys({ move: { x: Math.SQRT1_2, y: Math.SQRT1_2 } }), 2); assert.ok(Math.abs(d.speed - 7) < 0.1); assert.ok(Math.abs(d.heading + Math.PI / 4) < 0.02, `${d.heading}`);
  assert.equal(faster('run'), 'sprint'); for (const [k, v] of [['run', 12], ['sprint', 5], ['rapid', 10], ['walk', 4], ['sprint', 25], ['run', 2]] as const) { const s = spread({ ...DEFAULTS, [k]: v }, k), l = GAITS.map(g => gaitSpeed(s, g)); assert.equal(s[k], v); for (let i = 1; i < 4; i++) assert.ok(l[i] > l[i - 1] * 1.19, `${k} ${v}: ${l}`); }
});

test('the same keys lead to the same place at 30, 60 and 144 frames a second', () => {
  for (const mode of ['walk', 'fly'] as const) {
    const ends = [30, 60, 144].map(f => { const p = player(); p.setMode(mode); run(p, keys({ move: { x: 0.6, y: 0.8 } }), 3, f); run(p, keys(), 1, f); return p.pos; });
    for (const e of ends) assert.ok(e.distanceTo(ends[1]) < 0.35, `${mode} ${e.distanceTo(ends[1])}`);
  }
});

test('stops within a third of a second and does not keep speed against a wall', () => {
  const p = run(player(), keys({ move: { x: 0, y: 1 } }), 1), z = p.pos.z; run(p, keys(), 0.3); const at = p.pos.z; run(p, keys(), 1); assert.ok(z - p.pos.z < 0.6 && at - p.pos.z < 0.02, `${z - p.pos.z} ${at - p.pos.z}`);
  const w = run(player({ gait: 'rapid' }, 3), keys({ move: { x: 1, y: 0 } }), 2); assert.equal(w.pos.x, 3); assert.ok(Math.abs(w.vel.x) < 1, `${w.vel.x}`);
});

test('wheel zooms into first person and back, and sets the speed in the air', () => {
  const p = player(); let told = 0; p.onChange = () => told++; for (let k = 0; k < 20; k++) p.update(1 / 60, keys({ zoom: -0.15 })); assert.equal(p.view, 'first');
  p.update(1 / 60, keys({ zoom: 0.15 })); assert.equal(p.view, 'third'); for (let k = 0; k < 40; k++) p.update(1 / 60, keys({ zoom: 0.15 })); assert.equal(p.settings.distance, LIMITS.distance[1]); assert.ok(told > 20);
  p.setMode('fly'); for (let k = 0; k < 40; k++) p.update(1 / 60, keys({ zoom: -0.15 })); assert.equal(p.settings.fly, 100); const q = run(p, keys({ move: { x: 0, y: 1 }, run: true }), 2); assert.ok(q.speed <= 101, `${q.speed}`);
});

test('from the overview one lands on foot at the chosen place', () => {
  const p = player(); p.overview(); assert.ok(p.travelling); run(p, keys(), 1.5); assert.ok(p.flying && p.pos.y > 400 && p.pitch < -0.8);
  let done = false; p.land(200, -100, () => { done = true; }); run(p, keys(), 2.5); assert.ok(done && p.mode === 'walk' && p.grounded); assert.ok(Math.hypot(p.pos.x - 200, p.pos.z + 100) < 0.01); assert.equal(p.pos.y, 50);
});

test('pointing at a building lands in front of it with the view on it', () => {
  const ph = flat() as unknown as { indoors: (x: number) => boolean; viewSpot: (x: number, z: number) => object }; ph.indoors = x => x > 190; ph.viewSpot = (x, z) => ({ x: x - 38, z, yaw: -Math.PI / 2 });
  for (const [x, at] of [[200, 162], [100, 100]]) { const p = new Player(ph as unknown as WorldPhysics, 1250, { ...DEFAULTS }); p.far = () => 50; p.teleport(0, 0, 0); p.update(0, keys()); p.overview(); run(p, keys(), 1.5); p.land(x, 0); run(p, keys(), 2.5); assert.ok(Math.abs(p.pos.x - at) < 0.01, `${p.pos.x}`); }
});

test('stored settings are checked: broken text, wrong types and wild numbers do no harm', () => {
  assert.deepEqual(readSettings('{oops'), DEFAULTS); assert.deepEqual(readSettings(null), DEFAULTS); assert.deepEqual(readSettings('[]'), DEFAULTS);
  const s = readSettings(JSON.stringify({ gait: 'teleport', run: 9999, fly: 'fast', mouse: null, shadow: 'no', avatar: false, extra: 1 }));
  assert.equal(s.gait, DEFAULTS.gait); assert.equal(s.run, LIMITS.run[1]); assert.equal(s.fly, DEFAULTS.fly); assert.equal(s.mouse, DEFAULTS.mouse); assert.equal(s.shadow, DEFAULTS.shadow); assert.equal(s.avatar, false); assert.ok(!('extra' in s));
});

test('settings of the slower version: untouched paces become the new ones, chosen ones and the rest stay', () => {
  const old = { ...DEFAULTS, walk: 1.8, run: 5, sprint: 10, rapid: 25, mouse: 2, quality: 'low' };
  assert.deepEqual(readOld(JSON.stringify(old)), { ...DEFAULTS, mouse: 2, quality: 'low' }); assert.deepEqual(readOld(null), DEFAULTS); assert.deepEqual(readOld('{oops'), DEFAULTS);
  const own = readOld(JSON.stringify({ ...old, run: 6 })); assert.deepEqual(GAITS.map(g => own[g]), [1.8, 6, 10, 25]);
});

test('a jump rises 2.25 m and is over after a second at every frame rate', () => {
  for (const fps of [30, 60, 144]) { const p = run(player(), keys(), 0.2, fps); let top = 0, air = 0; p.update(1 / fps, keys({ hop: true })); while (!p.grounded && air < 3) { top = Math.max(top, p.pos.y - 50); air += 1 / fps; p.update(1 / fps, keys()); } assert.ok(Math.abs(top - 2.25) < 0.03 && Math.abs(air - 1) < 0.05, `${fps}: ${top} m, ${air} s`); assert.equal(p.pos.y, 50); }
});

test('the bicycle is faster than running, and faster still with Shift', () => {
  const [plain, fast] = [false, true].map(shift => { const p = player(); p.setMode('bike'); return run(p, keys({ move: { x: 0, y: 1 }, run: shift }), 25).speed; }); assert.ok(plain > DEFAULTS.run * 1.1 && Math.abs(plain - 8.5) < 0.2 && Math.abs(fast - 11.5) < 0.2, `${plain} ${fast}`);
});

test('remarks are copied with building id and position', () => {
  const t = remarksText([{ title: '한양수자인 8204동', id: 'way/1', text: '벽이 더 어두움', x: 1, z: 2, lat: 37.28, lon: 127.05, at: '2027-01-01' }]); assert.match(t, /8204동[\s\S]*way\/1[\s\S]*37\.280000, 127\.050000[\s\S]*벽이 더 어두움/);
});
