/**
 * Векторная карта города на MapLibre GL JS.
 *
 * Тайлы лежат одним файлом public/map/city.pmtiles: их собрал tippecanoe из
 * наших же данных OSM (tools/build_map_tiles.py), поэтому карта совпадает с
 * миром один в один и не требует ни ключей, ни чужих серверов. MapLibre
 * читает pmtiles по HTTP Range, так что 11 МБ файла никто не качает целиком.
 */

import { worldToLatLon, latLonToWorld } from '../core/geo.js';

const PMTILES_URL = new URL('../../map/city.pmtiles', import.meta.url).href;
const WATER_GEOJSON_URL = new URL('../../map/water.geojson', import.meta.url).href;
const VENDOR = new URL('../../vendor/', import.meta.url);

const MAJOR = ['motorway', 'motorway_link', 'trunk', 'trunk_link', 'primary', 'primary_link'];
const MID = ['secondary', 'secondary_link', 'tertiary', 'tertiary_link', 'residential', 'unclassified', 'living_street'];
const PARK = ['park', 'garden', 'grassland', 'wood', 'scrub', 'heath', 'pitch', 'golf_course', 'cemetery', 'grave_yard', 'sand', 'bare_rock'];

let libsPromise = null;

function loadLibs() {
  if (libsPromise) return libsPromise;
  libsPromise = (async () => {
    if (!document.querySelector('link[data-maplibre]')) {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = new URL('maplibre-gl.css', VENDOR).href;
      link.dataset.maplibre = '1';
      document.head.append(link);
    }
    const [ml, pm] = await Promise.all([
      import(new URL('maplibre-gl.mjs', VENDOR).href),
      import(new URL('pmtiles/index.js', VENDOR).href),
    ]);
    // сборка maplibre отдаёт только именованные экспорты, без default
    ml.addProtocol('pmtiles', new pm.Protocol().tile);
    return ml;
  })();
  return libsPromise;
}

function roadWidth(base, growth) {
  return ['interpolate', ['linear'], ['zoom'], 11, base, 14, base * growth, 17, base * growth * growth];
}

function style() {
  const road = (id, classes, color, base, growth, extra = {}) => ({
    id,
    type: 'line',
    source: 'city',
    'source-layer': 'road',
    filter: ['in', ['get', 'cls'], ['literal', classes]],
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': color, 'line-width': roadWidth(base, growth), ...extra },
  });

  return {
    version: 8,
    name: 'Красноярск',
    sources: {
      city: { type: 'vector', url: `pmtiles://${PMTILES_URL}` },
      watercity: { type: 'geojson', data: WATER_GEOJSON_URL },
      route: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
    },
    layers: [
      { id: 'bg', type: 'background', paint: { 'background-color': '#080d11' } },
      {
        id: 'landuse',
        type: 'fill',
        source: 'city',
        'source-layer': 'landuse',
        paint: {
          'fill-color': [
            'match', ['get', 'kind'],
            PARK, '#16301f',
            ['parking', 'basin'], '#151b20',
            '#131a1f',
          ],
          'fill-opacity': 0.9,
        },
      },
      {
        id: 'waterway',
        type: 'line',
        source: 'city',
        'source-layer': 'waterway',
        paint: {
          'line-color': '#1b4f66',
          'line-width': ['interpolate', ['linear'], ['zoom'], 9, 0.6, 15, 3],
        },
      },
      {
        id: 'water',
        type: 'fill',
        source: 'city',
        'source-layer': 'water',
        paint: { 'fill-color': '#11425a' },
      },
      {
        id: 'water-city',
        type: 'fill',
        source: 'watercity',
        paint: { 'fill-color': '#11425a' },
      },
      {
        // обводка тем же цветом: закрывает щели на стыках кусков реки
        id: 'water-city-edge',
        type: 'line',
        source: 'watercity',
        paint: {
          'line-color': '#11425a',
          'line-width': ['interpolate', ['linear'], ['zoom'], 10, 0.8, 16, 2.4],
        },
      },
      {
        id: 'rail',
        type: 'line',
        source: 'city',
        'source-layer': 'rail',
        paint: { 'line-color': '#39404a', 'line-width': 1.3, 'line-dasharray': [2, 2] },
      },
      road('road-minor', ['service', 'track', 'footway', 'path', 'cycleway', 'steps', 'corridor', 'platform', 'bridleway'], '#39424a', 0.6, 1.5),
      road('road-mid', MID, '#4c555d', 1.4, 1.35),
      road('road-major', MAJOR, '#6d7881', 2.2, 1.3),
      {
        id: 'building',
        type: 'fill',
        source: 'city',
        'source-layer': 'building',
        minzoom: 12.5,
        paint: {
          'fill-color': ['interpolate', ['linear'], ['zoom'], 13, '#1b2229', 16, '#232c34'],
          'fill-outline-color': '#2c353d',
        },
      },
      {
        id: 'poi',
        type: 'circle',
        source: 'city',
        'source-layer': 'poi',
        minzoom: 12.5,
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 13, 2, 16, 4.5],
          'circle-color': ['match', ['get', 'kind'], ['church', 'cathedral', 'monastery'], '#f4d79a', '#f2c078'],
          'circle-stroke-width': 0.8,
          'circle-stroke-color': 'rgba(8, 13, 17, 0.9)',
        },
      },
      {
        id: 'route',
        type: 'line',
        source: 'route',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': '#7fd4c1',
          'line-width': ['interpolate', ['linear'], ['zoom'], 11, 2, 16, 5],
          'line-opacity': 0.9,
        },
      },
    ],
  };
}

