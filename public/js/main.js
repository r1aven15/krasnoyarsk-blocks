import * as THREE from 'three';
import { World } from './world/world.js';
import { Sky } from './world/sky.js';
import { Player } from './player/player.js';
import { UI } from './ui/hud.js';
import { MapView } from './ui/map.js';
import { setupMobile, goFullscreen, syncRotateHint } from './ui/mobile.js';
import { TouchControls, detectTouch } from './ui/touch.js';
import { fetchJSON } from './core/net.js';
import { latLonToWorld, pointInRing } from './core/geo.js';
import { env, sharedUniforms } from './core/materials.js';
import { updateLamps } from './world/props.js';
import { buildHorizon } from './world/horizon.js';
import { loadTerrain, heightAt } from './core/terrain.js';
import { Search } from './ui/search.js';
import { computeRoute, makeRouteMesh } from './world/route.js';
import { Gps, inCity } from './ui/gps.js';
import { Traffic } from './world/cars.js';

const errlog = document.getElementById('errlog');
const origError = console.error.bind(console);
console.error = (...args) => {
  origError(...args);
  errlog.textContent += `\n[console] ${args.map((a) => (typeof a === 'string' ? a : String(a))).join(' ')}`.slice(0, 4000);
  errlog.style.display = 'block';
};

const IS_TOUCH = detectTouch();

const canvas = document.getElementById('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, IS_TOUCH ? 1.6 : 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.86;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.3, 9000);
scene.add(camera);

const sky = new Sky(scene);

const horizon = buildHorizon();
scene.add(horizon);

// радиус прорисовки: пешком экономим, в полёте земля должна доходить до горизонта
const RADIUS_WALK = IS_TOUCH ? 1200 : 2000;
const RADIUS_FLY = IS_TOUCH ? 2200 : 3400;
let radiusBase = RADIUS_WALK;

const world = new World(scene, {
  radius: radiusBase,
  trees: IS_TOUCH ? 60 : 85,
  lamps: true,
  lowRes: IS_TOUCH,
});

const DEBUG = new URLSearchParams(location.search).has('debug');
const refBig = DEBUG ? new THREE.Mesh(new THREE.BoxGeometry(30, 30, 30), new THREE.MeshBasicMaterial({ color: 0xff2b2b })) : null;
const refSmall = DEBUG ? new THREE.Mesh(new THREE.BoxGeometry(3, 3, 3), new THREE.MeshBasicMaterial({ color: 0x2bff5a })) : null;
if (refBig) { refBig.position.set(0, 15, 0); scene.add(refBig); }
if (refSmall) { refSmall.position.set(12, 1.5, 0); scene.add(refSmall); }
const player = new Player(camera, world, canvas);
if (DEBUG) window.__game = { scene, camera, player, world, THREE };
player.touchMode = IS_TOUCH;

const [SPAWN_X, SPAWN_Z] = latLonToWorld(56.0136, 92.8724);
player.setPosition(SPAWN_X, SPAWN_Z, -2.2);
camera.position.set(SPAWN_X, heightAt(SPAWN_X, SPAWN_Z) + 1.72, SPAWN_Z);
camera.rotation.set(0, -2.2, 0, 'YXZ');

const ui = new UI({ poiKinds: [], map: null, cells: [] });
let mapView = null;
let touch = null;
let started = false;
let showLabels = true;
let search = null;
let traffic = null;
let routeMesh = null;
let toastTimer = 0;
let gps = null;
let satelliteOn = false;

function toast(text, ms = 2600) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = text;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  if (ms > 0) toastTimer = setTimeout(() => el.classList.add('hidden'), ms);
}

