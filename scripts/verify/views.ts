/**
 * Screenshots of named camera views, taken from the running dev server by up to three Chrome instances:
 *   node scripts/verify/views.ts [--only=g82,plaza] [--region=<id>] [--hour=14] [--season=winter] [--source] [--out=artifacts/views]
 * WORLD_URL sets another server than http://localhost:5190/. --source colours buildings by the origin of their data.
 * views.json holds the views per region: camera x, y, z, then the point looked at, in world metres.
 * Exits with 1 when the page reports any error.
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright-core';

declare const __world: any;
const { values: o } = parseArgs({ options: { only: { type: 'string' }, region: { type: 'string', default: 'gwanggyo-wellbeing' }, hour: { type: 'string', default: '14' }, season: { type: 'string', default: 'green' }, source: { type: 'boolean' }, out: { type: 'string', default: 'artifacts/views' } } });
const url = new URL(process.env.WORLD_URL ?? 'http://localhost:5190/'); url.search = String(new URLSearchParams({ region: o.region, quality: 'high', hour: o.hour, season: o.season }));
const views: Record<string, number[]> = JSON.parse(fs.readFileSync(new URL('views.json', import.meta.url), 'utf8'))[o.region] ?? {};
const names = o.only?.split(',') ?? Object.keys(views), unknown = names.filter(n => !views[n]);
if (!names.length || unknown.length) throw new Error(`views.json has no view ${unknown.join(', ')} for ${o.region}; it has: ${Object.keys(views).join(', ')}`);
fs.mkdirSync(o.out, { recursive: true });

const errors = new Set<string>(), BROWSERS = Math.min(3, Math.ceil(names.length / 4));
async function shoot(mine: string[]) {
  const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
  try {
    const p = await browser.newPage({ viewport: { width: 1000, height: 750 } });
    p.on('pageerror', e => errors.add(e.message)); p.on('console', m => { if (m.type() === 'error') errors.add(m.text()); });
    const ready = () => p.waitForFunction(() => __world.ready, null, { timeout: 40_000 });
    await p.goto(url.href); await p.waitForFunction(() => (window as any).__world, null, { timeout: 40_000 }); await ready(); await p.waitForTimeout(2000);
    if (o.source) await p.evaluate(() => document.getElementById('source')!.click());
    await p.addStyleTag({ content: 'body>:not(#view){opacity:0!important}' });
    for (const n of mine) {
      // The pause lets the chunks around the new place start loading, then lets the image settle.
      await p.evaluate(v => __world.look(...v), views[n]); await p.waitForTimeout(400); await ready(); await p.waitForTimeout(1200);
      await p.screenshot({ path: path.join(o.out, `${n}.jpg`), type: 'jpeg', quality: 84 });
    }
  } finally { await browser.close(); }
}
const settled = await Promise.allSettled(Array.from({ length: BROWSERS }, (_, b) => shoot(names.filter((_, i) => i % BROWSERS === b))));
for (const s of settled) if (s.status === 'rejected') errors.add(String(s.reason));
for (const e of errors) console.log('ERROR', e.slice(0, 600));
console.log(`${names.length} views, ${errors.size} errors: ${o.out}`);
process.exit(errors.size ? 1 : 0);
