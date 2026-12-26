/**
 * Compares the rendered world (artifacts/top-mask.png from verify:browser) with the
 * official OpenStreetMap raster map. The raster is an independent rendering in a
 * different projection, so this validates projection, scale, orientation and extrusion.
 * It does not validate OSM's own survey accuracy.
 */
import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';
import { loadRegion, USER_AGENT } from './lib/region.ts';

const { rawDir, proj } = loadRegion(), HALF = 600, Z = 17, dir = path.join(rawDir, 'tiles'); fs.mkdirSync(dir, { recursive: true });
const mask = PNG.sync.read(fs.readFileSync('artifacts/top-mask.png')), N = mask.width;
const tileOf = (x: number, z: number) => { const { lat, lon } = proj.toLatLon(x, z), n = 2 ** Z, l = (lat * Math.PI) / 180; return [((lon + 180) / 360) * n, ((1 - Math.asinh(Math.tan(l)) / Math.PI) / 2) * n]; };
const [tx0, ty0] = tileOf(-HALF, -HALF), [tx1, ty1] = tileOf(HALF, HALF), tiles = new Map<string, PNG>(), jobs: [number, number][] = [];
for (let x = Math.floor(tx0); x <= Math.floor(tx1); x++) for (let y = Math.floor(ty0); y <= Math.floor(ty1); y++) jobs.push([x, y]);
// Two connections at most and a disk cache, as the tile usage policy asks.
await Promise.all([0, 1].map(async () => { for (let j; (j = jobs.pop());) { const f = path.join(dir, `${Z}_${j[0]}_${j[1]}.png`); if (!fs.existsSync(f)) { const r = await fetch(`https://tile.openstreetmap.org/${Z}/${j[0]}/${j[1]}.png`, { headers: { 'User-Agent': USER_AGENT } }); if (!r.ok) throw new Error(`tile HTTP ${r.status}`); fs.writeFileSync(f, Buffer.from(await r.arrayBuffer())); } tiles.set(`${j[0]}_${j[1]}`, PNG.sync.read(fs.readFileSync(f))); } }));
const ref = new Uint8Array(N * N), ours = new Uint8Array(N * N), out = new PNG({ width: N, height: N });
for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
  const [tx, ty] = tileOf(((i + 0.5) / N) * 2 * HALF - HALF, ((j + 0.5) / N) * 2 * HALF - HALF), t = tiles.get(`${Math.floor(tx)}_${Math.floor(ty)}`)!, k = (Math.floor((ty % 1) * 256) * 256 + Math.floor((tx % 1) * 256)) * 4, p = j * N + i;
  const [r, g, b] = [t.data[k], t.data[k + 1], t.data[k + 2]];
  // Building fills of the standard style: #d9d0c9 and the darker #c4b5a9 family.
  ref[p] = +((Math.abs(r - 217) < 5 && Math.abs(g - 208) < 5 && Math.abs(b - 201) < 5) || (Math.abs(r - 196) < 8 && Math.abs(g - 181) < 8 && Math.abs(b - 169) < 9));
  ours[p] = +(mask.data[p * 4] > 127);
  out.data.set(ours[p] ? [r * 0.35 + 150, g * 0.35, b * 0.35 + 20, 255] : [r, g, b, 255], p * 4);
}
fs.writeFileSync('artifacts/map-overlay.png', PNG.sync.write(out));
/** Overlap for a trial shift; the best shift reveals any systematic offset. */
const overlap = (dx: number, dy: number) => { let hit = 0, r = 0; for (let j = 40; j < N - 40; j += 2) for (let i = 40; i < N - 40; i += 2) if (ref[j * N + i]) { r++; hit += ours[(j + dy) * N + i + dx]; } return hit / r; };
let best = [0, 0, 0]; const m = (2 * HALF) / N;
for (let dy = -18; dy <= 18; dy += 1) for (let dx = -18; dx <= 18; dx += 1) { const v = overlap(dx, dy); if (v > best[2]) best = [dx, dy, v]; }
console.log(`OSM 지도의 건물 픽셀 중 3D 건물과 겹치는 비율: ${(overlap(0, 0) * 100).toFixed(1)}% (최적 이동 시 ${(best[2] * 100).toFixed(1)}%)`);
console.log(`계통 오차: 동 ${(best[0] * m).toFixed(1)} m, 남 ${(best[1] * m).toFixed(1)} m (해상도 ${m.toFixed(2)} m)`);
process.exit(overlap(0, 0) > 0.9 && Math.hypot(best[0], best[1]) * m < 2 ? 0 : 1);