// ------------------------------------------------------------------ загрузка
async function boot() {
  ui.setProgress(0.02, 'рельеф города');
  await loadTerrain();
  player.setPosition(SPAWN_X, SPAWN_Z, -2.2);
  ui.setProgress(0.08, 'данные OpenStreetMap');
  await world.loadBase((p, text) => ui.setProgress(p, text));

  ui.setProgress(0.68, 'застройка центра');
  await world.preload(SPAWN_X, SPAWN_Z, 1300, (p, text) => ui.setProgress(p, text));

  const img = new Image();
  img.src = 'data/map.png';
  try { await img.decode(); } catch (e) { console.warn('map.png', e); }

  const lmRes = await fetchJSON('data/landmarks.json', 1).catch(() => ({ poi: [], districts: [] }));
  ui.meta = world.meta;
  mapView = new MapView(
    document.getElementById('minimap'),
    document.getElementById('mapcanvas'),
    world.meta,
    img,
    lmRes.districts,
    lmRes.poi,
  );

  traffic = new Traffic(scene, IS_TOUCH ? 60 : 90);
  search = new Search(world);
  await search.load().catch(() => 0);
  search.onPick = (item) => {
    ui.hide('teleport');
    teleport(item.x, item.z);
    if (!started) { started = true; ui.enterGame(); player.enabled = true; }
    player.lock();
    search.clear();
  };
  search.onRoute = (item) => routeTo(item);
  setupGps();
  setupSatellite();

  ui.setProgress(0.99, 'готово');
  ui.ready({ cells: world.cells.size, buildings: world.stats.buildings });
  bindSliders();
  ui.el.enter.addEventListener('click', enter);
  setupMobile();
  if (IS_TOUCH) {
    document.querySelector('.loader .hint')?.classList.add('hidden');
    touch = new TouchControls({ player, ui, canvas, onAction: touchAction });
    ui.el.hintbar.classList.add('hidden');
    ui.tips = [
      'Совет: слева джойстик, справа свайп — осмотреться',
      'Совет: держите телефон горизонтально — обзор шире',
      'Совет: кнопка «карта» показывает весь город, тап по ней — телепорт',
      'Совет: «полёт» поднимает над городом, кнопка «вниз» опускает',
      'Совет: масштаб 1:1 — расстояния и ширина улиц настоящие',
      'Совет: кнопка со спутником (K) включает фото земли под городом',
      'Совет: кнопка-прицел (G) находит вас по GPS и переносит на место',
    ];
    ui.el.tip.innerHTML = ui.tips[0];
  }
  // предпросмотр: чуть приподнятая камера над площадью
  camera.position.y = 26;
  camera.rotation.set(-0.12, -2.2, 0, 'YXZ');
}

function bindSliders() {
  ui.initSlider('s-dist', world.opts.radius);
  ui.initSlider('s-trees', world.opts.trees);
  ui.initSlider('s-fov', camera.fov);
  ui.initSlider('s-sens', player.sensitivity * 100);
  ui.initSlider('s-time', sky.speed);
}

function enter() {
  started = true;
  document.body.classList.add('playing');
  ui.enterGame();
  player.enabled = true;
  player.setPosition(player.pos.x, player.pos.z, player.yaw);
  player.lock();
  if (IS_TOUCH) {
    goFullscreen();
    syncRotateHint();
  }
}

function openMenu() {
  ui.setMenuStats(`${world.cells.size} клеток · ${Math.round(player.pos.x)}, ${Math.round(player.pos.z)}`);
  ui.show('menu');
  player.unlock();
}

function toggleMap() {
  if (ui.isOpen('map')) closeMap();
  else openMap();
}

function togglePanel(id) {
  if (ui.isOpen(id)) {
    ui.hide(id);
    if (started) player.lock();
    return;
  }
  ui.show(id);
  player.unlock();
}

function touchAction(action) {
  if (action === 'menu') openMenu();
  else if (action === 'map') toggleMap();
  else if (action === 'teleport') togglePanel('teleport');
}

ui.onResume = () => { player.enabled = true; player.lock(); };
ui.onTeleport = (x, z, name) => {
  teleport(x, z);
  if (!started) { started = true; ui.enterGame(); player.enabled = true; }
  player.lock();
};
ui.onMapOpen = () => openMap();
ui.onMapClose = () => closeMap();
ui.onSetting = (id, value) => {
  if (id === 's-dist') { radiusBase = value; world.opts.radius = value; }
  else if (id === 's-trees') { world.opts.trees = value; world.reloadAll(); }
  else if (id === 's-fov') { camera.fov = value; camera.updateProjectionMatrix(); }
  else if (id === 's-sens') player.sensitivity = value / 100;
  else if (id === 's-time') sky.speed = value;
};

function isBlocked(x, z) {
  if (world.isWater(x, z) && !world.isOnBridge(x, z)) return true;
  const list = world.queryBuildings(x, z, 1.2);
  for (const b of list) if (pointInRing(x, z, b.ring)) return true;
  return false;
}

function findFreeSpot(x, z) {
  if (!isBlocked(x, z)) return [x, z];
  for (let r = 6; r <= 200; r += 6) {
    for (let a = 0; a < Math.PI * 2; a += Math.PI / 8) {
      const nx = x + Math.cos(a) * r;
      const nz = z + Math.sin(a) * r;
      if (!isBlocked(nx, nz)) return [nx, nz];
    }
  }
  return [x, z];
}

