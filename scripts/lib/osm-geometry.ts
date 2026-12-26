/** Turns Overpass "out geom" elements into local-metre rings and lines. */
import type { Projection } from '../../src/geo/projection.ts';
import { inRing, signedArea } from '../../src/geo/polygon.ts';

export interface OsmElement {
  type: 'node' | 'way' | 'relation'; id: number; tags?: Record<string, string>;
  lat?: number; lon?: number; nodes?: number[];
  geometry?: ({ lat: number; lon: number } | null)[];
  members?: { type: string; ref: number; role: string; geometry?: ({ lat: number; lon: number } | null)[] }[];
}
type LL = { lat: number; lon: number };

export function lineOf(g: (LL | null)[] | undefined, proj: Projection): number[] {
  const out: number[] = [];
  for (const p of g ?? []) if (p) { const q = proj.toLocal(p.lat, p.lon); out.push(q.x, q.z); }
  return out;
}
const isClosed = (l: number[]) =>
  l.length >= 8 && Math.hypot(l[0] - l[l.length - 2], l[1] - l[l.length - 1]) < 0.01;
const open = (l: number[]) => l.slice(0, -2);

/** Joins member ways end to end into closed rings; unclosable leftovers are dropped. */
function joinRings(lines: number[][]) {
  const rings: number[][] = [], rest = lines.filter(l => l.length >= 4);
  const near = (ax: number, az: number, bx: number, bz: number) => Math.hypot(ax - bx, az - bz) < 0.01;
  while (rest.length) {
    let cur = rest.pop()!;
    while (!isClosed(cur)) {
      const ex = cur[cur.length - 2], ez = cur[cur.length - 1];
      const k = rest.findIndex(l => near(l[0], l[1], ex, ez) || near(l[l.length - 2], l[l.length - 1], ex, ez));
      if (k < 0) break;
      let nx = rest.splice(k, 1)[0];
      if (!near(nx[0], nx[1], ex, ez)) {
        const r: number[] = [];
        for (let i = nx.length - 2; i >= 0; i -= 2) r.push(nx[i], nx[i + 1]);
        nx = r;
      }
      cur = cur.concat(nx.slice(2));
    }
    if (isClosed(cur)) rings.push(open(cur));
  }
  return rings;
}

/** Polygons of an element: each is [outline, ...holes]. */
export function polygonsOf(e: OsmElement, proj: Projection): number[][][] {
  if (e.type === 'way') {
    const l = lineOf(e.geometry, proj);
    return isClosed(l) && Math.abs(signedArea(l)) > 1 ? [[open(l)]] : [];
  }
  if (e.type !== 'relation' || !e.members) return [];
  const pick = (inner: boolean) => joinRings(e.members!
    .filter(m => m.type === 'way' && m.geometry && (m.role === 'inner') === inner)
    .map(m => lineOf(m.geometry, proj)));
  const inners = pick(true);
  return pick(false).map(o => [o, ...inners.filter(i => inRing(i[0], i[1], o))]);
}
