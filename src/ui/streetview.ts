/**
 * Switches between the 3D world and NAVER's official street-view viewer at the same
 * place and heading. The imagery is only ever shown inside NAVER's own viewer: the Maps
 * terms (article 7) forbid copying, storing or processing it, so nothing is read back
 * from it except the position used to return to the 3D world.
 */
import type { Projection } from '../geo/projection.ts';
import { $ } from './hud.ts';

/** Public by design: NAVER ties it to the registered web addresses. */
const CLIENT_ID = 'fzq4tacogs', CONSENT = 'naver-streetview-consent-2';
export interface Spot { x: number; z: number; yaw: number; pitch: number; vfov: number }
interface LatLng { lat(): number; lng(): number }
interface Viewer { setPosition(p: LatLng): void; setPov(p: { pan: number; tilt: number; fov: number }): void; getPov(): { pan: number; tilt: number; fov: number }; getPosition(): LatLng; getLocation(): { panoId: string; title?: string; photodate?: string } | null; setSize(s: unknown): void }
interface Maps { LatLng: new (lat: number, lng: number) => LatLng; Size: new (w: number, h: number) => unknown; Panorama: new (el: HTMLElement, o: object) => Viewer; Event: { addListener(o: unknown, n: string, f: (v: never) => void): void } }

const DEG = 180 / Math.PI, clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
/** World yaw grows to the left from north, NAVER's pan to the right. Its field of view spans the longer screen side. */
export const toPov = (yaw: number, pitch: number, vfov: number, w: number, h: number) => ({
  pan: -Math.atan2(Math.sin(yaw), Math.cos(yaw)) * DEG + 0, tilt: clamp(pitch * DEG, -60, 60),
  // Upright phones get a wider view, or NAVER's walking arrow would fall off the bottom edge.
  fov: clamp(2 * Math.atan((Math.max(w, h) / h) * Math.tan(vfov / DEG / 2)) * DEG, h > w ? 98 : 20, 100),
});
export const fromPan = (pan: number) => Math.atan2(Math.sin(-pan / DEG), Math.cos(-pan / DEG));

