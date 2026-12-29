import * as THREE from 'three';
import { MeshBuilder, boxInto, polygonInto } from './gfx.js';
import { makeFlatMaterial } from '../core/materials.js';
import { pointInFlat, rng } from '../core/geo.js';
import { heightAt } from '../core/terrain.js';

const YARD_MAT = makeFlatMaterial();

const SAND = new THREE.Color(0xd9c98f);
const FRAME = [0xc0553f, 0x3f6ea0, 0xd8b23f, 0x4f8a4a];
const BIN = new THREE.Color(0x4a4f4a);
const CONTAINER = [0x7a5b48, 0x5f7a86, 0x8a6a3f];
const CAR = [0xb8b8bc, 0x8f96a3, 0x7a3f3a, 0x35506b, 0x2f4a38, 0xd8d8d0, 0x9c7a3f];

const YARD_KINDS = new Set(['playground', 'parking', 'industrial', 'residential', 'commercial']);

const tmp = new THREE.Color();

function polyBounds(flat, ox, oz) {
  const n = flat.length / 2;
  let minx = Infinity, maxx = -Infinity, minz = Infinity, maxz = -Infinity;
  const ring = new Float64Array(n * 2);
  for (let i = 0; i < n; i++) {
    const x = flat[i * 2] / 10 + ox;
    const z = flat[i * 2 + 1] / 10 + oz;
    ring[i * 2] = x;
    ring[i * 2 + 1] = z;
    if (x < minx) minx = x;
    if (x > maxx) maxx = x;
    if (z < minz) minz = z;
    if (z > maxz) maxz = z;
  }
  return { ring, minx, maxx, minz, maxz };
}

function carInto(mb, x, z, angle, color) {
  const cs = Math.cos(angle), sn = Math.sin(angle);
  const put = (lx, lz, w, d, h, y0, c) => {
    const cx = x + lx * cs - lz * sn;
    const cz = z + lx * sn + lz * cs;
    boxInto(mb, cx, y0 + h / 2, cz, w, h, d, c);
  };
  put(0, 0, 4.3, 1.85, 0.95, 0.25, color);
  tmp.copy(color).multiplyScalar(0.82);
  put(-0.25, 0, 2.3, 1.7, 0.75, 1.2, tmp);
}

/**
 * Дворы: песочницы и качели на площадках, машины на парковках,
 * контейнеры у промзон, урны во дворах. Всё — блоки.
 */
export function buildYardProps(list, ox, oz, kinds) {
  const mb = new MeshBuilder();
  const flatMb = new MeshBuilder();
  let budget = 420;

  for (const entry of list) {
    if (budget <= 0) break;
    const flat = entry[0];
    const kind = kinds[entry[1]];
    if (!YARD_KINDS.has(kind) || flat.length < 6) continue;

    const { ring, minx, maxx, minz, maxz } = polyBounds(flat, ox, oz);
    const w = maxx - minx, d = maxz - minz;
    if (!isFinite(w) || w < 6 || d < 6) continue;
    const area = w * d;
    if (area > 60000) continue;

    const rnd = rng((Math.round(minx) * 73856093) ^ (Math.round(minz) * 19349663));

    if (kind === 'playground') {
      polygonInto(flatMb, ring, 0.06, SAND);
      const n = Math.min(7, 2 + Math.floor(area / 120));
      for (let i = 0; i < n && budget > 0; i++) {
        const px = minx + 2 + rnd() * Math.max(1, w - 4);
        const pz = minz + 2 + rnd() * Math.max(1, d - 4);
        if (!pointInFlat(px, pz, flat, ox, oz)) continue;
        const c = new THREE.Color(FRAME[Math.floor(rnd() * FRAME.length)]);
        const gy = heightAt(px, pz);
        boxInto(mb, px, gy + 0.6, pz, 1.4, 1.2, 1.4, c);
        boxInto(mb, px, gy + 1.6, pz, 0.5, 1.0, 0.5, c);
        budget--;
      }
    } else if (kind === 'parking') {
      const step = 2.8;
      const cols = Math.min(14, Math.max(1, Math.floor(w / step)));
      const rows = Math.min(8, Math.max(1, Math.floor(d / 5.4)));
      for (let r = 0; r < rows && budget > 0; r++) {
        for (let cIdx = 0; cIdx < cols && budget > 0; cIdx++) {
          if (rnd() > 0.55) continue;
          const px = minx + (cIdx + 0.5) * (w / cols);
          const pz = minz + (r + 0.5) * (d / rows);
          if (!pointInFlat(px, pz, flat, ox, oz)) continue;
          tmp.setHex(CAR[Math.floor(rnd() * CAR.length)]);
          carInto(mb, px, pz, rnd() > 0.5 ? 0 : Math.PI / 2, tmp.clone());
          budget--;
        }
      }
    } else if (kind === 'industrial') {
      const n = Math.min(10, 1 + Math.floor(area / 900));
      for (let i = 0; i < n && budget > 0; i++) {
        const px = minx + 4 + rnd() * Math.max(1, w - 8);
        const pz = minz + 4 + rnd() * Math.max(1, d - 8);
        if (!pointInFlat(px, pz, flat, ox, oz)) continue;
        tmp.setHex(CONTAINER[Math.floor(rnd() * CONTAINER.length)]);
        boxInto(mb, px, heightAt(px, pz) + 1.3, pz, 6.0, 2.6, 2.5, tmp.clone());
        budget--;
      }
    } else {
      // двор жилого дома: урны и лавочки по краю
      const n = Math.min(4, 1 + Math.floor(area / 2000));
      for (let i = 0; i < n && budget > 0; i++) {
        const px = minx + 3 + rnd() * Math.max(1, w - 6);
        const pz = minz + 3 + rnd() * Math.max(1, d - 6);
        if (!pointInFlat(px, pz, flat, ox, oz)) continue;
        const gy = heightAt(px, pz);
        boxInto(mb, px, gy + 0.5, pz, 0.9, 1.0, 0.9, BIN);
        boxInto(mb, px + 1.8, gy + 0.25, pz, 1.8, 0.5, 0.6, new THREE.Color(0x6b5a45));
        budget--;
      }
    }
  }

  return {
    solid: mb.empty ? null : Object.assign(new THREE.Mesh(mb.geometry(), YARD_MAT), { name: 'yards' }),
    flat: flatMb.empty ? null : Object.assign(new THREE.Mesh(flatMb.geometry(), YARD_MAT), { name: 'yards-flat' }),
  };
}
