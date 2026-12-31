/** Instanced trees and street lamps. Tree positions are procedural unless mapped in OSM. */
import * as THREE from 'three';
import { leafMaterial, leafyTrees } from './foliage.ts';
import { surface, weatherproof } from './surface.ts';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const paint = (g: THREE.BufferGeometry, hex: number, shade = 0) => {
  const c = new THREE.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3);
  g.computeBoundingBox();
  const { min, max } = g.boundingBox!;
  for (let i = 0; i < n; i++) { const k = 1 - shade * (1 - (g.attributes.position.getY(i) - min.y) / (max.y - min.y)); a.set([c.r * k, c.g * k, c.b * k], i * 3); }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3)); g.deleteAttribute('uv');
  return g.index ? g.toNonIndexed() : g;
};
/** Lumpy crown: a sphere pushed in and out, keeping round normals so it shades softly. */
const blob = (r: number, y: number, x: number, z: number, d: number, sy = 1) => {
  const g = new THREE.IcosahedronGeometry(r, d), p = g.attributes.position as THREE.BufferAttribute, n = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const a = p.getX(i) / r, b = p.getY(i) / r, c = p.getZ(i) / r, k = 1 + 0.13 * Math.sin(a * 5.1 + x * 9 + y) * Math.cos(b * 4.3 + z * 7) + 0.09 * Math.sin(c * 6.7 + a * 3 + y * 2);
    p.setXYZ(i, a * r * k, b * r * k * sy, c * r * k); const l = Math.hypot(a, b * 1.25 + 0.12, c); n.set([a / l, (b * 1.25 + 0.12) / l, c / l], i * 3);
  }
  g.setAttribute('normal', new THREE.BufferAttribute(n, 3)); return g.translate(x, y, z);
};
const trunk = (h: number) => paint(new THREE.CylinderGeometry(0.09, 0.17, h, 5, 1, true).translate(0, h / 2, 0), 0x6b5a4a);
/** Tapered branch between two points. */
function limb(a: number[], b: number[], r0: number, r1: number, hex: number, seg = 5) {
  const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), L = d.length(), g = new THREE.CylinderGeometry(r1, r0, L, seg, 1, true).translate(0, L / 2, 0);
  return paint(g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())).translate(a[0], a[1], a[2]), hex);
}
/** Leafless street tree: a trunk that forks `depth` times. */
function twigs(depth: number) {
  const parts: THREE.BufferGeometry[] = [limb([0, 0, 0], [0, 2.1, 0], 0.13, 0.1, 0x685c50)];
  const grow = (p: number[], dir: THREE.Vector3, len: number, r: number, left: number, turn: number) => {
    if (!left) return; for (let k = 0; k < 3; k++) { const a = turn + k * 2.094, v = dir.clone().multiplyScalar(1.5).add(new THREE.Vector3(Math.cos(a), 0.45, Math.sin(a))).normalize(), q = [p[0] + v.x * len, p[1] + v.y * len, p[2] + v.z * len]; parts.push(limb(p, q, r, r * 0.55, 0x6f6257, left > 1 ? 4 : 3)); grow(q, v, len * 0.68, r * 0.55, left - 1, turn + 1.1 + k); }
  };
  grow([0, 2.05, 0], new THREE.Vector3(0, 1, 0), 1.75, 0.075, depth, 0.4); return mergeGeometries(parts)!;
}
export const TREES = {
  broad: { near: mergeGeometries([trunk(3.4), ...([[1.45, 4.1, 0, 0, 0x5f7f3a], [1.15, 5.3, 0.35, 0.2, 0x708f45], [1.0, 4.4, -1.0, 0.35, 0x587736], [0.95, 4.3, 0.75, -0.9, 0x678640], [0.9, 3.9, 0.55, 0.95, 0x5a7a38], [0.7, 6.1, -0.15, -0.1, 0x7a994d]] as const).map(([r, y, x, z, c]) => paint(blob(r, y, x, z, 1), c, 0.42))])!, far: paint(blob(2, 4.5, 0, 0, 1, 1.08), 0x64833d, 0.5) },
  // Korean red pine as seen all over the complex: bare reddish trunk, flat layered crowns.
  pine: { near: mergeGeometries([limb([0, 0, 0], [0.35, 2.6, 0.1], 0.19, 0.14, 0x7a5442), limb([0.35, 2.6, 0.1], [0.05, 5.2, -0.1], 0.14, 0.08, 0x8a5b42), limb([0.3, 3.1, 0.1], [1.35, 4.1, 0.5], 0.07, 0.04, 0x8a5b42), limb([0.2, 3.7, 0], [-1.1, 4.7, -0.4], 0.07, 0.04, 0x8a5b42),
    ...([[1.05, 4.25, 1.35, 0.5, 0x3f5b36], [1.0, 4.85, -1.15, -0.4, 0x3a5533], [1.25, 5.5, 0.1, -0.1, 0x466339], [0.75, 6.1, 0.35, 0.25, 0x4d6b3d]] as const).map(([r, y, x, z, c]) => paint(blob(r, y / 0.42, x, z, 1).scale(1, 0.42, 1), c, 0.5))])!, far: mergeGeometries([limb([0, 0, 0], [0.1, 4.2, 0], 0.17, 0.1, 0x7f5743), paint(blob(1.75, 5 / 0.55, 0, 0, 1).scale(1, 0.55, 1), 0x425e38, 0.5)])! },
  bare: { near: twigs(3), far: twigs(2) },
  shrub: { near: paint(blob(0.62, 0.42, 0, 0, 1, 0.8), 0x5f6b3a, 0.5), far: paint(blob(0.62, 0.42, 0, 0, 0, 0.8), 0x5f6b3a, 0.5) },
};
/** Leafy versions of the near trees and their material, made on first use: the low setting never needs them. */
let leafy: { trees: ReturnType<typeof leafyTrees>; material: THREE.Material } | null = null;
export const leaves = () => leafy ??= { trees: leafyTrees(limb), material: leafMaterial() };
export const treeMaterial = weatherproof(new THREE.MeshLambertMaterial({ vertexColors: true }), 'tree');

