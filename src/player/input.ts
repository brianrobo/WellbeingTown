/** Keyboard + mouse and multi-touch, merged into one movement state. */
export class Input {
  /** Strafe (+right) and forward, each -1..1. */
  get move() {
    const k = this.keys, x = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0) + this.stick.x;
    const y = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0) + this.stick.y, l = Math.max(1, Math.hypot(x, y));
    return { x: x / l, y: y / l };
  }
  get run() { return this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.held.has('run'); }
  get up() { return this.keys.has('Space') || this.keys.has('KeyE') || this.held.has('up'); }
  get down() { return this.keys.has('KeyQ') || this.held.has('down'); }
  look = { x: 0, y: 0 };
  onKey: (code: string) => void = () => {};
  private keys = new Set<string>(); private held = new Set<string>(); private stick = { x: 0, y: 0 };
  private drags = new Map<number, { x: number; y: number; stick: boolean; ox: number; oy: number }>();

  constructor(canvas: HTMLCanvasElement, stickEl: HTMLElement) {
    const typing = (e: Event) => e.target instanceof HTMLInputElement && e.target.type !== 'range';
    addEventListener('keydown', e => { if (typing(e)) return; if (!e.repeat) this.onKey(e.code); this.keys.add(e.code); if (/^(Space|Arrow)/.test(e.code)) e.preventDefault(); });
    addEventListener('keyup', e => this.keys.delete(e.code));
    addEventListener('blur', () => { this.keys.clear(); this.held.clear(); });
    const knob = stickEl.firstElementChild as HTMLElement, R = 52;
    canvas.addEventListener('pointerdown', e => {
      (document.activeElement as HTMLElement | null)?.blur?.();
      if (e.pointerType === 'mouse') { canvas.requestPointerLock?.()?.catch?.(() => {}); }
      try { canvas.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
      const stick = e.pointerType !== 'mouse' && e.clientX < innerWidth * 0.42 && ![...this.drags.values()].some(d => d.stick);
      this.drags.set(e.pointerId, { x: e.clientX, y: e.clientY, stick, ox: e.clientX, oy: e.clientY });
      if (stick) { stickEl.style.left = `${e.clientX}px`; stickEl.style.top = `${e.clientY}px`; stickEl.style.bottom = 'auto'; stickEl.classList.add('on'); }
    });
    canvas.addEventListener('pointermove', e => {
      if (document.pointerLockElement === canvas) { this.look.x += e.movementX; this.look.y += e.movementY; return; }
      const d = this.drags.get(e.pointerId);
      if (!d) return;
      if (d.stick) {
        const x = e.clientX - d.ox, y = e.clientY - d.oy, k = Math.min(1, R / (Math.hypot(x, y) || 1));
        this.stick = { x: (x * k) / R, y: (-y * k) / R }; knob.style.transform = `translate(${x * k}px,${y * k}px)`;
      } else { const g = e.pointerType === 'mouse' ? 1 : 1.9; this.look.x += (e.clientX - d.x) * g; this.look.y += (e.clientY - d.y) * g; }
      d.x = e.clientX; d.y = e.clientY;
    });
    const end = (e: PointerEvent) => {
      if (this.drags.get(e.pointerId)?.stick) { this.stick = { x: 0, y: 0 }; knob.style.transform = ''; stickEl.classList.remove('on'); stickEl.removeAttribute('style'); }
      this.drags.delete(e.pointerId);
    };
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) canvas.addEventListener(t, end);
  }
  /** Makes an on-screen button act like a held key (or a latch when toggle is set). */
  bind(el: HTMLElement, name: string, toggle = false) {
    el.addEventListener('pointerdown', e => {
      e.preventDefault();
      if (toggle) { if (!this.held.delete(name)) this.held.add(name); el.classList.toggle('active', this.held.has(name)); } else this.held.add(name);
    });
    if (!toggle) for (const t of ['pointerup', 'pointercancel', 'pointerleave']) el.addEventListener(t, () => this.held.delete(name));
  }
}
