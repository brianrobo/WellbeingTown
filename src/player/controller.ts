import * as THREE from 'three';
import type { WorldPhysics } from '../physics/world-physics.ts';
import type { Input } from './input.ts';
import { Avatar } from './avatar.ts';
import { clampTo, faster, gaitSpeed, GAITS, type Gait, type Settings } from './settings.ts';

const RADIUS = 0.35, BIKE_RADIUS = 0.45, EYE = 1.65, G = 9.81, /** A jump of 2.25 m that lasts one second. */ JUMP_G = 18, JUMP = 9, FLY_MAX = 100;
export type Mode = 'walk' | 'bike' | 'fly';
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a)), ease = (t: number) => t * t * (3 - 2 * t);
/** Share of a gap closed after dt at rate k: the same path at every frame rate. */
const part = (k: number, dt: number) => 1 - Math.exp(-k * dt);
interface Trip { from: THREE.Vector3; to: THREE.Vector3; yaw: number; toYaw: number; pitch: number; toPitch: number; t: number; time: number; done: () => void }

export class Player {
  /** Feet position. */
  pos = new THREE.Vector3(); yaw = 0; pitch = 0; mode: Mode = 'walk'; view: 'first' | 'third' = 'third'; speed = 0; grounded = false;
  /** Velocity over the ground (and upwards while flying), m/s. */
  readonly vel = new THREE.Vector3();
  /** Direction the body or bicycle points to. */
  heading = 0;
  readonly avatar = new Avatar();
  /** Height of the ground where no chunk is loaded; set by the page. */
  far: (x: number, z: number) => number = () => 0;
  /** Called when the wheel, a pinch or a key changed a setting or the view. */
  onChange: () => void = () => {};
  /** Set after a teleport until the destination chunk exists. */
  private pending: { snap: boolean; face: boolean | 'house'; y: number | null; waited: number } | null = null; private trip: Trip | null = null;
  private vy = 0; private bikeV = 0; private steer = 0; private lean = 0; private sinceLook = 9; private camDist = 4.5; private camY = 0; private travelled = 0; private pedalling = false; private lift = 0; private dropping = false; /** Seconds for which the bicycle does not steer back into the wall it was just turned from, and the side it was turned to. */ private along = 0; private alongSide = 0; private wide = 0;
  private physics: WorldPhysics; private half: number; settings: Settings;
  constructor(physics: WorldPhysics, half: number, settings: Settings) { this.physics = physics; this.half = half; this.settings = settings; }
  get flying() { return this.mode === 'fly'; }
  get waiting() { return this.pending !== null; }
  get travelling() { return this.trip !== null; }
  /** Current pace on foot, with Shift or the button taken into account. */
  gait(run: boolean): Gait { return run ? faster(this.settings.gait) : this.settings.gait; }
  setMode(m: Mode) {
    if (m === this.mode) return;
    // Taking off rises gently; leaving the air drops quickly and without harm.
    this.lift = m === 'fly' ? 14 : 0; this.dropping = this.mode === 'fly'; this.trip = null;
    if (m === 'bike') { this.heading = this.yaw; this.pitch = Math.min(this.pitch, 0); } this.mode = m; this.bikeV = this.vy = this.steer = this.lean = 0; this.vel.set(0, 0, 0);
  }
  /** With face the view turns to the place from a free spot in front of it; 'house' does so only if the place is a building. y: height of a bridge or roof to stand on. */
  teleport(x: number, z: number, yaw = this.yaw, snap = true, face: boolean | 'house' = false, y: number | null = null) {
    const l = this.half - 5; this.pos.x = Math.max(-l, Math.min(l, x)); this.pos.z = Math.max(-l, Math.min(l, z));
    this.yaw = this.heading = yaw; this.pitch = 0; this.vy = this.bikeV = this.lift = 0; this.trip = null; this.vel.set(0, 0, 0); this.pending = { snap, face, y, waited: 0 };
  }
  /** Out of a wall, a pond or any other tight spot: the nearest free place. */
  unstick() { this.teleport(this.pos.x, this.pos.z); }
  /** Rises to a bird's-eye view with the present place in the middle of the picture. */
  overview() {
    if (this.pending || this.trip) return; const p = this.pos, high = this.flying && p.y > (this.physics.terrain(p.x, p.z) ?? this.far(p.x, p.z)) + 250, back = high ? 0 : 300; this.setMode('fly'); this.lift = 0; const l = this.half - 5, y = Math.max(this.far(p.x, p.z), this.physics.terrain(p.x, p.z) ?? -1e9) + 420;
    const to = new THREE.Vector3(Math.max(-l, Math.min(l, p.x + Math.sin(this.yaw) * back)), Math.max(y, p.y), Math.max(-l, Math.min(l, p.z + Math.cos(this.yaw) * back)));
    this.travel(to, this.yaw, -0.95, 1.1, () => {});
  }
  /** Flies down to a place seen from the air and carries on on foot, on free ground next to it. */
  land(x: number, z: number, done: () => void = () => {}) {
    if (this.pending || this.trip) return; const p = this.pos, d = Math.hypot(x - p.x, z - p.z), yaw = d > 5 ? Math.atan2(-(x - p.x), -(z - p.z)) : this.yaw;
    this.travel(new THREE.Vector3(x, Math.max(this.far(x, z), this.physics.terrain(x, z) ?? -1e9) + 12, z), yaw, -0.2, Math.min(1.6, 0.5 + d / 900), () => { this.mode = 'walk'; this.teleport(x, z, yaw, true, 'house'); done(); });
  }
  private travel(to: THREE.Vector3, toYaw: number, toPitch: number, time: number, done: () => void) { this.trip = { from: this.pos.clone(), to, yaw: this.yaw, toYaw: this.yaw + wrap(toYaw - this.yaw), pitch: this.pitch, toPitch, t: 0, time, done }; this.vel.set(0, 0, 0); }

