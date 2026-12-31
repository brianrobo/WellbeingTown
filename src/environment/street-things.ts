/** Bus stops, traffic signals, utility poles and benches. They stand where the map has them; their shapes are generic. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { weatherproof } from './surface.ts';

/** Order of the kind numbers in ChunkData.things. */
export const THINGS = ['shelter', 'sign', 'signal', 'pole', 'bench'] as const;
const dye = (g: THREE.BufferGeometry, hex: number) => { const f = g.index ? g.toNonIndexed() : g, n = f.attributes.position.count, c = new THREE.Color(hex), a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3); f.setAttribute('color', new THREE.BufferAttribute(a, 3)); f.deleteAttribute('uv'); return f; };
const box = (w: number, h: number, d: number, x: number, y: number, z: number, hex: number) => dye(new THREE.BoxGeometry(w, h, d).translate(x, y, z), hex);
const rod = (r0: number, r1: number, h: number, x: number, y: number, z: number, hex: number, seg = 8) => dye(new THREE.CylinderGeometry(r1, r0, h, seg).translate(x, y + h / 2, z), hex);
const disc = (r: number, x: number, y: number, z: number, hex: number) => dye(new THREE.CircleGeometry(r, 14).rotateY(Math.PI).translate(x, y, z), hex);
const join = (l: THREE.BufferGeometry[]) => mergeGeometries(l)!;

// Local +x points at the street. Signals face -z, against the traffic they are meant for.
const STEEL = 0x4a4f54, GREY = 0x9aa0a4, ARM = 5.2, UP = 5.6;
const solid: Record<(typeof THINGS)[number], THREE.BufferGeometry> = {
  shelter: join([...[-1.9, 1.9].flatMap(z => [box(0.08, 2.5, 0.08, -0.6, 1.25, z, STEEL), box(0.08, 2.5, 0.08, 0.55, 1.25, z, STEEL)]), box(1.7, 0.1, 4.3, 0.1, 2.53, 0, 0x5b6167), box(0.06, 0.12, 4.3, 0.95, 2.53, 0, 0x2f6f4f), box(0.4, 0.06, 2.6, -0.32, 0.46, -0.3, 0x8a6a48), box(0.06, 0.44, 0.06, -0.32, 0.22, -1.4, STEEL), box(0.06, 0.44, 0.06, -0.32, 0.22, 0.8, STEEL), box(0.07, 1.5, 0.95, -0.58, 1.45, 1.3, 0xd9dcdd)]),
  sign: join([rod(0.04, 0.04, 2.7, 0, 0, 0, GREY), box(0.05, 0.5, 0.5, 0, 2.55, 0, 0x2b62a8), box(0.055, 0.16, 0.34, 0, 2.6, 0, 0xe9ecee), box(0.05, 0.6, 0.4, 0, 1.75, 0, 0xe4e6e6)]),
  signal: join([rod(0.13, 0.1, UP + 0.4, 0, 0, 0, GREY), dye(new THREE.CylinderGeometry(0.05, 0.07, ARM, 6).rotateZ(-Math.PI / 2).translate(ARM / 2, UP, 0), GREY), box(1.36, 0.4, 0.22, ARM - 0.75, UP, -0.12, 0x24272a), box(0.24, 0.62, 0.3, 0.2, 2.75, 0, 0x24272a), box(0.3, 0.75, 0.24, 0, 1.4, 0.2, 0xb4b8ba),
    disc(0.13, ARM - 0.26, UP, -0.235, 0x4a1512), disc(0.13, ARM - 0.59, UP, -0.235, 0x4a3a10), disc(0.13, ARM - 0.92, UP, -0.235, 0x123a28)]),
  pole: join([rod(0.17, 0.1, 11, 0, 0, 0, 0xa7a49c, 9), box(0.1, 0.1, 1.9, 0, 10.4, 0, 0x7d7f80), box(0.1, 0.1, 1.5, 0, 9.6, 0, 0x7d7f80), rod(0.2, 0.2, 0.75, 0.32, 8.4, 0, 0x8d9194)]),
  bench: join([box(0.45, 0.06, 1.6, 0, 0.44, 0, 0x8a6a48), box(0.06, 0.4, 1.6, -0.24, 0.72, 0, 0x8a6a48), box(0.4, 0.42, 0.07, 0, 0.21, -0.65, STEEL), box(0.4, 0.42, 0.07, 0, 0.21, 0.65, STEEL)]),
};
/** Panes of the shelter, and the lamps that are lit: green for cars, red for walkers. Signals do not change yet. */
const panes = join([box(0.03, 1.75, 3.7, -0.62, 1.4, 0, 0xffffff), box(1, 1.75, 0.03, -0.1, 1.4, -1.9, 0xffffff)]);
const lamps = join([disc(0.13, ARM - 1.25, UP, -0.24, 0x2ee6a0), dye(new THREE.CircleGeometry(0.1, 12).rotateY(Math.PI / 2).translate(0.325, 2.9, 0), 0xff3a2a)]);
const body = weatherproof(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), 'building'), glass = new THREE.MeshLambertMaterial({ color: 0xbfd3d6, transparent: true, opacity: 0.32, side: THREE.DoubleSide, depthWrite: false }), light = new THREE.MeshBasicMaterial({ vertexColors: true });

/** things: kind number, x, z in decimetres from (ox, oz), direction of the street in degrees. */
export function streetThings(things: number[], ox: number, oz: number, y: (x: number, z: number) => number) {
  const out: THREE.InstancedMesh[] = [], o = new THREE.Object3D();
  THINGS.forEach((name, kind) => {
    const mine: number[] = []; for (let i = 0; i < things.length; i += 4) if (things[i] === kind) mine.push(i); if (!mine.length) return;
    const sets: [THREE.BufferGeometry, THREE.Material][] = [[solid[name], body]]; if (name === 'shelter') sets.push([panes, glass]); if (name === 'signal') sets.push([lamps, light]);
    for (const [g, m] of sets) {
      const mesh = new THREE.InstancedMesh(g, m, mine.length); mesh.name = `things-${name}`;
      mine.forEach((i, n) => { const x = ox + things[i + 1] / 10, z = oz + things[i + 2] / 10; o.position.set(x, y(x, z), z); o.rotation.y = (things[i + 3] * Math.PI) / 180; o.updateMatrix(); mesh.setMatrixAt(n, o.matrix); });
      mesh.castShadow = m === body; mesh.receiveShadow = m === body; mesh.computeBoundingSphere(); out.push(mesh);
    }
  });
  return out;
}
/** Outline of what blocks the way: the closed back of a shelter, a bench; posts are thin enough to pass. */
export function thingRing(kind: number, x: number, z: number, deg: number) {
  const name = THINGS[kind], [x0, x1, l] = name === 'shelter' ? [-0.7, -0.1, 1.95] : name === 'bench' ? [-0.27, 0.23, 0.8] : [0, 0, 0]; if (!l) return null;
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a); return [[x0, -l], [x1, -l], [x1, l], [x0, l]].flatMap(([u, v]) => [x + u * c + v * s, z - u * s + v * c]);
}
