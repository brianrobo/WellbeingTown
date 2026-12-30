/** Buildings whose walls were photographed on site: a ready-made mesh with one texture per building. */
import * as THREE from 'three';
import { weatherproof } from '../environment/surface.ts';

/** Colour of photographed walls in the source view; the mask comes from the build script. */
export const PHOTO_HEX = 0xe24a8c;
interface Model { uv: THREE.BufferAttribute; marks: THREE.BufferAttribute; mesh: THREE.Mesh; day: THREE.Material; source: THREE.Material }

export class PhotoModels {
  private base: string; private models = new Map<string, Promise<Model>>(); private lit: THREE.MeshLambertMaterial[] = []; private night = 0; private sourceView = false; private live = new Set<Model>();
  constructor(base: string) { this.base = base; }
  private load(id: string) {
    let p = this.models.get(id);
    if (!p) {
      const url = `${this.base}/photo/${id}`, loader = new THREE.TextureLoader(), tex = async (file: string) => { const t = await loader.loadAsync(url + file); t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
      p = Promise.all([fetch(`${url}.json`).then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); }), tex('.webp'), tex('-night.webp'), tex('-source.png')]).then(([m, map, emissiveMap, mask]) => {
        const g = new THREE.BufferGeometry();
        for (const [k, n] of [['position', 3], ['normal', 3], ['uv', 2]] as const) g.setAttribute(k, new THREE.Float32BufferAttribute(m[k], n));
        // Walls that only repeat a photographed part count as estimated in the source view.
        const uv = g.attributes.uv as THREE.BufferAttribute, marks = uv.clone(); for (const i of m.estimated as number[]) for (let q = i; q < i + 4; q++) marks.setXY(q, m.mark[0], m.mark[1]);
        g.setIndex(m.index); g.computeBoundingSphere();
        mask.magFilter = THREE.NearestFilter;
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
  async place(id: string, group: THREE.Group, alive: () => boolean) {
    const m = await this.load(id); if (!alive()) return;
    this.paint(m); this.live.add(m); group.add(m.mesh);
  }
  setNight(k: number) { this.night = k; for (const m of this.lit) m.emissiveIntensity = k; }
  setSourceView(on: boolean) { this.sourceView = on; for (const m of this.live) this.paint(m); }
  private paint(m: Model) { m.mesh.material = this.sourceView ? m.source : m.day; m.mesh.geometry.setAttribute('uv', this.sourceView ? m.marks : m.uv); }
}
