/** Off-thread chunk preparation: fetch, mesh building and ground painting. */
import type { ChunkData } from '../geo/types.ts';
import { buildTerrain, type MeshArrays } from '../terrain/terrain-mesh.ts';
import { buildBuildings, buildLabels, type BuildingArrays, type LabelQuads } from '../buildings/generator.ts';
import { buildMarkings } from '../roads/marking-mesh.ts';
import { buildPaving, type PaveArrays } from '../roads/paving-mesh.ts';
import { sampleGrid } from '../terrain/heightfield.ts';
import { buildDecks } from '../roads/deck-mesh.ts';
import { paintGlow, paintGround } from '../roads/road-painter.ts';

export type Request =
  | { type: 'load'; key: string; url: string; chunkSize: number; half: number; cell: number; ground: number }
  | { type: 'ground'; key: string; ground: number } | { type: 'drop'; key: string };
export type Response =
  | { type: 'loaded'; key: string; data: ChunkData; heights: Float32Array; terrain: MeshArrays; buildings: BuildingArrays[]; decks: MeshArrays | null; markings: MeshArrays | null; paving: PaveArrays[]; labels: LabelQuads | null; ground: ImageBitmap; glow: ImageBitmap; size: number }
  | { type: 'ground'; key: string; ground: ImageBitmap; size: number } | { type: 'error'; key: string; message: string };

const cache = new Map<string, { data: ChunkData; chunkSize: number; half: number }>();
const post = (m: Response, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(m, transfer);
self.onmessage = async (ev: MessageEvent<Request>) => {
  const m = ev.data;
  if (m.type === 'drop') { cache.delete(m.key); return; }
  if (m.type === 'ground') {
    const c = cache.get(m.key);
    if (c) { const b = paintGround(c.data, m.ground, c.chunkSize, c.half); post({ type: 'ground', key: m.key, ground: b, size: m.ground }, [b]); }
    return;
  }
  try {
    const res = await fetch(m.url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data: ChunkData = await res.json();
    cache.set(m.key, { data, chunkSize: m.chunkSize, half: m.half });
    const heights = Float32Array.from(data.heights, v => v / 100), n = Math.round(m.chunkSize / m.cell) + 1;
    const terrain = buildTerrain(heights, n, m.cell, data.cx * m.chunkSize - m.half, data.cz * m.chunkSize - m.half, 12);
    const ox = data.cx * m.chunkSize - m.half, oz = data.cz * m.chunkSize - m.half, y = (x: number, z: number) => sampleGrid(heights, n, (x - ox) / m.cell, (z - oz) / m.cell);
    const buildings = buildBuildings(data.buildings, data.props, y), labels = buildLabels(data.buildings, data.props, y), decks = buildDecks(data.decks, y);
    const markings = buildMarkings(data, heights, n, m.cell, ox, oz), paving = buildPaving(data, heights, n, m.cell, ox, oz);
    const ground = paintGround(data, m.ground, m.chunkSize, m.half);
    const glow = paintGlow(data, m.chunkSize), t: Transferable[] = [ground, glow, heights.buffer];
    for (const a of [terrain, decks, markings, labels, ...paving, ...buildings]) if (a) for (const v of Object.values(a)) if (ArrayBuffer.isView(v)) t.push(v.buffer as ArrayBuffer);
    if (labels) t.push(labels.atlas);
    post({ type: 'loaded', key: m.key, data: { ...data, heights: [], areas: [] }, heights, terrain, buildings, decks, markings, paving, labels, ground, glow, size: m.ground }, t);
  } catch (e) { post({ type: 'error', key: m.key, message: (e as Error).message }); }
};
