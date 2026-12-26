/** Waits until the public site serves the same build as the local dist/ folder. */
import fs from 'node:fs';
const url = process.argv[2] ?? 'https://wellbeingtown.ryun2018.workers.dev/', want = fs.readFileSync('dist/index.html', 'utf8').match(/assets\/index-[^"]+\.js/)![0], start = Date.now();
while (Date.now() - start < 280_000) {
  try { const t = await (await fetch(`${url}?t=${Date.now()}`, { signal: AbortSignal.timeout(10_000) })).text(); if (t.includes(want)) { console.log(`배포 반영됨 (${Math.round((Date.now() - start) / 1000)}초): ${want}`); process.exit(0); } } catch { /* try again */ }
  await new Promise(r => setTimeout(r, 5000));
}
console.log(`아직 반영되지 않음: ${want}`); process.exit(1);
