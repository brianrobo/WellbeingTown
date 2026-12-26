/**
 * Reads the needed window of Copernicus DEM GLO-30 (a cloud-optimised GeoTIFF on
 * AWS Open Data, no key) with HTTP range requests.
 * GLO-30 is a *surface* model: it contains buildings and tree canopy.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fromUrl } from 'geotiff';
import { loadRegion } from './lib/region.ts';

const { region, rawDir, bbox } = loadRegion();
const b = bbox(region.farHalfExtent + 200);
const name = (lat: number, lon: number) => {
  const ns = `${lat < 0 ? 'S' : 'N'}${String(Math.abs(lat)).padStart(2, '0')}_00`;
  const ew = `${lon < 0 ? 'W' : 'E'}${String(Math.abs(lon)).padStart(3, '0')}_00`;
  const n = `Copernicus_DSM_COG_10_${ns}_${ew}_DEM`;
  return `https://copernicus-dem-30m.s3.amazonaws.com/${n}/${n}.tif`;
};

const jobs: Promise<object | null>[] = [];
for (let lat = Math.floor(b.south); lat <= Math.floor(b.north); lat++)
  for (let lon = Math.floor(b.west); lon <= Math.floor(b.east); lon++)
    jobs.push((async () => {
      const img = await (await fromUrl(name(lat, lon))).getImage();
      const [ox, oy] = img.getOrigin(), [rx, ry] = img.getResolution();
      const x0 = Math.max(0, Math.floor((b.west - ox) / rx)), x1 = Math.min(img.getWidth(), Math.ceil((b.east - ox) / rx) + 1);
      const y0 = Math.max(0, Math.floor((b.north - oy) / ry)), y1 = Math.min(img.getHeight(), Math.ceil((b.south - oy) / ry) + 1);
      if (x1 <= x0 || y1 <= y0) return null;
      const data = await img.readRasters({ window: [x0, y0, x1, y1], interleave: true }) as unknown as Float32Array;
      // GLO-30 is pixel-is-area: values sit at cell centres.
      return { lon0: ox + (x0 + 0.5) * rx, lat0: oy + (y0 + 0.5) * ry, dLon: rx, dLat: ry, w: x1 - x0, h: y1 - y0,
        data: Array.from(data, v => Math.round(v * 100) / 100) };
    })());
const tiles = (await Promise.all(jobs)).filter(Boolean);
fs.writeFileSync(path.join(rawDir, 'dem.json'), JSON.stringify({ source: 'Copernicus DEM GLO-30', tiles }));
console.log(`DEM: ${tiles.length} tile window(s)`, tiles.map((t: any) => `${t.w}x${t.h}`).join(', '));