function clearRoute() {
  if (mapView) mapView.setRoute(null);
  if (!routeMesh) return;
  scene.remove(routeMesh);
  routeMesh.geometry.dispose();
  routeMesh = null;
}

async function routeTo(item) {
  if (!search) return;
  toast('строю маршрут…', 0);
  try {
    const from = [player.pos.x, player.pos.z];
    const res = await computeRoute(world, from, [item.x, item.z], (p) => {
      toast(`строю маршрут… ${Math.round(p * 100)}%`, 0);
    });
    if (!res || !res.path || res.path.length < 2) {
      const why = res && res.error ? ` (${res.error}${res.a != null ? `: ${res.a}/${res.b} м` : ''})` : '';
      toast(`маршрут не найден${why}`, 4000);
      console.warn('route failed', res);
      return;
    }
    clearRoute();
    routeMesh = makeRouteMesh(res.path);
    scene.add(routeMesh);
    if (mapView) mapView.setRoute(res.path);
    const km = res.length / 1000;
    const minutes = Math.max(1, Math.round(res.length / 80));
    toast(`маршрут ${km < 1 ? `${Math.round(res.length)} м` : `${km.toFixed(1)} км`} · ${minutes} мин пешком`, 5200);
    ui.hide('teleport');
    search.clear();
    if (!started) { started = true; ui.enterGame(); player.enabled = true; }
    player.lock();
  } catch (e) {
    toast('не удалось построить маршрут', 2600);
    console.warn('route', e);
  }
}

/**
 * «Где я»: спрашиваем у телефона координаты, ставим синюю точку на обе карты и,
 * если человек в Красноярске, переносим его туда — дальше маршрут строится от него.
 */
/** Гибрид, как в картах: настоящий снимок земли под кубическими домами. */
function toggleSatellite() {
  if (!world.satellite) return;
  satelliteOn = !satelliteOn;
  world.setSatellite(satelliteOn);
  document.getElementById('satbtn')?.classList.toggle('on', satelliteOn);
  toast(
    satelliteOn
      ? 'спутник включён: снимок земли © Esri, Maxar, Earthstar Geographics'
      : 'спутник выключен',
    4200,
  );
}

function setupSatellite() {
  const btn = document.getElementById('satbtn');
  if (!btn) return;
  btn.classList.remove('hidden');
  btn.addEventListener('click', toggleSatellite);
}

function setupGps() {
  const btn = document.getElementById('gpsbtn');
  if (!btn) return;
  gps = new Gps({
    onChange: (fix) => {
      btn.classList.remove('busy');
      btn.classList.add('on');
      if (mapView) mapView.setMe(fix);
      const d = gps.describe();
      if (!fix.inCity) toast(`вы вне карты города (${d.coord})`, 4000);
    },
    onStatus: (text) => {
      btn.classList.remove('busy');
      toast(`геолокация: ${text}`, 3600);
    },
  });
  btn.classList.remove('hidden');
  btn.addEventListener('click', () => gpsFindMe(true));
  if (!gps.available) {
    btn.title = 'браузер не умеет геолокацию';
    btn.classList.add('busy');
    return;
  }
  if (IS_TOUCH) gps.start();
}

async function gpsFindMe(moveThere) {
  if (!gps) return;
  const btn = document.getElementById('gpsbtn');
  if (!gps.fix && !gps.error) {
    btn?.classList.add('busy');
    toast('ищу ваше место…', 0);
    gps.start();
    return;
  }
  if (gps.error) {
    gps.error = null;
    btn?.classList.add('busy');
    gps.start();
    return;
  }
  const fix = gps.fix;
  const d = gps.describe();
  if (!moveThere) return;
  if (!inCity(fix.x, fix.z)) {
    toast(`вы вне собранной карты: ${d.coord}`, 4200);
    return;
  }
  teleport(fix.x, fix.z);
  const street = world.nearestStreet(player.pos.x, player.pos.z, 120);
  const acc = d.accuracy > 60 ? `, точность ±${d.accuracy} м` : '';
  toast(`вы здесь${street ? `: ${street}` : ''}${acc}`, 4200);
  if (!started) { started = true; ui.enterGame(); player.enabled = true; }
}

function teleport(x, z) {
  clearRoute();
  const [nx, nz] = findFreeSpot(x, z);
  player.setPosition(nx, nz, player.yaw);
  player.flying = false;
  world.update(player.pos, 0.5);
}

