import * as THREE from 'three';
import { World } from './world/world.js';
import { Sky } from './world/sky.js';
import { Player } from './player/player.js';
import { UI, TELEPORTS } from './ui/hud.js';
import { RequestPanel } from './ui/request.js';
import { MapView } from './ui/map.js';
import { VectorMap } from './ui/vectormap.js';
import { setupMobile, goFullscreen, syncRotateHint } from './ui/mobile.js';
import { TouchControls, detectTouch } from './ui/touch.js';
import { fetchJSON } from './core/net.js';
import { latLonToWorld, worldToLatLon, formatCoord, insideBox } from './core/geo.js';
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
// туман тот же, что в шейдерах домов и дорог: земля на горизонте не должна
// оставаться ярко-зелёной, когда город уже утонул в дымке
scene.fog = new THREE.FogExp2(env.fogColor.getHex(), env.fogDensity);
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
if (DEBUG) window.__game = { scene, camera, player, world, THREE, get traffic() { return traffic; } };
player.touchMode = IS_TOUCH;

const [SPAWN_X, SPAWN_Z] = latLonToWorld(56.0136, 92.8724);
player.setPosition(SPAWN_X, SPAWN_Z, -2.2);
camera.position.set(SPAWN_X, heightAt(SPAWN_X, SPAWN_Z) + 1.72, SPAWN_Z);
camera.rotation.set(0, -2.2, 0, 'YXZ');

const ui = new UI({ poiKinds: [], map: null, cells: [] });
let mapView = null;
let vmap = null;
let mapMode = 'raster';
let currentRoute = null;
let touch = null;
let started = false;
let showLabels = true;
let search = null;
let routeSearch = null;
let traffic = null;
let requestPanel = null;

/** Ближайший адрес из индекса — чтобы не заставлять человека искать улицу руками. */
function nearestAddress(x, z, limit = 140) {
  let best = null;
  for (const item of search?.items || []) {
    if (item.kind !== 'address') continue;
    const dist = Math.hypot(item.x - x, item.z - z);
    if (!best || dist < best.dist) best = { name: item.name, dist };
  }
  return best && best.dist <= limit ? best : null;
}
let routeMesh = null;
let toastTimer = 0;
let gps = null;
let gpsWatchdog = 0;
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
function handleStartQuery() {
  const q = new URLSearchParams(location.search);
  if (q.has('gps')) setTimeout(() => openGps(), 600);
  else if (q.has('route')) setTimeout(() => openRoute(), 600);
}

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

  setupVectorMap(lmRes);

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
  requestPanel = new RequestPanel({
    getPos: () => [player.pos.x, player.pos.z],
    findAddress: nearestAddress,
    toast,
  });
  ui.onRequest = () => requestPanel.show();

  routeSearch = new Search(world, { box: 'route-search', list: 'route-results' });
  routeSearch.items = search.items;
  routeSearch.streets = search.streets;
  routeSearch.onPick = (item) => routeTo(item);
  setupRoutePanel();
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
  // плотность машин по умолчанию — все 100%; без этого ползунок стоял на 50%, а ехали все
  ui.initSlider('s-cars', 100);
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
// «Закрыть» в диалогах возвращает мышь в игру, как и Esc
ui.onClose = () => { if (started) player.lock(); };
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
  else if (id === 's-cars') { if (traffic) traffic.density = value / 100; }
  else if (id === 's-time') sky.speed = value;
};

function isBlocked(x, z) {
  if (world.isWater(x, z) && !world.isOnBridge(x, z)) return true;
  const list = world.queryBuildings(x, z, 1.2);
  for (const b of list) if (insideBox(x, z, b)) return true;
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
  showRouteChip(null);
  routeStatus('');
  document.getElementById('routebtn')?.classList.remove('on');
  currentRoute = null;
  if (mapView) mapView.setRoute(null);
  if (vmap && ui.isOpen('map')) vmap.apply(mapState());
  if (!routeMesh) return;
  scene.remove(routeMesh);
  routeMesh.geometry.dispose();
  routeMesh = null;
}

function routeStatus(text, isError = false) {
  const el = document.getElementById('route-status');
  if (!el) return;
  el.textContent = text || '';
  el.classList.toggle('err', !!isError);
}

