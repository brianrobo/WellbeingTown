/**
 * Weather response shared by every outdoor material: settled snow, wet asphalt with sky
 * reflection, fine surface grain, and street-lamp pools on the ground. Injected into the
 * stock Lambert shader so lighting, fog and shadows keep working unchanged.
 */
import * as THREE from 'three';
import { groundDetail } from './ground-detail.ts';

export const surface = {
  uSnow: { value: 0 }, uWet: { value: 0 }, uNight: { value: 0 }, uTime: { value: 0 }, uWinter: { value: 0 }, uSkyCol: { value: new THREE.Color(0.5, 0.6, 0.7) },
};
/** Set before any material is made: plain materials for browsers that draw on the processor, where every pixel is dear. */
export const plainSurfaces = { on: false };
export type SurfaceKind = 'ground' | 'land' | 'building' | 'photo' | 'paving' | 'tree' | 'leaf' | 'mark';
const NOISE = `
float h21(vec2 p){ p=fract(p*vec2(.1031,.1030)); p+=dot(p,p.yx+33.33); return fract((p.x+p.y)*p.x*37.); }
float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }`;
const GROUND = `
  vec3 dc=diffuseColor.rgb; float lum=dot(dc,vec3(.333)), sat=max(dc.r,max(dc.g,dc.b))-min(dc.r,min(dc.g,dc.b));
  float road=(1.-smoothstep(.15,.23,lum))*(1.-smoothstep(.015,.05,sat)), water=smoothstep(.1,.18,dc.b-dc.r);
  float near=1.-smoothstep(20.,140.,dist), broad=vn(vW.xz*.11);
  float grass=smoothstep(.012,.04,dc.g-dc.r)*smoothstep(.05,.09,dc.g-dc.b)*(1.-water), pave=(1.-grass)*(1.-road)*(1.-water)*smoothstep(.2,.27,lum)*(1.-smoothstep(.5,.56,lum))*(1.-smoothstep(.16,.21,sat)), soil=(1.-grass)*(1.-road)*(1.-water)*(1.-pave);
  vec3 fine=texture2D(uDetail,vW.xz*.95).rgb, wide=texture2D(uDetail,vec2(vW.z,-vW.x)*.137+.37).rgb;
  // Grass: blades close up, mown and dry patches further away.
  float patchy=vn(vW.xz*.34)*.6+vn(vW.xz*1.3)*.4;
  dc=mix(dc,mix(dc,vec3(1.32,1.06,.66)*lum,uWinter*.85)*(.42+1.02*fine.r)*(.62+.7*wide.r)*mix(vec3(.84,.84,.86),vec3(1.12,.96,.98),patchy),grass);
  dc*=mix(1.,(.45+1.1*fine.g)*(.86+.28*wide.b),pave);
  dc*=mix(1.,(.5+1.*fine.b)*(.8+.4*wide.b),soil);
  dc*=mix(1.,.8+.24*vn(vW.xz*23.)+.14*vn(vW.xz*1.1),near*road);
  dc*=.9+.2*broad;
  // Streams are shallow: dark, greenish, and mostly a mirror of the sky.
  dc=mix(dc,vec3(.05,.075,.062)*(.8+.5*vn(vW.xz*.8)),water);
  puddle=road*smoothstep(.62,.82,vn(vW.xz*.55)*.75+vn(vW.xz*2.1)*.25); wetK=uWet*(road*.55+puddle*.75)+water*(.62+.3*vn(vW.xz*vec2(2.1,1.7)+uTime*.5));
  dc*=1.-uWet*(.3+.28*road);
  float s=clamp((uSnow*1.5-.5+(vn(vW.xz*.23)*.55+vn(vW.xz*1.7)*.25-.4)*(1.-uSnow*.55))*1.6,0.,1.)*smoothstep(.45,.75,up)*(1.-water*.85);
  s*=mix(1.,mix(.34+.34*vn(vW.xz*.6)+.2*vn(vW.xz*4.),.56,smoothstep(30.,130.,dist)),road);
  diffuseColor.rgb=mix(dc,vec3(.8,.85,.92),s);`;
