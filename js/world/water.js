import * as THREE from 'three';
import { MeshBuilder, polygonInto, displaceToTerrain, refineForTerrain } from './gfx.js';
import { makeWaterMaterial } from '../core/materials.js';
import { WATER_LEVEL } from '../core/geo.js';
import { heightAt } from '../core/terrain.js';

const WATER_MAT = makeWaterMaterial();
const STONE = new THREE.Color(0x6d675c);
const STONE_DARK = new THREE.Color(0x4d4941);
const WATER_COLOR = new THREE.Color(0x1b3a52);

function flatten(pairs) {
  const out = new Float64Array(pairs.length * 2);
  for (let i = 0; i < pairs.length; i++) {
    out[i * 2] = pairs[i][0];
    out[i * 2 + 1] = pairs[i][1];
  }
  return out;
}

/** Меш воды + стенки набережных + маска воды для коллизий. */
export function buildWater(data) {
  const mb = new MeshBuilder();
  const wall = new MeshBuilder();
  const polys = [];

  for (const [ringPairs, holePairs] of data.polys) {
    const ring = flatten(ringPairs);
    const holes = (holePairs || []).map(flatten);
    if (ring.length < 6) continue;
    polygonInto(mb, ring, WATER_LEVEL, WATER_COLOR, null, holes);

    const edges = [ring, ...holes];
    for (const r of edges) {
      const n = r.length / 2;
      let cx = 0, cz = 0;
      for (let i = 0; i < n; i++) { cx += r[i * 2]; cz += r[i * 2 + 1]; }
      cx /= n; cz /= n;
      for (let i = 0; i < n; i++) {
        const ax = r[i * 2], az = r[i * 2 + 1];
        const bx = r[(i + 1) % n * 2], bz = r[(i + 1) % n * 2 + 1];
        const dx = bx - ax, dz = bz - az;
        const len = Math.hypot(dx, dz);
        if (len < 1.5) continue;
        let nx = -dz / len, nz = dx / len;
        // нормаль наружу от центра полигона (в сторону суши)
        if (nx * ((ax + bx) / 2 - cx) + nz * ((az + bz) / 2 - cz) < 0) { nx = -nx; nz = -nz; }
        const yTop = 0.02;
        const yBot = WATER_LEVEL - 1.4;
        wall.quad(
          ax, yTop, az, bx, yTop, bz, bx, yBot, bz, ax, yBot, az,
          nx, 0, nz, (i % 3 === 0) ? STONE : STONE_DARK,
        );
      }
    }
    polys.push({ ring, holes });
  }

  const group = new THREE.Group();
  // река лежит на рельефе, поэтому полигон сначала дробим: длинные треугольники
  // режут склон по хорде, и земля прорезает воду клиньями
  // воды много: даём ей собственный потолок треугольников, иначе дробление
  // обрывается на середине и земля снова прорезает реку
  const waterGeo = refineForTerrain(mb.geometry(), 0.2, 12, 60, 140000);
  displaceToTerrain(waterGeo, 0.35);
  const mesh = new THREE.Mesh(waterGeo, WATER_MAT);
  mesh.name = 'water';
  group.add(mesh);
  const walls = new THREE.Mesh(wall.geometry(), WATER_MAT.clone());
  walls.material = new THREE.MeshLambertMaterial({ vertexColors: true });
  walls.name = 'embankment';
  displaceToTerrain(walls.geometry, 0);
  group.add(walls);

  return { group, mask: new WaterMask(polys) };
}

/** Растровая маска воды (8 м/пиксель) для проверки коллизий. */
export class WaterMask {
  constructor(polys, cell = 8) {
    let minx = Infinity, maxx = -Infinity, minz = Infinity, maxz = -Infinity;
    for (const p of polys) {
      for (let i = 0; i < p.ring.length; i += 2) {
        const x = p.ring[i], z = p.ring[i + 1];
        if (x < minx) minx = x;
        if (x > maxx) maxx = x;
        if (z < minz) minz = z;
        if (z > maxz) maxz = z;
      }
    }
    if (!isFinite(minx)) { minx = maxx = minz = maxz = 0; }
    this.cell = cell;
    this.minx = minx - cell;
    this.minz = minz - cell;
    this.w = Math.ceil((maxx - minx) / cell) + 2;
    this.h = Math.ceil((maxz - minz) / cell) + 2;
    this.grid = new Uint8Array(this.w * this.h);

    for (const p of polys) {
      const rings = [p.ring, ...p.holes];
      let pminz = Infinity, pmaxz = -Infinity;
      for (const r of rings) {
        for (let i = 1; i < r.length; i += 2) {
          if (r[i] < pminz) pminz = r[i];
          if (r[i] > pmaxz) pmaxz = r[i];
        }
      }
      const r0 = Math.max(0, Math.floor((pminz - this.minz) / cell));
      const r1 = Math.min(this.h - 1, Math.ceil((pmaxz - this.minz) / cell));
      const xs = [];
      for (let row = r0; row <= r1; row++) {
        const z = this.minz + (row + 0.5) * cell;
        xs.length = 0;
        for (const r of rings) {
          const n = r.length / 2;
          for (let i = 0, j = n - 1; i < n; j = i, i++) {
            const zi = r[i * 2 + 1], zj = r[j * 2 + 1];
            if ((zi > z) === (zj > z)) continue;
            const xi = r[i * 2], xj = r[j * 2];
            xs.push(xi + ((z - zi) * (xj - xi)) / (zj - zi));
          }
        }
        if (xs.length < 2) continue;
        xs.sort((a, b) => a - b);
        for (let k = 0; k + 1 < xs.length; k += 2) {
          const c0 = Math.max(0, Math.floor((xs[k] - this.minx) / cell));
          const c1 = Math.min(this.w - 1, Math.floor((xs[k + 1] - this.minx) / cell));
          for (let c = c0; c <= c1; c++) this.grid[row * this.w + c] = 1;
        }
      }
    }
  }

  isWater(x, z) {
    const c = Math.floor((x - this.minx) / this.cell);
    const r = Math.floor((z - this.minz) / this.cell);
    if (c < 0 || r < 0 || c >= this.w || r >= this.h) return false;
    return this.grid[r * this.w + c] === 1;
  }
}