function showRouteChip(text) {
  const chip = document.getElementById('routechip');
  const label = document.getElementById('routechip-text');
  if (!chip || !label) return;
  if (!text) { chip.classList.add('hidden'); return; }
  label.textContent = text;
  chip.classList.remove('hidden');
}

function routeFromLabel() {
  const el = document.getElementById('route-place');
  if (!el) return;
  const street = world.nearestStreet(player.pos.x, player.pos.z, 160);
  el.textContent = street || `${Math.round(player.pos.x)}, ${Math.round(player.pos.z)}`;
}

/** «Далеко» — не ошибка: цель просто стоит в стороне от улиц. */
function routeErrorText(res) {
  const a = Math.round(res.a ?? 0);
  const b = Math.round(res.b ?? 0);
  if (res.error === 'нет связи') {
    return `до цели ${b} м, но пешеходной связи нет — попробуйте соседнюю улицу`;
  }
  if (res.error === 'далеко') return `цель в ${b} м от улиц, ближе ${a} м не подойти`;
  if (res.error === 'пусто') return 'в этих краях нет данных об улицах';
  return `маршрут не найден${res.error ? ` (${res.error})` : ''}`;
}

async function routeTo(item) {
  if (!search) return;
  routeStatus('строю маршрут…', false);
  toast('строю маршрут…', 0);
  try {
    const from = [player.pos.x, player.pos.z];
    const res = await computeRoute(world, from, [item.x, item.z], (p) => {
      toast(`строю маршрут… ${Math.round(p * 100)}%`, 0);
    });
    if (!res || !res.path || res.path.length < 2) {
      const why = res ? routeErrorText(res) : 'маршрут не найден';
      routeStatus(why, true);
      toast(why, 4200);
      console.warn('route failed', res);
      return;
    }
    clearRoute();
    routeMesh = makeRouteMesh(res.path);
    scene.add(routeMesh);
    currentRoute = res.path;
    if (mapView) mapView.setRoute(res.path);
    if (vmap && ui.isOpen('map')) vmap.apply(mapState());
    const km = res.length / 1000;
    const minutes = Math.max(1, Math.round(res.length / 80));
    const distance = km < 1 ? `${Math.round(res.length)} м` : `${km.toFixed(1)} км`;
    const summary = `${distance} · ${minutes} мин пешком до «${item.name}»`;
    routeStatus(summary, false);
    showRouteChip(summary);
    document.getElementById('routebtn')?.classList.add('on');
    toast(`маршрут ${distance} · ${minutes} мин пешком`, 5200);
    ui.hide('teleport');
    ui.hide('route');
    search.clear();
    routeSearch?.clear();
    if (!started) { started = true; ui.enterGame(); player.enabled = true; }
    player.lock();
  } catch (e) {
    routeStatus('не удалось построить маршрут', true);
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

function gpsStatus(text, isError = false) {
  const el = document.getElementById('gps-status');
  if (!el) return;
  el.textContent = text;
  el.classList.toggle('err', !!isError);
}

function gpsCoordText(fix) {
  const d = gps.describe();
  const place = world.nearestStreet(fix.x, fix.z, 250);
  const acc = d.accuracy > 40 ? ` · точность ±${d.accuracy} м` : '';
  return `${d.coord}${place ? ` · ${place}` : ''}${acc}`;
}

function gpsApply(fix) {
  gpsStatus(fix.inCity ? 'нашли вас' : 'вы за пределами собранной карты');
  const coord = document.getElementById('gps-coord');
  if (coord) coord.textContent = gpsCoordText(fix);
  if (fix.inCity) {
    teleport(fix.x, fix.z);
    const street = world.nearestStreet(player.pos.x, player.pos.z, 160);
    const d = gps.describe();
    toast(`вы здесь${street ? `: ${street}` : ''}${d.accuracy > 60 ? `, точность ±${d.accuracy} м` : ''}`, 4200);
    if (!started) { started = true; ui.enterGame(); player.enabled = true; }
  }
}

function setupGps() {
  const btn = document.getElementById('gpsbtn');
  if (!btn) return;
  gps = new Gps({
    area: world.meta.map,
    onChange: (fix) => {
      clearTimeout(gpsWatchdog);
      btn.classList.remove('busy');
      btn.classList.add('on');
      if (mapView) mapView.setMe(fix);
      const coord = document.getElementById('gps-coord');
      if (coord) coord.textContent = gpsCoordText(fix);
      if (ui.isOpen('gps')) gpsStatus(fix.inCity ? 'нашли вас' : 'вы за пределами собранной карты');
    },
    onStatus: (text) => {
      btn.classList.remove('busy');
      gpsStatus(text, true);
      toast(`геолокация: ${text}`, 4000);
    },
  });
  btn.classList.remove('hidden');
  btn.addEventListener('click', () => openGps());
  document.getElementById('gps-refresh')?.addEventListener('click', () => {
    gps.error = null;
    gpsStatus('спрашиваю браузер…');
    gps.start();
  });
  document.getElementById('gps-go')?.addEventListener('click', () => {
    if (!gps.fix) { gpsStatus('сначала дождитесь координат', true); return; }
    gpsApply(gps.fix);
    ui.hide('gps');
    player.lock();
  });
  document.getElementById('gps-from')?.addEventListener('click', () => {
    ui.hide('gps');
    if (gps.fix && gps.fix.inCity) {
      teleport(gps.fix.x, gps.fix.z);
      openRoute();
    } else {
      openRoute();
    }
  });
  if (!gps.available) {
    btn.title = 'браузер не умеет геолокацию';
    btn.classList.add('busy');
    gpsStatus('этот браузер не умеет геолокацию', true);
    return;
  }
  if (IS_TOUCH) gps.start();
}

/** Панель «где я»: сразу объясняет, чего не хватает — разрешения или https. */
async function openGps() {
  ui.show('gps');
  player.unlock();
  const hint = document.getElementById('gps-coord');
  if (hint && gps.fix) hint.textContent = gpsCoordText(gps.fix);
  if (!window.isSecureContext) {
    gpsStatus('нужен https: по http браузер геолокацию запрещает', true);
    return;
  }
  if (gps.fix) { gpsStatus('координаты уже есть'); return; }
  let state = 'prompt';
  try {
    state = (await navigator.permissions?.query({ name: 'geolocation' }))?.state || 'prompt';
  } catch { /* Safari не умеет query — просто спрашиваем */ }
  if (state === 'denied') {
    gpsStatus('браузер запретил геолокацию: разрешите её в настройках сайта (замок в адресной строке) и нажмите «Искать заново»', true);
    return;
  }
  gpsStatus('спрашиваю браузер…');
  gps.error = null;
  gps.start();
  // браузер может не ответить вовсе (нет датчика, включён режим экономии)
  clearTimeout(gpsWatchdog);
  gpsWatchdog = setTimeout(() => {
    if (!gps.fix) {
      gpsStatus('ответа нет: браузер не дал координаты. Разрешите геолокацию для сайта и нажмите «Искать заново»', true);
    }
  }, 12000);
}

/** Клавиша G: панель «где я» с текущим состоянием геолокации. */
function gpsFindMe() {
  openGps();
}

/** Панель маршрута: цель выбирается поиском или из списка популярных мест. */
function openRoute() {
  if (!routeSearch) return;
  ui.show('route');
  player.unlock();
  routeFromLabel();
  routeStatus(routeMesh ? 'маршрут уже проложен — выберите новую цель' : '');
}

function setupRoutePanel() {
  document.getElementById('routebtn')?.addEventListener('click', openRoute);
  document.getElementById('btn-route')?.addEventListener('click', () => {
    ui.hide('menu');
    openRoute();
  });
  document.getElementById('btn-gps')?.addEventListener('click', () => {
    ui.hide('menu');
    openGps();
  });
  document.getElementById('route-clear')?.addEventListener('click', () => {
    clearRoute();
    routeStatus('маршрут убран');
  });
  document.getElementById('routechip-x')?.addEventListener('click', () => clearRoute());

  const list = document.getElementById('route-list');
  if (!list) return;
  for (const [name, lat, lon] of TELEPORTS) {
    const [x, z] = latLonToWorld(lat, lon);
    const btn = document.createElement('button');
    btn.textContent = name;
    btn.addEventListener('click', () => routeTo({ name, x, z }));
    list.appendChild(btn);
  }
}

function teleport(x, z) {
  clearRoute();
  const [nx, nz] = findFreeSpot(x, z);
  player.setPosition(nx, nz, player.yaw);
  player.flying = false;
  touch?.syncFlying();
  world.update(player.pos, 0.5);
}

// ------------------------------------------------------------------ оверлеи
/**
 * Векторная карта: тайлы из наших же данных OSM (tools/build_map_tiles.py),
 * поэтому улицы и дома на карте совпадают с тем, что видно в мире.
 */
function setupVectorMap(lmRes) {
  const POI_KINDS = new Set(['church', 'theatre', 'museum', 'stadium', 'tower', 'rock',
    'attraction', 'viewpoint', 'mall', 'station', 'university', 'townhall']);
  const kinds = world.meta.poiKinds || {};
  const container = document.getElementById('vmap');
  if (!container) return;

  vmap = new VectorMap(container, {
    onPick: (lon, lat) => {
      const [x, z] = latLonToWorld(lat, lon);
      container.dataset.pick = `${x},${z}`;
      const text = document.getElementById('vmapchip-text');
      if (text) text.textContent = formatCoord(x, z);
      document.getElementById('vmapchip')?.classList.remove('hidden');
    },
  });
  vmap.setLabels({
    places: (lmRes.districts || []).filter((d) => ['city', 'suburb', 'borough'].includes(d.k)),
    pois: (lmRes.poi || []).filter((p) => POI_KINDS.has(kinds[p.k])),
  });
  if (!vmap.streets) {
    fetchJSON('data/streets.json').then((list) => { vmap.streets = list; }).catch(() => {});
  }
}

function mapState() {
  const zoom = mapMode === 'vector' ? vmap?.map?.getZoom() : 15;
  return { x: player.pos.x, z: player.pos.z, yaw: player.yaw, zoom, route: currentRoute };
}

function setMapMode(mode) {
  mapMode = mode === 'vector' ? 'vector' : 'raster';
  const vector = mapMode === 'vector';
  document.getElementById('mapmode-raster')?.classList.toggle('on', !vector);
  document.getElementById('mapmode-vector')?.classList.toggle('on', vector);
  document.getElementById('mapcanvas')?.classList.toggle('hidden', vector);
  document.querySelector('#map .maplegend')?.classList.toggle('hidden', vector);
  document.getElementById('vmaphere')?.classList.toggle('hidden', !vector);
  document.getElementById('vmapchip')?.classList.toggle('hidden', !vector || !document.getElementById('vmap').dataset.pick);
  const hint = document.getElementById('maphint');
  if (hint) {
    hint.innerHTML = vector
      ? 'зум и панорама · тап ставит точку · <kbd>M</kbd> закрыть'
      : 'клик по карте — телепорт · <kbd>M</kbd> закрыть';
  }
  if (!ui.isOpen('map')) return;
  if (vector) {
    vmap?.show(mapState());
  } else {
    vmap?.hide();
    document.getElementById('vmapchip')?.classList.add('hidden');
    mapView.resizeBig();
    mapView.drawBig(player);
  }
}

function openMap() {
  ui.show('map');
  // карта в портрете удобнее, чем подсказка «поверните телефон»
  document.body.classList.add('map-open');
  if (mapMode === 'vector') {
    vmap?.show(mapState());
  } else {
    mapView.resizeBig();
    mapView.drawBig(player);
  }
  player.unlock();
}

function closeMap() {
  ui.hide('map');
  document.body.classList.remove('map-open');
  syncRotateHint();
  vmap?.hide();
  vmap?.clearTarget();
  document.getElementById('vmapchip')?.classList.add('hidden');
  if (started) player.lock();
}

document.getElementById('mapmode-raster')?.addEventListener('click', () => setMapMode('raster'));
document.getElementById('mapmode-vector')?.addEventListener('click', () => setMapMode('vector'));
document.getElementById('vmaphere')?.addEventListener('click', () => {
  vmap?.apply(mapState());
});

document.getElementById('vmapgo')?.addEventListener('click', () => {
  const pick = document.getElementById('vmap')?.dataset.pick;
  if (!pick) return;
  const [x, z] = pick.split(',').map(Number);
  if (!isFinite(x) || !isFinite(z)) return;
  if (!started) { started = true; ui.enterGame(); player.enabled = true; }
  teleport(x, z);
  closeMap();
});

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

// ------------------------------------------------------------------ установка
// Chrome отдаёт beforeinstallprompt — держим событие, показываем кнопку в паузе
let installEvent = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installEvent = e;
  document.getElementById('btn-install')?.classList.remove('hidden');
});
document.getElementById('btn-install')?.addEventListener('click', async () => {
  if (!installEvent) {
    toast('на телефоне: меню браузера → «Добавить на главный экран»', 5200);
    return;
  }
  installEvent.prompt();
  const { outcome } = await installEvent.userChoice.catch(() => ({ outcome: 'dismissed' }));
  if (outcome === 'accepted') toast('приложение установлено', 3200);
  installEvent = null;
});