  update(dt: number, input: Input) {
    const s = this.settings, looked = Math.abs(input.look.x) + Math.abs(input.look.y) > 0.001; this.sinceLook = looked ? 0 : this.sinceLook + dt;
    this.yaw -= input.look.x; this.pitch = Math.max(-1.5, Math.min(1.5, this.pitch - input.look.y)); input.look.x = input.look.y = 0;
    const zoom = input.zoom; input.zoom = 0; if (zoom) this.zoom(zoom);
    const ph = this.physics, p = this.pos;
    if (this.trip) {
      const q = this.trip; q.t = Math.min(1, q.t + dt / q.time); const e = ease(q.t); p.lerpVectors(q.from, q.to, e); this.yaw = this.heading = q.yaw + (q.toYaw - q.yaw) * e; this.pitch = q.pitch + (q.toPitch - q.pitch) * e; this.speed = 0;
      if (q.t >= 1) { this.trip = null; q.done(); } return;
    }
    if (this.pending) {
      // Houses at the edge belong to the next chunk, so the surroundings must be there too; if one of them fails to load, go on without it.
      this.pending.waited += dt; if (!ph.ready(p.x, p.z) || ((this.pending.snap || this.pending.face) && this.pending.waited < 6 && !ph.readyAround(p.x, p.z))) return;
      const { y } = this.pending, up = y === null ? null : ph.floor(p.x, p.z, y + 0.3), kept = up !== null && up > ph.terrain(p.x, p.z)! + 0.5 && Math.abs(up - y!) < 1 && !ph.blocked(p.x, p.z, up, RADIUS), house = this.pending.face === 'house' ? ph.indoors(p.x, p.z) : this.pending.face, v = house && !this.flying ? ph.viewSpot(p.x, p.z, RADIUS) : null;
      if (v) { p.x = v.x; p.z = v.z; this.yaw = this.heading = v.yaw; this.pitch = 0.1; }
      else if (this.pending.snap && !kept) { const f = ph.findFree(p.x, p.z, RADIUS); p.x = f.x; p.z = f.z; }
      p.y = kept ? up! : ph.terrain(p.x, p.z)! + (this.flying ? 40 : 0); this.camY = p.y; this.pending = null; this.dropping = false;
    }
    const ox = p.x, oy = p.y, oz = p.z;
    if (this.mode === 'fly') this.fly(dt, input); else { if (this.mode === 'bike') this.ride(dt, input); else this.walk(dt, input, s); this.fall(dt, input); }
    input.hop = false;
    this.travelled = Math.hypot(p.x - ox, p.z - oz);
    if (dt > 0) this.speed += (Math.hypot(p.x - ox, this.flying ? p.y - oy : 0, p.z - oz) / dt - this.speed) * part(10, dt);
    this.avatar.update(dt, this.mode, this.speed, this.travelled * (this.bikeV < 0 ? -1 : 1), this.grounded, this.steer, this.lean, this.pedalling);
  }
  /** Wheel and pinch: flying speed in the air, otherwise the camera distance, all the way in to first person. */
  private zoom(k: number) {
    const s = this.settings;
    if (this.flying) s.fly = clampTo('fly', s.fly * Math.exp(-k));
    else if (this.view === 'first') { if (k > 0.02) { this.view = 'third'; s.distance = 2; } else return; }
    else { const d = s.distance * Math.exp(k); if (d < 1.55) { this.view = 'first'; s.distance = 2; } else s.distance = clampTo('distance', d); }
    this.onChange();
  }
  private walk(dt: number, input: Input, s: Settings) {
    const m = input.move, sin = Math.sin(this.yaw), cos = Math.cos(this.yaw), push = Math.hypot(m.x, m.y), v = gaitSpeed(s, this.gait(input.run)), u = this.vel;
    // yaw 0 looks to -z (north). Speed builds up and dies away within a few steps; in the air there is little control.
    const k = part(this.grounded ? (push > 0 ? 9 : 14) : 2.5, dt), tx = (m.x * cos - m.y * sin) * v, tz = (-m.x * sin - m.y * cos) * v, x0 = u.x, z0 = u.z, p = this.pos;
    u.x += (tx - u.x) * k; u.z += (tz - u.z) * k; if (!push && Math.hypot(u.x, u.z) < 0.05) u.x = u.z = 0;
    const dx = ((x0 + u.x) / 2) * dt, dz = ((z0 + u.z) / 2) * dt, ox = p.x, oz = p.z, now = Math.hypot(u.x, u.z);
    this.physics.move(p, dx, dz, RADIUS);
    if (dt > 0) { const real = Math.hypot(p.x - ox, p.z - oz) / dt, want = Math.hypot(dx, dz) / dt; if (want > 0.5 && real < want * 0.8) { const q = (p.x - ox) / dt, r = (p.z - oz) / dt; u.x = q; u.z = r; } }
    if (this.view === 'first') this.heading = this.yaw; else if (push > 0 && now > 0.2) this.heading += wrap(Math.atan2(-u.x, -u.z) - this.heading) * part(12, dt);
    // One thumb is enough: pushing the stick sideways also brings the view round.
    if (input.sticking && s.follow && this.sinceLook > 0.5) this.yaw -= m.x * 1.1 * dt;
    this.lean = this.steer = 0;
  }
  private ride(dt: number, input: Input) {
    const m = input.move, p = this.pos, ph = this.physics, fx = -Math.sin(this.heading), fz = -Math.cos(this.heading);
    const ahead = ph.floor(p.x + fx * 0.8, p.z + fz * 0.8, p.y + 0.6) ?? p.y, behind = ph.floor(p.x - fx * 0.8, p.z - fz * 0.8, p.y + 0.6) ?? p.y;
    const slope = Math.max(-0.35, Math.min(0.35, (ahead - behind) / 1.6)), top = input.run ? 20 : 12; let v = this.bikeV;
    this.pedalling = m.y > 0.1 && v < top + 0.5;
    let a = -G * slope * 0.55 - Math.sign(v) * (0.12 + 0.002 * v * v + (Math.abs(m.y) < 0.05 ? 0.8 : 0));
    if (m.y > 0.05 && v < top) a += 5 * m.y * (1.15 - Math.max(0, v) / top) + G * Math.max(0, slope) * 0.4;
    if (m.y < -0.05) a += v > 0.2 ? 10 * m.y : v > -1.2 ? 1.5 * m.y : 0;
    v += a * dt; if (Math.abs(m.y) < 0.05 && Math.abs(v) < 0.25) v = 0; v = Math.max(-1.3, Math.min(24, v));
    // Tight turns only at low speed: the limit is a sporty lean of about 42 degrees.
    const limit = Math.min(0.75, Math.atan((G * 0.9 * 1.05) / Math.max(1, v * v))); this.steer += (-m.x * limit - this.steer) * Math.min(1, dt * 6);
    // Near a standstill it turns on the spot, so nobody has to back out of a corner.
    let rate = Math.abs(v) < 1.5 ? -m.x * 1.4 * (v < -0.2 ? -1 : 1) : (v * Math.tan(this.steer)) / 1.05; this.along -= dt; if (this.along > 0 && rate * this.alongSide < 0) rate = 0;
    this.heading += rate * dt; this.lean += (Math.atan((v * rate) / G) - this.lean) * Math.min(1, dt * 6);
    // The camera swings back behind the bicycle once the player stops looking around.
    this.yaw += rate * dt; if (this.sinceLook > 1.2 && Math.abs(v) > 0.5) { this.yaw += wrap(this.heading - this.yaw) * Math.min(1, dt * 2.2); this.pitch += (-0.08 - this.pitch) * Math.min(1, dt); }
    const ox = p.x, oz = p.z; ph.move(p, -Math.sin(this.heading) * v * dt, -Math.cos(this.heading) * v * dt, BIKE_RADIUS);
    if (dt > 0) { const real = Math.hypot(p.x - ox, p.z - oz) / dt; if (real < Math.abs(v) * 0.85) { if (v > 0 && m.y > 0.05) { const t = this.wayOn(this.along > 0 ? this.alongSide : -m.x); this.along = 0.3; this.alongSide = Math.sign(t); this.heading += Math.max(-4 * dt, Math.min(4 * dt, t)); this.yaw += Math.max(-4 * dt, Math.min(4 * dt, t)); v = Math.max(real, Math.min(v, 3)); } else v = Math.sign(v) * real; } }
    this.bikeV = v; this.vel.set((p.x - ox) / (dt || 1), 0, (p.z - oz) / (dt || 1));
  }
  /** The smallest turn that leads the bicycle along a wall instead of into it, to the side of the handlebar first. */
  private wayOn(side: number) {
    const p = this.pos, s = side < 0 ? -1 : 1;
    for (let a = 0.15; a < 3; a += 0.15) for (const t of [s * a, -s * a]) if (!this.physics.blocked(p.x - Math.sin(this.heading + t) * 0.8, p.z - Math.cos(this.heading + t) * 0.8, p.y, BIKE_RADIUS, true)) return t;
    return Math.PI;
  }
  private fall(dt: number, input: Input) {
    const p = this.pos, g = this.physics.floor(p.x, p.z, p.y); if (g === null) return;
    if (this.grounded && (input.up || input.hop) && this.mode === 'walk') { this.vy = JUMP; this.grounded = false; }
    // The head meets the underside of a bridge, so nobody jumps through it and ends on top: 1.7 m of body and the thickness of the deck.
    if (this.vy > 0 && this.physics.floor(p.x, p.z, p.y, 2)! > g) this.vy = 0;
    const v0 = this.vy; this.vy = Math.max(-90, this.vy - (this.dropping ? 45 : JUMP_G) * dt); p.y += ((v0 + this.vy) / 2) * dt;
    // Going downhill stays glued to the slope instead of hopping; off a ledge, roof or bridge one falls and carries on.
    if (p.y <= g || (this.grounded && p.y - g < Math.max(0.2, this.travelled * 0.6))) { p.y = g; this.vy = 0; this.grounded = true; this.dropping = false; } else this.grounded = false;
  }
  private fly(dt: number, input: Input) {
    const m = input.move, p = this.pos, u = this.vel, v = Math.min(FLY_MAX, this.settings.fly * (input.run ? 2 : 1)), sin = Math.sin(this.yaw), cos = Math.cos(this.yaw), c = Math.cos(this.pitch), k = part(6, dt);
    const tx = (m.x * cos - m.y * sin * c) * v, ty = m.y * Math.sin(this.pitch) * v + ((input.up ? 1 : 0) - (input.down ? 1 : 0)) * v * 0.6, tz = (-m.x * sin - m.y * cos * c) * v, x0 = u.x, y0 = u.y, z0 = u.z;
    u.x += (tx - u.x) * k; u.y += (ty - u.y) * k; u.z += (tz - u.z) * k; if (!m.x && !m.y && !input.up && !input.down && u.length() < 0.1) u.set(0, 0, 0);
    const rise = this.lift * part(3, dt); this.lift -= rise; if (this.lift < 0.05) this.lift = 0;
    // In steps lower than the height from which a roof still carries, so that a dive ends on it and not inside.
    const dx = ((x0 + u.x) / 2) * dt, dy = ((y0 + u.y) / 2) * dt + rise, dz = ((z0 + u.z) / 2) * dt, n = Math.max(1, Math.ceil(Math.abs(dy) / 0.3));
    for (let i = 0; i < n; i++) { this.physics.move(p, dx / n, dz / n, 0.6); p.y += dy / n; p.y = Math.min(900, Math.max(p.y, (this.physics.floor(p.x, p.z, p.y) ?? p.y) + 0.2)); }
    this.vy = 0; this.grounded = false; this.heading = this.yaw; this.lean = 0;
  }
  /** Slower or faster by one step; in the air by a third. */
  pace(step: 1 | -1) {
    const s = this.settings; if (this.flying) s.fly = clampTo('fly', s.fly * (step > 0 ? 4 / 3 : 3 / 4)); else s.gait = GAITS[Math.max(0, Math.min(GAITS.length - 1, GAITS.indexOf(s.gait) + step))]; this.onChange();
  }
  apply(cam: THREE.PerspectiveCamera, dt: number) {
    const p = this.pos, s = this.settings, a = this.avatar.root, third = this.view === 'third' && !this.flying; a.visible = third && s.avatar; a.position.copy(p); a.rotation.y = this.heading;
    this.camY += (p.y - this.camY) * (Math.abs(p.y - this.camY) > 3 || this.flying ? 1 : part(16, dt)); cam.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
    // A slightly wider picture at high speed on foot.
    this.wide += ((this.flying ? 0 : Math.max(0, Math.min(8, (this.speed - 7) * 0.5))) - this.wide) * part(4, dt); const fov = s.fov + this.wide; if (Math.abs(cam.fov - fov) > 0.02) { cam.fov = fov; cam.updateProjectionMatrix(); }
    if (!third) { cam.position.set(p.x, this.camY + (this.mode === 'bike' ? 1.6 : EYE), p.z); return; }
    const cp = Math.cos(this.pitch), dx = Math.sin(this.yaw) * cp, dy = -Math.sin(this.pitch), dz = Math.cos(this.yaw) * cp, want = this.mode === 'bike' ? Math.max(4.8, s.distance) : s.distance, px = p.x, py = this.camY + s.height, pz = p.z;
    // Pull the camera in front of whatever is behind the player.
    let d = 0; while (d < want && !this.physics.solid(px + dx * (d + 0.35), py + dy * (d + 0.35), pz + dz * (d + 0.35))) d += 0.2;
    d = Math.min(d, want); this.camDist = d < this.camDist ? Math.max(d, this.camDist - Math.max(0, this.camDist - d) * (d < want - 0.2 ? 1 : part(10, dt))) : this.camDist + (d - this.camDist) * part(5, dt);
    cam.position.set(px + dx * this.camDist, py + dy * this.camDist, pz + dz * this.camDist); a.visible = s.avatar && this.camDist > 0.9;
  }
}