const ARROW = '<svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true">'
  + '<path d="M12 2.4 20 21 12 16.6 4 21Z" fill="#7fd4c1" stroke="#0a1014" stroke-width="1.6"/></svg>';

export class VectorMap {
  constructor(container, options = {}) {
    this.container = container;
    this.onPick = options.onPick || (() => {});
    this.markers = [];
    this.target = null;
    this.route = null;
    this.map = null;
    this.ready = null;
    this.pending = null;
  }

  /** Создаём карту при первом показе: до этого оверлей скрыт и размеров нет. */
  ensure() {
    if (this.ready) return this.ready;
    this.ready = (async () => {
      const maplibregl = await loadLibs();
      this.maplibregl = maplibregl;
      if (!this.container.clientWidth) await new Promise((r) => setTimeout(r, 60));

      const map = new maplibregl.Map({
        container: this.container,
        style: style(),
        center: [92.87, 56.01],
        zoom: 14,
        attributionControl: { compact: true },
        dragRotate: false,
        pitchWithRotate: false,
      });
      this.map = map;
      if (new URLSearchParams(location.search).has('debug')) window.__vmap = this;

      // карта остаётся «север сверху»: вращение пальцем только путает
      map.touchZoomRotate?.disableRotation?.();
      map.addControl(new maplibregl.ScaleControl({ maxWidth: 110, unit: 'metric' }));
      map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');

      const arrow = document.createElement('div');
      arrow.className = 'vmap-me';
      arrow.innerHTML = ARROW;
      this.meMarker = new maplibregl.Marker({ element: arrow, rotationAlignment: 'viewport' })
        .setLngLat([92.87, 56.01])
        .addTo(map);

      const dot = document.createElement('div');
      dot.className = 'vmap-target';
      this.targetMarker = new maplibregl.Marker({ element: dot }).setLngLat([92.87, 56.01]);

      map.on('click', (e) => {
        const { lat, lng } = e.lngLat;
        this.target = [lng, lat];
        this.targetMarker.setLngLat([lng, lat]).addTo(map);
        this.onPick(lng, lat);
      });
      map.on('moveend', () => this.drawLabels());
      map.on('zoomend', () => this.drawLabels());

      await new Promise((resolve) => {
        map.on('load', () => resolve());
        map.on('error', (e) => console.warn('векторная карта', e?.error?.message || e));
      });
      if (this.pending) this.apply(this.pending);
      return map;
    })();
    return this.ready;
  }

