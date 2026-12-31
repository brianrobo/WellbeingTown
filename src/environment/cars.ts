/** Parked cars: two generic body shapes without makes, plates or badges. Where they stand is invented. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { weatherproof } from './surface.ts';

/** White, greys and black are most of what stands on a Korean car park. */
const PAINT = [0xe9eae8, 0xe9eae8, 0xdfe1e2, 0xa9adb1, 0x8b9095, 0x4d5257, 0x1c1e21, 0x1c1e21, 0x2f4266, 0x7d2a28];
type P = [z: number, y: number];
/** Side profile drawn across the car; `inset` narrows the upper points towards the roof. */
function hull(profile: P[], half: number, colour: number, inset: (y: number) => number = () => 0) {
  const pos: number[] = [], n = profile.length, c = new THREE.Color(colour), at = (i: number, s: number) => { const [z, y] = profile[i % n]; return [s * (half - inset(y)), y, z]; };
  const mid = profile.reduce((a, p) => [a[0] + p[0] / n, a[1] + p[1] / n], [0, 0]);
  const tri = (a: number[], b: number[], d: number[]) => pos.push(...a, ...d, ...b);
  for (let i = 0; i < n; i++) {
    const a = at(i, 1), b = at(i + 1, 1), d = at(i + 1, -1), e = at(i, -1); tri(a, d, b); tri(a, e, d);
    for (const s of [1, -1]) { const m = [s * (half - inset(mid[1])), mid[1], mid[0]], p = at(i, s), q = at(i + 1, s); if (s > 0) tri(m, p, q); else tri(m, q, p); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals();
  g.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: pos.length / 3 }, () => [c.r, c.g, c.b]).flat(), 3)); return g;
}
const box = (w: number, h: number, d: number, x: number, y: number, z: number, colour: number) => { const g = new THREE.BoxGeometry(w, h, d).translate(x, y, z).toNonIndexed(), c = new THREE.Color(colour); g.deleteAttribute('uv'); g.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: g.attributes.position.count }, () => [c.r, c.g, c.b]).flat(), 3)); return g; };
const wheel = (x: number, z: number) => { const g = new THREE.CylinderGeometry(0.33, 0.33, 0.22, 10).rotateZ(Math.PI / 2).translate(x, 0.33, z).toNonIndexed(), c = new THREE.Color(0x191a1b); g.deleteAttribute('uv'); g.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: g.attributes.position.count }, () => [c.r, c.g, c.b]).flat(), 3)); return g; };
/** Profiles run clockwise seen from +x: from the front bumper over the roof to the rear. */
const shape = (belt: P[], cabin: P[], roof: P[], top: number, len: number) => {
  const lean = (y: number) => Math.max(0, y - 0.9) * 0.36, L = len / 2;
  const paint = mergeGeometries([hull(belt, 0.91, 0xffffff), hull(roof, 0.9, 0xffffff, lean)])!;
  const trim = mergeGeometries([hull(cabin, 0.895, 0x20282e, lean), ...[-1, 1].flatMap(x => [wheel(x * 0.82, L - 0.85), wheel(x * 0.82, 0.87 - L), box(0.36, 0.13, 0.06, x * 0.68, 0.68, L - 0.02, 0xdfe5e8), box(0.34, 0.14, 0.06, x * 0.7, 0.78, 0.03 - L, 0x8c1f1c)]), box(1.75, 0.2, 0.05, 0, 0.32, L - 0.005, 0x2a2c2e), box(1.75, 0.2, 0.05, 0, 0.34, 0.005 - L, 0x2a2c2e)])!;
  return { paint, trim, top };
};
const SHAPES = [
  shape([[2.3, 0.24], [2.33, 0.62], [2.1, 0.8], [1.1, 0.95], [-1.45, 1], [-2.2, 0.97], [-2.33, 0.75], [-2.3, 0.24]], [[1.15, 0.93], [0.35, 1.4], [-0.9, 1.42], [-1.75, 0.97]], [[0.38, 1.4], [0.3, 1.46], [-0.85, 1.48], [-1, 1.41]], 1.46, 4.66),
  shape([[2.24, 0.3], [2.28, 0.78], [2.05, 0.95], [1.2, 1.07], [-2.1, 1.12], [-2.28, 0.8], [-2.24, 0.3]], [[1.25, 1.05], [0.6, 1.62], [-1.75, 1.63], [-2.15, 1.1]], [[0.63, 1.61], [0.5, 1.7], [-1.75, 1.71], [-1.85, 1.6]], 1.7, 4.56),
];
const paintMaterial = weatherproof(new THREE.MeshLambertMaterial({ vertexColors: true }), 'building'), trimMaterial = weatherproof(new THREE.MeshLambertMaterial({ vertexColors: true }), 'building');
export const CAR = { length: 4.6, width: 1.84, height: 1.5 };

/** cars: x, z in decimetres from (ox, oz), heading, colour number. */
export function parkedCars(cars: number[], ox: number, oz: number, y: (x: number, z: number) => number) {
  const o = new THREE.Object3D(), up = new THREE.Vector3(), turn = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), c = new THREE.Color(), out: THREE.InstancedMesh[] = [];
  SHAPES.forEach((s, k) => {
    const mine: number[] = []; for (let i = 0; i < cars.length; i += 4) if ((cars[i] + cars[i + 1]) % SHAPES.length === k) mine.push(i); if (!mine.length) return;
    const p = new THREE.InstancedMesh(s.paint, paintMaterial, mine.length), t = new THREE.InstancedMesh(s.trim, trimMaterial, mine.length);
    mine.forEach((i, n) => {
      const x = ox + cars[i] / 10, z = oz + cars[i + 1] / 10, h = y(x, z);
      up.set(y(x - 1, z) - y(x + 1, z), 2, y(x, z - 1) - y(x, z + 1)).normalize(); turn.setFromUnitVectors(Y, up);
      o.position.set(x, h, z); o.quaternion.setFromAxisAngle(Y, (cars[i + 2] * Math.PI) / 180).premultiply(turn); o.updateMatrix(); p.setMatrixAt(n, o.matrix); t.setMatrixAt(n, o.matrix); p.setColorAt(n, c.setHex(PAINT[cars[i + 3] % PAINT.length]));
    });
    for (const m of [p, t]) { m.castShadow = m.receiveShadow = true; m.computeBoundingSphere(); m.name = 'cars'; out.push(m); }
  });
  return out;
}
/** Outline of a parked car on the ground, for collisions. */
export function carRing(x: number, z: number, deg: number) {
  const a = (deg * Math.PI) / 180, s = Math.sin(a), c = Math.cos(a), w = CAR.width / 2, l = CAR.length / 2;
  return [[-w, -l], [w, -l], [w, l], [-w, l]].flatMap(([u, v]) => [x + u * c + v * s, z - u * s + v * c]);
}
