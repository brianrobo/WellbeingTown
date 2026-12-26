/** Instanced trees and street lamps. Tree positions are procedural unless mapped in OSM. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const paint = (g: THREE.BufferGeometry, hex: number, shade = 0) => {
  const c = new THREE.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3);
  g.computeBoundingBox();
  const { min, max } = g.boundingBox!;
  for (let i = 0; i < n; i++) { const k = 1 - shade * (1 - (g.attributes.position.getY(i) - min.y) / (max.y - min.y)); a.set([c.r * k, c.g * k, c.b * k], i * 3); }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3)); g.deleteAttribute('uv');
  return g.index ? g.toNonIndexed() : g;
};
const blob = (r: number, y: number, x: number, z: number, d: number, sy = 1) => new THREE.IcosahedronGeometry(r, d).scale(1, sy, 1).translate(x, y, z);
const trunk = (h: number) => paint(new THREE.CylinderGeometry(0.1, 0.17, h, 5, 1, true).translate(0, h / 2, 0), 0x6b5441);
export const TREES = {
  broad: { near: mergeGeometries([trunk(3), paint(blob(1.7, 4.2, 0, 0, 1), 0x6f9142, 0.45), paint(blob(1.15, 5.4, 0.7, 0.3, 1), 0x7d9f4b, 0.35), paint(blob(1.1, 4.7, -0.9, -0.5, 1), 0x65873d, 0.4)])!, far: paint(blob(2, 4.4, 0, 0, 0, 1.15), 0x6b8c42, 0.5) },
  pine: { near: mergeGeometries([trunk(3), paint(new THREE.ConeGeometry(1.9, 3.4, 7).translate(0, 3.9, 0), 0x41663a, 0.4), paint(new THREE.ConeGeometry(1.35, 2.8, 7).translate(0, 5.8, 0), 0x4a7040, 0.3)])!, far: paint(new THREE.ConeGeometry(1.8, 5.6, 5, 1, true).translate(0, 4.4, 0), 0x446a3c, 0.5) },
};
export const treeMaterial = new THREE.MeshLambertMaterial({ vertexColors: true });

const LAMP_H = 7.5;
export const lampGeometry = mergeGeometries([
  new THREE.CylinderGeometry(0.06, 0.1, LAMP_H, 5, 1, true).translate(0, LAMP_H / 2, 0).toNonIndexed(), new THREE.BoxGeometry(1.2, 0.08, 0.1).translate(0.55, LAMP_H, 0).toNonIndexed()])!;
export const lampHeadGeometry = new THREE.BoxGeometry(0.6, 0.1, 0.28).translate(1, LAMP_H - 0.08, 0);
export const lampMaterial = new THREE.MeshLambertMaterial({ color: 0x6d7378 });
export const lampHeadMaterial = new THREE.MeshLambertMaterial({ color: 0xe8e4d8, emissive: 0xffd9a0, emissiveIntensity: 0 });

/** xy: flat decimetre pairs relative to (ox,oz). share < 1 thins the set evenly. */
export function instances(geo: THREE.BufferGeometry, mat: THREE.Material, xy: number[], ox: number, oz: number, y: (x: number, z: number) => number,
  opt: { share?: number; vary?: boolean; scale?: number; pick?: (i: number) => boolean } = {}) {
  const at: number[] = [];
  for (let i = 0; i < xy.length / 2; i++) { if (opt.pick && !opt.pick(i)) continue; if (opt.share !== undefined && ((i * 0.61803) % 1) >= opt.share) continue; at.push(i); }
  if (!at.length) return null;
  const m = new THREE.InstancedMesh(geo, mat, at.length), o = new THREE.Object3D();
  at.forEach((i, k) => {
    const x = ox + xy[2 * i] / 10, z = oz + xy[2 * i + 1] / 10, r = (Math.sin(i * 12.9898 + ox) * 43758.5453) % 1, v = Math.abs(r);
    o.position.set(x, y(x, z), z); o.rotation.y = v * 6.283;
    const s = (opt.scale ?? 1) * (opt.vary ? 0.75 + v * 0.7 : 1); o.scale.set(s, s * (opt.vary ? 0.9 + ((v * 7) % 1) * 0.35 : 1), s);
    o.updateMatrix(); m.setMatrixAt(k, o.matrix);
  });
  m.computeBoundingSphere();
  return m;
}
