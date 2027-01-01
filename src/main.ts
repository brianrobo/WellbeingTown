import * as THREE from 'three';
import type { Manifest } from './geo/types.ts';
import { makeProjection } from './geo/projection.ts';
import { WorldPhysics } from './physics/world-physics.ts';
import { FacadeMaterials } from './buildings/facades.ts';
import { WorldStreamer, toGeometry, type StreamOptions } from './streaming/world-streamer.ts';
import { buildFar } from './terrain/terrain-mesh.ts';
import { Environment } from './environment/environment.ts';
import { Weather, type WeatherKind } from './environment/weather.ts';
import { plainSurfaces, surface, weatherproof } from './environment/surface.ts';
import { lampHeadMaterial } from './environment/vegetation.ts';
import { Input } from './player/input.ts';
import { WorldMap } from './ui/worldmap.ts';
import { BuildingInfo } from './ui/building-info.ts';
import { StreetView } from './ui/streetview.ts';
import { Player, type Mode } from './player/controller.ts';
import { GAIT_NAME, GAITS, gaitSpeed, loadSettings, saveSettings } from './player/settings.ts';
import { graphics, graphicsNotice } from './ui/graphics.ts';
import { setupSettings } from './ui/settings-panel.ts';
import { Saved } from './ui/saved.ts';
import { sampleGrid } from './terrain/heightfield.ts';
import { Minimap } from './ui/minimap.ts';
import { $, credit, nearestPlace, roadAt, roadsNear, setupLegend, setupPlaces } from './ui/hud.ts';

