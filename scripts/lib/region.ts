import fs from 'node:fs';
import path from 'node:path';
import { makeProjection } from '../../src/geo/projection.ts';

export interface Region {
  id: string; name: string;
  center: { lat: number; lon: number };
  playRadius: number; halfExtent: number; chunkSize: number;
  terrainCell: number; farHalfExtent: number; farCell: number;
  utcOffset: number;
  /** exact: start precisely here, facing headingDeg, instead of along the nearest street. */
  spawn: { lat: number; lon: number; headingDeg: number; exact?: boolean };
  /** Extra searchable addresses. */
  /**
   * Low-rise terraced complexes, by building number. Colours are estimates until checked on site.
   * terraces, attics: published material mentions a terrace for every home and attic rooms.
   */
  complexes?: { match: string; name: string; wall: string; stone: string; terraces?: boolean; attics?: boolean }[];
  /** Buildings with photographed walls: model in public/world/<id>/photo, and the slope of the forecourt seen in the photos (metres per metre, eastwards). */
  photos?: { building: string; model: string; slope: number }[];
  /** Street stretches rebuilt from site photos: model in public/world/<id>/photo; fronts: buildings whose shops open onto its forecourt, with the forecourt level at the wall's middle taken from the model. */
  streets?: { model: string; fronts?: string[] }[];
  landmarks?: { name: string; lat: number; lon: number }[];
}

/** Region id comes from argv (`npm run data:build -- my-region`). */
export function loadRegion(id = process.argv[2] ?? 'gwanggyo-wellbeing') {
  const region: Region = JSON.parse(fs.readFileSync(path.join('regions', `${id}.json`), 'utf8'));
  const rawDir = path.join('data', 'raw', region.id);
  const outDir = path.join('public', 'world', region.id);
  fs.mkdirSync(rawDir, { recursive: true });
  fs.mkdirSync(outDir, { recursive: true });
  const proj = makeProjection(region.center.lat, region.center.lon);
  /** lat/lon bbox covering a local square of the given half size (metres). */
  const bbox = (half: number) => {
    const sw = proj.toLatLon(-half, half), ne = proj.toLatLon(half, -half);
    return { south: sw.lat, west: sw.lon, north: ne.lat, east: ne.lon };
  };
  return { region, rawDir, outDir, proj, bbox };
}

export const USER_AGENT = 'geo-open-world-poc/0.1';
