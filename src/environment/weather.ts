import * as THREE from 'three';
import { surface } from './surface.ts';

export type WeatherKind = 'clear' | 'cloudy' | 'rain' | 'snow' | 'fog';
interface Look { cloud: number; fog: number; rain: number; flakes: number; wet: number; snow: number }
const LOOK: Record<WeatherKind, Look> = {
  clear: { cloud: 0.22, fog: 0.00016, rain: 0, flakes: 0, wet: 0, snow: 0 },
  cloudy: { cloud: 0.85, fog: 0.0003, rain: 0, flakes: 0, wet: 0, snow: 0 },
  rain: { cloud: 1, fog: 0.0013, rain: 1, flakes: 0, wet: 1, snow: 0 },
  snow: { cloud: 0.95, fog: 0.0022, rain: 0, flakes: 1, wet: 0.15, snow: 1 },
  fog: { cloud: 0.8, fog: 0.011, rain: 0, flakes: 0, wet: 0.25, snow: 0 },
};
const BOX = 36;
/** Precipitation lives in a box that wraps around the camera, animated entirely on the GPU. */
function particles(count: number, rain: boolean) {
  const verts = rain ? 2 : 1, base = new Float32Array(count * verts * 3), end = new Float32Array(count * verts);
  for (let i = 0; i < count; i++) { const p = [Math.random() * BOX, Math.random() * BOX, Math.random() * BOX]; for (let v = 0; v < verts; v++) { base.set(p, (i * verts + v) * 3); end[i * verts + v] = v; } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(base, 3)); g.setAttribute('end', new THREE.BufferAttribute(end, 1));
  const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { t: surface.uTime, k: { value: 0 }, light: { value: 1 }, px: { value: 1 } },
    vertexShader: `attribute float end; uniform float t,k,px; varying float a;
      void main(){ vec3 v=${rain ? 'vec3(1.6,-15.,.7)' : 'vec3(.5,-1.25,.3)'}; vec3 p=position+v*t; ${rain ? '' : 'p.xz+=vec2(sin(t*1.1+position.y*3.),cos(t*.9+position.x*3.))*.35;'}
        p=mod(p-cameraPosition,${BOX}.)-${BOX / 2}.+cameraPosition; ${rain ? 'p-=v*end*.035;' : ''}
        vec4 q=viewMatrix*vec4(p,1.); gl_Position=projectionMatrix*q; float d=-q.z; a=k*smoothstep(${BOX / 2}.,${BOX / 4}.,length(q.xyz))*smoothstep(.4,1.5,d);
        gl_PointSize=clamp(px*${rain ? '1.' : '.045'}/max(d,.3),1.5,14.); }`,
    fragmentShader: `uniform float light; varying float a; void main(){ ${rain ? 'gl_FragColor=vec4(vec3(.72,.78,.85)*light,a*.42);' : 'float r=length(gl_PointCoord-.5); if(r>.5) discard; gl_FragColor=vec4(vec3(light),a*smoothstep(.5,.2,r)*.95);'} }` });
  const o = rain ? new THREE.LineSegments(g, m) : new THREE.Points(g, m); o.frustumCulled = false; o.visible = false; o.renderOrder = 5; return o as THREE.Object3D & { material: THREE.ShaderMaterial };
}

export class Weather {
  kind: WeatherKind = 'clear'; now: Look = { ...LOOK.clear }; private rain; private flakes;
  constructor(scene: THREE.Scene, count: number) { this.rain = particles(count, true); this.flakes = particles(Math.round(count * 0.8), false); scene.add(this.rain, this.flakes); }
  set(kind: WeatherKind, instant = false) { this.kind = kind; if (instant) this.now = { ...LOOK[kind] }; }
  /** Sky and air change within seconds; snow and water build up and vanish more slowly. */
  update(dt: number, night: number, pixels: number) {
    const to = LOOK[this.kind], n = this.now, ease = (k: keyof Look, sec: number) => { n[k] += (to[k] - n[k]) * (1 - Math.exp(-dt / sec)); };
    ease('cloud', 1.5); ease('fog', 1.5); ease('rain', 1); ease('flakes', 1.2); ease('wet', to.wet > n.wet ? 4 : 9); ease('snow', to.snow > n.snow ? 9 : 6);
    surface.uTime.value += dt; surface.uWet.value = n.wet; surface.uSnow.value = n.snow < 0.01 ? 0 : n.snow;
    for (const [o, k] of [[this.rain, n.rain], [this.flakes, n.flakes]] as const) { o.visible = k > 0.02; const u = o.material.uniforms; u.k.value = k; u.light.value = 1 - night * 0.62; u.px.value = pixels; }
  }
}