// ------------------------------------------------------------------ оверлеи
function openMap() {
  ui.show('map');
  mapView.resizeBig();
  mapView.drawBig(player);
  player.unlock();
}

function closeMap() {
  ui.hide('map');
  if (started) player.lock();
}

document.getElementById('mapcanvas').addEventListener('click', (e) => {
  if (!mapView) return;
  const pos = mapView.screenToWorld(e.clientX, e.clientY);
  if (!pos) {
    closeMap();
    return;
  }
  teleport(pos[0], pos[1]);
  closeMap();
});

document.getElementById('mapclose').addEventListener('click', () => closeMap());

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  if (mapView && ui.isOpen('map')) {
    mapView.resizeBig();
    mapView.drawBig(player);
  }
});

player.onLockChange = (locked) => {
  if (locked) {
    ui.hide('menu');
    return;
  }
  if (!started) return;
  if (ui.isOpen('map') || ui.isOpen('teleport') || ui.isOpen('settings') || ui.isOpen('help')) return;
  openMenu();
};

// ------------------------------------------------------------------ клавиши
window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  const code = e.code;

  if (code === 'Escape') {
    for (const id of ['map', 'teleport', 'settings', 'help']) {
      if (ui.isOpen(id)) {
        ui.hide(id);
        if (started) player.lock();
        return;
      }
    }
    if (started && !player.locked) openMenu();
    return;
  }

  if (!started) return;

  switch (code) {
    case 'KeyM':
      toggleMap();
      break;
    case 'KeyT':
      togglePanel('teleport');
      break;
    case 'KeyG':
      gpsFindMe(true);
      break;
    case 'KeyK':
      toggleSatellite();
      break;
    case 'KeyH':
      togglePanel('help');
      break;
    case 'KeyO':
      togglePanel('settings');
      break;
    case 'KeyF':
      if (touch) touch.setFlying(!player.flying);
      else {
        player.flying = !player.flying;
        player.vel.set(0, 0, 0);
        if (player.flying) player.pos.y = Math.max(player.pos.y, 12);
      }
      break;
    case 'KeyP':
      sky.paused = !sky.paused;
      break;
    case 'BracketLeft':
      sky.addHours(-1);
      break;
    case 'BracketRight':
      sky.addHours(1);
      break;
    case 'KeyL':
      showLabels = !showLabels;
      break;
    default:
      break;
  }
});

// ------------------------------------------------------------------ цикл
let last = performance.now();
let fpsAcc = 0;
let fpsFrames = 0;
let fpsShown = 60;
let hudTimer = 0;
let miniFrame = 0;
let streetName = null;
let districtName = 'Красноярск';

