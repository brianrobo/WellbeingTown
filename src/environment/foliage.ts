/** Leafy trees for the medium and high settings: sprays of leaves on crossed cards around real branches. All shapes are generic, not surveyed. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { weatherproof } from './surface.ts';

const PX = 512, HALF = PX / 2;
/** Quarters of the texture: broad leaves, pine needles, small shrub leaves, bare twigs; a white patch in the last corner is for bark. */
type Spray = 'leaf' | 'needle' | 'shrub' | 'twig';
const CORNER: Record<Spray, [number, number]> = { leaf: [0, 0.5], needle: [0.5, 0.5], shrub: [0, 0], twig: [0.5, 0] };
const SOLID: [number, number] = [0.995, 0.005];

function sprays() {
  const cv = document.createElement('canvas'); cv.width = cv.height = PX; const g = cv.getContext('2d', { willReadFrequently: true })!;
  let seed = 4711; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, grey = (v: number) => { const q = Math.round(v * 255); return `rgb(${q},${q},${Math.round(q * 0.93)})`; };
  /** Point inside a ragged disc, denser in the middle. */
  const spot = (cx: number, cy: number, R: number) => { const a = rnd() * 6.283, r = R * Math.sqrt(rnd()) * (0.82 + 0.18 * Math.sin(a * 5 + 1)); return [cx + Math.cos(a) * r, cy + Math.sin(a) * r, r / R]; };
  const leaves = (x: number, y: number, count: number, len: number, wide: number) => {
    for (let i = 0; i < count; i++) {
      const [px, py] = spot(x + HALF / 2, y + HALF / 2, HALF * 0.42), a = rnd() * 6.283, l = len * (0.7 + rnd() * 0.6), k = 0.55 + 0.45 * (i / count) * (0.75 + rnd() * 0.25);
      g.save(); g.translate(px, py); g.rotate(a); g.fillStyle = grey(k); g.beginPath(); g.moveTo(-l / 2, 0); g.quadraticCurveTo(0, -wide, l / 2, 0); g.quadraticCurveTo(0, wide, -l / 2, 0); g.fill(); g.strokeStyle = grey(Math.min(1, k + 0.12)); g.lineWidth = 1; g.beginPath(); g.moveTo(-l / 2, 0); g.lineTo(l / 2, 0); g.stroke(); g.restore();
    }
  };
  leaves(0, 0, 210, 27, 9); leaves(0, HALF, 330, 17, 6);
  for (let i = 0; i < 46; i++) {
    const [px, py] = spot(HALF * 1.5, HALF / 2, HALF * 0.36), k = 0.55 + 0.45 * (i / 46); g.lineWidth = 2;
    for (let q = 0; q < 24; q++) { const a = -Math.PI / 2 + (rnd() - 0.5) * 3.6, l = 17 + rnd() * 13; g.strokeStyle = grey(k * (0.8 + rnd() * 0.2)); g.beginPath(); g.moveTo(px, py); g.lineTo(px + Math.cos(a) * l, py + Math.sin(a) * l); g.stroke(); }
  }
  const twig = (x: number, y: number, a: number, l: number, w: number, left: number) => { const q = x + Math.cos(a) * l, r = y + Math.sin(a) * l; g.strokeStyle = grey(0.62 + rnd() * 0.38); g.lineWidth = w; g.beginPath(); g.moveTo(x, y); g.lineTo(q, r); g.stroke(); if (left) for (let i = 0; i < 3; i++) twig(x + (q - x) * (0.45 + i * 0.27), y + (r - y) * (0.45 + i * 0.27), a + (i % 2 ? 1 : -1) * (0.35 + rnd() * 0.4), l * (0.6 + rnd() * 0.2), Math.max(1.6, w * 0.66), left - 1); };
  g.lineCap = 'round'; for (const a of [-2.3, -1.75, -1.25, -0.75]) twig(HALF * 1.5, PX - 16, a, HALF * 0.34, 5, 4);
  g.fillStyle = '#fff'; g.fillRect(PX - 5, PX - 5, 5, 5);
  // Clear pixels get a leaf tone, or their black would creep in as a dark rim.
  const d = g.getImageData(0, 0, PX, PX).data, out = new Uint8Array(PX * PX * 4);
  for (let y = 0; y < PX; y++) for (let x = 0; x < PX; x++) { const s = (y * PX + x) * 4, t = ((PX - 1 - y) * PX + x) * 4, a = d[s + 3]; for (let c = 0; c < 3; c++) out[t + c] = a > 8 ? d[s + c] : 190; out[t + 3] = a; }
  const t = new THREE.DataTexture(out, PX, PX); t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 4; t.needsUpdate = true; return t;
}

