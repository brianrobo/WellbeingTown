import * as THREE from 'three';
import type { WorldPhysics } from '../physics/world-physics.ts';
import type { Input } from './input.ts';

const RADIUS = 0.35, EYE = 1.65, WALK = 1.6, RUN = 5.5, FLY = 18, FLY_FAST = 70;
export class Player {
  /** Feet position. */
  pos = new THREE.Vector3(); yaw = 0; pitch = 0; flying = false; speed = 0;
  /** Set after a teleport until the destination chunk exists. */
  private pending: { x: number; z: number; snap: boolean; face: boolean } | null = null;
  private vy = 0; private grounded = false; private physics: WorldPhysics; private half: number;
  constructor(physics: WorldPhysics, half: number) { this.physics = physics; this.half = half; }
  teleport(x: number, z: number, yaw = this.yaw, snap = true, face = false) {
    const l = this.half - 5; x = Math.max(-l, Math.min(l, x)); z = Math.max(-l, Math.min(l, z));
    this.pos.x = x; this.pos.z = z; this.yaw = yaw; this.pitch = 0; this.vy = 0; this.pending = { x, z, snap, face };
  }
  get waiting() { return this.pending !== null; }
  update(dt: number, input: Input) {
    this.yaw -= input.look.x * 0.0023; this.pitch = Math.max(-1.5, Math.min(1.5, this.pitch - input.look.y * 0.0023)); input.look.x = input.look.y = 0;
    const ph = this.physics, p = this.pos;
    if (this.pending) {
      if (!ph.ready(p.x, p.z)) return;
      const v = this.pending.face && !this.flying ? ph.viewSpot(p.x, p.z, RADIUS) : null;
      if (v) { p.x = v.x; p.z = v.z; this.yaw = v.yaw; this.pitch = 0.12; }
      else if (this.pending.snap) { const f = ph.findFree(p.x, p.z, RADIUS); p.x = f.x; p.z = f.z; }
      p.y = ph.terrain(p.x, p.z)! + (this.flying ? 40 : 0); this.pending = null;
    }
    const m = input.move, sin = Math.sin(this.yaw), cos = Math.cos(this.yaw), ox = p.x, oy = p.y, oz = p.z;
    const v = this.flying ? (input.run ? FLY_FAST : FLY) : input.run ? RUN : WALK * 1.6;
    // yaw 0 looks to -z (north).
    let dx = (m.x * cos - m.y * sin) * v * dt, dz = (-m.x * sin - m.y * cos) * v * dt;
    if (this.flying) {
      const c = Math.cos(this.pitch); p.y += (m.y * Math.sin(this.pitch) * v + ((input.up ? 1 : 0) - (input.down ? 1 : 0)) * v * 0.6) * dt;
      dx = (m.x * cos - m.y * sin * c) * v * dt; dz = (-m.x * sin - m.y * cos * c) * v * dt;
      ph.move(p, dx, dz, 0.6);
      const g = ph.floor(p.x, p.z, p.y); p.y = Math.min(900, Math.max(p.y, (g ?? p.y) + 0.2)); this.vy = 0; this.grounded = false;
    } else {
      ph.move(p, dx, dz, RADIUS);
      const g = ph.floor(p.x, p.z, p.y);
      if (g !== null) {
        if (this.grounded && input.up) { this.vy = 4.6; this.grounded = false; }
        this.vy -= 9.81 * dt; p.y += this.vy * dt;
        // Walking downhill stays glued to the slope instead of hopping.
        if (p.y <= g || (this.grounded && p.y - g < 0.45)) { p.y = g; this.vy = 0; this.grounded = true; } else this.grounded = false;
      }
    }
    if (dt > 0) this.speed += (Math.hypot(p.x - ox, this.flying ? p.y - oy : 0, p.z - oz) / dt - this.speed) * Math.min(1, dt * 8);
  }
  apply(cam: THREE.Camera) { cam.position.set(this.pos.x, this.pos.y + EYE, this.pos.z); cam.rotation.set(this.pitch, this.yaw, 0, 'YXZ'); }
}
