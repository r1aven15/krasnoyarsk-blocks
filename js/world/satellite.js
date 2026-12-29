/**
 * Спутниковая подложка: настоящая фотография земли из World Imagery под
 * кубическими домами. Клетка 1×1 км натягивается на сетку по рельефу,
 * поэтому «гибрид» выглядит как карты: снимок снизу, объём сверху.
 *
 * Данные © Esri, Maxar, Earthstar Geographics и участники GIS User Community.
 */
import * as THREE from 'three';
import { CELL, worldToLatLon } from '../core/geo.js';
import { heightAt } from '../core/terrain.js';
import { isWater } from '../core/watermask.js';

const ZOOM = 16;
const TILE = 256;
const CANVAS = 640;
const CANVAS_LOW = 384;
const MAX_CACHE = 40;
const MAX_PARALLEL = 4;
const SEG = 24;

/** Слои «крашеной» земли: в режиме снимка их заменяет фотография. */
export const PAINTED_GROUND = new Set(['ground', 'landuse', 'yards', 'yards-flat']);

const tileUrl = (z, x, y) => `https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`;

function toPx(lat, lon, z = ZOOM) {
  const n = TILE * 2 ** z;
  const rad = (lat * Math.PI) / 180;
  return [
    ((lon + 180) / 360) * n,
    ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n,
  ];
}

let running = 0;
const waiting = [];

function schedule(fn) {
  return new Promise((resolve, reject) => {
    waiting.push({ fn, resolve, reject });
    pump();
  });
}

function pump() {
  while (running < MAX_PARALLEL && waiting.length) {
    const job = waiting.shift();
    running++;
    job.fn().then(job.resolve, job.reject).finally(() => { running--; pump(); });
  }
}

function loadImage(url) {
  return schedule(() => new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`тайл ${url}`));
    img.src = url;
  }));
}

const cache = new Map();

async function cellCanvas(cx, cz, size) {
  const key = `${cx}_${cz}_${size}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const x0 = cx * CELL;
  const z0 = cz * CELL;
  const [latN, lonW] = worldToLatLon(x0, z0);
  const [latS, lonE] = worldToLatLon(x0 + CELL, z0 + CELL);
  const [px0, py0] = toPx(latN, lonW);
  const [px1, py1] = toPx(latS, lonE);
  const w = px1 - px0;
  const h = py1 - py0;

  const cv = document.createElement('canvas');
  cv.width = size;
  cv.height = size;
  const ctx = cv.getContext('2d');

  const ix0 = Math.floor(px0 / TILE);
  const ix1 = Math.floor(px1 / TILE);
  const iy0 = Math.floor(py0 / TILE);
  const iy1 = Math.floor(py1 / TILE);
  const jobs = [];
  for (let ix = ix0; ix <= ix1; ix++) {
    for (let iy = iy0; iy <= iy1; iy++) {
      jobs.push(
        loadImage(tileUrl(ZOOM, ix, iy))
          .then((img) => {
            const sx = ((ix * TILE - px0) / w) * size;
            const sy = ((iy * TILE - py0) / h) * size;
            const sw = (TILE / w) * size;
            const sh = (TILE / h) * size;
            ctx.drawImage(img, sx, sy, sw + 0.5, sh + 0.5);
          })
          .catch(() => null),
      );
    }
  }
  await Promise.all(jobs);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.flipY = false;
  const record = { tex, px0, py0, w, h };
  cache.set(key, record);
  if (cache.size > MAX_CACHE) {
    const oldest = cache.keys().next().value;
    cache.get(oldest).tex.dispose();
    cache.delete(oldest);
  }
  return record;
}

function overlayGeometry(cx, cz, record) {
  const n = SEG;
  const verts = (n + 1) * (n + 1);
  const pos = new Float32Array(verts * 3);
  const uv = new Float32Array(verts * 2);
  const x0 = cx * CELL;
  const z0 = cz * CELL;
  for (let j = 0; j <= n; j++) {
    for (let i = 0; i <= n; i++) {
      const k = j * (n + 1) + i;
      const x = x0 + (i / n) * CELL;
      const z = z0 + (j / n) * CELL;
      const h = heightAt(x, z);
      pos[k * 3] = x;
      // под водой снимок топим: русло закрывает отдельная поверхность реки
      pos[k * 3 + 1] = isWater(x, z) ? h - 6 : h + 0.16;
      pos[k * 3 + 2] = z;
      const [lat, lon] = worldToLatLon(x, z);
      const [px, py] = toPx(lat, lon);
      uv[k * 2] = (px - record.px0) / record.w;
      uv[k * 2 + 1] = (py - record.py0) / record.h;
    }
  }
  const index = [];
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const a = j * (n + 1) + i;
      const b = a + 1;
      const c = a + n + 1;
      const d = c + 1;
      index.push(a, c, b, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex(index);
  geo.computeVertexNormals();
  return geo;
}

export class SatelliteGround {
  constructor(scene, { low = false } = {}) {
    this.scene = scene;
    // на телефоне снимок мельче: память и загрузка важнее лишних пикселей
    this.size = low ? CANVAS_LOW : CANVAS;
    this.enabled = false;
    this.layers = new Map();
    // свет в городе вклеен в цвета вершин, поэтому снимок рисуем базовым
    // материалом: так он не пересвечивается и не темнеет от сцены
    this.material = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.material.polygonOffset = true;
    // слой ложится выше нарисованной травы и газонов (+2/+4), но ниже дорог (0):
    // асфальт остаётся вектором поверх снимка, как в гибридном слое карт
    this.material.polygonOffsetFactor = 1;
    this.material.polygonOffsetUnits = 2;
  }

  setEnabled(value, cells) {
    this.enabled = !!value;
    if (!this.enabled) {
      for (const [key, mesh] of this.layers) {
        if (mesh) {
          this.scene.remove(mesh);
          mesh.geometry.dispose();
          mesh.material.dispose();
        }
        this.layers.delete(key);
      }
      return;
    }
    if (cells) for (const cell of cells) this.attach(cell.cx, cell.cz);
  }

  attach(cx, cz) {
    if (!this.enabled) return;
    const key = `${cx}_${cz}`;
    if (this.layers.has(key)) return;
    this.layers.set(key, null);
    cellCanvas(cx, cz, this.size)
      .then((record) => {
        if (!this.enabled || !this.layers.has(key)) return;
        const material = this.material.clone();
        material.map = record.tex;
        const mesh = new THREE.Mesh(overlayGeometry(cx, cz, record), material);
        mesh.name = 'satellite';
        mesh.renderOrder = -1;
        this.scene.add(mesh);
        this.layers.set(key, mesh);
      })
      .catch(() => { this.layers.delete(key); });
  }

  detach(cx, cz) {
    const key = `${cx}_${cz}`;
    const mesh = this.layers.get(key);
    if (mesh) {
      this.scene.remove(mesh);
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    this.layers.delete(key);
  }
}