  /** Подписи районов, ориентиров и улиц — обычными маркерами, чтобы не тащить шрифты. */
  drawLabels() {
    const map = this.map;
    if (!map) return;
    for (const m of this.markers) m.remove();
    this.markers = [];
    const zoom = map.getZoom();
    const bounds = map.getBounds();
    const inside = (lon, lat) => bounds.contains([lon, lat]);
    const placed = [];
    const add = (lon, lat, text, cls) => {
      const p = map.project([lon, lat]);
      const w = text.length * (cls === 'city' ? 8 : 6.2);
      if (placed.some(([px, py, pw]) => Math.abs(py - py0(p)) < 16 && Math.abs(px - p.x) < (pw + w) / 2)) return;
      placed.push([p.x, p.y, w]);
      const el = document.createElement('div');
      el.className = `vmap-label ${cls}`;
      el.textContent = text;
      const marker = new this.maplibregl.Marker({ element: el }).setLngLat([lon, lat]).addTo(map);
      this.markers.push(marker);
    };

    const py0 = (p) => p.y;
    let budget = zoom >= 13 ? 26 : 16;
    for (const d of this.places || []) {
      if (budget <= 0) break;
      const [lat, lon] = worldToLatLon(d.x, d.z);
      if (!inside(lon, lat)) continue;
      add(lon, lat, d.n, 'city');
      budget -= 1;
    }
    if (zoom >= 13) {
      let poiBudget = 18;
      for (const p of this.pois || []) {
        if (poiBudget <= 0) break;
        const [lat, lon] = worldToLatLon(p.x, p.z);
        if (!inside(lon, lat)) continue;
        add(lon, lat, p.n, 'poi');
        poiBudget -= 1;
      }
    }
    if (zoom >= 13.5) {
      let streetBudget = 14;
      for (const [name, x, z] of this.streets || []) {
        if (streetBudget <= 0) break;
        const [lat, lon] = worldToLatLon(x, z);
        if (!inside(lon, lat)) continue;
        add(lon, lat, name, 'street');
        streetBudget -= 1;
      }
    }
  }

  /** Центр, маркер игрока и маршрут: то, что меняется при каждом открытии. */
  apply(view) {
    if (!this.ready) { this.pending = view; return; }
    const map = this.map;
    if (!map || !map.isStyleLoaded()) { this.pending = view; return; }
    const [lat, lon] = worldToLatLon(view.x, view.z);
    map.jumpTo({ center: [lon, lat], zoom: view.zoom ?? 15 });
    this.meMarker.setLngLat([lon, lat]);
    this.meMarker.setRotation(((-view.yaw + Math.PI) * 180) / Math.PI);
    if (view.route) {
      const coords = view.route.map(([x, z]) => {
        const [lat, lon] = worldToLatLon(x, z);
        return [lon, lat];
      });
      map.getSource('route')?.setData({
        type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: coords.length > 1 ? coords : [] },
      });
    } else {
      map.getSource('route')?.setData({ type: 'FeatureCollection', features: [] });
    }
    this.drawLabels();
  }

  show(view) {
    this.container.classList.remove('hidden');
    if (!view) return;
    this.ensure().then(() => {
      this.map?.resize();
      this.apply(view);
    });
  }

  hide() {
    this.container.classList.add('hidden');
  }

  resize() {
    this.map?.resize();
  }

  /** Данные для подписей приходят из мира: районы, ориентиры, названия улиц. */
  setLabels({ places, pois }) {
    this.places = places;
    this.pois = pois;
  }

  clearTarget() {
    this.target = null;
    this.targetMarker?.remove();
  }

  worldOfTarget() {
    if (!this.target) return null;
    const [x, z] = latLonToWorld(this.target[1], this.target[0]);
    return [x, z];
  }
}