export class StreetView {
  open = false;
  /** Where the 3D world should continue; moved tells whether the visitor walked on inside the street view. */
  onClose: (to: { x: number; z: number; yaw: number; pitch: number; moved: boolean }) => void = () => {};
  /** Other places worth trying when there is no imagery right here. */
  nearby: (x: number, z: number) => { x: number; z: number }[] = () => [];
  private proj: Projection; private maps: Maps | null = null; private loading: Promise<Maps> | null = null; private viewer: Viewer | null = null; private from: Spot = { x: 0, z: 0, yaw: 0, pitch: 0, vfov: 70 };
  private first = ''; private answer: ((ok: boolean) => void) | null = null; private turn = 0; private denied = false;
  constructor(proj: Projection) {
    this.proj = proj; $('street-close').onclick = () => this.close();
    $('street-yes').onclick = () => { try { localStorage.setItem(CONSENT, '1'); } catch { /* private mode: ask again next time */ } $('street-ask').hidden = true; void this.enter(); };
    $('street-no').onclick = () => this.close();
    addEventListener('resize', () => { if (this.open && this.viewer && this.maps) this.viewer.setSize(new this.maps.Size(innerWidth, innerHeight)); });
  }
  show(at: Spot) {
    if (this.open) return; this.open = true; this.from = at; this.first = ''; $('street').hidden = false; $('pano').style.visibility = 'hidden'; $('street-title').textContent = ''; $('street-info').textContent = '';
    let agreed = false; try { agreed = localStorage.getItem(CONSENT) === '1'; } catch { /* storage blocked */ }
    $('street-ask').hidden = agreed; this.say(''); if (agreed) void this.enter(); else $('street-yes').focus();
  }
  close() {
    if (!this.open) return; this.open = false; this.turn++; $('street').hidden = true; const v = this.first ? this.viewer : null;
    if (!v) { this.onClose({ ...this.from, moved: false }); return; }
    const p = v.getPosition(), pov = v.getPov(), at = this.proj.toLocal(p.lat(), p.lng()), moved = v.getLocation()?.panoId !== this.first;
    this.onClose({ x: moved ? at.x : this.from.x, z: moved ? at.z : this.from.z, yaw: fromPan(pov.pan), pitch: clamp(pov.tilt / DEG, -1.2, 1.2), moved });
  }
  private say(text: string) { $('street-msg').textContent = text; $('street-msg').hidden = !text; }
  private load() {
    return this.loading ??= new Promise<Maps>((ok, no) => {
      const w = window as unknown as { naver?: { maps: Maps }; navermap_authFailure?: () => void; __naverReady?: () => void }, s = document.createElement('script'), late = setTimeout(() => no(new Error('시간 초과')), 12_000);
      w.navermap_authFailure = () => { this.denied = true; this.say('이 주소에서는 네이버 거리뷰를 쓸 수 없습니다.\n공개 주소에서 열어 주세요.'); };
      w.__naverReady = () => { clearTimeout(late); ok(w.naver!.maps); };
      s.src = `https://oapi.map.naver.com/openapi/v3/maps.js?ncpKeyId=${CLIENT_ID}&submodules=panorama&callback=__naverReady`; s.onerror = () => { clearTimeout(late); s.remove(); no(new Error('연결 실패')); }; document.head.append(s);
    }).catch(e => { this.loading = null; throw e; });
  }
  private async enter() {
    const turn = ++this.turn, here = () => this.open && this.turn === turn; this.say('실제 거리뷰를 불러오는 중');
    try { this.maps = await this.load(); } catch (e) { if (here()) this.say(`네이버 거리뷰를 불러오지 못했습니다 (${(e as Error).message}).\n인터넷 연결을 확인하고 다시 시도해 주세요.`); return; }
    if (!here() || this.denied) return; const { x, z, yaw, pitch, vfov } = this.from, pov = toPov(yaw, pitch, vfov, innerWidth, innerHeight);
    // Each try is a paid-for lookup, so only a couple of streets nearby are asked.
    for (const p of [{ x, z }, ...this.nearby(x, z).slice(0, 2)]) {
      const ok = await this.seek(p.x, p.z, pov); if (!here()) return;
      if (ok) { this.viewer!.setPov(pov); this.first = this.viewer!.getLocation()?.panoId ?? ''; this.say(''); $('pano').style.visibility = 'visible'; this.describe(); return; }
      if (this.denied) return;
    }
    this.say('이 근처에는 네이버 거리뷰가 없습니다.\n차가 다니는 길에서 다시 열어 보세요.');
  }
  /** Asks for the imagery closest to a point; false when there is none. */
  private seek(x: number, z: number, pov: object) {
    const m = this.maps!, ll = this.proj.toLatLon(x, z), position = new m.LatLng(ll.lat, ll.lon), size = new m.Size(innerWidth, innerHeight);
    return new Promise<boolean>(ok => {
      const late = setTimeout(() => done(false), 8000), done = (v: boolean) => { clearTimeout(late); this.answer = null; ok(v); }; this.answer = done;
      if (this.viewer) { this.viewer.setSize(size); this.viewer.setPosition(position); return; }
      const v = this.viewer = new m.Panorama($('pano'), { position, size, pov, flightSpot: false, aroundControl: false, zoomControl: false, logoControl: true });
      m.Event.addListener(v, 'pano_status', (s: string) => this.answer?.(s === 'OK')); m.Event.addListener(v, 'pano_changed', () => { this.answer?.(true); if (this.first) this.describe(); });
    });
  }
  private describe() {
    const l = this.viewer!.getLocation(), p = this.viewer!.getPosition(), at = this.proj.toLocal(p.lat(), p.lng()), d = Math.hypot(at.x - this.from.x, at.z - this.from.z);
    $('street-title').textContent = l?.title || '실제 거리뷰'; $('street-info').textContent = `${l?.photodate ? `${l.photodate.slice(0, 10).replace(/-/g, '.')} 촬영 · ` : ''}3D 위치에서 ${d.toFixed(0)} m · 길 쪽으로 돌려 바닥 화살표를 누르면 이동`;
  }
}
