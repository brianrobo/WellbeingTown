/** One repeating texture with the fine grain of the ground: red = grass, green = small paving stones, blue = soil and gravel. Mid grey leaves the colour alone. */
import * as THREE from 'three';

const PX = 512;
function layer(draw: (g: CanvasRenderingContext2D, rnd: () => number) => void) {
  const cv = document.createElement('canvas'); cv.width = cv.height = PX; const g = cv.getContext('2d', { willReadFrequently: true })!;
  let seed = 90210; draw(g, () => (seed = (seed * 16807) % 2147483647) / 2147483647);
  const d = g.getImageData(0, 0, PX, PX).data, v = new Float32Array(PX * PX); let sum = 0;
  for (let i = 0; i < v.length; i++) sum += v[i] = d[i * 4]; const shift = 127.5 - sum / v.length;
  return v.map(q => Math.max(0, Math.min(255, q + shift)));
}
const grey = (v: number) => { const q = Math.round(Math.max(0, Math.min(1, v)) * 255); return `rgb(${q},${q},${q})`; };
/** Draws something at every wrapped position, so the texture repeats without a seam. */
const wrap = (x: number, y: number, r: number, f: (x: number, y: number) => void) => { for (const a of [-PX, 0, PX]) for (const b of [-PX, 0, PX]) if (x + a > -r && x + a < PX + r && y + b > -r && y + b < PX + r) f(x + a, y + b); };

let made: THREE.DataTexture | null = null;
export function groundDetail() {
  if (made) return made;
  const grass = layer((g, rnd) => {
    g.fillStyle = grey(0.3); g.fillRect(0, 0, PX, PX); g.lineCap = 'round';
    for (let i = 0; i < 14000; i++) { const x = rnd() * PX, y = rnd() * PX, a = rnd() * 6.283, l = 4 + rnd() * 8; g.strokeStyle = grey(0.18 + 0.56 * (i / 14000) * (0.6 + rnd() * 0.4)); g.lineWidth = 0.9 + rnd() * 0.9; wrap(x, y, 20, (u, v) => { g.beginPath(); g.moveTo(u, v); g.quadraticCurveTo(u + Math.cos(a) * l * 0.5 + 2, v + Math.sin(a) * l * 0.5, u + Math.cos(a) * l, v + Math.sin(a) * l); g.stroke(); }); }
  });
  const stones = layer((g, rnd) => {
    // Interlocking blocks, two by one, in a running bond.
    const w = 64, h = 32; g.fillStyle = grey(0.22); g.fillRect(0, 0, PX, PX);
    for (let j = 0; j < PX / h; j++) for (let i = 0; i < PX / w; i++) { const x = i * w + (j % 2) * w / 2, k = 0.46 + rnd() * 0.16; wrap(x, j * h, w, (u, v) => { g.fillStyle = grey(k); g.fillRect(u + 1, v + 1, w - 2, h - 2); }); }
    for (let i = 0; i < 9000; i++) { g.fillStyle = `rgba(${rnd() < 0.5 ? '0,0,0' : '255,255,255'},.09)`; g.fillRect(rnd() * PX, rnd() * PX, 2, 2); }
  });
  const soil = layer((g, rnd) => {
    g.fillStyle = grey(0.4); g.fillRect(0, 0, PX, PX);
    for (let i = 0; i < 5200; i++) { const x = rnd() * PX, y = rnd() * PX, r = 1 + rnd() * rnd() * 7, a = rnd() * 3.14; g.fillStyle = grey(0.2 + rnd() * 0.6); wrap(x, y, 9, (u, v) => { g.beginPath(); g.ellipse(u, v, r, r * 0.6, a, 0, 6.3); g.fill(); }); }
  });
  const out = new Uint8Array(PX * PX * 4); for (let i = 0; i < PX * PX; i++) out.set([grass[i], stones[i], soil[i], 255], i * 4);
  const t = made = new THREE.DataTexture(out, PX, PX); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 8; t.needsUpdate = true; return t;
}
