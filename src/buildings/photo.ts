/** Buildings and streets photographed on site: a ready-made mesh with one texture each. */
import * as THREE from 'three';
import { weatherproof } from '../environment/surface.ts';

/** Colour of photographed walls in the source view; the mask comes from the build script. */
export const PHOTO_HEX = 0xe24a8c;
interface Model { uv: THREE.BufferAttribute; marks: THREE.BufferAttribute; mesh: THREE.Mesh; day: THREE.Material | THREE.Material[]; source: THREE.Material | THREE.Material[] }

export class PhotoModels {
  private base: string; private models = new Map<string, Promise<Model>>(); private lit: THREE.MeshLambertMaterial[] = []; private night = 0; private sourceView = false; private live = new Set<Model>();
  constructor(base: string) { this.base = base; }
  private load(id: string, street: boolean) {
    let p = this.models.get(id);
    if (!p) {
      const url = `${this.base}/photo/${id}`, loader = new THREE.TextureLoader(), tex = async (file: string) => { const t = await loader.loadAsync(url + file); t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
      p = Promise.all([fetch(`${url}.json`).then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); }), tex('.webp'), street ? null : tex('-night.webp'), tex('-source.png')]).then(([m, map, emissiveMap, mask]) => {
        const g = new THREE.BufferGeometry();
        for (const [k, n] of [['position', 3], ['normal', 3], ['uv', 2]] as const) g.setAttribute(k, new THREE.Float32BufferAttribute(m[k], n));
        // Walls that only repeat a photographed part count as estimated in the source view.
        const uv = g.attributes.uv as THREE.BufferAttribute, marks = uv.clone(); for (const i of m.estimated as number[]) for (let q = i; q < i + 4; q++) marks.setXY(q, m.mark[0], m.mark[1]);
        g.setIndex(m.index); g.computeBoundingSphere();
        mask.magFilter = THREE.NearestFilter;
        if (street) {
          // Two layers: the ground, and road paint lying on it.
          g.addGroup(0, m.split, 0); g.addGroup(m.split, m.index.length - m.split, 1);
          const pair = (make: (o: THREE.MeshLambertMaterialParameters) => THREE.Material) => [make({}), make({ polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 })];
          const mesh = new THREE.Mesh(g); mesh.castShadow = mesh.receiveShadow = true; mesh.matrixAutoUpdate = false; mesh.name = `photo-${id}`;
          return { mesh, uv, marks, day: pair(o => weatherproof(new THREE.MeshLambertMaterial({ ...o, map }), 'paving')), source: pair(o => new THREE.MeshLambertMaterial({ ...o, map: mask })) };
        }
        const day = weatherproof(new THREE.MeshLambertMaterial({ map, emissiveMap, emissive: 0xffffff, emissiveIntensity: this.night }), 'photo'), source = new THREE.MeshLambertMaterial({ map: mask });
        this.lit.push(day);
        const mesh = new THREE.Mesh(g, day); mesh.castShadow = mesh.receiveShadow = true; mesh.matrixAutoUpdate = false; mesh.name = `photo-${id}`;
        return { mesh, day, source, uv, marks };
      });
      p.catch(() => this.models.delete(id)); this.models.set(id, p);
    }
    return p;
  }
  /** Adds the model to a chunk once it has arrived; alive() tells whether the chunk still exists by then. */
  async place(id: string, group: THREE.Group, alive: () => boolean, lamps?: number[]) {
    const m = await this.load(id, !!lamps); if (!alive()) return;
    if (lamps && !m.mesh.geometry.attributes.lamp) m.mesh.geometry.setAttribute('lamp', lit(m.mesh.geometry.attributes.position as THREE.BufferAttribute, lamps));
    this.paint(m); this.live.add(m); group.add(m.mesh);
  }
  setNight(k: number) { this.night = k; for (const m of this.lit) m.emissiveIntensity = k; }
  setSourceView(on: boolean) { this.sourceView = on; for (const m of this.live) this.paint(m); }
  private paint(m: Model) { m.mesh.material = this.sourceView ? m.source : m.day; m.mesh.geometry.setAttribute('uv', this.sourceView ? m.marks : m.uv); }
}
/** Street-lamp light per vertex, with the same falloff as the painted ground; lamps are x, z pairs in metres. */
function lit(p: THREE.BufferAttribute, lamps: number[]) {
  const out = new Float32Array(p.count), stops = [[0, 0.59], [0.35, 0.31], [0.7, 0.07], [1, 0]];
  for (let i = 0; i < p.count; i++) for (let k = 0; k < lamps.length; k += 2) {
    const d = Math.hypot(p.getX(i) - lamps[k], p.getZ(i) - lamps[k + 1]) / 13; if (d >= 1) continue;
    const j = d < 0.35 ? 0 : d < 0.7 ? 1 : 2, [a, u] = stops[j], [b, v] = stops[j + 1]; out[i] = Math.min(1, out[i] + u + ((v - u) * (d - a)) / (b - a));
  }
  return new THREE.BufferAttribute(out, 1);
}
