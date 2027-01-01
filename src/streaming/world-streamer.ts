/** Keeps detailed chunks around the player and low-detail stand-ins everywhere else. */
import * as THREE from 'three';
import type { Building, ChunkData, Manifest } from '../geo/types.ts';
import type { MeshArrays } from '../terrain/terrain-mesh.ts';
import { buildTerrain } from '../terrain/terrain-mesh.ts';
import { sampleGrid } from '../terrain/heightfield.ts';
import { buildBuildings, SOURCE_HEX } from '../buildings/generator.ts';
import type { FacadeMaterials } from '../buildings/facades.ts';
import type { WorldPhysics } from '../physics/world-physics.ts';
import { PhotoModels } from '../buildings/photo.ts';
import { weatherproof } from '../environment/surface.ts';
import { TREES, halos, instances, lampGeometry, lampHeadGeometry, lampHeadMaterial, lampMaterial, leaves, treeMaterial } from '../environment/vegetation.ts';
import { CAR, carRing, parkedCars } from '../environment/cars.ts';
import { streetThings, thingRing } from '../environment/street-things.ts';
import type { Request, Response } from './chunk.worker.ts';

export interface StreamOptions { view: number; closeTexture: number; nearTexture: number; farTexture: number; trees: number; /** Trees nearby have real leaves; costs fill rate, so phones do without. */ leafy: boolean; /** Up to this distance trees are drawn in detail. */ treesNear: number }
interface Chunk { key: string; cx: number; cz: number; data: ChunkData; heights: Float32Array; group: THREE.Group; ground: THREE.MeshLambertMaterial; size: number; asked: number; trees: THREE.Object3D[]; treesNear: boolean; marks: THREE.Mesh | null; buildings: THREE.Mesh[] }
type Loaded = Extract<Response, { type: 'loaded' }>;

export function toGeometry(a: MeshArrays | { position: Float32Array; normal: Float32Array; uv?: Float32Array; color?: Float32Array; index: Uint32Array }) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(a.position, 3)); g.setAttribute('normal', new THREE.BufferAttribute(a.normal, 3));
  if (a.uv) g.setAttribute('uv', new THREE.BufferAttribute(a.uv, 2));
  if (a.color) g.setAttribute('color', new THREE.BufferAttribute(a.color, 3));
  g.setIndex(new THREE.BufferAttribute(a.index, 1));
  g.computeBoundingSphere();
  return g;
}

