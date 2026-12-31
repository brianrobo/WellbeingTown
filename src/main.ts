import * as THREE from 'three';
import type { Manifest } from './geo/types.ts';
import { makeProjection } from './geo/projection.ts';
import { WorldPhysics } from './physics/world-physics.ts';
import { FacadeMaterials } from './buildings/facades.ts';
import { WorldStreamer, toGeometry, type StreamOptions } from './streaming/world-streamer.ts';
import { buildFar } from './terrain/terrain-mesh.ts';
import { Environment } from './environment/environment.ts';
import { Weather, type WeatherKind } from './environment/weather.ts';
import { surface, weatherproof } from './environment/surface.ts';
import { lampHeadMaterial } from './environment/vegetation.ts';
import { Input } from './player/input.ts';
import { WorldMap } from './ui/worldmap.ts';
import { BuildingInfo } from './ui/building-info.ts';
import { StreetView } from './ui/streetview.ts';
import { Player, type Mode } from './player/controller.ts';
import { Minimap } from './ui/minimap.ts';
import { $, credit, nearestPlace, roadAt, roadsNear, setupLegend, setupPlaces } from './ui/hud.ts';

type Quality = 'low' | 'medium' | 'high';
const QUALITY: Record<Quality, StreamOptions & { ratio: number; shadow: number }> = {
  low: { view: 350, closeTexture: 2048, nearTexture: 1024, farTexture: 256, trees: 0.45, leafy: false, treesNear: 90, ratio: 1.25, shadow: 1024 },
  medium: { view: 550, closeTexture: 2048, nearTexture: 2048, farTexture: 512, trees: 0.8, leafy: true, treesNear: 90, ratio: 1.5, shadow: 2048 },
  high: { view: 850, closeTexture: 2048, nearTexture: 2048, farTexture: 512, trees: 1, leafy: true, treesNear: 170, ratio: 2, shadow: 4096 },
};
/** A fixed day in mid-May or early January; the sun path is computed for the region's coordinates. */
const DAY_OF_YEAR = { green: 135, winter: 5 };
type Season = keyof typeof DAY_OF_YEAR;

