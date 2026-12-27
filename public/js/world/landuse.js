import * as THREE from 'three';
import { MeshBuilder, polygonInto } from './gfx.js';
import { makeFlatMaterial } from '../core/materials.js';
import { hasWaterMask, isWater } from '../core/watermask.js';

const FLAT_MAT = makeFlatMaterial({ offset: 2 });

// земля уже трава: жилые и коммерческие зоны не рисуем — их полигоны в OSM
// накрывают улицы и на склонах перекрывают асфальт
const SKIP = new Set(['residential', 'commercial', 'industrial']);

const COLORS = {
  forest: [0x2c452c, 0.020],
  scrub: [0x3a5230, 0.021],
  park: [0x33552e, 0.022],
  grass: [0x3d5a33, 0.019],
  sport: [0x4a5a3a, 0.023],
  industrial: [0x4a4a48, 0.018],
  parking: [0x4c4c4c, 0.017],
  cemetery: [0x36432e, 0.020],
  barren: [0x5a5142, 0.019],
  sand: [0x7a6f52, 0.021],
  rock: [0x5d5a55, 0.022],
  wetland: [0x37473c, 0.021],
  campus: [0x46543c, 0.020],
  runway: [0x55565a, 0.024],
  residential: [0x4e5046, 0.016],
  commercial: [0x54544d, 0.017],
  railway: [0x484440, 0.015],
  playground: [0x4a5a3a, 0.022],
};

/** Полигон лежит в основном на воде? Вершины обманывают на крупных пятнах. */
function mostlyWater(ring) {
  const n = ring.length / 2;
  let cx = 0, cz = 0;
  for (let i = 0; i < n; i++) { cx += ring[i * 2]; cz += ring[i * 2 + 1]; }
  cx /= n; cz /= n;
  let wet = 0, dry = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    for (let t = 1; t <= 2; t++) {
      const k = t / 3;
      const sx = cx + (ring[i * 2] - cx) * k + (ring[j * 2] - cx) * (1 - k) * 0.5;
      const sz = cz + (ring[i * 2 + 1] - cz) * k + (ring[j * 2 + 1] - cz) * (1 - k) * 0.5;
      if (isWater(sx, sz)) wet++; else dry++;
    }
  }
  return wet > dry * 1.5;
}

export function buildLanduse(list, ox, oz, kinds) {
  const mb = new MeshBuilder();
  const color = new THREE.Color();
  for (const [flat, kindIdx] of list) {
    const kind = kinds[kindIdx];
    if (SKIP.has(kind)) continue;
    const style = COLORS[kind];
    if (!style) continue;
    const n = flat.length / 2;
    if (n < 3) continue;
    const ring = new Float64Array(n * 2);
    for (let i = 0; i < n; i++) {
      ring[i * 2] = flat[i * 2] / 10 + ox;
      ring[i * 2 + 1] = flat[i * 2 + 1] / 10 + oz;
    }
    // газоны и лес из OSM иногда захватывают реку: зелёные клинья на воде
    // выглядят как мусор. Долю площади считаем по треугольникам от центра
    if (hasWaterMask() && mostlyWater(ring)) continue;
    color.setHex(style[0]);
    polygonInto(mb, ring, style[1], color);
  }
  if (mb.empty) return null;
  const mesh = new THREE.Mesh(mb.geometry(), FLAT_MAT);
  mesh.name = 'landuse';
  return mesh;
}

/** Слои земли, по которым можно рассаживать деревья. */
export const TREE_KINDS = new Set(['forest', 'park', 'scrub', 'grass', 'campus', 'sport', 'cemetery']);
