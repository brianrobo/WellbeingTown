import type { ChunkData, HeightSource, Manifest } from '../geo/types.ts';
import { closestOnSegment } from '../geo/polygon.ts';
import { SOURCE_HEX } from '../buildings/generator.ts';
import { PHOTO_HEX } from '../buildings/photo.ts';

export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const LEGEND: Record<HeightSource, string> = { 'osm-height': '실제: OSM 높이 태그', 'osm-levels': '실제 층수로 계산 (층당 3m)', overture: 'Overture 높이/층수', published: '공개 기사에 나온 층수', register: '실제: 건축물대장', counted: '실제: 현장에서 센 층수', 'est-neighbour': '추정: 주변 아파트 층수', 'est-default': '추정: 건물 유형별 기본값' };
export interface Target { name: string; x: number; z: number }

/** Name of the closest named road, or null when none is within reach. */
export function roadAt(chunks: Iterable<{ data: ChunkData }>, x: number, z: number) {
  let best = 22, name: string | null = null;
  for (const c of chunks) for (const r of c.data.roads) if (r.name && r.cls !== 'rail' && r.cls !== 'stream') for (let k = 0; k + 3 < r.pts.length; k += 2) {
    const d = closestOnSegment(x, z, r.pts[k], r.pts[k + 1], r.pts[k + 2], r.pts[k + 3]).d - r.w / 2;
    if (d < best) { best = d; name = r.name; }
  }
  return name;
}
/** Closest points on the drivable streets around a place, nearest first, one per street. */
export function roadsNear(chunks: Iterable<{ data: ChunkData }>, x: number, z: number, reach: number) {
  const best = new Map<string, { x: number; z: number; d: number }>();
  for (const c of chunks) for (const r of c.data.roads) if (/^(primary|secondary|tertiary|residential|unclassified|living_street|service)$/.test(r.cls)) for (let k = 0; k + 3 < r.pts.length; k += 2) {
    const q = closestOnSegment(x, z, r.pts[k], r.pts[k + 1], r.pts[k + 2], r.pts[k + 3]), id = r.name ?? r.cls; if (q.d < reach && q.d < (best.get(id)?.d ?? Infinity)) best.set(id, { x: q.x, z: q.z, d: q.d });
  }
  return [...best.values()].sort((a, b) => a.d - b.d);
}
export function setupPlaces(world: Manifest, numbered: Target[], go: (t: Target) => void) {
  const input = $<HTMLInputElement>('search'), list = $('places'), all: Target[] = [...world.places, ...numbered];
  const show = () => {
    const q = input.value.replace(/\s/g, '').toLowerCase();
    list.replaceChildren(...all.filter(p => p.name.replace(/\s/g, '').toLowerCase().includes(q)).slice(0, 40).map(p => {
      const li = document.createElement('li'), b = document.createElement('button'); b.textContent = p.name; b.onclick = () => go(p); li.append(b); return li;
    }));
    if (!list.children.length) { const li = document.createElement('li'); li.textContent = '일치하는 장소가 없습니다'; list.append(li); }
  };
  input.oninput = show; show();
}
export function setupLegend(world: Manifest) {
  const rows: [number, string][] = [[PHOTO_HEX, '실제: 현장에서 찍은 외벽·길 사진'], ...(Object.keys(LEGEND) as HeightSource[]).map((k): [number, string] => [SOURCE_HEX[k], LEGEND[k]])];
  $('legend').replaceChildren(...rows.map(([hex, text]) => {
    const li = document.createElement('li'), i = document.createElement('i'); i.style.background = `#${hex.toString(16).padStart(6, '0')}`; li.append(i, text); return li;
  }));
  // What the colours above cannot show: everything invented that is not a building.
  for (const text of ['단지가 아닌 건물의 색과 창 모양은 모두 추정입니다.', '주황색 차와 덤불, 그리고 나무, 화단, 주차 칸, 교차로 신호등과 횡단보도는 추정입니다. 신호등 3곳과 버스 정류장, 가로등, 전봇대, 벤치의 위치만 지도에 있습니다.']) { const li = document.createElement('li'); li.textContent = text; $('legend').append(li); }
  const named = (b: string) => (world.looks ?? []).filter(l => l.basis === b).map(l => l.name).join(', ');
  for (const [b, text] of [['photo', '외벽 색·모양을 현장 사진에서 본 단지(창 배치는 추정)'], ['guess', '외벽 색·모양이 모두 추정인 단지']]) if (named(b)) { const li = document.createElement('li'); li.textContent = `${text}: ${named(b)}`; $('legend').append(li); }
}
export function nearestPlace(world: Manifest, x: number, z: number) {
  let best = 150, name = '';
  for (const p of world.places) { const d = Math.hypot(p.x - x, p.z - z); if (d < best) { best = d; name = `${p.name} 부근`; } }
  return name;
}
export function credit(world: Manifest) {
  $('credit').innerHTML = '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors (ODbL) · Overture Maps Foundation / Zenodo 8174931 (CC BY 4.0) · Copernicus DEM © DLR/Airbus, provided under COPERNICUS by the EU and ESA';
  document.title = `${world.name} 3D 월드`;
}
