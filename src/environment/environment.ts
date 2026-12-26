import * as THREE from 'three';
import { sunPosition } from './sun.ts';

const mix = (a: number, b: number, t: number) => new THREE.Color(a).lerp(new THREE.Color(b), t);
const smooth = (a: number, b: number, v: number) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

export class Environment {
  readonly sun = new THREE.DirectionalLight(0xffffff, 3);
  readonly sky: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  /** 0 by day, 1 at night: drives windows and lamps. */
  night = 0;
  private hemi = new THREE.HemisphereLight(0xffffff, 0x8a8468, 1);
  private dir = new THREE.Vector3(0, 1, 0);
  private scene: THREE.Scene; private site: { lat: number; lon: number; utcOffset: number };
  constructor(scene: THREE.Scene, site: { lat: number; lon: number; utcOffset: number }) {
    this.scene = scene; this.site = site;
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
      uniforms: { top: { value: new THREE.Color() }, low: { value: new THREE.Color() }, glow: { value: new THREE.Color() }, sun: { value: this.dir } },
      vertexShader: 'varying vec3 d; void main(){ d=position; vec4 p=projectionMatrix*mat4(mat3(modelViewMatrix))*vec4(position,1.); gl_Position=p.xyww; }',
      fragmentShader: `uniform vec3 top,low,glow,sun; varying vec3 d; void main(){ vec3 n=normalize(d); float h=max(n.y,0.);
        vec3 c=mix(low,top,pow(h,.45)); float s=max(dot(n,sun),0.); c+=glow*(pow(s,8.)*.35*(1.-h)+pow(s,700.)*3.);
        gl_FragColor=vec4(c,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    }));
    this.sky.frustumCulled = false; this.sky.renderOrder = -10;
    this.sun.castShadow = true;
    const cam = this.sun.shadow.camera; cam.left = cam.bottom = -130; cam.right = cam.top = 130; cam.near = 10; cam.far = 900;
    this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.25;
    scene.fog = new THREE.FogExp2(0xffffff, 0.00016);
    scene.add(this.sky, this.sun, this.sun.target, this.hemi);
  }
  setShadowSize(px: number) {
    this.sun.castShadow = px > 0;
    if (px) { this.sun.shadow.mapSize.set(px, px); this.sun.shadow.map?.dispose(); this.sun.shadow.map = null; }
  }
  setTime(dayOfYear: number, hour: number) {
    const s = sunPosition(this.site.lat, this.site.lon, this.site.utcOffset, dayOfYear, hour), e = s.elevation;
    const day = smooth(-5, 12, e), gold = smooth(-9, 1, e) * (1 - smooth(4, 22, e));
    this.night = 1 - smooth(-5, 3, e);
    const low = mix(0x0d1524, 0xc3d6e4, day).lerp(new THREE.Color(0xf0a56a), gold * 0.75), u = this.sky.material.uniforms;
    u.top.value.copy(mix(0x050a16, 0x3f7fc4, day).lerp(new THREE.Color(0x4b5f92), gold * 0.5)); u.low.value.copy(low);
    u.glow.value.copy(mix(0xffe9c8, 0xff8a3c, gold)).multiplyScalar(smooth(-6, 0, e));
    (this.scene.fog as THREE.FogExp2).color.copy(low);
    if (e > -1) { this.dir.set(s.x, Math.max(0.03, s.y), s.z).normalize(); this.sun.color.copy(mix(0xffffff, 0xffa765, gold)); this.sun.intensity = 3.1 * smooth(-1, 12, e) + 0.35 * gold; }
    else { this.dir.set(s.x, s.y, s.z); this.sun.color.set(0x9db4e0); this.sun.intensity = 0.28; }
    this.hemi.color.copy(mix(0x31415f, 0xd9e8f7, day)); this.hemi.groundColor.copy(mix(0x15171c, 0x8f8a70, day));
    this.hemi.intensity = 1.7 - 0.1 * day + 0.2 * gold;
  }
  update(focus: THREE.Vector3, camera: THREE.Camera) {
    this.sky.position.copy(camera.position);
    // By night the light is a fixed moon, not the sun below the horizon.
    const d = this.dir.y > 0.02 ? this.dir : new THREE.Vector3(0.4, 0.8, 0.45).normalize();
    // Whole-texel steps keep shadow edges from crawling while walking.
    const step = 260 / this.sun.shadow.mapSize.x, q = (v: number) => Math.round(v / step) * step;
    this.sun.target.position.set(q(focus.x), q(focus.y), q(focus.z));
    this.sun.position.copy(this.sun.target.position).addScaledVector(d, 420);
  }
}
