/**
 * How far the automatic build has come, measured against the targets in docs/STRATEGY.md:
 *   node scripts/verify/coverage.ts [region]
 * Counts the buildings of the generated world inside the play radius. Exits with 1 while a target is missed.
 */
import fs from 'node:fs';
import path from 'node:path';
import type { Building, ChunkData, HeightSource } from '../../src/geo/types.ts';
import { loadRegion } from '../lib/region.ts';

const { region, outDir } = loadRegion(process.argv[2] ?? 'gwanggyo-wellbeing'), dir = path.join(outDir, 'chunks');
const all = fs.readdirSync(dir).flatMap(f => (JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')) as ChunkData).buildings);
// Parts and wings (~) belong to an outline that is counted already.
const near = all.filter(b => !b.part && !b.id.includes('~') && b.kind !== 'roof' && Math.hypot(b.rings[0][0], b.rings[0][1]) <= region.playRadius);
const REAL: HeightSource[] = ['osm-height', 'osm-levels', 'overture', 'published', 'register', 'counted'], homes = near.filter(b => b.kind === 'apartment');
const rows: [string, Building[], (b: Building) => boolean, number][] = [
  ['높이·층수가 실제 자료', near, b => REAL.includes(b.hs), 90],
  ['용도를 아는 건물', near, b => b.kind !== 'other', 90],
  ['아파트: 단지별 외관', homes, b => !!(b.look || b.photo), 100],
];
let missed = 0;
for (const [name, list, ok, target] of rows) {
  const n = list.filter(ok).length, share = list.length ? (100 * n) / list.length : 100; if (share < target) missed++;
  console.log(share >= target ? '달성' : '미달', name, `${n}/${list.length} (${share.toFixed(0)}%, 목표 ${target}%)`);
}
process.exit(missed ? 1 : 0);
