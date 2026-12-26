/** Procedural facade textures and the shared building materials. */
import * as THREE from 'three';
import { FACADES, TILE, type Facade } from './shape.ts';
import { weatherproof } from '../environment/surface.ts';

function draw(facade: Facade, PX: number) {
  const rows = facade === 'shop' ? 1 : TILE, day = document.createElement('canvas'), night = document.createElement('canvas'), c = PX / TILE, c2 = c / 2;
  day.width = PX; day.height = c * rows; night.width = PX / 2; night.height = c2 * rows;
  const d = day.getContext('2d')!, n = night.getContext('2d')!, u = c / 128;
  d.fillStyle = '#fff'; d.fillRect(0, 0, PX, PX); n.fillStyle = '#000'; n.fillRect(0, 0, PX, PX);
  let seed = facade.length * 7919 + 13; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const rect = (col: string, x: number, y: number, w: number, h: number) => { d.fillStyle = col; d.fillRect(x, y, w, h); };
  const lamp = () => ['#ffd99a', '#ffe9c4', '#ffc878', '#e9f0ff'][Math.floor(rnd() * 4)];
  const glass = (x: number, y: number, w: number, h: number, panes: number, frame: string, curtain: number, lit: number) => {
    const t = Math.floor(rnd() * 26), g = d.createLinearGradient(x, y, x + w * 0.3, y + h); g.addColorStop(0, `rgb(${92 + t},${112 + t},${128 + t})`); g.addColorStop(0.55, `rgb(${58 + t},${72 + t},${84 + t})`); g.addColorStop(1, `rgb(${46 + t},${58 + t},${70 + t})`);
    d.fillStyle = g; d.fillRect(x, y, w, h); const on = rnd() < lit, warm = lamp(), k = 0.45 + rnd() * 0.55;
    if (on) { n.globalAlpha = k; n.fillStyle = warm; n.fillRect(x / 2, y / 2, w / 2, h / 2); n.globalAlpha = 1; }
    if (rnd() < curtain) { const cw = w * (0.18 + rnd() * 0.3), cx = rnd() < 0.5 ? x : x + w - cw; d.globalAlpha = 0.55; rect(['#e9e3d6', '#cfd5d6', '#d8c9b4'][Math.floor(rnd() * 3)], cx, y, cw, h); d.globalAlpha = 1; if (on) { n.fillStyle = 'rgba(0,0,0,.35)'; n.fillRect(cx / 2, y / 2, cw / 2, h / 2); } }
    d.strokeStyle = frame; d.lineWidth = 3.2 * u; d.strokeRect(x, y, w, h); n.strokeStyle = '#000'; n.lineWidth = 1.6 * u;
    for (let i = 1; i < panes; i++) { const px = x + (w * i) / panes; d.beginPath(); d.moveTo(px, y); d.lineTo(px, y + h); d.stroke(); n.beginPath(); n.moveTo(px / 2, y / 2); n.lineTo(px / 2, (y + h) / 2); n.stroke(); }
  };
  for (let f = 0; f < rows; f++) for (let b = 0; b < TILE; b++) {
    const x = b * c, y = f * c;
    if (facade === 'apartment') {
      // Living-room bay (wide glazing, rail) alternating with a bedroom bay (smaller window, louvre).
      const living = b % 2 === 0; rect('#f4f2ee', x, y, c, c); rect('#dedad2', x, y + c * 0.93, c, c * 0.07); rect('#c9c4bb', x, y + c * 0.985, c, c * 0.015);
      if (living) {
        glass(x + c * 0.05, y + c * 0.14, c * 0.92, c * 0.74, 3, '#f1efea', 0.55, 0.42); d.strokeStyle = 'rgba(225,228,230,.85)'; d.lineWidth = 2.4 * u; d.beginPath(); d.moveTo(x + c * 0.05, y + c * 0.55); d.lineTo(x + c * 0.97, y + c * 0.55); d.stroke();
        d.lineWidth = 1 * u; for (let i = 1; i < 12; i++) { const px = x + c * (0.05 + (0.92 * i) / 12); d.beginPath(); d.moveTo(px, y + c * 0.55); d.lineTo(px, y + c * 0.88); d.stroke(); }
      } else {
        glass(x + c * 0.12, y + c * 0.22, c * 0.5, c * 0.46, 2, '#ebe8e2', 0.5, 0.33); rect('#a9aba8', x + c * 0.72, y + c * 0.24, c * 0.18, c * 0.52); d.strokeStyle = '#8d908e'; d.lineWidth = 1.4 * u;
        for (let i = 1; i < 11; i++) { const py = y + c * (0.24 + (0.52 * i) / 11); d.beginPath(); d.moveTo(x + c * 0.72, py); d.lineTo(x + c * 0.9, py); d.stroke(); }
      }
    } else if (facade === 'terrace') {
      // Living room: near full-height sliding doors with a slim dark frame, and a narrow plain strip.
      rect('#f4f1ea', x, y, c, c); glass(x + c * 0.07, y + c * 0.13, c * 0.7, c * 0.83, 3, '#55585a', 0.45, 0.42); if (b % 2) glass(x + c * 0.84, y + c * 0.13, c * 0.1, c * 0.5, 1, '#55585a', 0.2, 0.2);
    } else if (facade === 'stone') {
      // Eight metres square: panels of 1 m by 0.5 m with fine joints.
      for (let i = 0; i < 2; i++) { const t = 226 + Math.floor(rnd() * 24); rect(`rgb(${t},${t - 2},${t - 6})`, x, y + (c * i) / 2, c, c / 2); rect('rgba(90,80,65,.38)', x, y + (c * i) / 2, c, 1.6 * u); rect('rgba(90,80,65,.3)', x + (i ? c / 2 : 0), y + (c * i) / 2, 1.4 * u, c / 2); }
    } else if (facade === 'glass') {
      rect('#d6d5d1', x, y, c, c); rect('#bdbcb8', x, y + c * 0.9, c, c * 0.1); glass(x + c * 0.03, y + c * 0.1, c * 0.94, c * 0.7, 2, '#8f969a', 0.25, 0.3);
    } else if (facade === 'shop') {
      rect('#8c8a86', x, y, c, c); rect('#5f6468', x, y + c * 0.02, c, c * 0.2); const g = d.createLinearGradient(0, y, 0, y + c); g.addColorStop(0, '#7f8d92'); g.addColorStop(1, '#4a5458'); d.fillStyle = g; d.fillRect(x + c * 0.03, y + c * 0.26, c * 0.94, c * 0.68);
      d.globalAlpha = 0.45; for (let i = 0; i < 5; i++) rect(['#b98f62', '#d8cdb8', '#8a9a7c', '#a9544a', '#cfd6da'][Math.floor(rnd() * 5)], x + c * (0.06 + rnd() * 0.74), y + c * (0.62 + rnd() * 0.1), c * (0.06 + rnd() * 0.1), c * 0.22); d.globalAlpha = 1;
      d.strokeStyle = '#3b4043'; d.lineWidth = 3 * u; d.strokeRect(x + c * 0.03, y + c * 0.26, c * 0.94, c * 0.68); if (b % 3 === 1) { d.beginPath(); d.moveTo(x + c * 0.5, y + c * 0.3); d.lineTo(x + c * 0.5, y + c * 0.94); d.stroke(); }
      n.fillStyle = lamp(); n.globalAlpha = rnd() < 0.8 ? 0.8 : 0.1; n.fillRect((x + c * 0.05) / 2, (y + c * 0.28) / 2, c * 0.45, c * 0.32); n.globalAlpha = 1;
    } else {
      rect('#f3f1ec', x, y, c, c); d.strokeStyle = 'rgba(120,110,95,.18)'; d.lineWidth = 1 * u; for (let i = 0; i < 9; i++) { const py = y + (c * i) / 9; d.beginPath(); d.moveTo(x, py); d.lineTo(x + c, py); d.stroke(); }
      rect('#cfcac0', x + c * 0.2, y + c * 0.73, c * 0.6, c * 0.045); glass(x + c * 0.23, y + c * 0.24, c * 0.54, c * 0.48, 2, '#ebe8e2', 0.4, 0.4);
    }
  }
  // Streaks and stains, very light.
  for (let i = 0; i < 160; i++) { d.fillStyle = `rgba(70,65,58,${rnd() * 0.035})`; d.fillRect(rnd() * PX, rnd() * PX, rnd() * 10 * u, rnd() * 220 * u); }
  const tex = (cv: HTMLCanvasElement) => { const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
  return { map: tex(day), emissiveMap: tex(night) };
}
export class FacadeMaterials {
  readonly normal: Record<Facade, THREE.MeshLambertMaterial>;
  /** Flat colouring used by the data-source view. */
  readonly source = new THREE.MeshLambertMaterial({ vertexColors: true });
  constructor(px: number) {
    this.normal = Object.fromEntries(FACADES.map(f => [f, weatherproof(new THREE.MeshLambertMaterial(f === 'plain' ? { vertexColors: true }
      : { vertexColors: true, ...draw(f, f === 'stone' ? px / 2 : px), emissive: 0xffffff, emissiveIntensity: 0 }), 'building')])) as Record<Facade, THREE.MeshLambertMaterial>;
  }
  setNight(k: number) { for (const f of FACADES) if (f !== 'plain') this.normal[f].emissiveIntensity = k * (f === 'shop' ? 1.3 : 0.95); }
}
