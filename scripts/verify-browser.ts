/**
 * Drives the running dev server in real Chrome. Functional checks run side by side;
 * the frame-rate measurement runs alone afterwards so that nothing disturbs it.
 */
import fs from 'node:fs';
import { chromium, type Browser, type Page } from 'playwright-core';
import { DEFAULTS, KEY, OLD_KEY } from '../src/player/settings.ts';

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
    const all = blds().filter((q: any) => !ph.passable(q)), b = { x: W.player.pos.x, y: 0, z: W.player.pos.z };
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
  check('B: 자전거 주행과 조향', v > 30 && v < 50 && a.h - b.h > 0.15, `${v.toFixed(0)} km/h, 우회전 ${((a.h - b.h) * 57.3).toFixed(0)}도`);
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
    const box = (id: string) => document.getElementById(id)!.getBoundingClientRect(), ids = ['menu-btn', 'where', 'map-box', 'b-fly', 'b-run', 'b-up', 'b-bike', 'b-view', 'b-speed', 'b-over', 'b-street', 'stick'], bad: string[] = [];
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

/** True when the player stands within the outline of a building. */
const indoors = (p: Page) => p.evaluate(() => { const { x, z } = __world.player.pos, inRing = (r: number[]) => { let c = false; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if ((r[i + 1] > z) !== (r[j + 1] > z) && x < ((r[j] - r[i]) * (z - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) c = !c; return c; };
  // A low house dug into a slope may lie below the grass one stands on: it must be in the way as well.
  return __world.physics.blocked(x, z, __world.player.pos.y, 0.01) && [...__world.streamer.chunks.values()].flatMap((c: any) => c.data.buildings).some((b: any) => !b.part && b.kind !== 'roof' && b.minH < 2.2 && b.rings.reduce((c: boolean, r: number[]) => c !== inRing(r), false)); });
const settle = (p: Page) => p.waitForFunction(() => !__world.player.waiting && !__world.player.travelling, null, { timeout: 8000 });

async function controls() {
  const p = await open('?quality=low', { viewport: { width: 1100, height: 700 } }), at = () => p.evaluate(() => ({ x: __world.player.pos.x, y: __world.player.pos.y, z: __world.player.pos.z, yaw: __world.player.yaw, pitch: __world.player.pitch, speed: __world.player.speed, fly: __world.player.flying, view: __world.player.view, d: __world.settings.distance }));
  const hint = await p.isVisible('#hint'); await p.screenshot({ path: `${OUT}/40-pc-start.png` });
  // Speed and the way covered, with real keys on a real street.
  const got: string[] = []; let right = true;
  for (const [key, v] of [['1', DEFAULTS.walk], ['2', DEFAULTS.run], ['3', DEFAULTS.sprint], ['4', DEFAULTS.rapid]] as const) {
    await p.evaluate(() => __world.player.teleport(-154.38, 37.47, 3.1276)); await settle(p); await p.keyboard.press(key); await p.keyboard.down('w'); await p.waitForTimeout(900);
    const r = await p.evaluate(() => new Promise<number>(done => { const a = __world.player.pos.clone(), t = performance.now(), f = (n: number) => n - t < 700 ? requestAnimationFrame(f) : done(Math.hypot(__world.player.pos.x - a.x, __world.player.pos.z - a.z) / ((n - t) / 1000)); requestAnimationFrame(f); }));
    await p.keyboard.up('w'); got.push(`${v} → ${r.toFixed(1)}`); right &&= Math.abs(r - v) < v * 0.12 + 0.1;
  }
  check('1~4: 네 가지 이동 속도', right, got.join(', ') + ' m/s'); await p.keyboard.press('2');
  const d0 = (await at()).d; await p.mouse.move(550, 350); await p.mouse.wheel(0, 300); await p.waitForTimeout(200); const d1 = (await at()).d; for (let i = 0; i < 12; i++) await p.mouse.wheel(0, -300); await p.waitForTimeout(200); const near = (await at()).view; await p.mouse.wheel(0, 300); await p.waitForTimeout(200);
  check('휠: 카메라 거리와 1인칭', d1 > d0 && near === 'first' && (await at()).view === 'third', `${d0.toFixed(1)} → ${d1.toFixed(1)} m → ${near}`);
  await p.mouse.click(550, 350); const locked = await p.waitForFunction(() => document.pointerLockElement?.tagName === 'CANVAS', null, { timeout: 2000 }).then(() => true, () => false); await p.waitForTimeout(250);
  const y0 = await at(); await p.mouse.move(650, 380, { steps: 5 }); await p.waitForTimeout(150); const y1 = await at(); check('마우스: 클릭하면 시점 조작, 안내는 사라짐', hint && locked && y0.yaw - y1.yaw > 0.1 && y1.pitch < y0.pitch && !(await p.isVisible('#hint')), `${((y0.yaw - y1.yaw) * 57.3).toFixed(0)}도`);
  await p.keyboard.press('Space'); let hop = 0; for (let i = 0; i < 40; i++) { hop = Math.max(hop, (await at()).y - y1.y); await p.waitForTimeout(20); } await p.waitForTimeout(400); check('Space: 약 2 m 점프', hop > 2 && hop < 2.5 && (await p.evaluate(() => __world.player.grounded)), `${hop.toFixed(2)} m`);
  await p.keyboard.press('k'); await p.waitForTimeout(100);
  // Up, look round, and down again on foot.
  await p.keyboard.press('o'); await settle(p); await p.waitForTimeout(500); const up = await at(); await p.screenshot({ path: `${OUT}/41-overview.png` }); const offered = await p.textContent('#land'); await p.keyboard.down('d'); await p.waitForTimeout(1500); await p.keyboard.up('d'); await p.waitForTimeout(500);
  const t = await p.evaluate(() => __world.target && { x: __world.target.x, z: __world.target.z }); await p.keyboard.press('Enter'); await p.waitForTimeout(200); await settle(p); await p.waitForTimeout(700); const down = await at(); await p.screenshot({ path: `${OUT}/42-landed.png` });
  check('O, Enter: 하늘에서 보고 고른 곳으로 내려가 걷기', up.fly && !down.fly && !!t && Math.hypot(down.x - t.x, down.z - t.z) < 70 && !(await indoors(p)) && /내려가기/.test(offered ?? ''), `높이 ${(up.y - down.y).toFixed(0)} m, 고른 곳에서 ${t ? Math.hypot(down.x - t.x, down.z - t.z).toFixed(0) : '?'} m, ${offered}`);
  await p.keyboard.press('f'); await p.waitForTimeout(900); const risen = (await at()).y - down.y; await p.keyboard.down('Space'); await p.waitForTimeout(1500); await p.keyboard.up('Space'); await p.mouse.wheel(0, -600); await p.waitForTimeout(100); await p.keyboard.down('w'); await p.waitForTimeout(900); const fast = await at(); await p.keyboard.up('w'); await p.keyboard.press('f'); await p.waitForTimeout(1500); const back = await p.evaluate(() => __world.player.grounded);
  check('F: 비행과 착지', risen > 5 && fast.speed > 30 && back, `${risen.toFixed(0)} m 상승, ${fast.speed.toFixed(0)} m/s`);
  // A button or slider used with the mouse does not keep Enter and Home for itself.
  await p.evaluate(() => document.exitPointerLock()); await p.click('#menu-btn'); await p.click('#menu-btn'); await p.keyboard.press('o'); await settle(p); await p.waitForTimeout(600); await p.keyboard.press('Enter'); await p.waitForTimeout(200); await settle(p); const entered = !(await at()).fly && !(await p.isVisible('#menu'));
  await p.click('#menu-btn'); await p.evaluate(() => document.querySelectorAll('#menu details').forEach(d => ((d as HTMLDetailsElement).open = true))); await p.click('#set-run'); const ran = await p.evaluate(() => __world.settings.run); await p.keyboard.press('Home'); await p.waitForTimeout(200); await settle(p);
  const homed = await p.evaluate(v => __world.settings.run === v && Math.hypot(__world.player.pos.x - __world.world.spawn.x, __world.player.pos.z - __world.world.spawn.z) < 10, ran); await p.focus('#set-run'); await p.keyboard.press('ArrowRight'); const stepped = await p.evaluate(v => __world.settings.run > v, ran); await p.click('#menu-btn');
  check('메뉴를 쓴 뒤에도 Enter와 Home이 게임 키, Tab으로 고른 막대는 화살표로 조절', entered && homed && stepped, `${entered} ${homed} ${stepped}`);
  // A drag that ends where it began leaves nothing behind that a later drag would bring back.
  await p.click('#menu-btn'); const drag = async (id: string, to: number[]) => { await p.locator(id).scrollIntoViewIfNeeded(); const b = (await p.locator(id).boundingBox())!, v = await p.$eval(id, e => { const r = e as HTMLInputElement; return (Number(r.value) - Number(r.min)) / (Number(r.max) - Number(r.min)); }), x = (q: number) => b.x + 8 + (b.width - 16) * q; await p.mouse.move(x(v), b.y + b.height / 2); await p.mouse.down(); for (const t of to) await p.mouse.move(x(t < 0 ? v : t), b.y + b.height / 2, { steps: 4 }); await p.mouse.up(); };
  const paces = () => p.evaluate(() => ['walk', 'run', 'sprint', 'rapid'].map(k => __world.settings[k])); await p.fill('#set-run', '9'); const was = await paces(); await drag('#set-rapid', [0.02, -1]); const same = await paces(); await p.getByText('조작 설정 처음으로').click(); await drag('#set-walk', [0.4]); const fresh = await paces(); await p.click('#menu-btn');
  check('속도 막대: 끌었다 되돌리면 그대로, 처음으로 되돌린 값이 유지됨', was.every((v, i) => Math.abs(v - same[i]) < 1.1) && was[1] === same[1] && fresh[1] === DEFAULTS.run, `${was} / ${same} / ${fresh}`);
  // Settings and saved places outlive the page.
  await p.evaluate(() => document.exitPointerLock()); await p.click('#menu-btn'); await p.evaluate(() => document.querySelectorAll('#menu details').forEach(d => ((d as HTMLDetailsElement).open = true))); await p.fill('#set-run', '9'); await p.uncheck('#set-avatar'); await p.screenshot({ path: `${OUT}/43-settings.png` }); await p.click('#menu-btn');
  await p.keyboard.press('i'); await p.fill('#info-text', '벽이 더 밝음 w1234'); await p.click('#info-save'); const still = await at();
  await p.reload(); await ready(p); const kept = await p.evaluate(() => ({ run: __world.settings.run, avatar: __world.settings.avatar, gait: __world.settings.gait, spots: __world.saved.spots.length, remark: __world.saved.remarks[0]?.text }));
  check('설정, 저장한 위치, 개선 메모가 새로 열어도 남음', kept.run === 9 && !kept.avatar && kept.gait === 'run' && kept.spots === 1 && kept.remark === '벽이 더 밝음 w1234' && Math.abs(still.speed) < 1, JSON.stringify(kept));
  // Damaged entries are left out instead of breaking the page.
  await p.evaluate(key => { localStorage.setItem(key, '{"quality":"constructor","run":"x"}'); localStorage.setItem('world-spots-1', '[{"name":"a","x":1,"z":2,"yaw":"abc"},{"name":"b","x":1,"z":2,"yaw":0}]'); localStorage.setItem('world-remarks-1', '[{"title":"a","text":"b","id":"","x":1,"lat":1}]'); }, KEY);
  await p.reload(); await ready(p); const mended = await p.evaluate(() => ({ w: __world.renderer.domElement.width, run: __world.settings.run, spots: __world.saved.spots.length, remarks: __world.saved.remarks.length })); check('망가진 저장 값은 무시', mended.w > 300 && mended.run === DEFAULTS.run && mended.spots === 1 && mended.remarks === 0, JSON.stringify(mended));
  // Visitors of the slower version get the new paces too.
  await p.evaluate(([now, old]) => { localStorage.removeItem(now); localStorage.setItem(old, '{"walk":1.8,"run":5,"sprint":10,"rapid":25,"mouse":2}'); }, [KEY, OLD_KEY]); await p.reload(); await ready(p); const moved = await p.evaluate(() => [__world.settings.run, __world.settings.mouse]); check('예전 기본 속도가 저장된 브라우저도 새 속도로 시작', moved[0] === DEFAULTS.run && moved[1] === 2, `${moved}`);
}

/** Anywhere one may ask to go, arrival is on free ground. */
async function arrivals() {
  const p = await open('?quality=low', { viewport: { width: 700, height: 450 } });
  let bad = 0, seed = 7; const N = 80, rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, where: string[] = [];
  for (let i = 0; i < N; i++) { const x = rnd() * 2200 - 1100, z = i % 2 ? rnd() * 2200 - 1100 : Math.round(rnd() * 8 - 4) * 250 + rnd() * 40 - 20; await p.evaluate(([x, z]) => __world.player.teleport(x, z), [x, z]); await settle(p); if (i % 4 === 0) await p.waitForTimeout(400); const q = await p.evaluate(() => { const o = __world.player.pos; return o.y - __world.physics.terrain(o.x, o.z); }); if (q < -0.01 || (await indoors(p))) { bad++; where.push(`${x.toFixed(0)},${z.toFixed(0)}`); } }
  check('아무 곳으로 이동해도 건물 안이나 땅속이 아님', bad === 0, `${N}곳 중 ${bad} ${where.slice(0, 5).join(' ')}`);
}

async function touchControls() {
  const p = await open('', { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true }), cdp = await p.context().newCDPSession(p), touch = (type: string, pts: [number, number, number][]) => cdp.send('Input.dispatchTouchEvent', { type: type as any, touchPoints: pts.map(([id, x, y]) => ({ id, x, y })) });
  const at = () => p.evaluate(() => ({ x: __world.player.pos.x, z: __world.player.pos.z, yaw: __world.player.yaw, speed: __world.player.speed, fly: __world.player.flying, d: __world.settings.distance, zoom: visualViewport!.scale, scroll: scrollY }));
  const push = async (dy: number) => { await p.evaluate(() => __world.player.teleport(-154.38, 37.47, 3.1276)); await settle(p); await touch('touchStart', [[1, 90, 560]]); await touch('touchMove', [[1, 90, 560 - dy]]); await p.waitForTimeout(1100); const v = (await at()).speed; await touch('touchEnd', []); await p.waitForTimeout(400); return v; };
  const soft = await push(25), full = await push(80); check('터치: 스틱을 미는 만큼 빨라짐', soft > 0.5 && soft < full * 0.75 && full > DEFAULTS.run * 0.9, `${soft.toFixed(1)} / ${full.toFixed(1)} m/s`);
  // Both thumbs at the very same moment: one moves, the other looks.
  await p.evaluate(() => __world.player.teleport(-154.38, 37.47, 3.1276)); await settle(p); let both = true; const seen: string[] = [];
  for (const wait of [0, 80]) { const s0 = await at(); if (wait) { await touch('touchStart', [[1, 90, 560]]); await p.waitForTimeout(wait); } await touch('touchStart', [[1, 90, 560], [2, 310, 330]]); for (let k = 1; k <= 5; k++) await touch('touchMove', [[1, 90, 560 - k * 14], [2, 310 - k * 12, 330]]); await p.waitForTimeout(800); const s1 = await at(); await touch('touchEnd', []); await p.waitForTimeout(400); const far = Math.hypot(s1.x - s0.x, s1.z - s0.z), turn = Math.abs(s1.yaw - s0.yaw); seen.push(`${far.toFixed(1)} m ${(turn * 57.3).toFixed(0)}도`); both &&= far > 1.5 && turn > 0.2 && s1.d === s0.d; }
  check('터치: 두 엄지를 동시에 대도 이동과 시점이 함께 됨', both, seen.join(', '));
  const a = await at(); await touch('touchStart', [[1, 340, 330]]); for (let x = 320; x >= 200; x -= 20) await touch('touchMove', [[1, x, 330]]); await touch('touchEnd', []); await p.waitForTimeout(150); const turn = Math.abs(Math.atan2(Math.sin((await at()).yaw - a.yaw), Math.cos((await at()).yaw - a.yaw))) * 57.3; check('터치: 한 번 밀어 60도 넘게 돌아봄', turn > 60, `140px에 ${turn.toFixed(0)}도`);
  const b = await at(); await touch('touchStart', [[1, 220, 300], [2, 300, 300]]); for (let k = 1; k <= 5; k++) await touch('touchMove', [[1, 220 + k * 6, 300], [2, 300 - k * 6, 300]]); await touch('touchEnd', []); await p.waitForTimeout(150); const c = await at();
  check('터치: 두 손가락으로 카메라 거리, 페이지는 확대되지 않음', c.d > b.d * 1.2 && c.zoom === 1 && c.scroll === 0, `${b.d.toFixed(1)} → ${c.d.toFixed(1)} m`);
  await p.tap('#b-speed'); const gait = await p.evaluate(() => __world.settings.gait); await p.tap('#b-over'); await settle(p); await p.waitForTimeout(400); await p.screenshot({ path: `${OUT}/44-phone-overview.png` }); const up = await at(), box = await p.locator('#land').boundingBox(); await p.tap('#land'); await p.waitForTimeout(200); await settle(p); await p.waitForTimeout(500); await p.screenshot({ path: `${OUT}/45-phone-landed.png` });
  check('터치: 속도 버튼, 하늘에서 보고 내려가기', gait === 'sprint' && up.fly && !(await at()).fly && !!box && box.x >= 0 && box.x + box.width <= 390 && !(await indoors(p)), gait);
  await p.setViewportSize({ width: 844, height: 390 }); await p.tap('#b-over'); await settle(p); await p.waitForTimeout(500); await p.screenshot({ path: `${OUT}/46-phone-landscape-overview.png` });
}

async function performance_() {
  {
    // Fast exploring: frame times at 30 m/s on foot and 100 m/s in the air, answer to the mouse, memory.
    const p = await open('?quality=high', { viewport: { width: 1600, height: 900 } }); await p.waitForTimeout(800);
    const r = await p.evaluate(async () => {
      const W = __world, pl = W.player, frame = () => new Promise<number>(r => requestAnimationFrame(r)), out: string[] = [], res: number[] = []; let ok = true;
      for (const [name, fly, v, yaw, x, z] of [['고속 탐색 30 m/s', false, 30, 3.1276, -154, 37], ['고속 탐색 최고 40 m/s', false, 40, 3.1276, -154, 37], ['비행 100 m/s', true, 100, -Math.PI / 2, -900, 0]] as const) {
        W.setFly(fly); pl.teleport(x, z, yaw); while (pl.waiting) await frame(); W.settings.gait = 'rapid'; W.settings.rapid = Math.min(40, v); W.settings.fly = 100; for (let i = 0; i < 40; i++) await frame();
        dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW', key: 'w' })); const t: number[] = []; let last = await frame(), waits = 0, top = 0; const t0 = last;
        while (last - t0 < 6000) { const n = await frame(); t.push(n - last); last = n; top = Math.max(top, pl.speed); if (!W.physics.ready(pl.pos.x, pl.pos.z)) waits++; } dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW', key: 'w' }));
        t.sort((a, b) => a - b); const fps = (1000 * t.length) / t.reduce((a, b) => a + b, 0); ok &&= fps > 50 && waits === 0 && top > v * 0.9; out.push(`${name}: 평균 ${fps.toFixed(1)} FPS, 99% ${t[Math.floor(t.length * 0.99)].toFixed(1)} ms, 최대 ${t.at(-1)!.toFixed(0)} ms, 50ms 초과 ${t.filter(v => v > 50).length}회, 최고 ${top.toFixed(0)} m/s, 미로딩 ${waits}`);
      }
      for (let i = 0; i < 20; i++) { const y = W.camera.rotation.y, t = performance.now(); W.input.look.x += 0.05; while (W.camera.rotation.y === y) await frame(); res.push(performance.now() - t); await frame(); }
      return { ok, out, answer: res.sort((a, b) => a - b)[10], heap: ((performance as any).memory?.usedJSHeapSize ?? 0) / 1e6 };
    });
    for (const l of r.out) console.log(l); check('빠르게 움직여도 50 FPS 이상, 땅이 먼저 준비됨', r.ok, `시점 반응 ${r.answer.toFixed(0)} ms, 메모리 ${r.heap.toFixed(0)} MB`); await p.context().close();
  }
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
const groups: Record<string, () => Promise<void>> = { views, walking, tablet, phone, exploring, controls, touchControls, arrivals, skies, street }, only = process.argv.find(a => a.startsWith('--only='))?.slice(7).split(',');
const chosen = process.argv.includes('--perf-only') ? [] : Object.keys(groups).filter(g => !only || only.includes(g));
const settled = await Promise.allSettled(chosen.map(g => groups[g]()));
settled.forEach((s, i) => { if (s.status === 'rejected') check(chosen[i], false, String(s.reason).slice(0, 400)); });
for (const c of browser.contexts()) await c.close();
if (!process.argv.includes('--no-perf')) await performance_();
check('콘솔 오류 없음', errors.length === 0, [...new Set(errors)].slice(0, 5).join(' | '));
await browser.close();
for (const [n, ok, d] of results) console.log(ok ? 'PASS' : 'FAIL', n, d && `— ${d}`);
process.exit(results.every(r => r[1]) ? 0 : 1);
