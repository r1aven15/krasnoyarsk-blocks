import * as THREE from 'three';
import { CELL, cellKey, cellOf, pointInRing, distToSegment } from '../core/geo.js';
import { fetchJSON } from '../core/net.js';
import { buildCell } from './cell.js';
import { buildWater } from './water.js';
import { setWaterMask } from '../core/watermask.js';
import { Landmarks } from './landmarks.js';
import { buildRoevRuchei } from './roev.js';
import { buildBkz } from './bkz.js';
import { buildBigBen, BIGBEN } from './bigben.js';
import { buildYarygin } from './yarygin.js';
import { buildPredmost } from './predmost.js';
import { FarTerrain } from './ground.js';
import { SatelliteGround, PAINTED_GROUND } from './satellite.js';
import { heightAt } from '../core/terrain.js';

function rectDist(px, pz, cx, cz) {
  const minx = cx * CELL, maxx = minx + CELL;
  const minz = cz * CELL, maxz = minz + CELL;
  const dx = Math.max(minx - px, 0, px - maxx);
  const dz = Math.max(minz - pz, 0, pz - maxz);
  return Math.hypot(dx, dz);
}

export class World {
  constructor(scene, opts = {}) {
    this.scene = scene;
    this.opts = { radius: 2400, trees: 100, lamps: true, ...opts };
    this.meta = null;
    this.cells = new Map();
    this.loading = new Map();
    this.queue = [];
    this.queued = new Set();
    this.available = new Set();
    this.water = null;
    this.landmarks = null;
    this.districts = [];
    this.stats = { loaded: 0, buildings: 0, tris: 0 };
    this._scanTimer = 0;
    this.farGround = null;
  }

  async loadBase(onProgress = () => {}) {
    const meta = await fetchJSON('data/meta.json');
    this.meta = meta;
    this.available = new Set(meta.cells.map(([x, z]) => cellKey(x, z)));
    onProgress(0.25, 'карта города');
    const waterData = await fetchJSON('data/water.json');
    this.water = buildWater(waterData);
    setWaterMask((x, z) => this.water.mask.isWater(x, z));
    this.scene.add(this.water.group);
    onProgress(0.5, 'Енисей и набережные');
    this.farGround = new FarTerrain(this.scene);
    this.satellite = new SatelliteGround(this.scene, { low: !!this.opts.lowRes });
    const lm = await fetchJSON('data/landmarks.json');
    this.landmarks = new Landmarks(this.scene, lm, meta.poiKinds);
    this.scene.add(buildRoevRuchei());
    this.scene.add(buildBkz());
    // башня стоит на крыше администрации: 8 этажей, 276 дм по OSM
    this.scene.add(buildBigBen({ base: heightAt(BIGBEN.x, BIGBEN.z) + 27 }));
    this.scene.add(buildYarygin());
    this.scene.add(buildPredmost());
    this.districts = lm.districts;
    this.poi = lm.poi || [];
    onProgress(0.65, 'ориентиры');
  }

  cellsInRadius(px, pz, radius) {
    const out = [];
    const map = this.meta && this.meta.map;
    const [c0, r0] = cellOf(px - radius, pz - radius);
    const [c1, r1] = cellOf(px + radius, pz + radius);
    for (let cx = c0; cx <= c1; cx++) {
      for (let cz = r0; cz <= r1; cz++) {
        const key = cellKey(cx, cz);
        const known = this.available.has(key);
        // клетки без данных (поля, лес) всё равно нужны: иначе там дыра до неба
        if (!known && !this._inMap(cx, cz, map)) continue;
        const d = rectDist(px, pz, cx, cz);
        if (d <= radius) out.push({ cx, cz, key, d, empty: !known });
      }
    }
    out.sort((a, b) => a.d - b.d);
    return out;
  }

  /** Внутри ли клетка границ отснятой карты (по meta.map). */
  _inMap(cx, cz, map) {
    if (!map) return true;
    const x0 = cx * CELL, z0 = cz * CELL;
    return x0 + CELL > map.minX && x0 < map.maxX && z0 + CELL > map.minZ && z0 < map.maxZ;
  }

  _loadCell(cx, cz, empty = false) {
    const key = cellKey(cx, cz);
    if (this.cells.has(key)) return Promise.resolve();
    if (this.loading.has(key)) return this.loading.get(key);
    const promise = (async () => {
      try {
        const data = empty ? {} : await fetchJSON(`data/cells/${key}.json`);
        const cell = buildCell(data, cx, cz, this.meta, this.opts);
        this.scene.add(cell.group);
        this.satellite?.attach(cx, cz);
        this.cells.set(key, { cx, cz, ...cell });
        this.stats.loaded = this.cells.size;
        this.stats.buildings += (data.b || []).length;
      } catch (e) {
        console.warn('не удалось загрузить клетку', key, e);
      } finally {
        this.loading.delete(key);
      }
    })();
    this.loading.set(key, promise);
    return promise;
  }

