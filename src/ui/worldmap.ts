/** Full-screen map of the whole region: drag, pinch or wheel to move, tap to pick a destination. */
import type { MapData } from '../geo/types.ts';
import { $ } from './hud.ts';

const VEHICLE = /^(motorway|trunk|primary|secondary|tertiary|residential|unclassified|living_street|service)/;
const FILL: Record<string, string> = { wood: '#a9c79a', water: '#8fbcd6', park: '#c3dfa9', pitch: '#a5d2b4', residential: '#e6e3dd', campus: '#efe8cf', university: '#efe8cf', parking: '#dfdedb', grass: '#cfe3b5', farmland: '#e9e4c8', commercial: '#e6dfe2' };
export interface Marker { x: number; z: number; colour: string; label?: string }

export class WorldMap {
  open = false; onGo: (x: number, z: number) => void = () => {}; markers: () => Marker[] = () => []; me: () => { x: number; z: number; yaw: number } = () => ({ x: 0, z: 0, yaw: 0 });
  private data: MapData | null = null; private cv = $<HTMLCanvasElement>('big-map'); private g = this.cv.getContext('2d')!; private cx = 0; private cz = 0; private s = 0.5; private pick: { x: number; z: number } | null = null;
  private layers: { areas: [Path2D, string][]; roads: [Path2D, number, string][]; buildings: Path2D } | null = null; private url: string; private half: number; private queued = false;
  constructor(url: string, half: number) {
    this.url = url; this.half = half; const cv = this.cv, ptr = new Map<number, { x: number; y: number }>(); let moved = 0;
    cv.addEventListener('pointerdown', e => { try { cv.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ } if (!ptr.size) moved = 0; ptr.set(e.pointerId, { x: e.clientX, y: e.clientY }); });
    cv.addEventListener('pointermove', e => {
      const p = ptr.get(e.pointerId); if (!p) return;
      const before = [...ptr.values()].map(q => ({ ...q })), dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY; moved += Math.hypot(dx, dy);
      if (ptr.size === 2) { const now = [...ptr.values()], d = (a: { x: number; y: number }[]) => Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y); this.zoom(d(now) / (d(before) || 1), (now[0].x + now[1].x) / 2, (now[0].y + now[1].y) / 2); }
      this.cx -= dx / this.s / ptr.size; this.cz -= dy / this.s / ptr.size; this.clamp(); this.request();
    });
    const up = (e: PointerEvent) => {
      if (!ptr.delete(e.pointerId) || e.type !== 'pointerup' || ptr.size || moved > 8) return;
      const w = this.world(e.clientX, e.clientY); if (Math.abs(w.x) < half && Math.abs(w.z) < half) { this.pick = w; $('map-go').hidden = false; } this.request();
    };
    cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
    cv.addEventListener('wheel', e => { e.preventDefault(); this.zoom(Math.exp(-e.deltaY * 0.0014), e.clientX, e.clientY); }, { passive: false });
    $('map-in').onclick = () => this.zoom(1.5, innerWidth / 2, innerHeight / 2); $('map-out').onclick = () => this.zoom(1 / 1.5, innerWidth / 2, innerHeight / 2);
    $('map-close').onclick = () => this.toggle(false); $('map-go').onclick = () => { if (this.pick) { this.onGo(this.pick.x, this.pick.z); this.toggle(false); } };
    addEventListener('resize', () => this.open && this.request());
  }
  async toggle(on = !this.open) {
    this.open = on; $('map-view').hidden = !on; if (!on) return;
    document.exitPointerLock?.(); this.pick = null; $('map-go').hidden = true; const m = this.me(); this.cx = m.x; this.cz = m.z; this.s = Math.min(innerWidth, innerHeight) / 1100; this.clamp(); this.request();
    if (!this.data) {
      try { const r = await fetch(`${this.url}/map.json`); if (!r.ok) throw new Error(`HTTP ${r.status}`); this.data = await r.json(); this.prepare(); $('map-msg').hidden = true; }
      catch { $('map-msg').textContent = '지도를 불러오지 못했습니다. 닫았다가 다시 열어 주세요.'; }
      this.request();
    }
  }
  private prepare() {
    const path = (rings: number[][], close: boolean) => { const p = new Path2D(); for (const r of rings) { p.moveTo(r[0], r[1]); for (let i = 2; i < r.length; i += 2) p.lineTo(r[i], r[i + 1]); if (close) p.closePath(); } return p; }, d = this.data!;
    const style = (c: string): [string, number] => /^motorway|^trunk/.test(c) ? ['#eaa07a', 3] : /^primary|^secondary/.test(c) ? ['#f5d886', 2] : VEHICLE.test(c) ? ['#ffffff', 1] : c === 'stream' ? ['#8fbcd6', 0] : c === 'rail' ? ['#a8a8a8', 0] : ['#c39a72', 0];
    this.layers = { areas: d.areas.map(a => [path(a.rings, true), FILL[a.cls] ?? '#e8e4da']), buildings: path(d.buildings, true),
      roads: d.roads.map(r => ({ r, s: style(r.cls) })).sort((a, b) => a.s[1] - b.s[1]).map(({ r, s }) => [path([r.pts], false), VEHICLE.test(r.cls) ? r.w : 1.6, s[0]]) };
  }
  private world(px: number, py: number) { return { x: this.cx + (px - innerWidth / 2) / this.s, z: this.cz + (py - innerHeight / 2) / this.s }; }
  private zoom(k: number, px: number, py: number) { const a = this.world(px, py); this.s = Math.max(Math.min(innerWidth, innerHeight) / (2.1 * this.half), Math.min(6, this.s * k)); const b = this.world(px, py); this.cx += a.x - b.x; this.cz += a.z - b.z; this.clamp(); this.request(); }
  private clamp() { this.cx = Math.max(-this.half, Math.min(this.half, this.cx)); this.cz = Math.max(-this.half, Math.min(this.half, this.cz)); }
  request() { if (!this.queued && this.open) { this.queued = true; requestAnimationFrame(() => { this.queued = false; this.draw(); }); } }
  private draw() {
    const { g, cv, s } = this, dpr = Math.min(2, devicePixelRatio), W = innerWidth, H = innerHeight;
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
    g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#c9c7bf'; g.fillRect(0, 0, cv.width, cv.height);
    g.setTransform(s * dpr, 0, 0, s * dpr, (W / 2 - this.cx * s) * dpr, (H / 2 - this.cz * s) * dpr); g.fillStyle = '#f1eee6'; g.fillRect(-this.half, -this.half, 2 * this.half, 2 * this.half);
    g.save(); g.beginPath(); g.rect(-this.half, -this.half, 2 * this.half, 2 * this.half); g.clip(); g.lineCap = g.lineJoin = 'round';
    if (this.layers) {
      for (const [p, c] of this.layers.areas) { g.fillStyle = c; g.fill(p, 'evenodd'); }
      for (const [p, w, c] of this.layers.roads) { g.lineWidth = Math.max(w, 1.2 / s); g.strokeStyle = c; g.stroke(p); }
      g.fillStyle = '#b9ab9c'; g.fill(this.layers.buildings, 'evenodd');
    }
    g.restore(); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.textAlign = 'center'; g.textBaseline = 'middle';
    const sx = (x: number) => W / 2 + (x - this.cx) * s, sy = (z: number) => H / 2 + (z - this.cz) * s, taken: [number, number, number][] = [];
    const text = (t: string, x: number, y: number, font: string, colour: string, dy = 0) => {
      if (x < -60 || y < -20 || x > W + 60 || y > H + 20) return; g.font = `${font} "Malgun Gothic","Apple SD Gothic Neo",sans-serif`; const w = g.measureText(t).width / 2 + 6;
      if (taken.some(([a, b, c]) => Math.abs(a - x) < c + w && Math.abs(b - y - dy) < 15)) return; taken.push([x, y + dy, w]);
      g.lineWidth = 3; g.strokeStyle = 'rgba(255,255,255,.9)'; g.strokeText(t, x, y + dy); g.fillStyle = colour; g.fillText(t, x, y + dy);
    };
    const dot = (m: Marker) => { g.beginPath(); g.arc(sx(m.x), sy(m.z), 7, 0, 7); g.fillStyle = m.colour; g.fill(); g.lineWidth = 2; g.strokeStyle = '#fff'; g.stroke(); if (m.label) text(m.label, sx(m.x), sy(m.z), 'bold 13px', '#222', 17); };
    this.markers().forEach(dot);
    if (this.data) {
      const d = this.data; for (const [t, x, z, big] of d.labels) if (big || s > 0.75) text(t, sx(x), sy(z), big ? 'bold 13px' : '12px', '#3c4a3f');
      const seen: Record<string, [number, number][]> = {};
      for (const r of d.roads) if (r.name && VEHICLE.test(r.cls)) { const k = (r.pts.length >> 2) * 2, x = sx(r.pts[k]), y = sy(r.pts[k + 1]); if ((seen[r.name] ??= []).some(q => Math.hypot(q[0] - x, q[1] - y) < 260)) continue; seen[r.name].push([x, y]); text(r.name, x, y, '12px', '#5b5142'); }
      if (s > 1.3) for (const [t, x, z] of d.numbers) text(t, sx(x), sy(z), '11px', '#54483b');
    }
    if (this.pick) dot({ ...this.pick, colour: '#d2412f' });
    const m = this.me(); g.save(); g.translate(sx(m.x), sy(m.z)); g.rotate(-m.yaw); g.beginPath(); g.moveTo(0, -15); g.lineTo(10, 11); g.lineTo(0, 5); g.lineTo(-10, 11); g.closePath(); g.fillStyle = '#1f6fd1'; g.fill(); g.lineWidth = 2.5; g.strokeStyle = '#fff'; g.stroke(); g.restore();
  }
}