export class WorldStreamer {
  readonly chunks = new Map<string, Chunk>();
  readonly photos: PhotoModels; sourceView = false; winter = false; errors: string[] = [];
  private workers: Worker[]; private pending = new Set<string>(); private inbox: Response[] = []; private standIns = new Map<string, THREE.Group>();
  private deckMaterial = weatherproof(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), 'land');
  private markMaterial = weatherproof(new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 }), 'mark');
  private tiles = new Map<string, THREE.MeshLambertMaterial>();
  private x = 0; private z = 0;
  private invented = new THREE.MeshLambertMaterial({ color: SOURCE_HEX['est-default'] }); private leafSource: THREE.MeshLambertMaterial | null = null;
  /** Same cut-out leaves in one colour. */
  private inventedLeaf() { return this.leafSource ??= new THREE.MeshLambertMaterial({ color: SOURCE_HEX['est-default'], map: (leaves().material as THREE.MeshLambertMaterial).map, alphaTest: 0.42, side: THREE.DoubleSide }); }
  private scene: THREE.Scene; private world: Manifest; private url: string; private physics: WorldPhysics; private facades: FacadeMaterials; options: StreamOptions;
  constructor(scene: THREE.Scene, world: Manifest, url: string, physics: WorldPhysics, facades: FacadeMaterials, options: StreamOptions) {
    this.scene = scene; this.world = world; this.url = url; this.physics = physics; this.facades = facades; this.options = options; this.photos = new PhotoModels(url);
    this.workers = Array.from({ length: Math.max(1, Math.min(3, (navigator.hardwareConcurrency || 4) - 2)) }, () => {
      const w = new Worker(new URL('./chunk.worker.ts', import.meta.url), { type: 'module' });
      w.onmessage = (e: MessageEvent<Response>) => this.inbox.push(e.data);
      return w;
    });
    for (const id of world.paving ?? []) {
      const m = weatherproof(new THREE.MeshLambertMaterial({ color: 0x8a7a70 }), 'paving'); this.tiles.set(id, m);
      new THREE.TextureLoader().load(`${url}/photo/pave-${id}.webp`, t => { t.flipY = false; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; m.map = t; m.color.set(0xffffff); this.tintHedges(); m.needsUpdate = true; }, undefined, () => { this.errors.push(`paving ${id}`); console.error('paving', id); });
    }
    this.buildStandIns();
  }
  get loading() { return this.pending.size + this.inbox.length; }
  private worker(key: string) { const [a, b] = key.split('_').map(Number); return this.workers[(a + b * 3) % this.workers.length]; }
  private send(key: string, m: Request) { this.worker(key).postMessage(m); }

  private buildStandIns() {
    const { base, halfExtent: H, chunkSize: S, skyline } = this.world, bn = Math.round((2 * H) / base.cell) + 1, per = S / base.cell;
    const cn = Math.round((2 * H) / 25), cv = document.createElement('canvas'); cv.width = cv.height = cn;
    const ctx = cv.getContext('2d')!, tone = ['#7f8b56', '#78884f', '#76924e', '#46592f'];
    for (let i = 0; i < cn * cn; i++) { ctx.fillStyle = tone[+this.world.cover[i]]; ctx.fillRect(i % cn, Math.floor(i / cn), 1, 1); }
    const map = new THREE.CanvasTexture(cv); map.flipY = false; map.colorSpace = THREE.SRGBColorSpace;
    const land = weatherproof(new THREE.MeshLambertMaterial({ map }), 'land');
    for (const key of this.world.chunks) {
      const [cx, cz] = key.split('_').map(Number), h: number[] = [];
      for (let j = 0; j <= per; j++) for (let i = 0; i <= per; i++) h.push(base.heights[(cz * per + j) * bn + cx * per + i]);
      const g = new THREE.Group(), t = buildTerrain(h, per + 1, base.cell, cx * S - H, cz * S - H, 25);
      for (let i = 0; i < t.uv!.length; i += 2) { t.uv![i] = ((cx + t.uv![i]) * S) / (2 * H); t.uv![i + 1] = ((cz + t.uv![i + 1]) * S) / (2 * H); }
      g.add(new THREE.Mesh(toGeometry(t), land));
      const kinds = ['apartment', 'house', 'commercial', 'civic', 'roof', 'other'] as const;
      const simple = buildBuildings((skyline[key] ?? []).map((a, i) => ({ id: `${key}${i}`, src: 'osm', kind: kinds[a[2] % 10], look: a[2] >= 10 ? { type: 'plain' as const, wall: this.world.tones![Math.floor(a[2] / 10) - 1], stone: 0 } : undefined, rings: [a.slice(3)], h: a[1], minH: 0, levels: Math.round(a[1] / 3), hs: 'osm-levels', gMin: a[0] - 4, gMean: a[0] })));
      for (const b of simple) g.add(new THREE.Mesh(toGeometry(b), this.facades.normal[b.facade]));
      g.traverse(o => { o.matrixAutoUpdate = false; });
      this.standIns.set(key, g); this.scene.add(g);
    }
  }
  private distance(cx: number, cz: number) {
    const { halfExtent: H, chunkSize: S } = this.world, x0 = cx * S - H, z0 = cz * S - H;
    return Math.hypot(Math.max(x0 - this.x, 0, this.x - x0 - S), Math.max(z0 - this.z, 0, this.z - z0 - S));
  }
  /** vx, vz: speed of travel. What lies ahead is fetched first, and details that would be gone again at once are left out. */
  update(x: number, z: number, vx = 0, vz = 0) {
    this.x = x; this.z = z; const fast = Math.hypot(vx, vz) > 18, ax = x + vx * 1.5, az = z + vz * 1.5;
    const o = this.options, want: { key: string; d: number; near: boolean }[] = [];
    for (const key of this.world.chunks) {
      const [cx, cz] = key.split('_').map(Number), d = this.distance(cx, cz), c = this.chunks.get(key);
      if (c) {
        // Unloading later than loading stops a chunk on the border from flickering.
        if (d > o.view + 120) { this.unload(c); continue; }
        const best = d < 15 ? o.closeTexture : d > 200 ? o.farTexture : d < 130 && (d > 40 || c.asked < o.nearTexture) ? o.nearTexture : c.asked;
        // Flying past: no sharper ground than what is there, except underfoot.
        const size = fast ? Math.min(best, d < 15 ? Math.max(c.asked, o.nearTexture) : c.asked) : best;
        if (size !== c.asked) { c.asked = size; this.send(key, { type: 'ground', key, ground: size }); }
        const near = d < (fast ? 50 : o.treesNear) || (c.treesNear && d < o.treesNear + 40);
        if (near !== c.treesNear) this.plant(c, near);
      } else if (d <= o.view && !this.pending.has(key)) want.push({ key, near: d < 130 && !fast, d: d < 1 ? d : Math.hypot((cx + 0.5) * this.world.chunkSize - this.world.halfExtent - ax, (cz + 0.5) * this.world.chunkSize - this.world.halfExtent - az) });
    }
    want.sort((a, b) => a.d - b.d);
    for (const { key, near } of want) {
      if (this.pending.size >= this.workers.length * 2) break;
      this.pending.add(key);
      this.send(key, { type: 'load', key, url: `${this.url}/chunks/${key}.json`, chunkSize: this.world.chunkSize, half: this.world.halfExtent, cell: this.world.terrainCell, ground: near ? o.nearTexture : o.farTexture });
    }
    // One GPU upload per frame keeps frame times flat.
    const m = this.inbox.shift();
    if (m) this.receive(m);
  }
  private receive(m: Response) {
    if (m.type === 'error') { this.pending.delete(m.key); this.errors.push(`${m.key}: ${m.message}`); console.error('chunk', m.key, m.message); return; }
    if (m.type === 'ground') {
      const c = this.chunks.get(m.key);
      if (!c || c.asked !== m.size) { m.ground.close(); return; }
      this.setGround(c, m.ground, m.size); return;
    }
    this.pending.delete(m.key);
    this.install(m);
  }
  private setGround(c: Pick<Chunk, 'ground' | 'size'>, bmp: ImageBitmap, size: number) {
    const t = new THREE.Texture(bmp); t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.needsUpdate = true; t.onUpdate = () => bmp.close();
    c.ground.map?.dispose(); c.ground.map = t; c.ground.needsUpdate = true; c.size = size; const marks = (c as Partial<Chunk>).marks; if (marks) marks.visible = size > this.options.farTexture;
  }
  private install(m: Loaded) {
    const { data } = m, group = new THREE.Group(), glow = new THREE.Texture(m.glow), ground = weatherproof(new THREE.MeshLambertMaterial(), 'ground', { value: glow }); glow.flipY = false; glow.generateMipmaps = false; glow.minFilter = THREE.LinearFilter; glow.needsUpdate = true; group.userData.glow = glow;
    const c: Chunk = { key: m.key, cx: data.cx, cz: data.cz, data, heights: m.heights, group, ground, size: m.size, asked: m.size, trees: [], treesNear: false, marks: null, buildings: [] };
    this.setGround(c, m.ground, m.size);
    const land = new THREE.Mesh(toGeometry(m.terrain), ground); land.receiveShadow = true; group.add(land);
    for (const b of m.buildings) {
      const g = toGeometry(b); g.userData = { color: g.attributes.color, src: new THREE.BufferAttribute(b.srcColor, 3) };
      const mesh = new THREE.Mesh(g, this.facades.normal[b.facade]); mesh.userData.facade = b.facade; mesh.castShadow = mesh.receiveShadow = true; c.buildings.push(mesh); group.add(mesh);
    }
    for (const b of data.buildings) if (b.photo) this.photos.place(b.photo, group, () => this.chunks.get(c.key) === c).catch(e => { this.errors.push(`photo ${b.photo}: ${(e as Error).message}`); console.error('photo', b.photo, e); });
    for (const id of data.models ?? []) { const [ox, oz] = this.origin(c); this.photos.place(id, group, () => this.chunks.get(c.key) === c, data.glow.map((v, i) => v / 10 + (i % 2 ? oz : ox))).catch(e => { this.errors.push(`photo ${id}: ${(e as Error).message}`); console.error('photo', id, e); }); }
    if (m.markings) { c.marks = new THREE.Mesh(toGeometry(m.markings), this.markMaterial); c.marks.receiveShadow = true; c.marks.visible = m.size > this.options.farTexture; group.add(c.marks); }
    for (const p of m.paving) { const g = toGeometry(p), mat = this.tiles.get(p.tile); if (!mat) continue; g.setAttribute('lamp', new THREE.BufferAttribute(p.lamp, 1)); const s = new THREE.Mesh(g, mat); s.receiveShadow = true; s.castShadow = p.tile === 'hedge'; s.name = `pave-${p.tile}`; group.add(s); }
    if (m.decks) { const d = new THREE.Mesh(toGeometry(m.decks), this.deckMaterial); d.castShadow = d.receiveShadow = true; group.add(d); }
    if (m.labels) {
      const t = new THREE.Texture(m.labels.atlas); t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.needsUpdate = true;
      group.add(new THREE.Mesh(toGeometry(m.labels), new THREE.MeshLambertMaterial({ map: t, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 })));
    }
    const [ox, oz] = this.origin(c), y = this.heightIn(c);
    for (const [g, mat] of [[lampGeometry, lampMaterial], [lampHeadGeometry, lampHeadMaterial]] as const) { const l = instances(g, mat, data.lamps, ox, oz, y, { angle: data.lampDirs, low: data.lampLow }); if (l) { group.add(l); if (g === lampHeadGeometry) group.add(halos(l)); } }
    const cars = data.cars ?? []; if (cars.length) group.add(...parkedCars(cars, ox, oz, y));
    const things = data.things ?? []; if (things.length) group.add(...streetThings(things, ox, oz, y));
    this.chunks.set(c.key, c);
    this.paintSource(c); this.plant(c, this.distance(c.cx, c.cz) < this.options.treesNear);
    const parked = Array.from({ length: cars.length / 4 }, (_, i): Building => { const x = ox + cars[4 * i] / 10, z = oz + cars[4 * i + 1] / 10, g = y(x, z); return { id: `car~${c.key}~${i}`, src: 'osm', kind: 'other', rings: [carRing(x, z, cars[4 * i + 2])], h: CAR.height, minH: 0, levels: 1, hs: 'est-default', gMin: g, gMean: g }; });
    for (let i = 0; i < things.length; i += 4) { const x = ox + things[i + 1] / 10, z = oz + things[i + 2] / 10, ring = thingRing(things[i], x, z, things[i + 3]), g = y(x, z); if (ring) parked.push({ id: `thing~${c.key}~${i}`, src: 'osm', kind: 'other', rings: [ring], h: 2.5, minH: 0, levels: 1, hs: 'est-default', gMin: g, gMean: g }); }
    this.physics.add(c.key, c.cx, c.cz, m.heights, data.buildings.concat(parked), data.decks, data.floors, data.walks);
    group.traverse(o => { o.matrixAutoUpdate = false; });
    this.scene.add(group); this.standIns.get(c.key)!.visible = false;
  }
  private origin(c: Chunk): [number, number] { const { chunkSize: S, halfExtent: H } = this.world; return [c.cx * S - H, c.cz * S - H]; }
  private heightIn(c: Chunk) {
    const [ox, oz] = this.origin(c), cell = this.world.terrainCell, n = Math.round(this.world.chunkSize / cell) + 1;
    return (x: number, z: number) => sampleGrid(c.heights, n, (x - ox) / cell, (z - oz) / cell);
  }
  private plant(c: Chunk, near: boolean) {
    for (const t of c.trees) { c.group.remove(t); (t as THREE.InstancedMesh).dispose(); }
    const [ox, oz] = this.origin(c), y = this.heightIn(c), lod = near ? 'near' : 'far', share = this.options.trees;
    const leafy = near && this.options.leafy ? leaves() : null, L = leafy?.trees;
    // In winter broad-leaved trees are bare (far away: grey-brown crowns) and bushes turn brown; pines stay green.
    const W = this.winter, bare: [number, number, number] = [1.5, 0.66, 2], dry: [number, number, number] = [1.38, 0.78, 0.85];
    const wild = W && near ? TREES.bare : TREES.broad, street = near && W ? TREES.bare : TREES.broad, tone = W && !near ? bare : undefined;
    c.trees = ([
      [wild, W ? L?.wildBare : L?.wild, c.data.treesForest, 1.35, (i: number) => i % 3 !== 0, tone], [TREES.pine, L?.pine, c.data.treesForest, 1.35, (i: number) => i % 3 === 0, undefined],
      [street, W ? L?.broadBare : L?.broad, c.data.treesPlanted, 0.85, (i: number) => i % 5 !== 0, tone], [TREES.pine, L?.pine, c.data.treesPlanted, 0.85, (i: number) => i % 5 === 0, undefined],
      [W ? TREES.bare : TREES.broad, W ? L?.broadBare : L?.broad, c.data.treesBare ?? [], W ? 1 : 0.85, () => true, undefined], [TREES.pine, L?.pine, c.data.treesPine ?? [], 1.05, () => true, undefined], [TREES.shrub, L?.shrub, c.data.shrubs ?? [], 1, () => true, W ? dry : undefined, 'bushes'],
    ] as const).flatMap(([t, leaf, xy, scale, pick, hue, name]) => { const m = instances(leaf ?? t[lod], leaf ? leafy!.material : treeMaterial, xy, ox, oz, y, { share, vary: true, tint: true, scale, pick, tone: hue as [number, number, number] | undefined }); if (m && name) m.name = name; return m ? [m] : []; });
    for (const t of c.trees) { t.castShadow = near; t.matrixAutoUpdate = false; c.group.add(t); }
    c.treesNear = near; if (this.sourceView) this.paintSource(c);
  }
  private paintSource(c: Chunk) {
    // Parked cars and bushes are invented: plain orange in the source view.
    c.group.traverse(o => { if (!(o instanceof THREE.InstancedMesh) || !/^(cars|bushes)$/.test(o.name)) return; const u = o.userData; u.colour ??= o.instanceColor; u.material ??= o.material; o.instanceColor = this.sourceView ? null : u.colour; o.material = this.sourceView ? (u.material.alphaTest ? this.inventedLeaf() : this.invented) : u.material; });
    for (const m of c.buildings) { const u = m.geometry.userData; m.geometry.setAttribute('color', this.sourceView ? u.src : u.color); m.material = this.sourceView ? this.facades.source : this.facades.normal[m.userData.facade as keyof FacadeMaterials['normal']]; }
  }
  setSourceView(on: boolean) { this.sourceView = on; for (const c of this.chunks.values()) this.paintSource(c);
    // Pavements and squares repeat a pattern at estimated places.
    for (const m of this.tiles.values()) { m.userData.map ??= m.map; m.map = on ? null : m.userData.map; m.color.set(on ? SOURCE_HEX['est-default'] : m.map ? 0xffffff : 0x8a7a70); m.needsUpdate = true; } this.tintHedges(); this.photos.setSourceView(on); }
  setOptions(o: StreamOptions) { const trees = o.trees !== this.options.trees || o.leafy !== this.options.leafy; this.options = o; if (trees) for (const c of this.chunks.values()) this.plant(c, c.treesNear); }
  /** The hedge texture was photographed in winter; in the green season it gets the colour of leaves. */
  private tintHedges() { const m = this.tiles.get('hedge'); if (m && !this.sourceView && m.map) m.color.set(this.winter ? 0xffffff : 0x9fe070); }
  setWinter(on: boolean) { if (on === this.winter) return; this.winter = on; this.tintHedges(); for (const c of this.chunks.values()) this.plant(c, c.treesNear); }
  private unload(c: Chunk) {
    this.scene.remove(c.group); (c.group.userData.glow as THREE.Texture).dispose();
    for (const t of c.trees) (t as THREE.InstancedMesh).dispose();
    c.group.traverse(o => {
      if (o instanceof THREE.InstancedMesh) { o.dispose(); return; }
      if (o instanceof THREE.Points) { o.geometry.dispose(); return; }
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        const mat = o.material as THREE.MeshLambertMaterial;
        if (mat === c.ground || (mat.polygonOffset && mat !== this.markMaterial)) { mat.map?.dispose(); mat.dispose(); }
      }
    });
    this.physics.remove(c.key); this.chunks.delete(c.key); this.standIns.get(c.key)!.visible = true; this.send(c.key, { type: 'drop', key: c.key });
  }
}