const LAMP_H = 7.5;
export const lampGeometry = mergeGeometries([
  new THREE.CylinderGeometry(0.06, 0.1, LAMP_H, 5, 1, true).translate(0, LAMP_H / 2, 0).toNonIndexed(), new THREE.BoxGeometry(1.2, 0.08, 0.1).translate(0.55, LAMP_H, 0).toNonIndexed()])!;
export const lampHeadGeometry = new THREE.BoxGeometry(0.6, 0.1, 0.28).translate(1, LAMP_H - 0.08, 0);
export const lampMaterial = new THREE.MeshLambertMaterial({ color: 0x6d7378 });
export const lampHeadMaterial = new THREE.MeshLambertMaterial({ color: 0xe8e4d8, emissive: 0xffd9a0, emissiveIntensity: 0 });

/** xy: flat decimetre pairs relative to (ox,oz). share < 1 thins the set evenly. */
export function instances(geo: THREE.BufferGeometry, mat: THREE.Material, xy: number[], ox: number, oz: number, y: (x: number, z: number) => number,
  opt: { share?: number; vary?: boolean; tint?: boolean; scale?: number; low?: number[]; angle?: number[]; pick?: (i: number) => boolean; tone?: [number, number, number] } = {}) {
  const at: number[] = [];
  for (let i = 0; i < xy.length / 2; i++) { if (opt.pick && !opt.pick(i)) continue; if (opt.share !== undefined && ((i * 0.61803) % 1) >= opt.share) continue; at.push(i); }
  if (!at.length) return null;
  const m = new THREE.InstancedMesh(geo, mat, at.length), o = new THREE.Object3D(), tone = new THREE.Color();
  at.forEach((i, k) => {
    const x = ox + xy[2 * i] / 10, z = oz + xy[2 * i + 1] / 10, r = (Math.sin(i * 12.9898 + ox) * 43758.5453) % 1, v = Math.abs(r);
    o.position.set(x, y(x, z), z); o.rotation.y = opt.angle ? (opt.angle[i] * Math.PI) / 180 : v * 6.283;
    const s = (opt.scale ?? 1) * (opt.low?.[i] ? 0.55 : 1) * (opt.vary ? 0.75 + v * 0.7 : 1); o.scale.set(s, s * (opt.vary ? 0.9 + ((v * 7) % 1) * 0.35 : 1), s);
    o.updateMatrix(); m.setMatrixAt(k, o.matrix);
    // No two trees are quite the same green.
    if (opt.tint) { const g = 0.84 + ((v * 13) % 1) * 0.3, [tr, tg, tb] = opt.tone ?? [1, 1, 1]; m.setColorAt(k, tone.setRGB(g * (0.93 + ((v * 29) % 1) * 0.2) * tr, g * tg, g * (0.88 + ((v * 17) % 1) * 0.16) * tb)); }
  });
  m.computeBoundingSphere();
  return m;
}

/** Soft halo at each lamp head, visible after dark. */
const haloMaterial = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uNight: surface.uNight, px: { value: 900 } },
  vertexShader: 'uniform float px; varying float f; void main(){ vec4 q=modelViewMatrix*vec4(position,1.); gl_Position=projectionMatrix*q; float d=-q.z; gl_PointSize=clamp(px*2.1/d,2.,90.); f=1.-smoothstep(250.,520.,d); }',
  fragmentShader: 'uniform float uNight; varying float f; void main(){ float r=length(gl_PointCoord-.5)*2.; float a=pow(max(0.,1.-r),2.6); gl_FragColor=vec4(vec3(1.,.76,.46)*a*uNight*f*.85,1.); }' });
export function halos(heads: THREE.InstancedMesh) {
  const p = new Float32Array(heads.count * 3), m = new THREE.Matrix4(), v = new THREE.Vector3();
  for (let i = 0; i < heads.count; i++) { heads.getMatrixAt(i, m); v.set(1, LAMP_H - 0.15, 0).applyMatrix4(m).toArray(p, i * 3); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); const o = new THREE.Points(g, haloMaterial); o.renderOrder = 4; return o;
}
