/** Keeps the picture smooth: once a second it may ask for a coarser or finer picture, or for a lower level. */
export const COARSEST = 0.55;
/** Below this many pictures a second the world is hardly playable; only then is less of it shown. */
const PLAYABLE = 24;
export class Tuner {
  /** Share of the full resolution in each direction. */
  scale = 1;
  private slow = 0; private before = 0; private capped = false; private card: boolean;
  /** Without a graphics card 20 pictures a second are worth more than sharpness, 30 are out of reach. */
  constructor(card: boolean) { this.card = card; }
  /** After a break, a change of level or of the window: what was measured before no longer counts. */
  restart() { this.slow = 0; this.before = 0; this.capped = false; }
  /** mayLower: a lower level exists and the visitor did not choose the present one. */
  second(fps: number, mayLower: boolean): 'resize' | 'lower' | null {
    const [few, plenty] = this.card ? [38, 56] : [18, 28];
    this.slow = fps < few ? Math.max(1, this.slow + 1) : fps > plenty ? Math.min(-1, this.slow - 1) : 0;
    if (this.slow >= 3) {
      this.slow = 0;
      // Some browsers and screens stop at 30: when fewer pixels bring nothing, sharpness comes back.
      if (this.before && fps >= (this.card ? PLAYABLE : few) && fps < this.before + 1.5 && this.scale < 1) { this.capped = true; this.scale = Math.min(1, this.scale + 0.15); this.before = 0; return 'resize'; }
      if (this.scale > COARSEST && !this.capped) { this.before = fps; this.scale = Math.max(COARSEST, this.scale - 0.15); return 'resize'; }
      if (this.card && fps < PLAYABLE && mayLower) { this.restart(); return 'lower'; }
      if (fps < PLAYABLE) this.capped = false;
    } else if (this.slow <= -12 && this.scale < 1) { this.slow = 0; this.before = 0; this.scale = Math.min(1, this.scale + 0.1); return 'resize'; }
    return null;
  }
}
