import * as THREE from 'three';
import type { WorldPhysics } from '../physics/world-physics.ts';
import type { Input } from './input.ts';
import { Avatar } from './avatar.ts';

const RADIUS = 0.35, BIKE_RADIUS = 0.45, EYE = 1.65, WALK = 2.5, RUN = 5.5, FLY = 18, FLY_FAST = 70, G = 9.81;
export type Mode = 'walk' | 'bike' | 'fly';
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export class Player {
  /** Feet position. */
  pos = new THREE.Vector3(); yaw = 0; pitch = 0; mode: Mode = 'walk'; view: 'first' | 'third' = 'third'; speed = 0; grounded = false;
  /** Direction the body or bicycle points to. */
  heading = 0;
  readonly avatar = new Avatar();
  /** Set after a teleport until the destination chunk exists. */
  private pending: { snap: boolean; face: boolean } | null = null;
  private vy = 0; private bikeV = 0; private steer = 0; private lean = 0; private sinceLook = 9; private camDist = 3.6; private camY = 0; private travelled = 0; private pedalling = false;
  private physics: WorldPhysics; private half: number;
  constructor(physics: WorldPhysics, half: number) { this.physics = physics; this.half = half; }
  get flying() { return this.mode === 'fly'; }
  get waiting() { return this.pending !== null; }
  setMode(m: Mode) { if (m === this.mode) return; if (m === 'fly') this.pos.y += 25; if (m === 'bike') { this.heading = this.yaw; this.pitch = Math.min(this.pitch, 0); } this.mode = m; this.bikeV = this.vy = this.steer = this.lean = 0; }
  teleport(x: number, z: number, yaw = this.yaw, snap = true, face = false) {
    const l = this.half - 5; this.pos.x = Math.max(-l, Math.min(l, x)); this.pos.z = Math.max(-l, Math.min(l, z));
    this.yaw = this.heading = yaw; this.pitch = 0; this.vy = this.bikeV = 0; this.pending = { snap, face };
  }
  update(dt: number, input: Input) {
    const looked = Math.abs(input.look.x) + Math.abs(input.look.y) > 0.5; this.sinceLook = looked ? 0 : this.sinceLook + dt;
    this.yaw -= input.look.x * 0.0023; this.pitch = Math.max(-1.5, Math.min(1.5, this.pitch - input.look.y * 0.0023)); input.look.x = input.look.y = 0;
    const ph = this.physics, p = this.pos;
    if (this.pending) {
      if (!ph.ready(p.x, p.z)) return;
      const v = this.pending.face && !this.flying ? ph.viewSpot(p.x, p.z, RADIUS) : null;
      if (v) { p.x = v.x; p.z = v.z; this.yaw = this.heading = v.yaw; this.pitch = 0.1; }
      else if (this.pending.snap) { const f = ph.findFree(p.x, p.z, RADIUS); p.x = f.x; p.z = f.z; }
      p.y = ph.terrain(p.x, p.z)! + (this.flying ? 40 : 0); this.camY = p.y; this.pending = null;
    }
    const ox = p.x, oy = p.y, oz = p.z;
    if (this.mode === 'fly') this.fly(dt, input); else { if (this.mode === 'bike') this.ride(dt, input); else this.walk(dt, input); this.fall(dt, input); }
    this.travelled = Math.hypot(p.x - ox, p.z - oz);
    if (dt > 0) this.speed += (Math.hypot(p.x - ox, this.flying ? p.y - oy : 0, p.z - oz) / dt - this.speed) * Math.min(1, dt * 8);
    this.avatar.update(dt, this.mode, this.speed, this.travelled * (this.bikeV < 0 ? -1 : 1), this.grounded, this.steer, this.lean, this.pedalling);
  }
  private walk(dt: number, input: Input) {
    const m = input.move, sin = Math.sin(this.yaw), cos = Math.cos(this.yaw), v = input.run ? RUN : WALK;
    // yaw 0 looks to -z (north).
    const dx = (m.x * cos - m.y * sin) * v * dt, dz = (-m.x * sin - m.y * cos) * v * dt;
    this.physics.move(this.pos, dx, dz, RADIUS);
    if (Math.hypot(dx, dz) > 1e-5) this.heading += wrap(Math.atan2(-dx, -dz) - this.heading) * Math.min(1, dt * 11);
    this.lean = this.steer = 0;
  }
  private ride(dt: number, input: Input) {
    const m = input.move, p = this.pos, ph = this.physics, fx = -Math.sin(this.heading), fz = -Math.cos(this.heading);
    const ahead = ph.floor(p.x + fx * 0.8, p.z + fz * 0.8, p.y + 0.6) ?? p.y, behind = ph.floor(p.x - fx * 0.8, p.z - fz * 0.8, p.y + 0.6) ?? p.y;
    const slope = Math.max(-0.35, Math.min(0.35, (ahead - behind) / 1.6)), top = input.run ? 9.7 : 6.4; let v = this.bikeV;
    this.pedalling = m.y > 0.1 && v < top + 0.5;
    let a = -G * slope * 0.55 - Math.sign(v) * (0.12 + 0.006 * v * v);
    if (m.y > 0.05 && v < top) a += 2.6 * m.y * (1.15 - Math.max(0, v) / top) + G * Math.max(0, slope) * 0.4;
    if (m.y < -0.05) a += v > 0.2 ? 6 * m.y : v > -1.2 ? 1.5 * m.y : 0;
    v += a * dt; if (Math.abs(m.y) < 0.05 && Math.abs(v) < 0.25) v = 0; v = Math.max(-1.3, Math.min(15, v));
    // Tight turns only at low speed: the limit is a comfortable lean of about 25 degrees.
    const limit = Math.min(0.75, Math.atan((G * 0.45 * 1.05) / Math.max(1, v * v))); this.steer += (-m.x * limit - this.steer) * Math.min(1, dt * 6);
    const rate = (v * Math.tan(this.steer)) / 1.05; this.heading += rate * dt; this.lean += (Math.atan((v * rate) / G) - this.lean) * Math.min(1, dt * 6);
    // The camera swings back behind the bicycle once the player stops looking around.
    this.yaw += rate * dt; if (this.sinceLook > 1.2 && Math.abs(v) > 0.5) { this.yaw += wrap(this.heading - this.yaw) * Math.min(1, dt * 2.2); this.pitch += (-0.08 - this.pitch) * Math.min(1, dt); }
    const ox = p.x, oz = p.z; ph.move(p, -Math.sin(this.heading) * v * dt, -Math.cos(this.heading) * v * dt, BIKE_RADIUS);
    if (dt > 0) { const real = Math.hypot(p.x - ox, p.z - oz) / dt; if (real < Math.abs(v) * 0.85) v = Math.sign(v) * real * 0.6; }
    this.bikeV = v;
  }
  private fall(dt: number, input: Input) {
    const p = this.pos, g = this.physics.floor(p.x, p.z, p.y); if (g === null) return;
    if (this.grounded && input.up && this.mode === 'walk') { this.vy = 4.6; this.grounded = false; }
    this.vy -= G * dt; p.y += this.vy * dt;
    // Going downhill stays glued to the slope instead of hopping.
    if (p.y <= g || (this.grounded && p.y - g < (this.mode === 'bike' ? 0.8 : 0.45))) { p.y = g; this.vy = 0; this.grounded = true; } else this.grounded = false;
  }
  private fly(dt: number, input: Input) {
    const m = input.move, p = this.pos, v = input.run ? FLY_FAST : FLY, sin = Math.sin(this.yaw), cos = Math.cos(this.yaw), c = Math.cos(this.pitch);
    p.y += (m.y * Math.sin(this.pitch) * v + ((input.up ? 1 : 0) - (input.down ? 1 : 0)) * v * 0.6) * dt;
    this.physics.move(p, (m.x * cos - m.y * sin * c) * v * dt, (-m.x * sin - m.y * cos * c) * v * dt, 0.6);
    const g = this.physics.floor(p.x, p.z, p.y); p.y = Math.min(900, Math.max(p.y, (g ?? p.y) + 0.2)); this.vy = 0; this.grounded = false; this.heading = this.yaw; this.lean = 0;
  }
  apply(cam: THREE.Camera, dt: number) {
    const p = this.pos, a = this.avatar.root, third = this.view === 'third' && !this.flying; a.visible = third; a.position.copy(p); a.rotation.y = this.heading;
    this.camY += (p.y - this.camY) * (Math.abs(p.y - this.camY) > 3 || this.flying ? 1 : Math.min(1, dt * 14)); cam.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
    if (!third) { cam.position.set(p.x, this.camY + (this.mode === 'bike' ? 1.6 : EYE), p.z); return; }
    const cp = Math.cos(this.pitch), dx = Math.sin(this.yaw) * cp, dy = -Math.sin(this.pitch), dz = Math.cos(this.yaw) * cp, want = this.mode === 'bike' ? 4.8 : 3.7, px = p.x, py = this.camY + 1.65, pz = p.z;
    // Pull the camera in front of whatever is behind the player.
    let d = 0.5; while (d < want && !this.physics.solid(px + dx * (d + 0.35), py + dy * (d + 0.35), pz + dz * (d + 0.35))) d += 0.2;
    this.camDist = d < this.camDist ? d : this.camDist + (d - this.camDist) * Math.min(1, dt * 4);
    cam.position.set(px + dx * this.camDist, py + dy * this.camDist + 0.25, pz + dz * this.camDist); a.visible = this.camDist > 0.9;
  }
}