type Quality = 'least' | 'low' | 'medium' | 'high';
/** pixels: upper limit for the whole picture. */
const QUALITY: Record<Quality, StreamOptions & { ratio: number; shadow: number; pixels?: number }> = {
  // For browsers that draw on the processor. Any shorter view would miss chunks that an arrival waits for.
  least: { view: 185, shown: 30, closeTexture: 1024, nearTexture: 512, farTexture: 256, trees: 0.2, leafy: false, treesNear: 0, ratio: 1, shadow: 0, pixels: 300_000 },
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

  const canvas = $<HTMLCanvasElement>('view'), drawn = graphics(), slowly = drawn === 'processor';
  if (drawn !== 'card') graphicsNotice(drawn); if (drawn === 'none') return; plainSurfaces.on = slowly;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !slowly, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1;
  // Sharp textures at a low angle come free with a graphics card only.
  if (slowly) renderer.capabilities.getMaxAnisotropy = () => 1;
  renderer.shadowMap.enabled = true;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(70, 1, 0.25, 16000);
  const env = new Environment(scene, { ...world.center, utcOffset: world.utcOffset }), facades = new FacadeMaterials(slowly ? 512 : touch ? 1024 : 2048), weather = new Weather(scene, slowly ? 600 : touch ? 2200 : 7000);
  // No land cover is loaded out here: steep ground is assumed wooded, flat ground open.
  const farArrays = buildFar(world.far.heights, world.far.half, world.far.cell, world.halfExtent), wood = new THREE.Color(0x46592f), plain = new THREE.Color(0x7f8b56), c = new THREE.Color();
  farArrays.color = new Float32Array(farArrays.position.length);
  for (let i = 0; i < farArrays.position.length; i += 3) { const k = Math.min(1, Math.max(0, (0.997 - farArrays.normal[i + 1]) / 0.012)); c.copy(plain).lerp(wood, k); farArrays.color.set([c.r, c.g, c.b], i); }
  const far = new THREE.Mesh(toGeometry(farArrays), weatherproof(new THREE.MeshLambertMaterial({ vertexColors: true }), 'land'));
  scene.add(far);

  const settings = loadSettings();
  let quality: Quality = slowly ? 'least' : [params.get('quality'), settings.quality].find((q): q is Quality => !!q && Object.hasOwn(QUALITY, q)) ?? (touch ? 'low' : 'high');
  let chosen = !slowly && (Object.hasOwn(QUALITY, params.get('quality') ?? '') || Object.hasOwn(QUALITY, settings.quality));
  const physics = new WorldPhysics(world.halfExtent, world.chunkSize, world.terrainCell);
  const streamer = new WorldStreamer(scene, world, url, physics, facades, QUALITY[quality]);
  const player = new Player(physics, world.halfExtent, settings), input = new Input(canvas, $('stick'), settings), bigMap = new WorldMap(url, world.halfExtent), map = new Minimap($<HTMLCanvasElement>('map')), street = new StreetView(proj);

  // ---- view size and adaptive resolution
  let scale = 1;
  const resize = () => { const q = QUALITY[quality]; renderer.setPixelRatio(Math.min(devicePixelRatio, q.ratio, Math.sqrt((q.pixels ?? Infinity) / (innerWidth * innerHeight))) * scale); renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); };
  const shadows = () => env.setShadowSize(settings.shadow ? QUALITY[quality].shadow : 0);
  const setQuality = (q: Quality) => { quality = q; scale = 1; $<HTMLSelectElement>('quality').value = q; streamer.setOptions(QUALITY[q]); shadows(); resize(); };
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
  // ---- settings, kept in the browser
  let shadowOn = settings.shadow, toastUntil = 0;
  const say = (t: string) => { $('toast').textContent = t; $('toast').hidden = false; toastUntil = performance.now() + 2200; };
  const pace = () => player.flying ? `비행 ${settings.fly.toFixed(0)} m/s` : player.mode === 'bike' ? '자전거' : `${GAIT_NAME[player.gait(input.run)]} ${Number(gaitSpeed(settings, player.gait(input.run)).toFixed(1))} m/s`;
  const keep = () => { if (settings.shadow !== shadowOn) { shadowOn = settings.shadow; shadows(); } saveSettings(settings); }, sync = setupSettings(settings, keep);
  const setGait = (g: (typeof GAITS)[number]) => { settings.gait = g; player.onChange(); say(pace()); };
  player.onChange = () => { sync(); keep(); setView(player.view); };
  // Ground height outside the loaded chunks, from the coarse grid that is always there.
  const bn = Math.round(Math.sqrt(world.base.heights.length)); player.far = (x, z) => sampleGrid(world.base.heights, bn, (x + world.halfExtent) / world.base.cell, (z + world.halfExtent) / world.base.cell);
  // On touch screens one button steps through the paces; in the air through four speeds.
  $('b-speed').onclick = () => { if (player.flying) { const l = [15, 30, 60, 100]; settings.fly = l.find(v => v > settings.fly + 1) ?? l[0]; player.onChange(); say(pace()); } else setGait(GAITS[(GAITS.indexOf(settings.gait) + 1) % GAITS.length]); };
  for (const b of document.querySelectorAll<HTMLButtonElement>('#modes button')) b.onclick = () => setMode(b.dataset.m as Mode);
  $('b-bike').onclick = () => flip('bike'); $('b-view').onclick = $('view-btn').onclick = flipView;
  // ---- seeing from above, landing, saved places
  let target: { x: number; z: number } | null = null;
  const placeName = (x: number, z: number) => { let best = 45, name = ''; for (const [n, a, b] of world.numbered) { const d = Math.hypot(a - x, b - z); if (d < best) { best = d; name = `${n}동`; } } return name || nearestPlace(world, x, z).replace(/ 부근$/, '') || roadAt(streamer.chunks.values(), x, z) || ''; };
  const land = () => { if (!player.flying || !target) return; player.land(target.x, target.z, () => setMode('walk')); target = null; $('land').hidden = true; };
  const overview = () => { toggleMenu(false); if (player.waiting || player.travelling) return; player.overview(); setMode('fly'); say('둘러보다가 가운데 원을 원하는 곳에 맞추고 내려가세요'); };
  const saved = new Saved(s => { toggleMenu(false); player.teleport(s.x, s.z, s.yaw, true, false, s.y ?? null); }, say), keepSpot = () => { const p = player.pos; saved.addSpot({ name: placeName(p.x, p.z) || '이름 없는 곳', x: p.x, z: p.z, yaw: player.yaw, ...(player.flying ? {} : { y: p.y }) }); };
  const home = () => { if (player.flying) setMode('walk'); player.teleport(world.spawn.x, world.spawn.z, world.spawn.yaw); }, unstick = () => { if (player.flying) setMode('walk'); player.unstick(); say('가까운 빈 곳으로 옮겼습니다'); };
  const snapshot = () => {
    // Drawn and read in one go, because the picture is gone once the browser has shown it.
    renderer.render(scene, camera); const cv = document.createElement('canvas'), g = cv.getContext('2d')!; cv.width = canvas.width; cv.height = canvas.height; g.drawImage(canvas, 0, 0);
    const px = Math.max(12, Math.round(cv.height / 70)), text = `${$('credit').textContent}`; g.font = `${px}px sans-serif`; g.fillStyle = 'rgba(0,0,0,.55)'; g.fillRect(0, cv.height - px * 1.7, cv.width, px * 1.7); g.fillStyle = '#fff'; g.fillText(text, px * 0.6, cv.height - px * 0.55, cv.width - px * 1.2);
    cv.toBlob(b => { if (!b) return; const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = `${world.id}_${player.pos.x.toFixed(0)}_${player.pos.z.toFixed(0)}.png`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); say('화면을 그림 파일로 저장했습니다'); }, 'image/png');
  };
  $('land').onclick = land; $('over-btn').onclick = $('b-over').onclick = overview; $('spot-add').onclick = keepSpot; $('home-btn').onclick = () => { toggleMenu(false); home(); }; $('free-btn').onclick = () => { toggleMenu(false); unstick(); }; $('shot-btn').onclick = () => { toggleMenu(false); snapshot(); };
  bigMap.markers = () => saved.spots.map(s => ({ x: s.x, z: s.z, colour: '#7a4fc9', label: s.name }));
  bigMap.me = () => ({ x: player.pos.x, z: player.pos.z, yaw: player.yaw }); bigMap.onGo = (x, z) => player.teleport(x, z);
  $('map').onclick = () => void bigMap.toggle(true); $('open-map').onclick = () => { toggleMenu(false); void bigMap.toggle(true); };
  const openStreet = () => { if (player.waiting || bigMap.open) return; toggleMenu(false); document.exitPointerLock?.(); street.show({ x: player.pos.x, z: player.pos.z, yaw: player.yaw, pitch: player.pitch, vfov: camera.fov }); };
  street.nearby = (x, z) => roadsNear(streamer.chunks.values(), x, z, 150);
  street.onClose = to => { input.look.x = input.look.y = 0; if (to.moved) { if (player.flying) setMode('walk'); player.teleport(to.x, to.z, to.yaw); } player.yaw = to.yaw; player.pitch = to.pitch; };
  $('b-street').onclick = $('street-btn').onclick = openStreet;
  const info = new BuildingInfo(scene, () => streamer.chunks.values(), (x, z) => physics.terrain(x, z)), showInfo = () => { toggleMenu(false); document.exitPointerLock?.(); info.open(camera); };
  $('info-btn').onclick = showInfo; info.onRemark = (title, id, text) => { const p = player.pos, ll = proj.toLatLon(p.x, p.z); saved.addRemark({ title, id, text, x: p.x, z: p.z, lat: ll.lat, lon: ll.lon, at: new Date().toISOString().slice(0, 10) }); };
  input.bind($('b-run'), 'run', true); input.bind($('b-up'), 'up'); input.bind($('b-down'), 'down'); $('b-fly').onclick = () => flip('fly');
  input.onKey = c => {
    if (street.open) { if (c === 'Escape' || c === 'KeyR') street.close(); return; }
    if (c === 'KeyR') { openStreet(); return; } if (c === 'Escape') info.close();
    if (c === 'KeyN') void bigMap.toggle(); if (c === 'Escape') void bigMap.toggle(false); if (bigMap.open) return;
    const n = /^(?:Digit|Numpad)([1-4])$/.exec(c); if (n && !player.flying) setGait(GAITS[Number(n[1]) - 1]);
    if (/^(Minus|NumpadSubtract|Equal|NumpadAdd)$/.test(c)) { player.pace(/^(Equal|NumpadAdd)$/.test(c) ? 1 : -1); say(pace()); }
    if (c === 'KeyO') overview(); if (c === 'Enter') land(); if (c === 'KeyK') keepSpot(); if (c === 'KeyT') unstick(); if (c === 'Home') home(); if (c === 'KeyP') snapshot();
    if (c === 'KeyI') { if ($('info').hidden) showInfo(); else info.close(); } if (c === 'KeyF') flip('fly'); if (c === 'KeyB') flip('bike'); if (c === 'KeyV') flipView(); if (c === 'KeyM') toggleMenu();
  };
  $<HTMLSelectElement>('quality').onchange = e => { setQuality((e.target as HTMLSelectElement).value as Quality); chosen = true; settings.quality = quality; saveSettings(settings); };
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
  const look = new THREE.Vector3(); let last = performance.now(), hud = 0, frames = 0, since = last, fps = 0, slow = 0, manual = false;
  const frame = (now: number) => {
    // However slow the picture, the player covers the real distance: long frames are walked in short steps.
    const dt = Math.min(0.5, (now - last) / 1000), steps = Math.max(1, Math.ceil(dt / 0.05)); last = now;
    // Behind the street view nothing is drawn, which saves battery on phones.
    if (street.open) { since = now; frames = 0; return; } frames++;
    if (!manual) { for (let i = 0; i < steps; i++) player.update(dt / steps, input); player.apply(camera, dt); } else player.avatar.root.visible = false;
    weather.update(dt, env.night, canvas.height); env.setAir(weather.now.cloud, weather.now.fog); applyNight();
    streamer.update(player.pos.x, player.pos.z, manual ? 0 : player.vel.x, manual ? 0 : player.vel.z); env.update(player.pos, camera); renderer.render(scene, camera);
    if (now - since >= 1000) {
      fps = (frames * 1000) / (now - since); frames = 0; since = now;
      // Drop resolution before the frame rate; recover only when there is clear headroom.
      if (!streamer.loading && document.visibilityState === 'visible') {
        // Drawing on the processor cannot reach the rate of a screen: there, 20 pictures a second are worth more than sharpness, 30 are not.
        const [few, plenty] = quality === 'least' ? [18, 28] : [38, 56]; slow = fps < few ? Math.max(1, slow + (fps < few / 2 ? 3 : 1)) : fps > plenty ? Math.min(-1, slow - 1) : 0;
        if (slow >= 3 && scale > 0.55) { scale = Math.max(0.55, scale - 0.15); slow = 0; resize(); }
        // Still too slow with the coarsest picture: show less, unless the visitor chose the level.
        else if (slow >= 3 && !chosen && quality !== 'least') { setQuality(quality === 'high' ? 'medium' : quality === 'medium' ? 'low' : 'least'); slow = 0; say('화면이 느려 그래픽을 한 단계 낮췄습니다'); }
        else if (slow <= -12 && scale < 1) { scale = Math.min(1, scale + 0.1); slow = 0; resize(); }
      }
    }
    if (now - hud > 120) {
      hud = now; const { x, y, z } = player.pos, ll = proj.toLatLon(x, z);
      const air = player.flying && !player.waiting && !player.travelling && !bigMap.open && !manual && menu.hidden; target = air ? physics.aim(camera.position, camera.getWorldDirection(look), 2600, player.far) : null;
      $('cross').hidden = !air; $('land').hidden = !target; if (target) $('land').textContent = `여기로 내려가기${placeName(target.x, target.z) ? ` · ${placeName(target.x, target.z)}` : ''}`;
      if (now > toastUntil) $('toast').hidden = true;
      // Until the mouse is captured, mouse users are told how to begin.
      const touchy = document.body.classList.contains('touch'), ask = !touchy && document.pointerLockElement !== canvas && menu.hidden && !bigMap.open && $('info').hidden && !manual; $('hint').hidden = !ask;
      if (ask) $('hint').textContent = '화면을 클릭하면 마우스로 둘러봅니다 · WASD 이동 · Shift 빠르게 · 휠 거리 · F 비행 · O 하늘에서 보기 · N 지도';
      $('b-speed').textContent = pace().replace(/ ([\d.]+ m\/s)$/, '\n$1'); map.range = player.flying ? 320 : 160 + Math.min(120, player.speed * 5);
      map.draw(streamer.chunks.values(), x, z, player.yaw);
      $('road').textContent = player.waiting ? '불러오는 중' : roadAt(streamer.chunks.values(), x, z) ?? '도로명 없음'; $('near').textContent = nearestPlace(world, x, z);
      $('stats').textContent = `${(player.speed * 3.6).toFixed(0)} km/h${document.body.classList.contains('touch') ? '' : ` · ${pace().replace(/ [\d.]+ m\/s$/, '')}`}\n해발 ${y.toFixed(0)} m\n${ll.lat.toFixed(5)}, ${ll.lon.toFixed(5)}\n${fps.toFixed(0)} FPS`;
    }
  };
  renderer.setAnimationLoop(frame);

  // ---- hooks used by scripts/verify-*.ts
  (window as unknown as Record<string, unknown>).__world = {
    player, physics, streamer, world, renderer, camera, env, input, bigMap, street, info, settings, saved, overview, land, get target() { return target; }, setHour, setFly, setMode, setView, setWeather, setSeason, weather, setQuality,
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
