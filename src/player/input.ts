/** Keyboard + mouse and multi-touch, merged into one movement state. */
import type { Settings } from './settings.ts';

const MOUSE = 0.0023, SWIPE = 3.6, DEAD = 0.12;
export class Input {
  /** Strafe (+right) and forward, each -1..1, never longer than 1 so that diagonals are not faster. */
  get move() {
    const k = this.keys, x = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0) + this.stick.x;
    const y = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0) + this.stick.y, l = Math.max(1, Math.hypot(x, y));
    return { x: x / l, y: y / l };
  }
  /** Set by a press of Space or the jump button, so that a tap shorter than a frame still counts. */
  hop = false;
  get run() { return this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.held.has('run'); }
  get up() { return this.keys.has('Space') || this.keys.has('KeyE') || this.held.has('up'); }
  get down() { return this.keys.has('KeyQ') || this.keys.has('KeyC') || this.held.has('down'); }
  /** True while the thumb stick is in use. */
  get sticking() { return this.stick.x !== 0 || this.stick.y !== 0; }
  /** Turn since the last frame in radians, right and down positive. */
  look = { x: 0, y: 0 };
  /** Wheel or pinch since the last frame: positive moves the camera away (natural logarithm of the ratio). */
  zoom = 0;
  onKey: (code: string) => void = () => {};
  private keys = new Set<string>(); private held = new Set<string>(); private stick = { x: 0, y: 0 };
  private drags = new Map<number, { x: number; y: number; stick: boolean; ox: number; oy: number; at: number }>();

  constructor(canvas: HTMLCanvasElement, stickEl: HTMLElement, settings: Settings) {
    const typing = (e: Event) => (e.target instanceof HTMLInputElement && e.target.type !== 'range' && e.target.type !== 'checkbox') || e.target instanceof HTMLTextAreaElement;
    // A control used with the mouse or a finger gives the keys back to the game; one reached with Tab keeps its own.
    let pointer = false; const own = 'button,select,summary,input[type=range],input[type=checkbox]';
    const release = () => { const a = document.activeElement; if (pointer && a instanceof HTMLElement && a.matches(own)) a.blur(); };
    addEventListener('pointerdown', () => { pointer = true; }, true); addEventListener('keydown', e => { if (!e.repeat) pointer = false; }, true);
    addEventListener('click', e => { if (!(e.target instanceof HTMLSelectElement)) release(); }); addEventListener('change', release);
    const keeps = (e: KeyboardEvent) => { const t = e.target; if (t instanceof HTMLSelectElement) { if (/^(Arrow|Home|End|Page|Enter|NumpadEnter|Space|Tab|Escape)/.test(e.code)) return true; t.blur(); e.preventDefault(); return false; } return (t instanceof HTMLElement && t.matches('button,summary') && /^(Enter|NumpadEnter|Space)$/.test(e.code)) || (t instanceof HTMLInputElement && (t.type === 'range' ? /^(Arrow|Home|End|Page)/.test(e.code) : e.code === 'Space')); };
    addEventListener('keydown', e => {
      // Browser shortcuts such as Ctrl+C are not game keys.
      if (typing(e) || e.ctrlKey || e.metaKey || e.altKey || keeps(e)) return;
      if (!e.repeat) { this.onKey(e.code); if (e.code === 'Space') this.hop = true; } this.keys.add(e.code); if (/^(Space|Arrow|Home)/.test(e.code)) e.preventDefault();
    });
    addEventListener('keyup', e => this.keys.delete(e.code));
    addEventListener('blur', () => { this.keys.clear(); this.held.forEach(n => { if (n !== 'run') this.held.delete(n); }); });
    const knob = stickEl.firstElementChild as HTMLElement, R = 52;
    const dropStick = () => { this.stick = { x: 0, y: 0 }; knob.style.transform = ''; stickEl.classList.remove('on'); stickEl.removeAttribute('style'); };
    canvas.addEventListener('pointerdown', e => {
      (document.activeElement as HTMLElement | null)?.blur?.();
      if (e.pointerType === 'mouse') { if (document.pointerLockElement !== canvas) canvas.requestPointerLock?.()?.catch?.(() => {}); }
      try { canvas.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
      const others = [...this.drags.values()], first = others[0];
      // Two fingers put down together and close to each other are a pinch; far apart they are two thumbs, one to move and one to look.
      const left = e.clientX < innerWidth * 0.42, close = !!first && ((left && first.x < innerWidth * 0.42) || Math.hypot(e.clientX - first.x, e.clientY - first.y) < 170);
      if (e.pointerType !== 'mouse' && others.length === 1 && first.stick && close && e.timeStamp - first.at < 180 && Math.hypot(first.x - first.ox, first.y - first.oy) < 8) { first.stick = false; dropStick(); }
      const stick = e.pointerType !== 'mouse' && left && (!others.length || (others.length === 1 && !first.stick && (!close || e.timeStamp - first.at >= 180)));
      this.drags.set(e.pointerId, { x: e.clientX, y: e.clientY, stick, ox: e.clientX, oy: e.clientY, at: e.timeStamp });
      if (stick) { stickEl.style.left = `${e.clientX}px`; stickEl.style.top = `${e.clientY}px`; stickEl.style.bottom = 'auto'; stickEl.classList.add('on'); }
    });
    canvas.addEventListener('pointermove', e => {
      if (document.pointerLockElement === canvas) {
        // Chrome now and then reports one huge jump while the pointer is locked.
        if (Math.abs(e.movementX) < 600 && Math.abs(e.movementY) < 600) { this.look.x += e.movementX * MOUSE * settings.mouse; this.look.y += e.movementY * MOUSE * settings.mouse; } return;
      }
      const d = this.drags.get(e.pointerId);
      if (!d) return;
      if (d.stick) {
        const x = e.clientX - d.ox, y = e.clientY - d.oy, l = Math.hypot(x, y) || 1, k = Math.min(1, R / l), push = Math.min(1, l / R), f = push < DEAD ? 0 : (push - DEAD) / (1 - DEAD);
        this.stick = { x: (x / l) * f, y: (-y / l) * f }; knob.style.transform = `translate(${x * k}px,${y * k}px)`;
      } else {
        const free = [...this.drags.values()].filter(q => !q.stick);
        if (free.length === 2 && e.pointerType !== 'mouse') { const o = free[0] === d ? free[1] : free[0], gap = (x: number, y: number) => Math.max(20, Math.hypot(x - o.x, y - o.y)); this.zoom += Math.log(gap(d.x, d.y) / gap(e.clientX, e.clientY)); }
        // A swipe turns by the share of the screen it covers, so phones and tablets feel alike.
        else { const g = e.pointerType === 'mouse' ? MOUSE * settings.mouse : (SWIPE / Math.min(innerWidth, innerHeight)) * settings.touch; this.look.x += (e.clientX - d.x) * g; this.look.y += (e.clientY - d.y) * g; }
      }
      d.x = e.clientX; d.y = e.clientY;
    });
    const end = (e: PointerEvent) => { if (this.drags.get(e.pointerId)?.stick) dropStick(); this.drags.delete(e.pointerId); };
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) canvas.addEventListener(t, end);
    canvas.addEventListener('wheel', e => { e.preventDefault(); this.zoom += Math.max(-0.4, Math.min(0.4, e.deltaY * (e.deltaMode === 1 ? 33 : 1) * 0.0014)); }, { passive: false });
    // Page zoom and rubber-band scrolling must not take over from the game.
    for (const t of ['gesturestart', 'gesturechange']) document.addEventListener(t, e => e.preventDefault(), { passive: false });
    canvas.addEventListener('contextmenu', e => e.preventDefault());
  }
  /** Makes an on-screen button act like a held key (or a latch when toggle is set). */
  bind(el: HTMLElement, name: string, toggle = false) {
    el.addEventListener('pointerdown', e => {
      e.preventDefault();
      if (name === 'up') this.hop = true;
      if (toggle) { if (!this.held.delete(name)) this.held.add(name); el.classList.toggle('active', this.held.has(name)); } else this.held.add(name);
    });
    if (!toggle) for (const t of ['pointerup', 'pointercancel', 'pointerleave']) el.addEventListener(t, () => this.held.delete(name));
  }
}
