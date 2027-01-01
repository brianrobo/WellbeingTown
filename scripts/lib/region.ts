import fs from 'node:fs';
import path from 'node:path';
import { makeProjection } from '../../src/geo/projection.ts';

import type { BuildingKind, BuildingUse, Check, HeightSource, Look, Prop, Yard } from '../../src/geo/types.ts';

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
   * Design of each housing complex, by building number (`match`), map id (`ids`) or the mapped estate it stands on (`site`, from `minArea` m2 up). basis says what the
   * colours and shapes rest on: photo = seen in site photos, guess = nothing but the type of housing.
   * storeys: number of storeys from press reports, for blocks without a mapped height.
   */
  complexes?: ({ match?: string; ids?: string[]; site?: string; minArea?: number; name: string; basis: 'photo' | 'guess'; storeys?: number; wall: string; stone: string; accent?: string; dark?: string; side?: string } & Omit<Look, 'wall' | 'stone' | 'accent' | 'dark' | 'side'>)[];
  /** Raised brick pavements beside streets; hedge: names of streets with a hedge along the carriageway (seen in site photos). */
  pavements?: { hedge?: string };
  /** Squares and objects inside a complex, placed by eye from site photos. levels flatten the ground: [x0, z0, x1, z1, height, fade]. */
  squares?: { levels: number[][]; yards: Yard[]; props: Prop[]; bareTrees: number[]; pines?: number[] }[];
  /** Buildings with photographed walls: model in public/world/<id>/photo, and the slope of the forecourt seen in the photos (metres per metre, eastwards). */
  photos?: { building: string; model: string; slope: number }[];
  /** Street stretches rebuilt from site photos: model in public/world/<id>/photo; fronts: buildings whose shops open onto its forecourt, with the forecourt level at the wall's middle taken from the model. */
  streets?: { model: string; fronts?: string[] }[];
  landmarks?: { name: string; lat: number; lon: number }[];
}

/**
 * One entry of the ledger regions/<id>.buildings.json, by map id. Its values win over map data and complex design;
 * `hs` says where levels or h come from and is required with them (est-default for a guess), `updated` is the day of the change. Give no photo names or camera positions: the file is public.
 */
export interface LedgerEntry {
  levels?: number; h?: number; kind?: BuildingKind; use?: BuildingUse; name?: string; look?: Partial<Record<keyof Look, unknown>>;
  check?: Check; updated: string; hs?: HeightSource; evidence?: string[]; needs?: string[];
}
const HEIGHTS: HeightSource[] = ['osm-height', 'osm-levels', 'overture', 'published', 'register', 'counted', 'est-neighbour', 'est-default'];
const FIELDS = ['levels', 'h', 'kind', 'use', 'name', 'look', 'check', 'updated', 'hs', 'evidence', 'needs'];
export function loadLedger(id: string): Map<string, LedgerEntry> {
  const file = path.join('regions', `${id}.buildings.json`); if (!fs.existsSync(file)) return new Map();
  const all = Object.entries(JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, LedgerEntry>);
  for (const [b, e] of all) {
    const odd = Object.keys(e).filter(k => !FIELDS.includes(k)); if (odd.length) throw new Error(`${file}: ${b} has unknown fields ${odd.join(', ')}`);
    if (!/^\d{4}-\d\d-\d\d$/.test(e.updated ?? '')) throw new Error(`${file}: ${b} needs updated: YYYY-MM-DD`);
    if ((e.levels || e.h) ? !HEIGHTS.includes(e.hs!) : e.hs) throw new Error(`${file}: ${b} needs hs, the source of its height, one of ${HEIGHTS.join(', ')}, together with levels or h`);
  }
  return new Map(all);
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
/**
 * A height in the ledger goes to the outlines that are drawn themselves. One map id can have several: hidden
 * ones, drawn through their parts, take the heights of those parts. Stops when a height would reach nothing,
 * or would pass over an outline that is visible.
 */
export function checkHeight(id: string, outlines: { id: string; hidden: boolean; parts: string[] }[]) {
  const through = outlines.filter(o => o.parts.length), lost = through.length === outlines.length ? through : through.filter(o => !o.hidden);
  if (lost.length) throw new Error(`ledger: ${id} is drawn through its parts; give the height of each: ${lost.flatMap(o => o.parts).join(', ')}`);
}
