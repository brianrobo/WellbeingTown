import test from 'node:test';
import assert from 'node:assert/strict';
import { drawsOnProcessor, settingsAddress } from '../src/ui/graphics.ts';
import { Tuner } from '../src/ui/tuner.ts';

test('drawing on the processor is told from the name of the drawing program', () => {
  for (const n of ['ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)', 'ANGLE (Microsoft, Microsoft Basic Render Driver (0x0000008C) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'llvmpipe (LLVM 15.0.7, 256 bits)']) assert.ok(drawsOnProcessor(n), n);
  for (const n of ['ANGLE (NVIDIA, NVIDIA GeForce RTX 2060 SUPER (0x00001F06) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11 vs_5_0 ps_5_0, D3D11)', 'Apple GPU', 'Adreno (TM) 740', 'Mali-G78', 'WebKit WebGL', 'Mozilla']) assert.ok(!drawsOnProcessor(n), n);
});

test('the settings address fits the browser', () => {
  const chrome = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36';
  assert.equal(settingsAddress(chrome), 'chrome://settings/system'); assert.equal(settingsAddress(`${chrome} Edg/143.0.0.0`), 'edge://settings/system');
  assert.equal(settingsAddress('Mozilla/5.0 (Linux; Android 15) Chrome/143.0.0.0 Mobile Safari/537.36'), null); assert.equal(settingsAddress('Mozilla/5.0 (Windows NT 10.0; rv:140.0) Gecko/20100101 Firefox/140.0'), null);
});

/** Plays seconds of a machine whose rate depends on resolution and level; returns what was asked for. */
function play(t: Tuner, rate: (scale: number, level: number) => number, seconds: number, levels = 2) { let level = 0; for (let i = 0; i < seconds; i++) if (t.second(rate(t.scale, level), level < levels) === 'lower') level++; return { level, scale: t.scale }; }

test('a browser held at 30 pictures a second keeps its level and its sharpness', () => {
  for (const cap of [30, 25]) { const r = play(new Tuner(true), () => cap, 120); assert.equal(r.level, 0); assert.ok(r.scale > 0.99, String(r.scale)); }
});
test('a weak card gets fewer pixels first, then a lower level, and no more than it needs', () => {
  const pixels = play(new Tuner(true), s => Math.min(60, 30 / s ** 2), 120); assert.equal(pixels.level, 0); assert.ok(pixels.scale < 0.95);
  const shapes = play(new Tuner(true), (s, l) => [15, 30, 55][l] * (1 + 0.1 * (1 - s)), 200); assert.equal(shapes.level, 1);
  assert.equal(play(new Tuner(true), () => 10, 300).level, 2); assert.equal(play(new Tuner(true), () => 10, 300, 0).level, 0);
});
test('single slow seconds and breaks change nothing', () => {
  const t = new Tuner(true); for (let i = 0; i < 40; i++) { assert.equal(t.second(i % 4 ? 45 : 4, true), null); } for (let i = 0; i < 20; i++) { t.restart(); assert.equal(t.second(4, true), null); }
});
test('without a card 20 pictures a second are good enough', () => { assert.deepEqual(play(new Tuner(false), () => 21, 60), { level: 0, scale: 1 }); assert.ok(play(new Tuner(false), s => 12 / s, 60).scale < 0.8); });
