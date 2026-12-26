/** Downloads OpenStreetMap data for a region through the Overpass API (ODbL). */
import fs from 'node:fs';
import path from 'node:path';
import { loadRegion, USER_AGENT } from './lib/region.ts';

const { region, rawDir, bbox } = loadRegion();
const b = bbox(region.halfExtent + 150);
const box = `${b.south},${b.west},${b.north},${b.east}`;
const query = `[out:json][timeout:50];(way(${box});node(${box})[~"."~"."];relation(${box})[type=multipolygon];);out geom;`;
const endpoints = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];

let done = false;
for (const url of endpoints) {
  try {
    const res = await fetch(url, {
      method: 'POST', body: new URLSearchParams({ data: query }),
      headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(60_000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    if (json.remark) throw new Error(`Overpass: ${json.remark}`);
    if (!json.elements?.length) throw new Error('empty result');
    fs.writeFileSync(path.join(rawDir, 'osm.json'), JSON.stringify(json));
    console.log(`OSM: ${json.elements.length} elements, snapshot ${json.osm3s.timestamp_osm_base}`);
    done = true;
    break;
  } catch (e) { console.warn(`${url} failed: ${(e as Error).message}`); }
}
if (!done) process.exit(1);