/** One crown lobe: centre, radius, flatness. */
type Lobe = [x: number, y: number, z: number, r: number, flat: number];
function crown(lobes: Lobe[], kind: Spray, cards: number, size: number, dark: number, light: number, seed: number) {
  let s = seed; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647, [u0, v0] = CORNER[kind], a = new THREE.Color(dark), b = new THREE.Color(light), c = new THREE.Color();
  const p: number[] = [], n: number[] = [], u: number[] = [], col: number[] = [], area = lobes.reduce((q, l) => q + l[3] * l[3], 0), lo = Math.min(...lobes.map(l => l[1] - l[3] * l[4])), hi = Math.max(...lobes.map(l => l[1] + l[3] * l[4])), m = lobes.reduce((q, l) => [q[0] + l[0] / lobes.length, q[1] + l[1] / lobes.length, q[2] + l[2] / lobes.length], [0, 0, 0]);
  const dir = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), o = new THREE.Vector3();
  for (const [x, y, z, r, flat] of lobes) for (let k = 0, N = Math.max(3, Math.round((cards * r * r) / area)); k < N; k++) {
    // Even spread over the lobe, each card near its skin and turned roughly outwards.
    const t = k * 2.39996 + rnd() * 0.6, h = 1 - (2 * (k + 0.5)) / N, q = Math.sqrt(1 - h * h); dir.set(Math.cos(t) * q, h, Math.sin(t) * q);
    const deep = 0.62 + rnd() * 0.36, cx = x + dir.x * r * deep, cy = y + dir.y * r * deep * flat, cz = z + dir.z * r * deep, w = size * (0.8 + rnd() * 0.45);
    o.copy(dir).add(e1.set(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).multiplyScalar(1.3)).normalize(); if (kind === 'twig') o.y *= 0.25, o.normalize(); if (kind === 'needle') o.y = Math.abs(o.y) + 0.7, o.normalize();
    e1.crossVectors(Math.abs(o.y) > 0.95 ? dir : up, o).normalize(); e2.crossVectors(o, e1).normalize(); const turn = kind === 'twig' ? (rnd() - 0.5) * 1.3 : rnd() * 6.283, ct = Math.cos(turn) * w / 2, st = Math.sin(turn) * w / 2;
    const high = (cy - lo) / (hi - lo), k1 = Math.min(1, Math.max(0, 0.12 + 0.72 * high + 0.3 * (deep - 0.8) + (rnd() - 0.5) * 0.3)); c.copy(a).lerp(b, k1);
    const corner = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => { const f = i * ct - j * st, g = i * st + j * ct; return [cx + e1.x * f + e2.x * g, cy + e1.y * f + e2.y * g, cz + e1.z * f + e2.z * g, (i + 1) / 2, (j + 1) / 2]; });
    for (const i of [0, 1, 2, 0, 2, 3]) {
      const v = corner[i]; p.push(v[0], v[1], v[2]); u.push(u0 + 0.01 + v[3] * 0.48, v0 + 0.01 + v[4] * 0.48); col.push(c.r, c.g, c.b);
      // Normals of a round crown make the cards shade as one body.
      dir.set(v[0] - m[0], (v[1] - m[1]) * 1.2 + 0.35, v[2] - m[2]).normalize(); n.push(dir.x, dir.y, dir.z);
    }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2)); return g;
}
/** Bark and other solid parts sample the white quarter. */
export const solid = (g: THREE.BufferGeometry) => { const n = g.attributes.position.count, a = new Float32Array(n * 2); for (let i = 0; i < n; i++) a.set(SOLID, i * 2); g.setAttribute('uv', new THREE.BufferAttribute(a, 2)); return g; };
type Limb = (a: number[], b: number[], r0: number, r1: number, hex: number, seg?: number) => THREE.BufferGeometry;