async function main() {
  const params = new URLSearchParams(location.search), id = params.get('region') ?? 'gwanggyo-wellbeing';
  // Absolute, because the worker would resolve a relative path against its own script.
  const url = new URL(`world/${encodeURIComponent(id)}`, document.baseURI).href;
  const res = await fetch(`${url}/manifest.json`);
  if (!res.ok) throw new Error(`월드 데이터를 찾을 수 없습니다 (${id}). npm run data:build 를 먼저 실행하세요.`);
  const world: Manifest = await res.json(), proj = makeProjection(world.center.lat, world.center.lon);

  const touch = matchMedia('(pointer: coarse)').matches || params.has('touch');
  const setTouch = () => document.body.classList.add('touch');
  if (touch) setTouch();
  // Hybrid laptops report a fine pointer until the screen is actually touched.
  addEventListener('pointerdown', e => { if (e.pointerType === 'touch') setTouch(); });

  const canvas = $<HTMLCanvasElement>('view');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1;
  renderer.shadowMap.enabled = true;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(70, 1, 0.25, 16000);
  const env = new Environment(scene, { ...world.center, utcOffset: world.utcOffset }), facades = new FacadeMaterials(touch ? 1024 : 2048), weather = new Weather(scene, touch ? 2200 : 7000);
  // No land cover is loaded out here: steep ground is assumed wooded, flat ground open.
  const farArrays = buildFar(world.far.heights, world.far.half, world.far.cell, world.halfExtent), wood = new THREE.Color(0x46592f), plain = new THREE.Color(0x7f8b56), c = new THREE.Color();
  farArrays.color = new Float32Array(farArrays.position.length);
  for (let i = 0; i < farArrays.position.length; i += 3) { const k = Math.min(1, Math.max(0, (0.997 - farArrays.normal[i + 1]) / 0.012)); c.copy(plain).lerp(wood, k); farArrays.color.set([c.r, c.g, c.b], i); }
  const far = new THREE.Mesh(toGeometry(farArrays), weatherproof(new THREE.MeshLambertMaterial({ vertexColors: true }), 'land'));
  scene.add(far);

  let quality: Quality = (params.get('quality') as Quality) in QUALITY ? params.get('quality') as Quality : touch ? 'low' : 'high';
  const physics = new WorldPhysics(world.halfExtent, world.chunkSize, world.terrainCell);
  const streamer = new WorldStreamer(scene, world, url, physics, facades, QUALITY[quality]);
  const player = new Player(physics, world.halfExtent), input = new Input(canvas, $('stick')), bigMap = new WorldMap(url, world.halfExtent), map = new Minimap($<HTMLCanvasElement>('map')), street = new StreetView(proj);

  // ---- view size and adaptive resolution
  let scale = 1;
  const resize = () => { renderer.setPixelRatio(Math.min(devicePixelRatio, QUALITY[quality].ratio) * scale); renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); };
  const setQuality = (q: Quality) => { quality = q; scale = 1; $<HTMLSelectElement>('quality').value = q; streamer.setOptions(QUALITY[q]); env.setShadowSize(QUALITY[q].shadow); resize(); };
  addEventListener('resize', resize); setQuality(quality);

  // ---- UI
  const hour = $<HTMLInputElement>('hour');
  let lit = -1; const applyNight = () => { if (env.night === lit) return; lit = env.night; facades.setNight(lit); streamer.photos.setNight(lit); lampHeadMaterial.emissiveIntensity = lit * 4; };
  let season: Season = 'green';
  const setHour = (h: number) => {
    hour.value = String(h); const m = Math.round(h * 60) % 1440;
    $('hour-out').textContent = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
    env.setTime(DAY_OF_YEAR[season], h); applyNight();
  };
  hour.oninput = () => setHour(Number(hour.value)); setHour(Number(params.get('hour') ?? 10));
  for (const b of document.querySelectorAll<HTMLButtonElement>('#presets button')) b.onclick = () => setHour(Number(b.dataset.h));
  const setSeason = (s: Season) => { season = s; surface.uWinter.value = s === 'winter' ? 1 : 0; streamer.setWinter(s === 'winter'); setHour(Number(hour.value)); for (const b of document.querySelectorAll<HTMLButtonElement>('#season button')) b.classList.toggle('active', b.dataset.s === s); };
  for (const b of document.querySelectorAll<HTMLButtonElement>('#season button')) b.onclick = () => setSeason(b.dataset.s as Season);
  setSeason(params.get('season') === 'winter' ? 'winter' : 'green');
  const setWeather = (k: WeatherKind, instant = false) => { weather.set(k, instant); for (const b of document.querySelectorAll<HTMLButtonElement>('#weather button')) b.classList.toggle('active', b.dataset.w === k); };
  for (const b of document.querySelectorAll<HTMLButtonElement>('#weather button')) b.onclick = () => setWeather(b.dataset.w as WeatherKind);
  setWeather((params.get('weather') ?? 'clear') as WeatherKind, true);
  const menu = $('menu'), toggleMenu = (open = menu.hidden) => { menu.hidden = !open; $('menu-btn').setAttribute('aria-expanded', String(open)); if (open) { info.close(); document.exitPointerLock?.(); } };
  $('menu-btn').onclick = () => toggleMenu();
  scene.add(player.avatar.root);
  const setMode = (m: Mode) => {
    player.setMode(m); const fly = m === 'fly';
    $('b-fly').classList.toggle('active', fly); $('b-bike').classList.toggle('active', m === 'bike'); $('b-up').textContent = fly ? '상승' : '점프'; $('b-up').hidden = m === 'bike'; $('b-down').hidden = !fly;
    for (const b of document.querySelectorAll<HTMLButtonElement>('#modes button')) b.classList.toggle('active', b.dataset.m === m);
  };
  const flip = (m: Mode) => setMode(player.mode === m ? 'walk' : m), setFly = (on: boolean) => setMode(on ? 'fly' : 'walk');
  const setView = (v: 'first' | 'third') => { player.view = v; $('view-btn').textContent = v === 'third' ? '1인칭으로' : '3인칭으로'; }, flipView = () => setView(player.view === 'third' ? 'first' : 'third');
  setMode('walk'); setView('third');
  for (const b of document.querySelectorAll<HTMLButtonElement>('#modes button')) b.onclick = () => setMode(b.dataset.m as Mode);
  $('b-bike').onclick = () => flip('bike'); $('b-view').onclick = $('view-btn').onclick = flipView;
  bigMap.me = () => ({ x: player.pos.x, z: player.pos.z, yaw: player.yaw }); bigMap.onGo = (x, z) => player.teleport(x, z);
  $('map').onclick = () => void bigMap.toggle(true); $('open-map').onclick = () => { toggleMenu(false); void bigMap.toggle(true); };
  const openStreet = () => { if (player.waiting || bigMap.open) return; toggleMenu(false); document.exitPointerLock?.(); street.show({ x: player.pos.x, z: player.pos.z, yaw: player.yaw, pitch: player.pitch, vfov: camera.fov }); };
  street.nearby = (x, z) => roadsNear(streamer.chunks.values(), x, z, 150);
  street.onClose = to => { input.look.x = input.look.y = 0; if (to.moved) { if (player.flying) setMode('walk'); player.teleport(to.x, to.z, to.yaw); } player.yaw = to.yaw; player.pitch = to.pitch; };
  $('b-street').onclick = $('street-btn').onclick = openStreet;
  const info = new BuildingInfo(scene, () => streamer.chunks.values(), (x, z) => physics.terrain(x, z)), showInfo = () => { toggleMenu(false); document.exitPointerLock?.(); info.open(camera); };
  $('info-btn').onclick = showInfo;
  input.bind($('b-run'), 'run', true); input.bind($('b-up'), 'up'); input.bind($('b-down'), 'down'); $('b-fly').onclick = () => flip('fly');
  input.onKey = c => {
    if (street.open) { if (c === 'Escape' || c === 'KeyR') street.close(); return; }
    if (c === 'KeyR') { openStreet(); return; } if (c === 'Escape') info.close();
    if (c === 'KeyN') void bigMap.toggle(); if (c === 'Escape') void bigMap.toggle(false); if (bigMap.open) return;
    if (c === 'KeyI') { if ($('info').hidden) showInfo(); else info.close(); } if (c === 'KeyF') flip('fly'); if (c === 'KeyB') flip('bike'); if (c === 'KeyV') flipView(); if (c === 'KeyM') toggleMenu();
  };
  $<HTMLSelectElement>('quality').onchange = e => setQuality((e.target as HTMLSelectElement).value as Quality);
  $('source').onclick = () => { const on = !streamer.sourceView; streamer.setSourceView(on); $('source').classList.toggle('active', on); $('legend').hidden = !on; };
  // iPhone Safari has no page fullscreen; adding the page to the home screen does the same.
  if (!document.documentElement.requestFullscreen && !('webkitRequestFullscreen' in document.documentElement)) $('full').hidden = true;
  $('full').onclick = () => {
    const d = document as Document & { webkitFullscreenElement?: Element; webkitExitFullscreen?: () => void }, el = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void };
    if (d.fullscreenElement ?? d.webkitFullscreenElement) (d.exitFullscreen ?? d.webkitExitFullscreen)?.call(d); else (el.requestFullscreen ?? el.webkitRequestFullscreen)?.call(el);
  };
  setupLegend(world); credit(world);
  setupPlaces(world, world.numbered.map(([name, x, z]) => ({ name: `${name}동`, x, z })), t => { player.teleport(t.x, t.z, undefined, true, true); if (touch) toggleMenu(false); });
  player.teleport(world.spawn.x, world.spawn.z, world.spawn.yaw);

  // ---- loop
  let last = performance.now(), hud = 0, frames = 0, since = last, fps = 0, slow = 0, manual = false;
  const frame = (now: number) => {
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    // Behind the street view nothing is drawn, which saves battery on phones.
    if (street.open) { since = now; frames = 0; return; } frames++;
    if (!manual) { player.update(dt, input); player.apply(camera, dt); } else player.avatar.root.visible = false;
    weather.update(dt, env.night, canvas.height); env.setAir(weather.now.cloud, weather.now.fog); applyNight();
    streamer.update(player.pos.x, player.pos.z); env.update(player.pos, camera); renderer.render(scene, camera);
    if (now - since >= 1000) {
      fps = (frames * 1000) / (now - since); frames = 0; since = now;
      // Drop resolution before the frame rate; recover only when there is clear headroom.
      if (!streamer.loading && document.visibilityState === 'visible') {
        slow = fps < 38 ? Math.max(1, slow + 1) : fps > 56 ? Math.min(-1, slow - 1) : 0;
        if (slow >= 3 && scale > 0.55) { scale = Math.max(0.55, scale - 0.15); slow = 0; resize(); }
        else if (slow <= -12 && scale < 1) { scale = Math.min(1, scale + 0.1); slow = 0; resize(); }
      }
    }
    if (now - hud > 120) {
      hud = now; const { x, y, z } = player.pos, ll = proj.toLatLon(x, z);
      map.draw(streamer.chunks.values(), x, z, player.yaw);
      $('road').textContent = player.waiting ? '불러오는 중' : roadAt(streamer.chunks.values(), x, z) ?? '도로명 없음'; $('near').textContent = nearestPlace(world, x, z);
      $('stats').textContent = `${(player.speed * 3.6).toFixed(0)} km/h · 해발 ${y.toFixed(0)} m\n${ll.lat.toFixed(5)}, ${ll.lon.toFixed(5)}\n${fps.toFixed(0)} FPS`;
    }
  };
  renderer.setAnimationLoop(frame);

  // ---- hooks used by scripts/verify-*.ts
  (window as unknown as Record<string, unknown>).__world = {
    player, physics, streamer, world, renderer, camera, env, input, bigMap, street, info, setHour, setFly, setMode, setView, setWeather, setSeason, weather, setQuality,
    get fps() { return fps; }, get ready() { return !player.waiting && streamer.loading === 0; },
    look(x: number, y: number, z: number, tx: number, ty: number, tz: number) { manual = true; player.pos.x = x; player.pos.z = z; player.pos.y = y; camera.position.set(x, y, z); camera.lookAt(tx, ty, tz); },
    release() { manual = false; },
    /** Straight-down orthographic render; mask = detailed building meshes only, white on black. */
    topDown(half: number, size: number, mask: boolean) {
      const cam = new THREE.OrthographicCamera(-half, half, half, -half, 1, 3000); cam.position.set(0, 1500, 0); cam.up.set(0, 0, -1); cam.lookAt(0, 0, 0); cam.updateMatrixWorld();
      const rt = new THREE.WebGLRenderTarget(size, size, { colorSpace: THREE.SRGBColorSpace }), hidden: THREE.Object3D[] = [], bg = scene.background, fog = scene.fog;
      const white = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide });
      env.sky.visible = false; scene.fog = null;
      if (mask) { const keep = new Set<THREE.Object3D>([...streamer.chunks.values()].flatMap(c => c.buildings)); scene.traverse(o => { if (o instanceof THREE.Mesh && o.visible && !keep.has(o)) { o.visible = false; hidden.push(o); } }); scene.overrideMaterial = white; }
      renderer.setRenderTarget(rt); renderer.setClearColor(0, 1); renderer.clear(); renderer.render(scene, cam);
      const px = new Uint8Array(size * size * 4); renderer.readRenderTargetPixels(rt, 0, 0, size, size, px);
      renderer.setRenderTarget(null); scene.overrideMaterial = null; scene.background = bg; scene.fog = fog; env.sky.visible = true; hidden.forEach(o => { o.visible = true; }); rt.dispose(); white.dispose();
      const cv = document.createElement('canvas'); cv.width = cv.height = size; const g = cv.getContext('2d')!, im = g.createImageData(size, size);
      for (let y = 0; y < size; y++) im.data.set(px.subarray((size - 1 - y) * size * 4, (size - y) * size * 4), y * size * 4);
      g.putImageData(im, 0, 0); return cv.toDataURL('image/png');
    },
  };
}
main().catch(e => { console.error(e); $('fatal').hidden = false; $('fatal').textContent = `실행할 수 없습니다\n${(e as Error).message}`; });
