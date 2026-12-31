/**
 * Site plan drawn from the generated world data, apartment blocks labelled with name and storeys:
 *   node scripts/verify/plan.ts [region] [--area=-660,-480,640,480] [--scale=1.55] [--out=artifacts/plan.png]
 * --area is x0,z0,x1,z1 in world metres (z grows southwards), by default the whole play area; --scale is pixels per metre.
 * Also lists the apartment blocks in the area that have no block number. Needs sharp, see scripts/photo/canvas.ts.
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import type { Building, BuildingKind, ChunkData, MapData } from '../../src/geo/types.ts';
import { loadRegion } from '../lib/region.ts';
import { sharp } from '../photo/canvas.ts';

const { values: o, positionals: [id] } = parseArgs({ allowPositionals: true, options: { area: { type: 'string' }, scale: { type: 'string', default: '1.55' }, out: { type: 'string', default: 'artifacts/plan.png' } } });
const { region: { playRadius: R }, outDir } = loadRegion(id ?? 'gwanggyo-wellbeing'), k = Number(o.scale), [X0, Z0, X1, Z1] = o.area?.split(',').map(Number) ?? [-R, -R, R, R];
const read = (f: string) => JSON.parse(fs.readFileSync(path.join(outDir, f), 'utf8')), map: MapData = read('map.json');
const buildings = new Map<string, Building>(fs.readdirSync(path.join(outDir, 'chunks')).flatMap(f => (read(`chunks/${f}`) as ChunkData).buildings).map(b => [b.id, b]));

const FILL: Record<BuildingKind, string> = { apartment: '#e9a', house: '#fc6', commercial: '#6af', civic: '#9d7', other: '#ccc', roof: '#eee' };
const ROADS: [RegExp, string][] = [[/path|foot|cycle|steps/, '#cdb'], [/stream/, '#7af'], [/rail/, '#999'], [/./, '#bbb']];
const line = (p: number[]) => { let d = ''; for (let i = 0; i < p.length; i += 2) d += `${i ? 'L' : 'M'}${((p[i] - X0) * k).toFixed(1)} ${((p[i + 1] - Z0) * k).toFixed(1)}`; return d; };
const text = (s: string) => s.replace(/[&<>]/g, c => `&#${c.charCodeAt(0)};`);
let svg = '', labels = '';
for (const r of map.roads) svg += `<path d="${line(r.pts)}" fill="none" stroke="${ROADS.find(([cls]) => cls.test(r.cls))![1]}" stroke-width="${Math.max(1, r.w * k)}"/>`;
// Hidden outlines go below the parts that replace them.
for (const b of [...buildings.values()].sort((p, q) => +!!q.hidden - +!!p.hidden)) {
  svg += `<path d="${b.rings.map(r => `${line(r)}Z`).join('')}" fill="${b.part ? '#c6f' : FILL[b.kind]}" stroke="#333" stroke-width=".6" fill-rule="evenodd"/>`;
  const [x, z] = b.rings[0]; if (b.kind !== 'apartment' || x < X0 || x > X1 || z < Z0 || z > Z1) continue;
  labels += `<text x="${(x - X0) * k}" y="${(z - Z0) * k}" font-size="13" font-family="Arial" fill="#009">${text(b.name ?? '')}·${b.levels}</text>`;
  if (!/^\d+$/.test(b.name ?? '')) console.log(b.id, b.name ?? '-', `${b.levels} storeys, ${b.h} m (${b.hs})`, b.part ? 'part' : '', b.hidden ? 'hidden' : '', `at ${Math.round(x)}, ${Math.round(z)}`);
}
fs.mkdirSync(path.dirname(o.out), { recursive: true });
await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${(X1 - X0) * k}" height="${(Z1 - Z0) * k}"><rect width="100%" height="100%" fill="#f7f7f3"/>${svg}${labels}</svg>`)).png().toFile(o.out);
console.log(`${buildings.size} buildings: ${o.out}`);
