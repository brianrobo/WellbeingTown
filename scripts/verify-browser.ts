/**
 * Drives the running dev server in real Chrome. Functional checks run side by side;
 * the frame-rate measurement runs alone afterwards so that nothing disturbs it.
 */
import fs from 'node:fs';
import { chromium, type Browser, type Page } from 'playwright-core';

const URL_ = process.env.WORLD_URL ?? 'http://localhost:5190/', OUT = 'artifacts';
fs.mkdirSync(OUT, { recursive: true });
const browser: Browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const results: [string, boolean, string][] = [], check = (n: string, ok: boolean, d = '') => { results.push([n, ok, d]); };
const errors: string[] = [];
declare const __world: any;
const ready = (p: Page) => p.waitForFunction(() => (window as any).__world?.ready && (window as any).__world.streamer.chunks.size > 0, null, { timeout: 15_000, polling: 100 }).catch(async () => { throw new Error(`월드가 15초 안에 준비되지 않음: ${await p.locator('#fatal').textContent()} ${[...new Set(errors)].join(' | ').slice(0, 600)}`); });
async function open(query: string, opt: object) {
  const ctx = await browser.newContext(opt), p = await ctx.newPage();
  p.on('pageerror', e => errors.push(e.message)); p.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await p.goto(URL_ + query); await ready(p);
  // Checks start on a long straight street, whatever the region's own starting point is.
  await p.evaluate(() => __world.player.teleport(-154.38, 37.47, 3.1276)); await p.waitForTimeout(150); await ready(p); return p;
}
const desktop = { viewport: { width: 1600, height: 900 } };

async function views() {
  const p = await open('?quality=high', desktop);
  await p.evaluate(() => __world.setView('first')); await p.waitForTimeout(400); await p.screenshot({ path: `${OUT}/01-spawn.png` });
  const shot = async (name: string, a: number[], hour: number) => { await p.evaluate(([a, h]: any) => { __world.setHour(h); __world.look(...a); }, [a, hour] as any); await p.waitForTimeout(300); await ready(p); await p.waitForTimeout(300); await p.screenshot({ path: `${OUT}/${name}.png` }); };
  await shot('02-aerial-south', [0, 330, 620, 0, 90, -50], 10);
  await shot('03-aerial-west', [-650, 260, 250, 50, 90, 0], 15);
  await shot('04-dusk', [-420, 190, 380, -100, 100, 0], 19.2);
  await shot('05-night', [-330, 140, 260, -150, 100, 0], 22);
  await p.evaluate(() => { __world.setHour(10); __world.release(); __world.player.teleport(0, 0); }); await p.waitForTimeout(200); await ready(p); await p.waitForTimeout(500);
  for (const mask of [true, false]) { const d = await p.evaluate(m => __world.topDown(600, 1800, m), mask); fs.writeFileSync(`${OUT}/top-${mask ? 'mask' : 'colour'}.png`, Buffer.from(d.split(',')[1], 'base64')); }
  await p.click('#menu-btn'); await p.click('#source'); await p.waitForTimeout(200);
  await p.evaluate(() => __world.look(-200, 260, 420, 0, 90, 0)); await p.waitForTimeout(500); await p.screenshot({ path: `${OUT}/06-height-source.png` });
}

