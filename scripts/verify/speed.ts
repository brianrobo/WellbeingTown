/**
 * Frame rate as visitors get it, also without a graphics card (Chrome with "graphics acceleration" off):
 *   node scripts/verify/speed.ts [--only=gpu-wide,cpu-wide] [--seconds=8]
 * WORLD_URL sets another server than http://localhost:5190/. Run it while nothing else uses the computer.
 * Fails below 50 FPS with the card and 15 without, when a slow picture slows the walk down, or when the notice is wrong.
 */
import { parseArgs } from 'node:util';
import { chromium } from 'playwright-core';
import { DEFAULTS } from '../../src/player/settings.ts';

declare const __world: any;
const { values: o } = parseArgs({ options: { only: { type: 'string' }, seconds: { type: 'string', default: '8' }, query: { type: 'string', default: '' } } });
const url = (process.env.WORLD_URL ?? 'http://localhost:5190/') + o.query, GPU = ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'], CPU = ['--disable-gpu'];
const CASES: Record<string, { args: string[]; w: number; h: number }> = {
  'gpu-hd': { args: GPU, w: 1920, h: 1080 }, 'gpu-wide': { args: GPU, w: 3440, h: 1300 }, 'cpu-hd': { args: CPU, w: 1920, h: 950 }, 'cpu-wide': { args: CPU, w: 3440, h: 1300 },
};
for (const name of o.only?.split(',') ?? Object.keys(CASES)) {
  const c = CASES[name]; if (!c) throw new Error(`no case ${name}; there are ${Object.keys(CASES).join(', ')}`);
  const browser = await chromium.launch({ channel: 'chrome', args: c.args });
  try {
    const p = await browser.newPage({ viewport: { width: c.w, height: c.h } }), t0 = Date.now(), errors: string[] = []; p.on('pageerror', e => errors.push(e.message)); p.on('console', m => { if (m.type() === 'error') errors.push(m.text()); }); await p.goto(url); await p.waitForFunction(() => (window as any).__world?.ready, null, { timeout: 90_000 }); const start = (Date.now() - t0) / 1000;
    const r = await p.evaluate(async secs => {
      const w = __world, gl = w.renderer.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info'), card = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
      const key = (t: string, code: string) => dispatchEvent(new KeyboardEvent(t, { code })), run = (s: number) => new Promise<number[]>(done => { const t: number[] = []; let last = performance.now(); const end = last + s * 1000; const f = (now: number) => { t.push(now - last); last = now; if (now < end) requestAnimationFrame(f); else done(t.slice(1)); }; requestAnimationFrame(f); });
      // Along the pavement beside the start, out and back.
      w.player.yaw = -Math.PI / 2;
      let far = 0; const from = w.player.pos.clone(), t1 = performance.now(); key('keydown', 'KeyW'); const first = await run(secs); far = Math.hypot(w.player.pos.x - from.x, w.player.pos.z - from.z); const moved = far / ((performance.now() - t1) / 1000), notice = !!document.getElementById('graphics'); key('keyup', 'KeyW');
      key('keydown', 'KeyS'); const then = await run(secs); key('keyup', 'KeyS');
      const sum = (t: number[]) => { const s = [...t].sort((a, b) => a - b); return { fps: (1000 * t.length) / t.reduce((a, b) => a + b, 0), worst: s[Math.floor(s.length * 0.95)] }; }; const g = w.renderer.domElement;
      const t2 = performance.now(); w.player.teleport(-154.38, 37.47, 3.1276); while (w.player.waiting && performance.now() - t2 < 9000) await run(0.05); const arrival = (performance.now() - t2) / 1000;
      return { card, notice, arrival, first: sum(first), then: sum(then), moved, size: `${g.width}×${g.height}`, quality: (document.getElementById('quality') as HTMLSelectElement).value, calls: w.renderer.info.render.calls, tris: w.renderer.info.render.triangles };
    }, Number(o.seconds));
    const cpu = name.startsWith('cpu'), wrong = [r.then.fps < (cpu ? 15 : 50) && 'FPS', (r.moved < DEFAULTS.run * 0.8 || r.moved > DEFAULTS.run * 1.1) && '이동 속도', r.notice !== cpu && '안내', r.arrival > 5 && '장소 이동', errors.length && errors.join(' | ').slice(0, 300)].filter(Boolean); if (wrong.length) process.exitCode = 1;
    console.log(`${wrong.length ? 'FAIL ' + wrong.join(', ') : 'PASS'} ${name} (${c.w}×${c.h}) ${r.card}\n  시작 ${start.toFixed(1)}초 · 처음 ${r.first.fps.toFixed(1)} FPS · 그 뒤 ${r.then.fps.toFixed(1)} FPS, 95% ${r.then.worst.toFixed(0)} ms · 실제 이동 ${r.moved.toFixed(1)} m/s · 장소 이동 ${r.arrival.toFixed(1)}초 · ${r.quality} ${r.size} · 드로우콜 ${r.calls}, 삼각형 ${(r.tris / 1e6).toFixed(2)}M`);
  } catch (e) { console.log(`${name}: ${String(e).slice(0, 300)}`); process.exitCode = 1; } finally { await browser.close(); }
}
