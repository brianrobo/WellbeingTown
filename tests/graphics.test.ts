import test from 'node:test';
import assert from 'node:assert/strict';
import { drawsOnProcessor, settingsAddress } from '../src/ui/graphics.ts';

test('drawing on the processor is told from the name of the drawing program', () => {
  for (const n of ['ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)', 'ANGLE (Microsoft, Microsoft Basic Render Driver (0x0000008C) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'llvmpipe (LLVM 15.0.7, 256 bits)']) assert.ok(drawsOnProcessor(n), n);
  for (const n of ['ANGLE (NVIDIA, NVIDIA GeForce RTX 2060 SUPER (0x00001F06) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11 vs_5_0 ps_5_0, D3D11)', 'Apple GPU', 'Adreno (TM) 740', 'Mali-G78', 'WebKit WebGL', 'Mozilla']) assert.ok(!drawsOnProcessor(n), n);
});

test('the settings address fits the browser', () => {
  const chrome = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36';
  assert.equal(settingsAddress(chrome), 'chrome://settings/system'); assert.equal(settingsAddress(`${chrome} Edg/143.0.0.0`), 'edge://settings/system');
  assert.equal(settingsAddress('Mozilla/5.0 (Linux; Android 15) Chrome/143.0.0.0 Mobile Safari/537.36'), null); assert.equal(settingsAddress('Mozilla/5.0 (Windows NT 10.0; rv:140.0) Gecko/20100101 Firefox/140.0'), null);
});