function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;

  fpsAcc += dt;
  fpsFrames++;
  if (fpsAcc > 0.5) {
    fpsShown = Math.round(fpsFrames / fpsAcc);
    fpsAcc = 0;
    fpsFrames = 0;
  }

  sky.update(dt);
  sharedUniforms.uTime.value += dt;
  updateLamps(env.night);
  player.update(dt);
  // небо и дальние сопки — фон, который едет за камерой: иначе на краю карты
  // камера выходит за их сферу и получается чёрное небо и «стена»
  sky.dome.position.set(camera.position.x, 0, camera.position.z);
  horizon.position.set(camera.position.x, heightAt(camera.position.x, camera.position.z) - 120, camera.position.z);
  world.opts.radius = player.flying && player.pos.y > 30 ? Math.max(radiusBase, RADIUS_FLY) : radiusBase;
  world.update(player.pos, dt);
  if (traffic && started) traffic.update(dt, world, camera.position.x, camera.position.z);
  world.landmarks.update(camera.position, showLabels && started);

  if (started && DEBUG && params.has('ref')) {
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
    refBig.position.copy(camera.position).addScaledVector(fwd, 60);
    refSmall.position.copy(camera.position).addScaledVector(fwd, 20);
  }

  if (started && DEBUG) {
    const dbg = document.getElementById('dbg');
    if (dbg) {
      let extra = '';
      const first = world.cells.values().next().value;
      if (first) {
        let bmesh = null;
        for (const c of world.cells.values()) {
          const m = c.group.children.find((x) => x.name === 'buildings');
          if (m) { bmesh = m; break; }
        }
        if (bmesh) {
          const bb = new THREE.Box3().setFromObject(bmesh);
          const s2 = new THREE.Vector3();
          bb.getSize(s2);
          const pa = bmesh.geometry.getAttribute('position');
          extra += ` | B ${s2.x.toFixed(0)}x${s2.y.toFixed(0)}x${s2.z.toFixed(0)} v0 ${pa.getX(0).toFixed(0)},${pa.getY(0).toFixed(1)},${pa.getZ(0).toFixed(0)}`
            + ` | bcnt ${world.stats.buildings} vis ${bmesh.visible} mat ${bmesh.material.type}`;
        }
        const box = new THREE.Box3().setFromObject(first.group);
        const sz = new THREE.Vector3();
        box.getSize(sz);
        extra += ` | bb ${sz.x.toFixed(0)}x${sz.y.toFixed(0)}x${sz.z.toFixed(0)} min ${box.min.x.toFixed(0)},${box.min.z.toFixed(0)}`
          + (first.colliders[0]
            ? ` | b0 ${Array.from(first.colliders[0].ring.slice(0, 4)).join(',')}`
            : ' | b0 —');
      }
      extra += ` | near ${world.queryBuildings(player.pos.x, player.pos.z, 60).length}`;
      dbg.textContent = `cam ${camera.position.x.toFixed(0)} ${camera.position.y.toFixed(1)} ${camera.position.z.toFixed(0)}`
        + ` | rot ${camera.rotation.x.toFixed(2)},${camera.rotation.y.toFixed(2)} fov ${camera.fov} asp ${camera.aspect.toFixed(2)}`
        + ` | tris ${renderer.info.render.triangles} | calls ${renderer.info.render.calls} | cells ${world.cells.size}` + extra;
    }
  }

  hudTimer += dt;
  if (hudTimer > 0.28 && started) {
    hudTimer = 0;
    streetName = world.nearestStreet(player.pos.x, player.pos.z, 45);
    ui.updateHUD({ player, sky, fps: fpsShown, street: streetName, district: districtName });
  }

  if (mapView && started) {
    miniFrame++;
    if (miniFrame % 2 === 0) mapView.drawMini(player);
    if (ui.isOpen('map')) mapView.drawBig(player);
  }

  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

const params = new URLSearchParams(location.search);
if (params.has('time')) sky.setTime(Number(params.get('time')));
if (params.has('auto')) {
  const t = setInterval(() => {
    if (!ui.el.enter.disabled) {
      clearInterval(t);
      enter();
      const mode = params.get('cam');
      if (params.has('pos')) {
        const [px, pz] = params.get('pos').split(',').map(Number);
        player.pos.set(px, params.has('y') ? Number(params.get('y')) : player.pos.y, pz);
      }
      if (params.has('yaw')) player.yaw = (Number(params.get('yaw')) * Math.PI) / 180;
      if (params.has('pitch')) player.pitch = (Number(params.get('pitch')) * Math.PI) / 180;
      if (mode === 'top') {
        player.flying = true;
        player.pos.set(SPAWN_X, 700, SPAWN_Z);
        player.pitch = -1.5;
        camera.position.set(SPAWN_X, 700, SPAWN_Z);
        camera.rotation.set(-1.5, 0, 0, 'YXZ');
      } else if (mode === 'fly') {
        player.flying = true;
        if (!params.has('pos')) player.pos.set(SPAWN_X, 120, SPAWN_Z);
        if (!params.has('pitch')) player.pitch = -0.35;
      } else if (mode === 'look') {
        player.flying = true;
        player.pos.set(SPAWN_X, 40, SPAWN_Z);
        const bs = world.queryBuildings(SPAWN_X, SPAWN_Z, 400);
        if (bs.length) {
          bs.sort((a, b) => Math.hypot(a.ring[0] - SPAWN_X, a.ring[1] - SPAWN_Z)
            - Math.hypot(b.ring[0] - SPAWN_X, b.ring[1] - SPAWN_Z));
          const t = bs[0];
          const dx = t.ring[0] - SPAWN_X;
          const dz = t.ring[1] - SPAWN_Z;
          player.yaw = Math.atan2(-dx, -dz);
          player.pitch = -0.25;
          refBig.position.set(SPAWN_X + dx * 0.4, 15, SPAWN_Z + dz * 0.4);
          refSmall.position.set(SPAWN_X + dx * 0.4 + 12, 1.5, SPAWN_Z + dz * 0.4);
        }
      }
    }
  }, 300);
}

boot().then(() => requestAnimationFrame(frame)).catch((e) => {
  const el = document.getElementById('errlog');
  el.textContent += `\n[boot] ${e && (e.stack || e)}`;
  el.style.display = 'block';
  console.error(e);
});
