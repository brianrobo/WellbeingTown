import * as THREE from 'three';
import { sunPosition } from './sun.ts';
import { plainSurfaces, surface } from './surface.ts';

const mix = (a: number, b: number, t: number) => new THREE.Color(a).lerp(new THREE.Color(b), t);
const smooth = (a: number, b: number, v: number) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

export class Environment {
  readonly sun = new THREE.DirectionalLight(0xffffff, 3);
  readonly sky: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  /** 0 by day, 1 at night: drives windows and lamps. */
  night = 0;
  private hemi = new THREE.HemisphereLight(0xffffff, 0x8a8468, 1); private dir = new THREE.Vector3(0, 1, 0); private day = 135; private hour = 10; private cloud = -1; private fogK = -1;
  private scene: THREE.Scene; private site: { lat: number; lon: number; utcOffset: number };
  constructor(scene: THREE.Scene, site: { lat: number; lon: number; utcOffset: number }) {
    this.scene = scene; this.site = site; const c = () => ({ value: new THREE.Color() });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 24), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
      uniforms: { top: c(), low: c(), glow: c(), lit: c(), shade: c(), sun: { value: this.dir }, cloud: { value: 0 }, haze: { value: 0 }, night: { value: 0 }, t: surface.uTime },
      vertexShader: 'varying vec3 d; void main(){ d=position; vec4 p=projectionMatrix*mat4(mat3(modelViewMatrix))*vec4(position,1.); gl_Position=p.xyww; }',
      fragmentShader: `${plainSurfaces.on ? '#define PLAIN' : ''}
        uniform vec3 top,low,glow,lit,shade,sun; uniform float cloud,haze,night,t; varying vec3 d;
        float h(vec2 p){ p=fract(p*vec2(.1031,.1030)); p+=dot(p,p.yx+33.33); return fract((p.x+p.y)*p.x*37.); }
        float n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
        float fbm(vec2 p){ float a=.5,s=0.; for(int i=0;i<5;i++){ s+=a*n(p); p=p*2.03+vec2(17.,9.); a*=.5; } return s; }
        void main(){ vec3 v=normalize(d); float up=max(v.y,0.); vec3 c=mix(low,top,pow(up,.45)); float s=max(dot(v,sun),0.);
          if(night>.05&&up>.02){ vec2 g=v.xz/(v.y+.35)*95.; vec2 q=floor(g); float r=h(q+7.); c+=vec3(.9,.95,1.)*step(.985,r)*smoothstep(.34,.0,length(fract(g)-.5))*night*smoothstep(.02,.3,up)*(1.-cloud)*.9; }
          c+=glow*(pow(s,8.)*.35*(1.-up)+pow(s,900.)*4.)*(1.-cloud*.9);
          #ifdef PLAIN
          c=mix(c,lit,cloud*.7);
          #else
          vec2 uv=v.xz/(v.y+.18)*1.15+vec2(t*.006,t*.002); float f=fbm(uv+fbm(uv*1.7)*.45), e=mix(.66,.18,cloud), m=smoothstep(e,e+.28,f)*smoothstep(.0,.16,up);
          float th=smoothstep(e,e+.5,fbm(uv+sun.xz*.12)); c=mix(c,mix(lit,shade,th*.75+cloud*.2)+glow*pow(s,6.)*.25*(1.-cloud),m*.92);
          #endif
          c=mix(c,low,haze*(1.-.55*up)); gl_FragColor=vec4(c,1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    this.sky.frustumCulled = false; this.sky.renderOrder = -10; this.sun.castShadow = true;
    const cam = this.sun.shadow.camera; cam.left = cam.bottom = -130; cam.right = cam.top = 130; cam.near = 10; cam.far = 900;
    this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.25;
    scene.fog = new THREE.FogExp2(0xffffff, 0.00016); scene.add(this.sky, this.sun, this.sun.target, this.hemi);
  }
  setShadowSize(px: number) { this.sun.castShadow = px > 0; if (px) { this.sun.shadow.mapSize.set(px, px); this.sun.shadow.map?.dispose(); this.sun.shadow.map = null; } }
  setTime(dayOfYear: number, hour: number) { this.day = dayOfYear; this.hour = hour; this.relight(); }
  setAir(cloud: number, fog: number) { if (Math.abs(cloud - this.cloud) < 1e-3 && Math.abs(fog - this.fogK) < 1e-6) return; this.cloud = cloud; this.fogK = fog; this.relight(); }
  private relight() {
    const s = sunPosition(this.site.lat, this.site.lon, this.site.utcOffset, this.day, this.hour), e = s.elevation, k = Math.max(0, this.cloud), grey = smooth(0.3, 1, k), haze = smooth(0.0004, 0.009, this.fogK);
    const day = smooth(-5, 12, e), gold = smooth(-9, 1, e) * (1 - smooth(4, 22, e)) * (1 - 0.8 * grey);
    this.night = surface.uNight.value = Math.max(1 - smooth(-5, 3, e), grey * 0.25 * (1 - smooth(5, 30, e)));
    const low = mix(0x0d1524, 0xc3d6e4, day).lerp(new THREE.Color(0xf0a56a), gold * 0.75).lerp(mix(0x141a24, 0xb4bcc2, day), grey * 0.9), u = this.sky.material.uniforms;
    u.top.value.copy(mix(0x050a16, 0x3f7fc4, day).lerp(new THREE.Color(0x4b5f92), gold * 0.5).lerp(mix(0x0c1119, 0x8b979f, day), grey * 0.85)); u.low.value.copy(low);
    u.glow.value.copy(mix(0xffe9c8, 0xff8a3c, gold)).multiplyScalar(smooth(-6, 0, e)); u.cloud.value = k; u.haze.value = haze; u.night.value = 1 - smooth(-9, -3, e);
    u.lit.value.copy(mix(0x1a2130, 0xf4f6f7, day).lerp(new THREE.Color(0xffb98a), gold * 0.7).lerp(mix(0x181d27, 0xb9c0c5, day), grey * 0.8)); u.shade.value.copy(mix(0x0b0f17, 0x9ba8b3, day).lerp(new THREE.Color(0x8a6474), gold * 0.6));
    const f = this.scene.fog as THREE.FogExp2; f.color.copy(low); f.density = this.fogK > 0 ? this.fogK : 0.00016; surface.uSkyCol.value.copy(low).lerp(u.top.value, 0.35);
    if (e > -1) { this.dir.set(s.x, Math.max(0.03, s.y), s.z).normalize(); this.sun.color.copy(mix(0xffffff, 0xffa765, gold)); this.sun.intensity = (3.1 * smooth(-1, 12, e) + 0.35 * gold) * (1 - 0.88 * grey); }
    else { this.dir.set(s.x, s.y, s.z); this.sun.color.set(0x9db4e0); this.sun.intensity = 0.55 * (1 - 0.6 * grey); }
    this.hemi.color.copy(mix(0x5a6d94, 0xd9e8f7, day).lerp(mix(0x5c6884, 0xdfe4e8, day), grey)); this.hemi.groundColor.copy(mix(0x33343c, 0x8f8a70, day)); this.hemi.intensity = 2.8 - 1.2 * day + 0.2 * gold + 0.55 * grey * day;
  }
  update(focus: THREE.Vector3, camera: THREE.Camera) {
    this.sky.position.copy(camera.position);
    // By night the light is a fixed moon, not the sun below the horizon.
    const d = this.dir.y > 0.02 ? this.dir : new THREE.Vector3(0.4, 0.8, 0.45).normalize();
    // Whole-texel steps keep shadow edges from crawling while walking.
    const step = 260 / this.sun.shadow.mapSize.x, q = (v: number) => Math.round(v / step) * step;
    this.sun.target.position.set(q(focus.x), q(focus.y), q(focus.z)); this.sun.position.copy(this.sun.target.position).addScaledVector(d, 420);
  }
}
