/** Downloads Overture Maps building footprints for a region (public S3, no key). */
import fs from 'node:fs';
import path from 'node:path';
import { DuckDBInstance } from '@duckdb/node-api';
import { loadRegion } from './lib/region.ts';

const { region, rawDir, bbox } = loadRegion();
const b = bbox(region.halfExtent + 50);
const list = await (await fetch('https://overturemaps-us-west-2.s3.amazonaws.com/?list-type=2&prefix=release/&delimiter=/')).text();
const release = [...list.matchAll(/<Prefix>release\/([^<]+)\/<\/Prefix>/g)].map(m => m[1]).sort().at(-1);
if (!release) throw new Error('no Overture release found');

const con = await (await DuckDBInstance.create()).connect();
await con.run(`INSTALL httpfs; LOAD httpfs; SET s3_region='us-west-2'; SET threads=16;`);
const overlaps = (p: string) => `${p}.xmin < ${b.east} AND ${p}.xmax > ${b.west} AND ${p}.ymin < ${b.north} AND ${p}.ymax > ${b.south}`;

// The STAC index names the files that cover the bbox, so only those are opened.
let src = `s3://overturemaps-us-west-2/release/${release}/theme=buildings/type=building/*`;
try {
  const r = await con.runAndReadAll(`SELECT assets.aws.alternate.s3.href AS href FROM read_parquet('https://stac.overturemaps.org/${release}/collections.parquet')
    WHERE collection='building' AND ${overlaps('bbox')}`);
  const hrefs = r.getRowObjects().map(o => String(o.href));
  if (hrefs.length) src = hrefs.map(h => h).join("','");
  console.log('STAC files:', hrefs.length);
} catch (e) { console.warn('STAC index unavailable, scanning all files:', (e as Error).message.split('\n')[0]); }

await con.run(`INSTALL spatial; LOAD spatial;`);
const rows = await con.runAndReadAll(`SELECT id, height, num_floors, class, names.primary AS name,
  to_json(list_transform(sources, lambda s: s.dataset)) AS datasets, ST_AsGeoJSON(geometry) AS geom
  FROM read_parquet(['${src}']) WHERE ${overlaps('bbox')}`);
const out = rows.getRowObjectsJson().map((o: any) => ({ ...o, datasets: JSON.parse(o.datasets), geom: JSON.parse(o.geom) }));
fs.writeFileSync(path.join(rawDir, 'overture.json'), JSON.stringify({ release, buildings: out }));
const count: Record<string, number> = {};
for (const o of out) count[o.datasets[0]] = (count[o.datasets[0]] ?? 0) + 1;
console.log(`Overture ${release}: ${out.length} buildings`, count);
