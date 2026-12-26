/** Procedural facade textures and the shared building materials. */
import * as THREE from 'three';
import { FACADES, TILE, type Facade } from './generator.ts';

const PX = 1024;
function draw(facade: Facade) {
  const day = document.createElement('canvas'), night = document.createElement('canvas');
  day.width = day.height = night.width = night.height = PX;
  const d = day.getContext('2d')!, n = night.getContext('2d')!, c = PX / TILE;
  d.fillStyle = '#ffffff'; d.fillRect(0, 0, PX, PX); n.fillStyle = '#000'; n.fillRect(0, 0, PX, PX);
  let seed = facade.length * 7919;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let f = 0; f < TILE; f++) for (let b = 0; b < TILE; b++) {
    const x = b * c, y = f * c;
    let wx = x, wy = y, ww = c, wh = c;
    if (facade === 'apartment') {
      // Full-width balcony glazing with a slab line and a wall pier every other bay.
      const pier = b % 2 === 0; wx = x + (pier ? c * 0.16 : c * 0.03); ww = c * (pier ? 0.81 : 0.81); wy = y + c * 0.2; wh = c * 0.6;
      d.fillStyle = '#d5d0c7'; d.fillRect(x, y + c * 0.9, c, c * 0.1);
    } else if (facade === 'glass') { wx = x + c * 0.04; ww = c * 0.92; wy = y + c * 0.12; wh = c * 0.68; d.fillStyle = '#c4c4c2'; d.fillRect(x, y + c * 0.86, c, c * 0.14); }
    else { wx = x + c * 0.24; ww = c * 0.52; wy = y + c * 0.24; wh = c * 0.46; }
    const grad = d.createLinearGradient(0, wy, 0, wy + wh), t = Math.floor(rnd() * 28);
    grad.addColorStop(0, `rgb(${88 + t},${108 + t},${124 + t})`); grad.addColorStop(1, `rgb(${50 + t},${64 + t},${76 + t})`);
    d.fillStyle = grad; d.fillRect(wx, wy, ww, wh);
    d.strokeStyle = '#eceae4'; d.lineWidth = 4; d.strokeRect(wx, wy, ww, wh);
    d.beginPath(); d.moveTo(wx + ww / 2, wy); d.lineTo(wx + ww / 2, wy + wh); d.stroke();
    if (rnd() < (facade === 'glass' ? 0.3 : 0.45)) { n.fillStyle = ['#ffd99a', '#ffe9c4', '#ffc878', '#e9f0ff'][Math.floor(rnd() * 4)]; n.globalAlpha = 0.5 + rnd() * 0.5; n.fillRect(wx + 3, wy + 3, ww - 6, wh - 6); n.globalAlpha = 1; }
  }
  const tex = (cv: HTMLCanvasElement) => { const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };
  return { map: tex(day), emissiveMap: tex(night) };
}
export class FacadeMaterials {
  readonly normal: Record<Facade, THREE.MeshLambertMaterial>;
  /** Flat colouring used by the data-source view. */
  readonly source = new THREE.MeshLambertMaterial({ vertexColors: true });
  constructor() {
    this.normal = Object.fromEntries(FACADES.map(f => [f, new THREE.MeshLambertMaterial(f === 'plain' ? { vertexColors: true }
      : { vertexColors: true, ...draw(f), emissive: 0xffffff, emissiveIntensity: 0 })])) as Record<Facade, THREE.MeshLambertMaterial>;
  }
  setNight(k: number) { for (const f of FACADES) if (f !== 'plain') this.normal[f].emissiveIntensity = k * 0.9; }
}
