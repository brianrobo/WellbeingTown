/** Runs the three independent downloads at the same time. */
import { spawn } from 'node:child_process';
const run = (s: string) => new Promise<number>(r =>
  spawn(process.execPath, [`scripts/${s}.ts`, ...process.argv.slice(2)], { stdio: 'inherit' }).on('close', c => r(c ?? 1)));
const [osm, dem, overture] = await Promise.all([run('fetch-osm'), run('fetch-dem'), run('fetch-overture')]);
// Overture only fills gaps, so the world can be built without it.
if (overture) console.warn('Overture download failed; the build will use OSM only.');
process.exit(osm || dem ? 1 : 0);