const BODY: Record<SurfaceKind, string> = {
  ground: GROUND, land: GROUND,
  building: `
  float win=0.;
  #ifdef USE_MAP
    float tl=dot(texture2D(map,vMapUv).rgb,vec3(.333)); win=1.-smoothstep(.08,.24,tl);
  #endif
  wetK=win*.75; diffuseColor.rgb*=(.93+.1*vn(vec2(vW.x+vW.z,vW.y)*.35))*(1.-uWet*.16*(1.-win));
  diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.82,.87,.94),smoothstep(.55,.85,up)*smoothstep(.1,.6,uSnow));`,
  photo: `
  wetK=0.; diffuseColor.rgb*=1.-uWet*.16; diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.82,.87,.94),smoothstep(.55,.85,up)*smoothstep(.1,.6,uSnow));`,
  paving: `
  wetK=uWet*.3; diffuseColor.rgb*=(.93+.13*vn(vW.xz*.35))*(1.-uWet*.32);
  diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.8,.85,.92),smoothstep(.45,.75,up)*clamp((uSnow*1.5-.5+(vn(vW.xz*.23)*.55+vn(vW.xz*1.7)*.25-.4)*(1.-uSnow*.55))*1.6,0.,1.));`,
  tree: `
  diffuseColor.rgb*=.62+.5*vn(vW.xz*3.1+vW.y*2.3)+.28*vn(vW.zy*7.);
  diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.3,.29,.28),uSnow*.6);
  diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.8,.85,.92),smoothstep(.0,.55,up+.35*vn(vW.xz*4.)-.25)*uSnow*.92);`,
  // Cards of leaves: shade both faces by the crown's own normals, and let light through from behind.
  leaf: `
  normal=normalize(vNormal); up=dot(normal,normalize((viewMatrix*vec4(0.,1.,0.,0.)).xyz));
  // Bark sits in the corner of the texture: long rough furrows.
  if(vMapUv.x>.992) diffuseColor.rgb*=.5+.55*vn(vec2((vW.x+vW.z)*14.,vW.y*2.6))+.35*vn(vec2((vW.x-vW.z)*31.,vW.y*7.));
  else diffuseColor.rgb*=.82+.36*vn(vW.xz*.9+vW.y*.7);
  totalEmissiveRadiance+=diffuseColor.rgb*uSkyCol*.34;
  diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.3,.29,.28),uSnow*.6);
  diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.8,.85,.92),smoothstep(.0,.55,up+.35*vn(vW.xz*4.)-.25)*uSnow*.92);`,
  mark: `diffuseColor.rgb=mix(diffuseColor.rgb*(.8+.25*vn(vW.xz*17.)),vec3(.62,.66,.72),uSnow*.6); wetK=uWet*.35;`,
};

export function weatherproof<T extends THREE.MeshLambertMaterial>(m: T, kind: SurfaceKind, glow?: { value: THREE.Texture | null }): T {
  if (plainSurfaces.on) return m;
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, surface); if (kind === 'ground' || kind === 'land') s.uniforms.uDetail = { value: groundDetail() }; if (glow) s.uniforms.uGlow = glow;
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nvarying vec3 vW; uniform float uTime;${kind === 'paving' ? ' attribute float lamp; varying float vLamp;' : ''}`)
      .replace('#include <begin_vertex>', kind === 'tree' || kind === 'leaf' ? `#include <begin_vertex>
        #ifdef USE_INSTANCING
          float ph=instanceMatrix[3].x*.31+instanceMatrix[3].z*.17; transformed.xz+=vec2(sin(uTime*1.3+ph),cos(uTime*1.1+ph*1.7))*max(0.,position.y-2.)*.014;
        #endif` : '#include <begin_vertex>')
      .replace('#include <project_vertex>', `#include <project_vertex>
        vec4 wp=vec4(transformed,1.);
        #ifdef USE_INSTANCING
          wp=instanceMatrix*wp;
        #endif
        vW=(modelMatrix*wp).xyz;${kind === 'paving' ? ' vLamp=lamp;' : ''}`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vW; uniform float uSnow,uWet,uNight,uTime,uWinter; uniform vec3 uSkyCol; float wetK=0., puddle=0.;${kind === 'ground' || kind === 'land' ? ' uniform sampler2D uDetail;' : ''}${glow ? ' uniform sampler2D uGlow;' : ''}${kind === 'paving' ? ' varying float vLamp;' : ''}${NOISE}`)
      // Smaller mip levels average leaves away; more alpha keeps distant crowns as full as near ones.
      .replace('#include <alphatest_fragment>', kind === 'leaf' ? `{ vec2 tx=vMapUv*512., q=dFdx(tx), r=dFdy(tx); diffuseColor.a*=1.+.3*max(0.,.5*log2(max(dot(q,q),dot(r,r)))); }
        #include <alphatest_fragment>` : '#include <alphatest_fragment>')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        float up=dot(normal,normalize((viewMatrix*vec4(0.,1.,0.,0.)).xyz)), dist=length(vW-cameraPosition);
        ${BODY[kind]}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        ${kind === 'paving' ? 'totalEmissiveRadiance+=(diffuseColor.rgb*1.5+wetK*.12)*vec3(1.,.7,.38)*vLamp*uNight;' : ''}${glow ? 'float lamp=texture2D(uGlow,vMapUv).r*uNight; totalEmissiveRadiance+=(diffuseColor.rgb*1.5+wetK*.12)*vec3(1.,.7,.38)*lamp;' : ''}`)
      .replace('#include <opaque_fragment>', `
        float fres=pow(1.-clamp(dot(normalize(vViewPosition),normal),0.,1.),3.5); outgoingLight+=uSkyCol*wetK*(.05+.75*fres);
        #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => `wx-${kind}-${!!glow}`;
  return m;
}