if ('serviceWorker' in navigator && window.isSecureContext) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch((e) => console.warn('sw', e));
  });
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  if (mapView && ui.isOpen('map')) {
    if (mapMode === 'vector') vmap?.resize();
    else {
      mapView.resizeBig();
      mapView.drawBig(player);
    }
  }
});

player.onLockChange = (locked) => {
  if (locked) {
    ui.hide('menu');
    return;
  }
  if (!started) return;
  if (ui.isOpen('map') || ui.isOpen('teleport') || ui.isOpen('route') || ui.isOpen('gps')
    || ui.isOpen('request') || ui.isOpen('settings') || ui.isOpen('help')) return;
  openMenu();
};

// ------------------------------------------------------------------ клавиши
window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  const code = e.code;
  const target = e.target;
  const typing = !!target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA'
    || target.tagName === 'SELECT' || target.isContentEditable);

  if (code === 'Escape') {
    if (ui.isOpen('map')) {
      closeMap();
      return;
    }
    for (const id of ['teleport', 'route', 'gps', 'request', 'settings', 'help']) {
      if (ui.isOpen(id)) {
        ui.hide(id);
        if (started) player.lock();
        return;
      }
    }
    if (ui.isOpen('menu')) {
      ui.hide('menu');
      if (started) player.lock();
      return;
    }
    if (started && !player.locked) openMenu();
    return;
  }

  // в поле поиска буквы печатают, а не открывают панели (иначе «К» включает маршрут)
  if (typing) return;
  if (!started) return;

  switch (code) {
    case 'KeyM':
      toggleMap();
      break;
    case 'KeyT':
      togglePanel('teleport');
      break;
    case 'KeyG':
      gpsFindMe();
      break;
    case 'KeyR':
      if (ui.isOpen('route')) {
        ui.hide('route');
        if (started) player.lock();
      } else {
        openRoute();
      }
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
            ? ` | b0 ${first.colliders[0].cx.toFixed(0)},${first.colliders[0].cz.toFixed(0)}`
              + ` ${first.colliders[0].w.toFixed(1)}x${first.colliders[0].d.toFixed(1)}`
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
    if (ui.isOpen('map') && mapMode === 'raster') mapView.drawBig(player);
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
      if (params.get('map') === 'vector') {
        // ссылка вида ?map=vector сразу открывает карту улиц
        setMapMode('vector');
        setTimeout(() => openMap(), 400);
      }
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
          bs.sort((a, b) => Math.hypot(a.cx - SPAWN_X, a.cz - SPAWN_Z)
            - Math.hypot(b.cx - SPAWN_X, b.cz - SPAWN_Z));
          const t = bs[0];
          const dx = t.cx - SPAWN_X;
          const dz = t.cz - SPAWN_Z;
          player.yaw = Math.atan2(-dx, -dz);
          player.pitch = -0.25;
          if (refBig) refBig.position.set(SPAWN_X + dx * 0.4, 15, SPAWN_Z + dz * 0.4);
          if (refSmall) refSmall.position.set(SPAWN_X + dx * 0.4 + 12, 1.5, SPAWN_Z + dz * 0.4);
        }
      }
    }
  }, 300);
}

boot().then(() => { handleStartQuery(); requestAnimationFrame(frame); }).catch((e) => {
  const el = document.getElementById('errlog');
  el.textContent += `\n[boot] ${e && (e.stack || e)}`;
  el.style.display = 'block';
  console.error(e);
});
