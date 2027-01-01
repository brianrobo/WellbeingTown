/** Places the visitor marked and remarks about what differs from the real town. Both stay in this browser only. */
import { $ } from './hud.ts';

export interface Spot { name: string; x: number; z: number; yaw: number; /** Feet height, for bridges and roofs. */ y?: number }
export interface Remark { title: string; id: string; text: string; x: number; z: number; lat: number; lon: number; at: string }
const SPOTS = 'world-spots-1', REMARKS = 'world-remarks-1', MOST = 60;
const read = <T>(key: string, ok: (v: T) => boolean): T[] => { try { const v = JSON.parse(localStorage.getItem(key) ?? '[]'); return Array.isArray(v) ? v.filter(q => q && ok(q)) : []; } catch { return []; } };
const write = (key: string, v: unknown) => { try { localStorage.setItem(key, JSON.stringify(v)); return true; } catch { return false; } };

/** All remarks as one text to paste into a message. */
export const remarksText = (l: Remark[]) => ['[건물 개선 요청 모음]', ...l.map((r, i) => `${i + 1}. ${r.title}\n   ID: ${r.id || '건물 아님'}\n   위치: ${r.lat.toFixed(6)}, ${r.lon.toFixed(6)} (x ${r.x.toFixed(0)}, z ${r.z.toFixed(0)})\n   실제와 다른 점: ${r.text || '(내용 없음)'}`)].join('\n');

export class Saved {
  spots = read<Spot>(SPOTS, s => typeof s.name === 'string' && [s.x, s.z, s.yaw, s.y ?? 0].every(Number.isFinite)); remarks = read<Remark>(REMARKS, r => [r.title, r.text, r.id].every(v => typeof v === 'string') && [r.x, r.z, r.lat, r.lon].every(Number.isFinite));
  private go: (s: Spot) => void; private say: (t: string) => void;
  constructor(go: (s: Spot) => void, say: (t: string) => void) { this.go = go; this.say = say; $('remarks-copy').onclick = () => void this.copy(); this.show(); }
  addSpot(s: Spot) {
    const same = this.spots.filter(q => q.name === s.name || q.name.startsWith(`${s.name} (`)).length; if (same) s = { ...s, name: `${s.name} (${same + 1})` };
    this.spots = [s, ...this.spots].slice(0, MOST); this.say(write(SPOTS, this.spots) ? `저장한 위치에 추가: ${s.name}` : '이 브라우저에는 저장할 수 없습니다'); this.show();
  }
  addRemark(r: Remark) { this.remarks = [...this.remarks, r].slice(-MOST); this.say(write(REMARKS, this.remarks) ? `개선 메모 저장: ${r.title}` : '이 브라우저에는 저장할 수 없습니다'); this.show(); }
  private show() {
    const row = (text: string, open: () => void, drop: () => void, hint: string) => { const li = document.createElement('li'), b = document.createElement('button'), x = document.createElement('button'); b.textContent = text; b.onclick = open; x.textContent = '×'; x.setAttribute('aria-label', `${hint} 지우기`); x.onclick = drop; li.append(b, x); return li; };
    $('spots').replaceChildren(...this.spots.map(s => row(s.name, () => this.go(s), () => { this.spots = this.spots.filter(q => q !== s); write(SPOTS, this.spots); this.show(); }, s.name)));
    $('remarks').replaceChildren(...this.remarks.map(r => row(`${r.title}${r.text ? `: ${r.text}` : ''}`, () => this.go({ name: r.title, x: r.x, z: r.z, yaw: 0 }), () => { this.remarks = this.remarks.filter(q => q !== r); write(REMARKS, this.remarks); this.show(); }, r.title)));
    $('remarks-box').hidden = !this.remarks.length;
  }
  private async copy() { const t = remarksText(this.remarks); try { await navigator.clipboard.writeText(t); this.say('개선 메모를 모두 복사했습니다'); } catch { const a = $<HTMLTextAreaElement>('remarks-text'); a.hidden = false; a.value = t; a.select(); this.say('아래 글을 직접 복사해 주세요'); } }
}
