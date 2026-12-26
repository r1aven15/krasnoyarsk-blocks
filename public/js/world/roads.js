import * as THREE from 'three';
import { MeshBuilder, stripInto, wallInto, boxInto } from './gfx.js';
import { makeFlatMaterial } from '../core/materials.js';
import { WATER_LEVEL } from '../core/geo.js';
import { heightAt } from '../core/terrain.js';

const FLAT_MAT = makeFlatMaterial();
// настил чуть выше травы: на склонах газон иначе местами перекрывает асфальт
const ROAD_LIFT = 0.28;

const ROAD_STYLE = {
  highway: { color: 0x3a3d42, y: 0.060, sidewalk: 4.5 },
  street: { color: 0x43474c, y: 0.062, sidewalk: 4.0 },
  service: { color: 0x4b4e51, y: 0.064, sidewalk: 0 },
  pedestrian: { color: 0x6d675c, y: 0.066, sidewalk: 0 },
  foot: { color: 0x8a8375, y: 0.072, sidewalk: 0 },
  steps: { color: 0x7b7468, y: 0.074, sidewalk: 0 },
  dirt: { color: 0x6a6052, y: 0.068, sidewalk: 0 },
  rail: { color: 0x544f49, y: 0.050, sidewalk: 0 },
};

const SIDEWALK = new THREE.Color(0x76766e);
const CONCRETE = new THREE.Color(0x8e8d86);
const RAIL = new THREE.Color(0x9aa0a4);

function bridgeRing(pts, half) {
  const n = pts.length / 2;
  const left = [], right = [];
  for (let i = 0; i < n; i++) {
    const x = pts[i * 2], z = pts[i * 2 + 1];
    let dx = 0, dz = 0;
    if (i > 0) { dx += x - pts[i * 2 - 2]; dz += z - pts[i * 2 - 1]; }
    if (i < n - 1) { dx += pts[i * 2 + 2] - x; dz += pts[i * 2 + 3] - z; }
    const len = Math.hypot(dx, dz) || 1;
    const nx = -dz / len, nz = dx / len;
    left.push(x + nx * half, z + nz * half);
    right.push(x - nx * half, z - nz * half);
  }
  const ring = new Float64Array(left.length + right.length);
  for (let i = 0; i < left.length; i += 2) {
    ring[i] = left[i];
    ring[i + 1] = left[i + 1];
  }
  for (let i = right.length - 2, k = left.length; i >= 0; i -= 2, k += 2) {
    ring[k] = right[i];
    ring[k + 1] = right[i + 1];
  }
  return ring;
}

export function buildRoads(list, ox, oz, names) {
  const mb = new MeshBuilder();
  // мосты живут отдельным мешем: их настил держим на уровне берега, а не рельефа
  const bm = new MeshBuilder();
  const bridges = [];
  const segments = [];
  const color = new THREE.Color();

  for (let ri = 0; ri < list.length; ri++) {
    const [flat, group, flags, nameIdx, widthDm] = list[ri];
    const n = flat.length / 2;
    if (n < 2) continue;
    const style = ROAD_STYLE[group] || ROAD_STYLE.street;
    const pts = new Float64Array(n * 2);
    for (let i = 0; i < n; i++) {
      pts[i * 2] = flat[i * 2] / 10 + ox;
      pts[i * 2 + 1] = flat[i * 2 + 1] / 10 + oz;
    }
    const half = Math.max(1.0, widthDm / 20);
    const isBridge = (flags & 1) !== 0;

    // уровень настила моста — по самому высокому берегу
    const base = isBridge
      ? Math.max(heightAt(pts[0], pts[1]), heightAt(pts[(n - 1) * 2], pts[(n - 1) * 2 + 1]))
      : 0;
    const target = isBridge ? bm : mb;
    const deck = isBridge ? base + style.y + ROAD_LIFT : style.y + ROAD_LIFT;

    if (style.sidewalk > 0) {
      stripInto(target, pts, half + style.sidewalk, deck - 0.012, SIDEWALK);
    }
    color.setHex(style.color);
    stripInto(target, pts, half, deck, color);

    if (isBridge) {
      const rev = new Float64Array(n * 2);
      for (let i = 0; i < n; i++) {
        rev[i * 2] = pts[(n - 1 - i) * 2];
        rev[i * 2 + 1] = pts[(n - 1 - i) * 2 + 1];
      }
      wallInto(bm, pts, half, deck, deck - 1.7, CONCRETE);
      wallInto(bm, rev, half, deck, deck - 1.7, CONCRETE);
      for (let i = 0; i < n - 1; i++) {
        const ax = pts[i * 2], az = pts[i * 2 + 1];
        const bx = pts[i * 2 + 2], bz = pts[i * 2 + 3];
        const dx = bx - ax, dz = bz - az;
        const len = Math.hypot(dx, dz) || 1;
        const nx = -dz / len, nz = dx / len;
        for (const sgn of [1, -1]) {
          const offx = nx * half * sgn, offz = nz * half * sgn;
          bm.quad(
            ax + offx, deck, az + offz,
            bx + offx, deck, bz + offz,
            bx + offx, deck + 1.05, bz + offz,
            ax + offx, deck + 1.05, az + offz,
            -nx * sgn, 0, -nz * sgn, RAIL,
          );
        }
      }
      // опоры
      let acc = 0;
      for (let i = 0; i < n - 1; i++) {
        const ax = pts[i * 2], az = pts[i * 2 + 1];
        const bx = pts[i * 2 + 2], bz = pts[i * 2 + 3];
        const len = Math.hypot(bx - ax, bz - az);
        acc += len;
        if (acc > 34) {
          acc = 0;
          const px = (ax + bx) / 2, pz = (az + bz) / 2;
          const foot = base + WATER_LEVEL - 3;
          boxInto(bm, px, (foot + deck - 1.7) / 2, pz,
            3.6, Math.max(1, deck - 1.7 - foot), 3.6, CONCRETE);
        }
      }
      bridges.push(bridgeRing(pts, half + 2.5));
    }

    if (nameIdx >= 0) {
      const name = names[nameIdx];
      if (name) {
        for (let i = 0; i < n - 1; i++) {
          segments.push(pts[i * 2], pts[i * 2 + 1], pts[i * 2 + 2], pts[i * 2 + 3], name);
        }
      }
    }
  }

  const mesh = new THREE.Mesh(mb.geometry(), FLAT_MAT);
  mesh.name = 'roads';
  const bridgeMesh = bm.empty ? null : new THREE.Mesh(bm.geometry(), FLAT_MAT);
  if (bridgeMesh) bridgeMesh.name = 'bridges';
  return { mesh, bridgeMesh, bridges, segments };
}
