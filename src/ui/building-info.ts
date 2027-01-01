/** Tells what is known about the building in the middle of the view, how well it is checked, and what would improve it. */
import * as THREE from 'three';
import type { Building, BuildingKind, BuildingUse, ChunkData, Check, HeightSource } from '../geo/types.ts';
import { bounds, centroid, inPolygon, signedArea } from '../geo/polygon.ts';
import { $ } from './hud.ts';

const KIND: Record<BuildingKind, string> = { apartment: '아파트·공동주택', house: '주택', commercial: '상가·업무', civic: '공공시설', roof: '지붕 구조물', other: '용도 미확인' };
const USE: Record<BuildingUse, string> = { school: '학교', university: '대학교', plant: '공장·차량기지', annex: '단지 부속 건물' };
const SOURCE: Record<HeightSource, string> = { 'osm-height': '실제 높이 (지도)', 'osm-levels': '실제 층수 (지도)', overture: 'Overture 자료', published: '공개 기사의 층수', register: '건축물대장', counted: '현장에서 센 층수', 'est-neighbour': '추정 (주변 건물)', 'est-default': '추정' };
const CHECK: Record<Check, string> = { guess: '추정', partial: '부분 확인', site: '현장 확인' };

/** First building hit by a ray, looking no further than `reach` metres; ground(x, z) hides what lies behind a hill. */
export function pickBuilding(buildings: Iterable<Building>, o: { x: number; y: number; z: number }, d: { x: number; y: number; z: number }, ground: (x: number, z: number) => number | null, reach = 600): Building | null {
  let far = reach;
  for (let t = 4; t < far; t += 3) { const g = ground(o.x + d.x * t, o.z + d.z * t); if (g !== null && o.y + d.y * t < g - 0.5) far = t; }
  let hit: Building | null = null;
  for (const b of buildings) {
    // Outlines drawn through their parts are hidden; what is seen are the parts.
    if (b.hidden || b.id.includes('~') || b.kind === 'roof') continue;
    const r = b.rings[0], top = b.gMean + b.h, low = b.minH > 0 ? b.gMean + b.minH : b.gMin - 1, q = bounds(r), cx = (q.x0 + q.x1) / 2 - o.x, cz = (q.z0 + q.z1) / 2 - o.z; if (Math.hypot(cx, cz) > far + 150) continue;
    const at = (t: number) => { if (t > 0.5 && t < far) { far = t; hit = b; } };
    for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
      const ex = r[i] - r[j], ez = r[i + 1] - r[j + 1], det = d.x * ez - d.z * ex; if (Math.abs(det) < 1e-9) continue;
      const wx = r[j] - o.x, wz = r[j + 1] - o.z, t = (wx * ez - wz * ex) / det, u = (wx * d.z - wz * d.x) / det, y = o.y + d.y * t; if (u >= 0 && u <= 1 && y > low && y < top) at(t);
    }
    if (d.y < -1e-6) { const t = (top - o.y) / d.y; if (inPolygon(o.x + d.x * t, o.z + d.z * t, b.rings)) at(t); }
  }
  return hit;
}