  async preload(px, pz, radius, onProgress = () => {}) {
    const list = this.cellsInRadius(px, pz, radius);
    let done = 0;
    const total = Math.max(1, list.length);
    const worker = async () => {
      while (list.length) {
        const item = list.shift();
        await this._loadCell(item.cx, item.cz, item.empty);
        done++;
        onProgress(0.65 + 0.35 * (done / total), 'застройка');
      }
    };
    await Promise.all(Array.from({ length: 4 }, worker));
  }

  _scan(px, pz) {
    const radius = this.opts.radius;
    const list = this.cellsInRadius(px, pz, radius);
    for (const item of list) {
      if (this.cells.has(item.key) || this.loading.has(item.key) || this.queued.has(item.key)) continue;
      this.queued.add(item.key);
      this.queue.push(item);
    }
    this.queue.sort((a, b) => a.d - b.d);

    for (const [key, cell] of this.cells) {
      if (this.loading.has(key)) continue;
      if (rectDist(px, pz, cell.cx, cell.cz) > radius + 900) {
        this.satellite?.detach(cell.cx, cell.cz);
        this.scene.remove(cell.group);
        cell.dispose();
        this.cells.delete(key);
        this.stats.loaded = this.cells.size;
      }
    }
  }

  _pump() {
    while (this.loading.size < 3 && this.queue.length) {
      const item = this.queue.shift();
      this.queued.delete(item.key);
      this._loadCell(item.cx, item.cz, item.empty);
    }
  }

  update(pos, dt) {
    if (this.farGround) this.farGround.update(pos.x, pos.z);
    this._scanTimer += dt;
    if (this._scanTimer > 0.3) {
      this._scanTimer = 0;
    this.farGround = null;
      this._scan(pos.x, pos.z);
    }
    this._pump();
  }

  queryBuildings(x, z, radius) {
    const out = [];
    const [c0, r0] = cellOf(x - radius, z - radius);
    const [c1, r1] = cellOf(x + radius, z + radius);
    for (let cx = c0; cx <= c1; cx++) {
      for (let cz = r0; cz <= r1; cz++) {
        const cell = this.cells.get(cellKey(cx, cz));
        if (!cell) continue;
        for (const b of cell.colliders) {
          if (b.maxx < x - radius || b.minx > x + radius) continue;
          if (b.maxz < z - radius || b.minz > z + radius) continue;
          out.push(b);
        }
      }
    }
    return out;
  }

  isWater(x, z) {
    return this.water ? this.water.mask.isWater(x, z) : false;
  }

  isOnBridge(x, z) {
    const [cx, cz] = cellOf(x, z);
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        const cell = this.cells.get(cellKey(cx + i, cz + j));
        if (!cell) continue;
        for (const bridge of cell.bridges) {
          if (pointInRing(x, z, bridge.ring)) return true;
        }
      }
    }
    return false;
  }

  /** Гибрид: снимок земли вместо нарисованных травы, газонов и дворов. */
  setSatellite(on) {
    this.opts.satellite = !!on;
    for (const cell of this.cells.values()) {
      for (const child of cell.group.children) {
        if (PAINTED_GROUND.has(child.name)) child.visible = !on;
      }
    }
    this.satellite?.setEnabled(on, this.cells.values());
  }

  /** Высота настила моста под точкой или null, если под нами земля. */
  bridgeDeckAt(x, z) {
    const [cx, cz] = cellOf(x, z);
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        const cell = this.cells.get(cellKey(cx + i, cz + j));
        if (!cell) continue;
        for (const bridge of cell.bridges) {
          if (pointInRing(x, z, bridge.ring)) return bridge.y;
        }
      }
    }
    return null;
  }

  nearestStreet(x, z, maxDist = 40) {
    const [cx, cz] = cellOf(x, z);
    let best = maxDist;
    let name = null;
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        const cell = this.cells.get(cellKey(cx + i, cz + j));
        if (!cell) continue;
        const segs = cell.segments;
        for (let k = 0; k < segs.length; k += 5) {
          const d = distToSegment(x, z, segs[k], segs[k + 1], segs[k + 2], segs[k + 3]);
          if (d < best) {
            best = d;
            name = segs[k + 4];
          }
        }
      }
    }
    return name;
  }

  reloadAll() {
    for (const [, cell] of this.cells) {
      this.scene.remove(cell.group);
      cell.dispose();
    }
    this.cells.clear();
    this.queue.length = 0;
    this.queued.clear();
    this.stats.buildings = 0;
    this.stats.loaded = 0;
  }

  get loadedCells() {
    return this.cells.size;
  }
}
