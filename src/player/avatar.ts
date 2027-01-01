/** The player's visible body and bicycle. Every limb is a stretched capsule posed from joint positions. */
import * as THREE from 'three';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0), tmp = new THREE.Vector3();
const lambert = (color: number) => new THREE.MeshLambertMaterial({ color });
function bone(m: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3) {
  tmp.subVectors(b, a); const l = tmp.length() || 1e-4;
  m.position.copy(a).addScaledVector(tmp, 0.5); m.quaternion.setFromUnitVectors(UP, tmp.divideScalar(l)); m.scale.y = l;
}
/** Middle joint of a two-part limb; bend points to where the joint should go. */
function joint(a: THREE.Vector3, b: THREE.Vector3, l1: number, l2: number, bend: THREE.Vector3) {
  const d = b.clone().sub(a), L = Math.min(d.length(), l1 + l2 - 1e-3); d.normalize();
  const x = (l1 * l1 - l2 * l2 + L * L) / (2 * L), h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
  return a.clone().addScaledVector(d, x).addScaledVector(bend.clone().addScaledVector(d, -bend.dot(d)).normalize(), h);
}
const FWD = V(0, 0, -1), BACK = V(0, -0.3, 1);

export class Avatar {
  readonly root = new THREE.Group();
  private bike = new THREE.Group(); private wheels: THREE.Object3D[] = []; private crank = new THREE.Group(); private fork = new THREE.Group();
  private parts: Record<string, THREE.Mesh> = {}; private head = new THREE.Group(); private phase = 0;
  constructor() {
    const cyl = (r1: number, r2 = r1) => new THREE.CylinderGeometry(r1, r2, 1, 8);
    const jacket = lambert(0x2f5d8a), trousers = lambert(0x3a3d45), skin = lambert(0xd9a884), shoe = lambert(0xe6e3dc), hair = lambert(0x2a211c);
    const add = (n: string, g: THREE.BufferGeometry, m: THREE.Material) => { const o = new THREE.Mesh(g, m); o.castShadow = true; this.parts[n] = o; this.root.add(o); };
    add('torso', cyl(0.2, 0.155), jacket); add('hips', new THREE.SphereGeometry(0.148, 12, 10), trousers);
    for (const s of ['L', 'R']) {
      add('thigh' + s, cyl(0.065, 0.09), trousers); add('shin' + s, cyl(0.045, 0.062), trousers); add('foot' + s, new THREE.BoxGeometry(0.095, 0.075, 0.25), shoe);
      add('arm' + s, cyl(0.05, 0.06), jacket); add('fore' + s, cyl(0.04, 0.048), jacket); add('hand' + s, new THREE.SphereGeometry(0.05, 8, 6), skin);
    }
    const face = new THREE.Mesh(new THREE.SphereGeometry(0.115, 14, 12).scale(0.92, 1.12, 1), skin), cap = new THREE.Mesh(new THREE.SphereGeometry(0.125, 14, 10, 0, Math.PI * 2, 0, 1.75).scale(0.95, 1.1, 1.03), hair);
    cap.rotation.x = 0.35; cap.position.set(0, 0.015, 0.012);
    const neck = new THREE.Mesh(cyl(0.05).scale(1, 0.12, 1), skin); neck.position.y = -0.13; this.head.add(face, cap, neck);
    this.head.traverse(o => { o.castShadow = true; }); this.root.add(this.head);
    this.buildBike(); this.root.add(this.bike);
  }
  private buildBike() {
    const frame = lambert(0xc4452f), dark = lambert(0x24272a), metal = lambert(0xaab0b4);
    const tube = (to: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3, r: number, m: THREE.Material) => { const o = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 1, 7), m); bone(o, a, b); o.castShadow = true; to.add(o); };
    const seat = V(0, 0.86, 0.2), bb = V(0, 0.3, 0.06), headT = V(0, 0.82, -0.36), headB = V(0, 0.66, -0.4), rear = V(0, 0.34, 0.52), front = V(0, 0.34, -0.54);
    tube(this.bike, seat, bb, 0.018, frame); tube(this.bike, bb, headB, 0.021, frame); tube(this.bike, V(0, 0.77, 0.17), headT, 0.018, frame);
    for (const x of [-0.05, 0.05]) { tube(this.bike, V(x, 0.34, 0.52), bb, 0.01, frame); tube(this.bike, V(x, 0.34, 0.52), V(0, 0.76, 0.17), 0.009, frame); }
    const saddle = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.05, 0.25), dark); saddle.position.copy(seat).y += 0.03; this.bike.add(saddle);
    this.fork.position.copy(headB); const f = (v: THREE.Vector3) => v.clone().sub(headB);
    for (const x of [-0.05, 0.05]) tube(this.fork, V(x, 0, 0), f(V(x, 0.34, -0.54)), 0.012, frame);
    tube(this.fork, V(0, 0, 0), f(V(0, 0.98, -0.32)), 0.014, metal); tube(this.fork, f(V(-0.28, 1, -0.33)), f(V(0.28, 1, -0.33)), 0.013, dark); this.bike.add(this.fork);
    const wheel = (at: THREE.Vector3, to: THREE.Object3D) => {
      const g = new THREE.Group(); g.position.copy(at);
      g.add(new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.02, 6, 28).rotateY(Math.PI / 2), dark));
      for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI; tube(g, V(0, Math.sin(a) * 0.31, Math.cos(a) * 0.31), V(0, -Math.sin(a) * 0.31, -Math.cos(a) * 0.31), 0.003, metal); }
      g.traverse(o => { o.castShadow = true; }); to.add(g); this.wheels.push(g);
    };
    wheel(rear, this.bike); wheel(f(front), this.fork);
    this.crank.position.copy(bb); tube(this.crank, V(0.07, 0, 0), V(0.07, -0.17, 0), 0.01, metal); tube(this.crank, V(-0.07, 0, 0), V(-0.07, 0.17, 0), 0.01, metal);
    this.crank.add(new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.01, 18).rotateZ(Math.PI / 2), metal)); this.bike.add(this.crank);
  }
  /** dist: metres travelled this frame; steer and lean in radians. */
  update(dt: number, mode: 'walk' | 'bike' | 'fly', speed: number, dist: number, grounded: boolean, steer: number, lean: number, pedalling: boolean) {
    const p = this.parts; this.bike.visible = mode === 'bike'; this.root.rotation.z = lean;
    let hip: THREE.Vector3, chest: THREE.Vector3; const feet: THREE.Vector3[] = [], hands: THREE.Vector3[] = [];
    if (mode === 'bike') {
      for (const w of this.wheels) w.rotation.x -= dist / 0.34;
      if (pedalling) this.phase += dist / 1.05;
      this.crank.rotation.x = -this.phase; this.fork.rotation.y = steer;
      hip = V(0, 0.96, 0.17); chest = V(0, 1.42, -0.12);
      for (const s of [-1, 1]) {
        const a = -this.phase + (s < 0 ? Math.PI : 0); feet.push(V(s * 0.11, 0.3 - Math.cos(a) * 0.17 + 0.05, 0.06 - Math.sin(a) * 0.17));
        hands.push(V(s * 0.25 + Math.sin(steer) * 0.08, 1.02, -0.32 - s * Math.sin(steer) * -0.25));
      }
    } else {
      const run = Math.min(1, Math.max(0, (speed - 2.6) / 2.5)), fast = Math.min(1, Math.max(0, (speed - 5) / 10)), amp = mode === 'fly' ? 0 : Math.min(1, speed / 1.2), stride = (0.3 + 0.2 * run + 0.12 * fast) * amp;
      // Strides grow with speed so that the legs never blur.
      this.phase += dist / (0.42 + 0.26 * run + 0.055 * Math.max(0, speed - 5)) * (amp ? 1 : 0); if (!amp) this.phase = 0;
      const air = !grounded || mode === 'fly', bob = Math.abs(Math.cos(this.phase)) * 0.035 * amp;
      hip = V(0, 0.91 + bob - 0.03 * run - 0.02, 0); chest = V(0, 1.42 + bob - 0.04 * run, -0.05 - (0.13 * run + 0.12 * fast) * amp);
      for (const s of [-1, 1]) {
        const a = this.phase + (s < 0 ? Math.PI : 0);
        feet.push(air ? V(s * 0.1, 0.12 + (s < 0 ? 0.12 : 0), 0.1) : V(s * 0.1, 0.06 + Math.max(0, Math.cos(a)) * (0.09 + 0.22 * run) * amp, -Math.sin(a) * stride));
        const sw = Math.sin(a) * amp; hands.push(V(s * (0.27 - 0.03 * run), 0.92 + 0.22 * run + Math.abs(sw) * 0.06, chest.z + sw * (0.22 + 0.1 * run) - 0.04 - 0.12 * run));
      }
    }
    p.hips.position.copy(hip); bone(p.torso, hip, chest);
    ['L', 'R'].forEach((n, i) => {
      const s = i ? 1 : -1, h = hip.clone().add(V(s * 0.09, -0.02, 0)), ankle = feet[i].clone().add(V(0, 0.05, 0.05)), k = joint(h, ankle, 0.44, 0.44, FWD);
      bone(p['thigh' + n], k, h); bone(p['shin' + n], ankle, k); p['foot' + n].position.copy(feet[i]).add(V(0, -0.02, -0.02));
      const sh = chest.clone().add(V(s * 0.21, -0.03, 0)), e = joint(sh, hands[i], 0.29, 0.28, BACK);
      bone(p['arm' + n], e, sh); bone(p['fore' + n], hands[i], e); p['hand' + n].position.copy(hands[i]);
    });
    this.head.position.copy(chest).add(V(0, 0.24, -0.03)); void dt;
  }
}