async function walking() {
  const p = await open('?quality=low', { viewport: { width: 900, height: 600 } });
  const before = await p.evaluate(() => __world.player.pos.toArray());
  await p.keyboard.down('w'); await p.keyboard.down('Shift'); await p.waitForTimeout(3000); await p.keyboard.up('w'); await p.keyboard.up('Shift');
  const after = await p.evaluate(() => __world.player.pos.toArray());
  check('W + Shift로 달리기', Math.hypot(after[0] - before[0], after[2] - before[2]) > 8, `${Math.hypot(after[0] - before[0], after[2] - before[2]).toFixed(1)} m`);
  // Simulated walk of the whole area at fixed steps: independent of frame rate.
  const r = await p.evaluate(async () => {
    const W = __world, ph = W.physics; let steps = 0, inside = 0, sunk = 0, roads = 0, blocked = 0, maxGrade = 0;
    const inRing = (x: number, z: number, r: number[]) => { let c = false; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if ((r[i + 1] > z) !== (r[j + 1] > z) && x < ((r[j] - r[i]) * (z - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) c = !c; return c; };
    const blds = () => [...W.streamer.chunks.values()].flatMap((c: any) => c.data.buildings).filter((b: any) => !b.part && b.kind !== 'roof' && b.minH < 2.2);
    const all = blds(), b = { x: W.player.pos.x, y: 0, z: W.player.pos.z };
    for (let k = 0; k < 240; k++) { const a = k * 2.4; for (let i = 0; i < 60; i++) {
      b.y = ph.floor(b.x, b.z, b.y + 0.5) ?? b.y; ph.move(b, Math.sin(a) * 0.5, Math.cos(a) * 0.5, 0.35); steps++;
      if (Math.hypot(b.x - W.player.pos.x, b.z - W.player.pos.z) > 300) { b.x = W.player.pos.x; b.z = W.player.pos.z; }
      if (all.some((q: any) => q.rings.reduce((c: boolean, r: number[]) => c !== inRing(b.x, b.z, r), false))) inside++;
      if ((ph.floor(b.x, b.z, b.y + 0.5) ?? 0) < ph.terrain(b.x, b.z) - 1e-6) sunk++;
    } }
    const seen = new Set<string>(), where: string[] = [];
    for (const c of W.streamer.chunks.values()) for (const r of c.data.roads) { const id = r.pts.slice(0, 4).join(); if (seen.has(id) || r.bridge || !/^(residential|tertiary|secondary|living_street)$/.test(r.cls) || Math.hypot(r.pts[0], r.pts[1]) > 1000) continue; seen.add(id); roads++;
      let hit = false; for (let k = 0; k + 3 < r.pts.length; k += 2) { const L = Math.hypot(r.pts[k + 2] - r.pts[k], r.pts[k + 3] - r.pts[k + 1]); for (let s = 0; s < L; s += 2) { const x = r.pts[k] + (r.pts[k + 2] - r.pts[k]) * s / L, z = r.pts[k + 1] + (r.pts[k + 3] - r.pts[k + 1]) * s / L, y = ph.terrain(x, z), y2 = ph.terrain(x + (r.pts[k + 2] - r.pts[k]) * 10 / L, z + (r.pts[k + 3] - r.pts[k + 1]) * 10 / L); if (y === null) continue; if (y2 !== null) maxGrade = Math.max(maxGrade, Math.abs(y2 - y) / 10); } } const w = { x: r.pts[0], y: ph.terrain(r.pts[0], r.pts[1]) ?? 0, z: r.pts[1] }; let loaded = true; for (let k = 2; k < r.pts.length; k += 2) { if (!ph.ready(r.pts[k], r.pts[k + 1])) { loaded = false; break; } for (let i = 0; i < 2000; i++) { const dx = r.pts[k] - w.x, dz = r.pts[k + 1] - w.z, l = Math.hypot(dx, dz); if (l < 1) break; ph.move(w, dx / l * 0.4, dz / l * 0.4, 0.35); w.y = ph.floor(w.x, w.z, w.y + 0.5) ?? w.y; } if (Math.hypot(r.pts[k] - w.x, r.pts[k + 1] - w.z) > 1.5) hit = true; } if (!loaded) { roads--; continue; } if (hit) { blocked++; where.push(`${r.name ?? r.cls}@${r.pts[0].toFixed(0)},${r.pts[1].toFixed(0)}`); } }
    return { steps, inside, sunk, roads, blocked, maxGrade, where };
  });
  check('무작위 보행: 건물 내부 진입 없음', r.inside === 0, `${r.steps}걸음 중 ${r.inside}`); check('무작위 보행: 지형 아래로 빠지지 않음', r.sunk === 0, `${r.sunk}`);
  check('차도를 따라 끝까지 걸을 수 있음', r.blocked === 0, `${r.roads}개 중 ${r.blocked}개 막힘 ${r.where.join(' ')}`); check('도로 최대 경사 (10 m 구간)', r.maxGrade < 0.25, `${(r.maxGrade * 100).toFixed(0)}%`);
}

async function tablet() {
  const p = await open('?touch', { viewport: { width: 1180, height: 820 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  const cdp = await p.context().newCDPSession(p), touch = (type: string, pts: [number, number, number][]) => cdp.send('Input.dispatchTouchEvent', { type: type as any, touchPoints: pts.map(([id, x, y]) => ({ id, x, y })) });
  const st = () => p.evaluate(() => ({ x: __world.player.pos.x, z: __world.player.pos.z, yaw: __world.player.yaw, fly: __world.player.flying }));
  const a = await st();
  await touch('touchStart', [[1, 200, 600]]); await touch('touchMove', [[1, 200, 540]]); await touch('touchStart', [[1, 200, 540], [2, 800, 400]]); await touch('touchMove', [[1, 200, 540], [2, 900, 400]]);
  await p.waitForTimeout(1500); await p.screenshot({ path: `${OUT}/07-tablet.png` }); await touch('touchEnd', []);
  const b = await st(); check('터치: 조이스틱 이동과 동시에 시점 회전', Math.hypot(a.x - b.x, a.z - b.z) > 1 && Math.abs(a.yaw - b.yaw) > 0.2, `${Math.hypot(a.x - b.x, a.z - b.z).toFixed(1)} m, ${(b.yaw - a.yaw).toFixed(2)} rad`);
  await p.waitForTimeout(300); const c = await st(); await p.waitForTimeout(400); const d = await st(); check('터치: 손을 떼면 정지', Math.hypot(c.x - d.x, c.z - d.z) < 0.05);
  await p.tap('#b-fly'); check('터치: 비행 버튼', (await st()).fly); await p.tap('#b-fly');
  await p.tap('#menu-btn'); await p.fill('#search', '8703'); await p.tap('#places button'); await p.waitForTimeout(300); await ready(p); await p.waitForTimeout(500);
  const e = await st(), t = await p.evaluate(() => __world.world.numbered.find((n: any) => n[0] === '8703')); check('장소 검색으로 8703동 앞으로 이동', Math.abs(Math.hypot(e.x - t[1], e.z - t[2]) - 42) < 25, `${Math.hypot(e.x - t[1], e.z - t[2]).toFixed(0)} m 옆`);
  await p.screenshot({ path: `${OUT}/08-tablet-8703.png` });
  await p.setViewportSize({ width: 820, height: 1180 }); await p.tap('#menu-btn'); await p.waitForTimeout(400); await p.screenshot({ path: `${OUT}/09-tablet-portrait.png` });
}

async function exploring() {
  const p = await open('?quality=medium', { viewport: { width: 1200, height: 750 } });
  await p.waitForTimeout(500); await p.screenshot({ path: `${OUT}/20-third-person.png` });
  const cam = () => p.evaluate(() => { const c = __world.camera.position, q = __world.player.pos; return Math.hypot(c.x - q.x, c.z - q.z); });
  const far = await cam(); await p.keyboard.press('v'); await p.waitForFunction(() => { const c = __world.camera.position, q = __world.player.pos; return Math.hypot(c.x - q.x, c.z - q.z) < 0.05; }, null, { timeout: 4000 }).catch(() => {}); check('V: 3인칭과 1인칭 전환', far > 2 && (await cam()) < 0.05, `${far.toFixed(1)} m → ${(await cam()).toFixed(1)} m`); await p.keyboard.press('v');
  await p.keyboard.press('b'); const a = await p.evaluate(() => ({ p: __world.player.pos.toArray(), h: __world.player.heading }));
  await p.keyboard.down('w'); await p.waitForTimeout(3500); const v = await p.evaluate(() => __world.player.speed * 3.6); await p.screenshot({ path: `${OUT}/21-bike.png` });
  await p.keyboard.down('d'); await p.waitForTimeout(900); await p.screenshot({ path: `${OUT}/22-bike-turn.png` }); await p.keyboard.up('d'); const b = await p.evaluate(() => ({ p: __world.player.pos.toArray(), h: __world.player.heading }));
  check('B: 자전거 주행과 조향', v > 12 && v < 40 && a.h - b.h > 0.15, `${v.toFixed(0)} km/h, 우회전 ${((a.h - b.h) * 57.3).toFixed(0)}도`);
  await p.keyboard.up('w'); await p.keyboard.down('s'); await p.waitForTimeout(2200); await p.keyboard.up('s'); await p.waitForTimeout(900); check('자전거 제동', (await p.evaluate(() => __world.player.speed)) < 1.5);
  await p.keyboard.press('b'); await p.keyboard.press('n'); await p.waitForFunction(() => (document.getElementById('map-msg') as HTMLElement).hidden, null, { timeout: 8000 }); await p.waitForTimeout(300); await p.screenshot({ path: `${OUT}/23-full-map.png` });
  await p.mouse.click(800, 300); const go = await p.isVisible('#map-go'); await p.click('#map-go'); await p.waitForTimeout(200); await ready(p); const c = await p.evaluate(() => __world.player.pos.toArray());
  check('전체 지도에서 고른 곳으로 이동', go && Math.hypot(c[0] - b.p[0], c[2] - b.p[2]) > 60 && !(await p.isVisible('#map-view')), `${Math.hypot(c[0] - b.p[0], c[2] - b.p[2]).toFixed(0)} m`);
  // Arriving at a block turns the view towards it; the panel must name that block, and close again.
  await p.evaluate(() => { const [, x, z] = __world.world.numbered.find((q: [string, number, number]) => q[0] === '8204'); __world.player.teleport(x, z, undefined, true, true); }); await p.waitForTimeout(300); await ready(p); await p.waitForTimeout(500);
  await p.keyboard.press('i'); const name = await p.textContent('#info-name'); await p.screenshot({ path: `${OUT}/24-building-info.png` }); await p.keyboard.press('i');
  check('I: 화면 가운데 건물 정보', /8204동/.test(name ?? '') && !(await p.isVisible('#info')), name ?? '');
}

async function skies() {
  const p = await open('?quality=high', desktop);
  const go = async (name: string, w: string, h: number, a: number[] | null) => { await p.evaluate(([w, h, a]: any) => { __world.setWeather(w, true); __world.setHour(h); if (a) __world.look(...a); else { __world.release(); __world.setView('third'); } }, [w, h, a] as any); await p.waitForTimeout(250); await ready(p); await p.waitForTimeout(350); await p.screenshot({ path: `${OUT}/${name}.png` }); };
  await go('30-clear-street', 'clear', 15.5, null); await go('31-rain-street', 'rain', 17, null); await go('32-snow-street', 'snow', 13, null); await go('33-fog-street', 'fog', 8, null); await go('34-night-street', 'clear', 21.5, null); await go('35-snow-night', 'snow', 21.5, null); await go('36-rain-night', 'rain', 21.5, null);
  await go('37-snow-aerial', 'snow', 14, [-420, 190, 380, -100, 100, 0]); await go('38-dusk-aerial', 'clear', 19.1, [-420, 170, 380, -100, 100, 0]); await go('39-shops', 'clear', 16, [90, 92, 215, 20, 82, 150]);
  const lit = await p.evaluate(async () => { __world.setWeather('clear', true); __world.setHour(13); const wait = () => new Promise(r => setTimeout(r, 150)); await wait(); __world.setWeather('snow'); await wait(); const early = __world.weather.now.snow; __world.weather.update(30, 0, 900); return [early, __world.weather.now.snow, __world.weather.now.cloud]; });
  check('눈이 서서히 쌓임', lit[0] < 0.2 && lit[1] > 0.9, lit.map((v: number) => v.toFixed(2)).join(' → '));
}

/** Every run costs a few NAVER lookups out of the daily quota, so this stays short. */
/** Where NAVER's walking arrow can be pressed right now, or null when none is on screen. */
const arrow = (p: Page) => p.waitForFunction(() => {
  for (const e of document.querySelectorAll('#pano .arrow_image')) { const r = e.getBoundingClientRect(), x = r.x + r.width / 2; for (let y = Math.max(r.top, 0) + 4; y < Math.min(r.bottom, innerHeight); y += 6) if (document.elementFromPoint(x, y) === e) return { x, y: Math.min(y + 12, innerHeight - 3) }; }
  return null;
}, null, { timeout: 6000 }).then(h => h.jsonValue()).catch(() => null);

async function street() {
  const p = await open('?quality=low', { viewport: { width: 1200, height: 720 } }), asked: string[] = []; p.on('request', r => { if (/naver|pstatic/.test(r.url())) asked.push(r.url()); });
  const at = () => p.evaluate(() => ({ open: __world.street.open, x: __world.player.pos.x, z: __world.player.pos.z, yaw: __world.player.yaw })), shown = () => p.waitForFunction(() => document.getElementById('pano')!.style.visibility === 'visible' || /없습니다|못했습니다/.test(document.getElementById('street-msg')!.textContent!), null, { timeout: 20_000 });
  await p.evaluate(() => __world.player.teleport(99, 127, 0, false)); await p.waitForTimeout(300); await ready(p); await p.keyboard.press('r'); await p.waitForTimeout(400);
  const ask = await p.isVisible('#street-ask'), before = asked.length; await p.click('#street-no'); check('거리뷰: 동의 전에는 네이버에 접속하지 않음', ask && before === 0 && !(await at()).open);
  await p.keyboard.press('r'); await p.click('#street-yes'); await shown(); const info = await p.textContent('#street-info'), a = await at();
  check('거리뷰: 웰빙타운로 20 앞에서 열림', (await p.isVisible('#pano')) && /촬영/.test(info ?? ''), `${await p.textContent('#street-title')} · ${info}`);
  const pov = await p.evaluate(() => __world.street.viewer.getPov()); check('거리뷰: 3D와 같은 방향', Math.abs(pov.pan) < 1, `pan ${pov.pan.toFixed(1)}°`);
  // Turn to the east and step along the street with NAVER's own arrow.
  await p.evaluate(() => __world.street.viewer.setPov({ pan: 90, tilt: 0, fov: 90 })); await p.waitForTimeout(1200); const id = await p.evaluate(() => __world.street.viewer.getPanoId()); const to = await arrow(p); if (to) await p.mouse.click(to.x, to.y); await p.waitForFunction(i => __world.street.viewer.getPanoId() !== i, id, { timeout: 6000 }).catch(() => {}); await p.waitForTimeout(500);
  await p.keyboard.press('Escape'); await p.waitForTimeout(300); await ready(p); const b = await at(), far = Math.hypot(b.x - a.x, b.z - a.z); check('거리뷰: 걸어간 자리와 방향으로 3D 복귀', !b.open && far > 1.5 && far < 60 && Math.abs(Math.abs(b.yaw) - Math.PI / 2) < 0.1, `${far.toFixed(0)} m 이동, ${(-b.yaw * 57.3).toFixed(0)}°`);
  await p.evaluate(() => { __world.setFly(true); __world.player.teleport(-700, -1000, 0, false); }); await p.waitForTimeout(300); await ready(p); await p.keyboard.press('r'); await shown().catch(() => {}); const none = await p.textContent('#street-msg'); await p.keyboard.press('r'); check('거리뷰: 없는 곳에서는 안내', /없습니다/.test(none ?? ''), (none ?? '').split('\n')[0]);
  const m = await open('', { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true }); await m.evaluate(() => { localStorage.setItem('naver-streetview-consent-2', '1'); __world.player.teleport(99, 127, -Math.PI / 2, false); }); await m.waitForTimeout(300); await ready(m);
  await m.tap('#b-street'); await m.waitForFunction(() => document.getElementById('pano')!.style.visibility === 'visible', null, { timeout: 20_000 }); await m.waitForTimeout(1500); const from = await m.evaluate(() => __world.street.viewer.getPanoId()); const to2 = await arrow(m); if (to2) await m.touchscreen.tap(to2.x, to2.y); await m.waitForFunction(i => __world.street.viewer.getPanoId() !== i, from, { timeout: 6000 }).catch(() => {});
  const walked = await m.evaluate(() => __world.street.viewer.getPanoId()) !== from; await m.tap('#street-close'); check('거리뷰: 폰에서 화살표를 눌러 이동', walked && !(await m.isVisible('#street')));
}

async function phone() {
  const p = await open('', { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true });
  check('폰: 터치 UI와 낮은 품질 자동 선택', await p.evaluate(() => document.body.classList.contains('touch') && (document.getElementById('quality') as HTMLSelectElement).value === 'low'));
  const layout = () => p.evaluate(() => {
    const box = (id: string) => document.getElementById(id)!.getBoundingClientRect(), ids = ['menu-btn', 'where', 'map-box', 'b-fly', 'b-run', 'b-up', 'b-bike', 'b-view', 'b-street', 'stick'], bad: string[] = [];
    ids.forEach((a, i) => { const r = box(a); if (r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight) bad.push(a + ' 화면 밖'); for (const b of ids.slice(i + 1)) { const q = box(b); if (r.left < q.right && q.left < r.right && r.top < q.bottom && q.top < r.bottom) bad.push(a + '/' + b + ' 겹침'); } });
    return bad;
  });
  let bad = await layout(); check('폰 세로: 버튼이 겹치거나 잘리지 않음', !bad.length, bad.join(', ')); await p.screenshot({ path: `${OUT}/10-phone-portrait.png` });
  await p.tap('#menu-btn'); await p.waitForTimeout(200); await p.screenshot({ path: `${OUT}/11-phone-menu.png` }); await p.tap('#menu-btn');
  await p.tap('#menu-btn'); await p.tap('#info-btn'); await p.waitForTimeout(200); const panel = await p.locator('#info').boundingBox(); await p.screenshot({ path: `${OUT}/13-phone-info.png` }); await p.tap('#info-close');
  check('폰: 건물 정보 창이 화면 안에 들어옴', !!panel && panel.x >= 0 && panel.x + panel.width <= 390 && panel.y + panel.height <= 844 && !(await p.isVisible('#info')));
  await p.setViewportSize({ width: 844, height: 390 }); await p.waitForTimeout(400);
  bad = await layout(); check('폰 가로: 버튼이 겹치거나 잘리지 않음', !bad.length, bad.join(', ')); await p.screenshot({ path: `${OUT}/12-phone-landscape.png` });
}

async function performance_() {
  for (const [name, q, opt] of [['데스크톱 1080p 높음', '?quality=high', { viewport: { width: 1920, height: 1080 } }], ['낮음 (태블릿 설정, 이 PC에서)', '?quality=low', { viewport: { width: 1180, height: 820 }, deviceScaleFactor: 2 }]] as const) {
    const p = await open(q, opt); await p.waitForTimeout(1000);
    const r = await p.evaluate(() => new Promise<any>(done => {
      const W = __world, t: number[] = [], start = performance.now(); let last = start, seen = new Set<string>(W.streamer.chunks.keys()), waits = 0;
      W.setFly(true); const p0 = { x: -900, z: 0 }; W.player.teleport(p0.x, p0.z, -Math.PI / 2, false);
      const tick = (n: number) => { t.push(n - last); const s = (n - last) / 1000; last = n; const pl = W.player; if (!pl.waiting) { pl.pos.x = Math.min(900, pl.pos.x + 60 * s); } if (!W.physics.ready(pl.pos.x, pl.pos.z)) waits++; W.streamer.chunks.forEach((_: any, k: string) => seen.add(k)); if (n - start < 14000) requestAnimationFrame(tick); else { const u = t.slice(30).sort((a, b) => a - b); const sum = u.reduce((a, b) => a + b, 0); done({ fps: 1000 * u.length / sum, p99: u[Math.floor(u.length * 0.99)], max: u[u.length - 1], over50: u.filter(v => v > 50).length, seen: seen.size, live: W.streamer.chunks.size, waits, tris: W.renderer.info.render.triangles, calls: W.renderer.info.render.calls }); } };
      requestAnimationFrame(tick);
    }));
    console.log(`성능 ${name}: 평균 ${r.fps.toFixed(1)} FPS, 99% ${r.p99.toFixed(1)} ms, 최대 ${r.max.toFixed(0)} ms, 50ms 초과 ${r.over50}회, 삼각형 ${(r.tris / 1e6).toFixed(2)}M, 드로우콜 ${r.calls}, 청크 로딩 누적 ${r.seen}/유지 ${r.live}`);
    check(`스트리밍: ${name}`, r.seen > r.live && r.waits < 60, `미로딩 프레임 ${r.waits}`); await p.context().close();
  }
}
const gpu = await (async () => { const p = await browser.newPage(); const g = await p.evaluate(() => { const gl = document.createElement('canvas').getContext('webgl2')!, e = gl.getExtension('WEBGL_debug_renderer_info'); return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'unknown'; }); await p.close(); return g; })();
console.log('GPU:', gpu);
await (await open('?quality=low', desktop)).context().close();
// --only=views,skies picks groups; --perf-only skips straight to the measurement.
const groups: Record<string, () => Promise<void>> = { views, walking, tablet, phone, exploring, skies, street }, only = process.argv.find(a => a.startsWith('--only='))?.slice(7).split(',');
const chosen = process.argv.includes('--perf-only') ? [] : Object.keys(groups).filter(g => !only || only.includes(g));
const settled = await Promise.allSettled(chosen.map(g => groups[g]()));
settled.forEach((s, i) => { if (s.status === 'rejected') check(chosen[i], false, String(s.reason).slice(0, 400)); });
for (const c of browser.contexts()) await c.close();
if (!process.argv.includes('--no-perf')) await performance_();
check('콘솔 오류 없음', errors.length === 0, [...new Set(errors)].slice(0, 5).join(' | '));
await browser.close();
for (const [n, ok, d] of results) console.log(ok ? 'PASS' : 'FAIL', n, d && `— ${d}`);
process.exit(results.every(r => r[1]) ? 0 : 1);