export function leafyTrees(limb: Limb) {
  const wood = (l: Parameters<Limb>[]) => l.map(q => solid(limb(...q))), join = (l: THREE.BufferGeometry[]) => mergeGeometries(l)!, B = 0x6a5b4c, R = 0x8a5b42;
  return {
    // The same two trees in winter: more branches, and twigs instead of leaves.
    broadBare: join([...wood([[[0, 0, 0], [0.04, 2.3, 0.02], 0.17, 0.13, B, 7], [[0.04, 2.3, 0], [1.1, 4.5, 0.6], 0.09, 0.03, B], [[0.04, 2.2, 0], [-1.15, 4.4, 0.35], 0.09, 0.03, B], [[0.04, 2.35, 0], [0.1, 4.9, -0.95], 0.09, 0.03, B], [[0, 2.3, 0], [0.1, 5.7, 0.2], 0.08, 0.02, B], [[0.5, 3.2, 0.27], [0.5, 4.8, 1.2], 0.05, 0.02, B], [[-0.5, 3.1, 0.15], [-0.7, 4.8, -0.7], 0.05, 0.02, B]]),
      crown([[0, 4.5, 0, 1.5, 0.9], [0.8, 4.4, 0.4, 1, 0.8], [-0.8, 4.4, 0.3, 1, 0.8], [0.1, 5.3, 0, 1, 0.8]], 'twig', 15, 1.9, 0x5a5047, 0x93877a, 77)]),
    wildBare: join([...wood([[[0, 0, 0], [0.12, 3, 0.05], 0.16, 0.11, 0x5f554a, 6], [[0.12, 3, 0], [-0.1, 6.4, 0.1], 0.1, 0.03, 0x5f554a], [[0.1, 2.9, 0], [0.9, 4.8, -0.4], 0.06, 0.02, 0x5f554a], [[0.05, 3.7, 0], [-0.8, 5.4, 0.4], 0.06, 0.02, 0x5f554a]]),
      crown([[0, 4.6, 0, 1.3, 1.1], [0.1, 5.9, 0, 1.1, 1]], 'twig', 9, 2.1, 0x554c43, 0x8d8275, 1234)]),
    // Zelkova-like street tree: branches fan out from a short trunk into a wide crown.
    broad: join([...wood([[[0, 0, 0], [0.04, 2.3, 0.02], 0.17, 0.13, B, 7], [[0.04, 2.3, 0], [0.9, 4.2, 0.5], 0.09, 0.04, B], [[0.04, 2.2, 0], [-0.95, 4.1, 0.3], 0.09, 0.04, B], [[0.04, 2.35, 0], [0.1, 4.7, -0.7], 0.09, 0.04, B], [[0, 2.3, 0], [0.1, 5.2, 0.2], 0.08, 0.03, B]]),
      crown([[0, 4.7, 0, 1.75, 0.86], [1.05, 4.35, 0.45, 1.15, 0.8], [-1.05, 4.4, 0.35, 1.15, 0.8], [0.15, 4.35, -1.1, 1.15, 0.8], [0.1, 5.75, 0.1, 1.15, 0.85]], 'leaf', 96, 1.35, 0x39502a, 0x86a653, 77)]),
    // Oak-like woodland tree: taller, narrower, darker.
    wild: join([...wood([[[0, 0, 0], [0.12, 3, 0.05], 0.16, 0.11, 0x5f554a, 6], [[0.12, 3, 0], [-0.1, 5.6, 0.1], 0.1, 0.04, 0x5f554a], [[0.1, 2.9, 0], [0.8, 4.3, -0.4], 0.06, 0.03, 0x5f554a]]),
      crown([[0, 4.2, 0, 1.5, 1], [0.45, 5.5, 0.2, 1.25, 0.95], [-0.5, 5.2, -0.3, 1.2, 0.95], [0.05, 6.5, 0, 0.95, 0.95]], 'leaf', 64, 1.5, 0x2f4526, 0x728f45, 1234)]),
    pine: join([...wood([[[0, 0, 0], [0.35, 2.6, 0.1], 0.19, 0.14, 0x7a5442, 7], [[0.35, 2.6, 0.1], [0.05, 5.4, -0.1], 0.14, 0.06, R, 6], [[0.3, 3.1, 0.1], [1.4, 4.1, 0.5], 0.07, 0.03, R], [[0.2, 3.7, 0], [-1.15, 4.65, -0.4], 0.07, 0.03, R], [[0.12, 4.4, 0], [0.4, 5, 1], 0.05, 0.03, R]]),
      crown([[1.35, 4.35, 0.5, 1, 0.4], [-1.15, 4.9, -0.4, 1.05, 0.4], [0.4, 5.15, 1, 0.8, 0.4], [0.1, 5.6, -0.1, 1.25, 0.42], [0.3, 6.15, 0.2, 0.75, 0.45]], 'needle', 70, 1.15, 0x24381f, 0x5d7d45, 31)]),
    shrub: crown([[0, 0.42, 0, 0.6, 0.75]], 'shrub', 18, 0.75, 0x37492a, 0x76904a, 9),
  };
}
export const leafMaterial = () => {
  const m = weatherproof(new THREE.MeshLambertMaterial({ vertexColors: true, map: sprays(), alphaTest: 0.42, side: THREE.DoubleSide }), 'leaf'); m.shadowSide = THREE.DoubleSide; return m;
};
