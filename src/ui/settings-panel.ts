/** Sliders and switches for everything in player/settings.ts. */
import { DEFAULTS, GAITS, GAIT_NAME, LIMITS, spread, type Gait, type Settings, type Tunable } from '../player/settings.ts';
import { $ } from './hud.ts';

const speed = (v: number) => `${Number(v.toFixed(1))} m/s · ${(v * 3.6).toFixed(0)} km/h`, times = (v: number) => `${v.toFixed(1)}배`, metres = (v: number) => `${v.toFixed(1)} m`;
const ROWS: [Tunable, string, number, (v: number) => string][] = [
  ['walk', '걷기 속도', 0.1, v => `${v.toFixed(1)} m/s · ${(v * 3.6).toFixed(0)} km/h`], ['run', '달리기 속도', 0.5, speed], ['sprint', '빠른 달리기 속도', 1, speed], ['rapid', '고속 탐색 속도', 1, speed], ['fly', '비행 속도', 5, speed], ['mouse', '마우스 감도', 0.1, times], ['touch', '터치 감도', 0.1, times],
  ['distance', '카메라 거리', 0.2, metres], ['height', '카메라 높이', 0.1, metres], ['fov', '시야각', 1, v => `${v.toFixed(0)}°`],
];
const SWITCHES: ['shadow' | 'avatar' | 'follow', string][] = [['shadow', '그림자'], ['avatar', '캐릭터 표시'], ['follow', '터치 이동 방향으로 시점 따라가기']];

/** Returns a function that brings the controls up to date after a key or wheel changed something. */
export function setupSettings(s: Settings, changed: () => void) {
  const shown: (() => void)[] = [], nodes: HTMLElement[] = [];
  // While one slider is dragged the others follow from where they stood, so dragging back restores them.
  let base: Settings | null = null;
  for (const [k, text, step, format] of ROWS) {
    const l = document.createElement('label'), head = document.createElement('span'), out = document.createElement('output'), r = document.createElement('input');
    head.textContent = `${text} `; head.append(out); r.type = 'range'; r.id = `set-${k}`; r.min = String(LIMITS[k][0]); r.max = String(LIMITS[k][1]); r.step = String(step); l.append(head, r); nodes.push(l);
    const show = () => { r.value = String(s[k]); out.textContent = format(s[k]); }; shown.push(show);
    r.onchange = r.onpointerdown = () => { base = null; };
    r.oninput = () => { if ((GAITS as readonly string[]).includes(k)) { base ??= { ...s }; for (const g of GAITS) s[g] = base[g]; } s[k] = Number(r.value); if ((GAITS as readonly string[]).includes(k)) { spread(s, k as Gait); shown.forEach(f => f()); } else show(); changed(); };
  }
  for (const [k, text] of SWITCHES) {
    const l = document.createElement('label'), c = document.createElement('input'); l.className = 'switch'; c.type = 'checkbox'; c.id = `set-${k}`; l.append(c, text); nodes.push(l);
    shown.push(() => { c.checked = s[k]; }); c.onchange = () => { s[k] = c.checked; changed(); };
  }
  const reset = document.createElement('button'); reset.textContent = '조작 설정 처음으로'; nodes.push(reset);
  $('settings').append(...nodes);
  const gaits = GAITS.map(g => { const b = document.createElement('button'); b.textContent = GAIT_NAME[g]; b.dataset.g = g; b.onclick = () => { s.gait = g as Gait; sync(); changed(); }; return b; }); $('gaits').replaceChildren(...gaits);
  const sync = () => { shown.forEach(f => f()); gaits.forEach(b => b.classList.toggle('active', b.dataset.g === s.gait)); };
  reset.onclick = () => { base = null; const { quality } = s; Object.assign(s, DEFAULTS, { quality }); sync(); changed(); };
  sync(); return sync;
}