/** The building a drawn part belongs to, with the storeys and height of its tallest part. */
export function wholeBuilding(b: Building, all: Building[]): Building {
  // The middle of an L-shaped block lies outside it: an outline of the same size at the same place counts too (as in the build script).
  const inside = (p: Building, o: Building) => { const c = centroid(p.rings[0]), m = centroid(o.rings[0]), A = Math.abs(signedArea(p.rings[0])), B = Math.abs(signedArea(o.rings[0])); return inPolygon(c.x, c.z, o.rings) || (Math.hypot(c.x - m.x, c.z - m.z) < 1 && Math.abs(A - B) < B * 0.05); }, owner = b.part ? all.find(o => o.hidden && !o.id.includes('~') && inside(b, o)) : undefined; if (!owner) return b;
  const top = all.filter(p => p.part && inside(p, owner)).reduce((a, p) => (p.h > a.h ? p : a), b); return { ...owner, h: top.h, levels: top.levels, hs: top.hs };
}
export class BuildingInfo {
  shown: Building | null = null;
  private frame = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xe9b44c, depthTest: false, transparent: true }));
  private chunks: () => Iterable<{ data: ChunkData }>; private ground: (x: number, z: number) => number | null;
  /** Called with the building and the visitor's words when a remark is saved. */
  onRemark: (title: string, id: string, text: string) => void = () => {};
  constructor(scene: THREE.Scene, chunks: () => Iterable<{ data: ChunkData }>, ground: (x: number, z: number) => number | null) {
    this.chunks = chunks; this.ground = ground; this.frame.visible = false; this.frame.renderOrder = 6; this.frame.frustumCulled = false; scene.add(this.frame);
    $('info-close').onclick = () => this.close();
    $('info-copy').onclick = () => void this.copy();
    $('info-save').onclick = () => { this.onRemark(this.shown ? this.title(this.shown) : '이 위치', this.shown?.id ?? '', this.words()); $<HTMLTextAreaElement>('info-text').value = ''; this.close(); };
    $('info-text').onkeydown = e => { if (e.code === 'Escape') this.close(); };
  }
  /** Building the text in the box is about; it stays there while the panel is closed. */
  private about = '';
  private words() { return $<HTMLTextAreaElement>('info-text').value.trim(); }
  open(camera: THREE.Camera) {
    const d = camera.getWorldDirection(new THREE.Vector3()), all = [...this.chunks()].flatMap(c => c.data.buildings), seen = pickBuilding(all, camera.position, d, this.ground), b = seen && wholeBuilding(seen, all);
    $('info').hidden = false; $('info-note').textContent = ''; $('info-copy').hidden = !b; if (this.about !== (b?.id ?? '')) $<HTMLTextAreaElement>('info-text').value = ''; this.about = b?.id ?? '';
    this.shown = b; this.frame.visible = !!b;
    if (!b) { $('info-name').textContent = '화면 가운데에 건물이 없습니다'; $('info-list').replaceChildren(); $('info-note').textContent = '메모를 저장하면 지금 서 있는 위치와 함께 남습니다.'; return; }
    $('info-name').textContent = this.title(b);
    const rows: [string, string][] = [['용도', b.use ? USE[b.use] : KIND[b.kind]], ['층수', `${b.levels}층 · ${SOURCE[b.hs]}`], ['외관', b.photo ? '현장 사진' : b.basis === 'photo' ? '색과 모양은 사진에서 봄, 배치는 추정' : '추정'], ['확인 상태', CHECK[b.check ?? 'guess']], ...(b.note?.needs?.length ? [['필요한 자료', b.note.needs.join(', ')] as [string, string]] : []), ['건물 ID', b.id]];
    $('info-list').replaceChildren(...rows.flatMap(([k, v]) => { const t = document.createElement('dt'), e = document.createElement('dd'); t.textContent = k; e.textContent = v; return [t, e]; }));
    const r = b.rings[0], y0 = b.gMin, y1 = b.gMean + b.h + 0.2, p: number[] = [];
    for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) p.push(r[j], y1, r[j + 1], r[i], y1, r[i + 1], r[i], y0, r[i + 1], r[i], y1, r[i + 1]);
    this.frame.geometry.dispose(); this.frame.geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  }
  close() { $('info').hidden = true; this.frame.visible = false; this.shown = null; }
  private title(b: Building) { const n = b.name && /^\d+$/.test(b.name) ? `${b.name}동` : b.name; return [b.site, n].filter((v, i, l) => v && l.indexOf(v) === i).join(' ') || '이름 없는 건물'; }
  private async copy() {
    const b = this.shown; if (!b) return;
    const text = `[건물 개선 요청]\n건물: ${this.title(b)}\nID: ${b.id}\n실제와 다른 점: ${this.words()}`;
    try { await navigator.clipboard.writeText(text); $('info-note').textContent = '복사했습니다. 다른 점을 이어 적어 주세요.'; } catch { $('info-note').textContent = text; }
  }
}
