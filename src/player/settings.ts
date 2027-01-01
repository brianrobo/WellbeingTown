/** What the player can adjust, kept in the browser between visits. Speeds in m/s. */
export const GAITS = ['walk', 'run', 'sprint', 'rapid'] as const;
export type Gait = (typeof GAITS)[number];
export const GAIT_NAME: Record<Gait, string> = { walk: '걷기', run: '달리기', sprint: '빠른 달리기', rapid: '고속 탐색' };
export interface Settings {
  gait: Gait; walk: number; run: number; sprint: number; rapid: number; fly: number; mouse: number; touch: number; distance: number; height: number; fov: number;
  shadow: boolean; avatar: boolean; follow: boolean; quality: string;
}
export const DEFAULTS: Settings = { gait: 'run', walk: 1.8, run: 5, sprint: 10, rapid: 25, fly: 30, mouse: 1, touch: 1, distance: 4.5, height: 1.9, fov: 70, shadow: true, avatar: true, follow: true, quality: '' };
/** Smallest and largest value of every number. */
export const LIMITS = { walk: [0.8, 4], run: [2, 12], sprint: [5, 25], rapid: [10, 40], fly: [10, 100], mouse: [0.2, 3], touch: [0.2, 3], distance: [1.6, 16], height: [1.2, 4], fov: [50, 100] } as const;
export type Tunable = keyof typeof LIMITS;
const KEY = 'world-settings-1';

export const clampTo = (k: Tunable, v: number) => Math.max(LIMITS[k][0], Math.min(LIMITS[k][1], v));
export const gaitSpeed = (s: Settings, g: Gait) => s[g];
/** Keeps every pace at least a fifth faster than the one before by moving the others, not the one just changed. */
export function spread(s: Settings, changed: Gait = 'walk') {
  const at = GAITS.indexOf(changed);
  for (let i = at + 1; i < GAITS.length; i++) s[GAITS[i]] = clampTo(GAITS[i], Math.max(s[GAITS[i]], s[GAITS[i - 1]] * 1.2));
  for (let i = at - 1; i >= 0; i--) s[GAITS[i]] = clampTo(GAITS[i], Math.min(s[GAITS[i]], s[GAITS[i + 1]] / 1.2));
  return s;
}
/** One step faster, for as long as Shift or the button is held. */
export const faster = (g: Gait): Gait => GAITS[Math.min(GAITS.length - 1, GAITS.indexOf(g) + 1)];

/** Reads stored settings; anything missing, of the wrong type or out of range falls back or is clamped. */
export function readSettings(text: string | null): Settings {
  let raw: Record<string, unknown> = {}; try { const v = JSON.parse(text ?? '{}'); if (v && typeof v === 'object') raw = v; } catch { /* damaged entry: start again */ }
  const out = { ...DEFAULTS } as Record<string, unknown>;
  for (const [k, d] of Object.entries(DEFAULTS)) { const v = raw[k]; if (typeof v !== typeof d || (typeof v === 'number' && !Number.isFinite(v))) continue; out[k] = k in LIMITS ? clampTo(k as Tunable, v as number) : v; }
  if (!GAITS.includes(out.gait as Gait)) out.gait = DEFAULTS.gait;
  return spread(out as unknown as Settings);
}
export const loadSettings = () => { try { return readSettings(localStorage.getItem(KEY)); } catch { return { ...DEFAULTS }; } };
export const saveSettings = (s: Settings) => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* private mode: lasts until the page closes */ } };
