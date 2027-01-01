/** Outlines of parked cars, benches and posts, in the form the collision code takes. */
import type { Building, ChunkData } from '../geo/types.ts';
import { CAR, carRing } from './cars.ts';
import { THINGS, thingRing } from './street-things.ts';

export function smallSolids(data: Pick<ChunkData, 'cars' | 'things'>, key: string, ox: number, oz: number, y: (x: number, z: number) => number): Building[] {
  const out: Building[] = [], cars = data.cars ?? [], things = data.things ?? [];
  const add = (id: string, ring: number[], h: number, g: number) => out.push({ id, src: 'osm', kind: 'other', rings: [ring], h, minH: 0, levels: 1, hs: 'est-default', gMin: g, gMean: g });
  for (let i = 0; i + 3 < cars.length; i += 4) { const x = ox + cars[i] / 10, z = oz + cars[i + 1] / 10; add(`car~${key}~${i / 4}`, carRing(x, z, cars[i + 2]), CAR.height, y(x, z)); }
  for (let i = 0; i < things.length; i += 4) { const x = ox + things[i + 1] / 10, z = oz + things[i + 2] / 10, ring = thingRing(things[i], x, z, things[i + 3]); if (ring) add(`thing~${key}~${i}`, ring, THINGS[things[i]] === 'bench' ? 0.92 : 2.5, y(x, z)); }
  return out;
}
