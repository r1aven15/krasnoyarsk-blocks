import * as THREE from 'three';
import { MeshBuilder, boxInto } from './gfx.js';
import { makeFlatMaterial } from '../core/materials.js';

const BUILDING_MAT = makeFlatMaterial();

/** Высота квантуется: кубический город строится блоками по 3 м. */
const STEP = 3;

const PALETTE = {
  house: [0xa9663f, 0x9b5a37, 0xb5764a, 0x8a5334, 0xc08a5a],
  sand: [0xc2a878, 0xb59263, 0xcbb489, 0xbfa06e],
  concrete: [0xb9b3a4, 0xc7c0ae, 0xa9a396, 0xd0c8b4],
  glass: [0x8fa3b5, 0x9fb0bf, 0x7d94a8, 0xa8bcc9],
  industrial: [0x8b8f8b, 0x9aa0a0, 0x7f8481, 0xa39c8e],
  civic: [0xd6cdb8, 0xc9bfa6, 0xdfd8c6],
};

const ROOF = [0x6f6a63, 0x7d766c, 0x8b8378, 0x5f7a52, 0x76613f, 0x8a5348];

const INDUSTRIAL_KINDS = new Set(['industrial', 'warehouse', 'garage', 'garages', 'shed', 'retail']);
const CIVIC_KINDS = new Set(['church', 'civic', 'school', 'university', 'hospital']);

const bodyColor = new THREE.Color();
const roofColor = new THREE.Color();

function pick(list, rnd) {
  bodyColor.setHex(list[Math.floor(rnd() * list.length) % list.length]);
  bodyColor.multiplyScalar(0.9 + rnd() * 0.2);
  return bodyColor;
}

/** Палитра по типу и высоте: изба — дерево, девятиэтажка — бетон, башня — стекло. */
function bodyPalette(kind, height) {
  if (INDUSTRIAL_KINDS.has(kind)) return PALETTE.industrial;
  if (CIVIC_KINDS.has(kind)) return PALETTE.civic;
  if (height >= 30) return PALETTE.glass;
  if (height >= 12) return PALETTE.concrete;
  if (height >= 6) return PALETTE.sand;
  return PALETTE.house;
}

/**
 * Кубические дома: каждый дом — прямоугольный блок по габаритам контура.
 * Двенадцать треугольников на дом вместо экструзии контура — город легче
 * по памяти и по кадрам, а силуэт получается воксельный.
 */
export function buildBuildings(list, ox, oz, kinds, colliders) {
  const mb = new MeshBuilder();

  for (let bi = 0; bi < list.length; bi++) {
    const entry = list[bi];
    const flat = entry[0];
    const n = flat.length / 2;
    if (n < 3) continue;

    const height = Math.max(2.5, entry[1] / 10);
    const kind = kinds[entry[2]] || 'yes';

    let s = (entry[3] * 2654435761 + bi * 40503) >>> 0;
    const rnd = () => {
      s ^= s << 13; s >>>= 0;
      s ^= s >> 17;
      s ^= s << 5; s >>>= 0;
      return s / 4294967296;
    };

    const ring = new Float64Array(n * 2);
    let minx = Infinity, maxx = -Infinity, minz = Infinity, maxz = -Infinity;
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
    if (!isFinite(minx)) continue;

    const w = Math.max(2, maxx - minx);
    const d = Math.max(2, maxz - minz);
    const cx = (minx + maxx) / 2;
    const cz = (minz + maxz) / 2;
    const h = Math.max(STEP, Math.round(height / STEP) * STEP);

    const body = pick(bodyPalette(kind, h), rnd);
    boxInto(mb, cx, h / 2, cz, w, h, d, body);

    roofColor.setHex(ROOF[Math.floor(rnd() * ROOF.length) % ROOF.length]);
    roofColor.multiplyScalar(0.9 + rnd() * 0.2);
    const roofH = Math.max(0.6, Math.min(1.6, h * 0.08));

    // крыша-плита чуть меньше коробки: читается как отдельный блок
    boxInto(mb, cx, h + roofH / 2, cz, Math.max(1, w - 0.8), roofH, Math.max(1, d - 0.8), roofColor);

    // высокие дома получают второй уступ — силуэт становится ступенчатым
    if (h >= 15 && w > 12 && d > 12) {
      const h2 = h + STEP * (1 + Math.floor(rnd() * 3));
      const upper = body.clone().multiplyScalar(1.04);
      boxInto(mb, cx, (h + h2) / 2, cz, w * 0.62, h2 - h, d * 0.62, upper);
      boxInto(mb, cx, h2 + roofH / 2, cz, Math.max(1, w * 0.62 - 0.8), roofH, Math.max(1, d * 0.62 - 0.8), roofColor);
    }

    colliders.push({ ring, minx, maxx, minz, maxz, h });
  }

  const mesh = new THREE.Mesh(mb.geometry(), BUILDING_MAT);
  mesh.frustumCulled = true;
  mesh.name = 'buildings';
  return mesh;
}
