import * as THREE from 'three';
import { MeshBuilder, boxInto } from './gfx.js';
import { makeFlatMaterial } from '../core/materials.js';
import { heightAt } from '../core/terrain.js';

/**
 * Часовня Параскевы Пятницы на Покровской горе (1855, арх. Я. Алфеев):
 * восьмигранный белый столп под зелёным шатром с золотым крестом. Вокруг —
 * каменная площадка с парапетом и решёткой, лестница вниз по склону, фонари,
 * лавки, флагштоки, деревья. Главная точка обзора города и ориентир с десятки.
 */

export const CHAPEL = { x: -642.2, z: -1517.6, name: 'Часовня Параскевы Пятницы' };

export const isChapel = (poi) => Math.hypot(poi.x - CHAPEL.x, poi.z - CHAPEL.z) < 12 && /Параскев/i.test(poi.n);

const WHITE = new THREE.Color(0xf1ece0);
const WHITE_SHADE = new THREE.Color(0xe4ddcc);
const PLINTH = new THREE.Color(0x9c968b);
const GREEN = new THREE.Color(0x368f60);
const GREEN_DARK = new THREE.Color(0x2b7550);
const GOLD = new THREE.Color(0xd9b45c);
const GLASS = new THREE.Color(0x2f3d47);
const GRANITE = new THREE.Color(0xb6afa4);
const GRANITE_DARK = new THREE.Color(0x968f85);
const METAL = new THREE.Color(0x3d4247);
const WOOD = new THREE.Color(0x7a563a);
const LAMP = new THREE.Color(0xfff0c0);
const TRUNK = new THREE.Color(0x4a3b2c);
const LEAF = new THREE.Color(0x3f6b34);

const SIDES = 8;
const FACET = (Math.PI * 2) / SIDES;
const ROT = -FACET / 2;
const facetAngle = (i) => ROT + (i + 0.5) * FACET; // 0°, 45°, … — центры граней
const vertexAngle = (i) => ROT + i * FACET;

const PLATFORM_R = 9.4;
const BODY_R = 3.05;
const DOOR_FACET = 4; // грань, смотрящая на город (−x)

const MAT = makeFlatMaterial();

function normalOf(a, b, c) {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  const nx = uy * vz - uz * vy;
  const ny = uz * vx - ux * vz;
  const nz = ux * vy - uy * vx;
  const l = Math.hypot(nx, ny, nz) || 1;
  return [nx / l, ny / l, nz / l];
}

/** Четырёхугольник a-b-c-d против часовой стрелки (вид снаружи). */
function quad(mb, a, b, c, d, color) {
  const n = normalOf(a, b, c);
  mb.quad(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2], d[0], d[1], d[2], n[0], n[1], n[2], color);
}

/** Призма или шатёр: r1 = 0 даёт конус, крышка рисуется при r1 > 0. */
function prism(mb, x, z, y0, y1, r0, r1, color, { cap = true, sides = SIDES, rot = ROT } = {}) {
  for (let i = 0; i < sides; i++) {
    const a0 = rot + i * (Math.PI * 2 / sides);
    const a1 = rot + (i + 1) * (Math.PI * 2 / sides);
    const b0 = [x + Math.cos(a0) * r0, y0, z + Math.sin(a0) * r0];
    const b1 = [x + Math.cos(a1) * r0, y0, z + Math.sin(a1) * r0];
    const t0 = [x + Math.cos(a0) * r1, y1, z + Math.sin(a0) * r1];
    const t1 = [x + Math.cos(a1) * r1, y1, z + Math.sin(a1) * r1];
    if (r1 > 1e-3) {
      quad(mb, b0, b1, t1, t0, color);
    } else {
      const n = normalOf(b0, b1, t0);
      mb.tri(b0[0], b0[1], b0[2], b1[0], b1[1], b1[2], t0[0], t0[1], t0[2], n[0], n[1], n[2], color);
    }
  }
  if (!cap || r1 < 1e-3) return;
  const pts = [];
  for (let i = 0; i < sides; i++) {
    const a = rot + i * (Math.PI * 2 / sides);
    pts.push([x + Math.cos(a) * r1, y1, z + Math.sin(a) * r1]);
  }
  for (let i = 1; i < sides - 1; i++) {
    mb.tri(
      pts[0][0], pts[0][1], pts[0][2], pts[i][0], pts[i][1], pts[i][2], pts[i + 1][0], pts[i + 1][1], pts[i + 1][2],
      0, 1, 0, color,
    );
  }
}

/** Плоская деталь (окно, дверь, киот), вдавленная в грань. */
function facetPlate(mb, x, z, r, y, w, h, color, angle) {
  const cx = x + Math.cos(angle) * r;
  const cz = z + Math.sin(angle) * r;
  const tx = -Math.sin(angle), tz = Math.cos(angle); // вдоль грани
  const ox = Math.cos(angle) * 0.05, oz = Math.sin(angle) * 0.05; // чуть наружу
  const p = (s, dy) => [cx + tx * s + ox, y + dy, cz + tz * s + oz];
  quad(mb, p(-w / 2, 0), p(w / 2, 0), p(w / 2, h), p(-w / 2, h), color);
}

/** Коробка, повёрнутая вокруг Y (лавки, решётка, ступени, флаги). */
function rotBox(mb, cx, cy, cz, sx, sy, sz, angle, color) {
  const c = Math.cos(angle), s = Math.sin(angle);
  const p = (dx, dy, dz) => [cx + dx * c - dz * s, cy + dy, cz + dx * s + dz * c];
  const hx = sx / 2, hz = sz / 2, hy = sy / 2;
  const top = [p(-hx, hy, -hz), p(hx, hy, -hz), p(hx, hy, hz), p(-hx, hy, hz)];
  const bot = [p(-hx, -hy, -hz), p(hx, -hy, -hz), p(hx, -hy, hz), p(-hx, -hy, hz)];
  quad(mb, top[0], top[3], top[2], top[1], color);
  quad(mb, bot[0], bot[1], bot[2], bot[3], color);
  quad(mb, top[0], top[1], bot[1], bot[0], color);
  quad(mb, top[1], top[2], bot[2], bot[1], color);
  quad(mb, top[2], top[3], bot[3], bot[2], color);
  quad(mb, top[3], top[0], bot[0], bot[3], color);
}

function tree(mb, x, z, scale) {
  const y = heightAt(x, z);
  const h = 3.4 * scale;
  boxInto(mb, x, y + h * 0.28, z, 0.5 * scale, h * 0.56, 0.5 * scale, TRUNK);
  boxInto(mb, x, y + h * 0.75, z, 2.6 * scale, 2.2 * scale, 2.6 * scale, LEAF);
  boxInto(mb, x, y + h * 1.12, z, 1.7 * scale, 1.5 * scale, 1.7 * scale, LEAF);
}

/** Собирает часовню с площадкой в одну геометрию с плоским материалом. */
export function buildChapel(x = CHAPEL.x, z = CHAPEL.z) {
  const mb = new MeshBuilder();
  const y0 = heightAt(x, z);

  // площадка: два яруса гранита, нижний уходит в склон
  prism(mb, x, z, y0 - 3, y0 + 0.34, PLATFORM_R + 0.9, PLATFORM_R + 0.9, GRANITE_DARK, { cap: false });
  prism(mb, x, z, y0 + 0.34, y0 + 0.62, PLATFORM_R, PLATFORM_R, GRANITE);
  const deck = y0 + 0.62;

  // лестница вниз по склону, к городу (−x)
  const doorAngle = facetAngle(DOOR_FACET);
  const dx = Math.cos(doorAngle), dz = Math.sin(doorAngle);
  for (let i = 0; i < 6; i++) {
    const d = PLATFORM_R + 0.9 + i * 0.62;
    const top = deck - 0.16 * (i + 1);
    rotBox(mb, x + dx * d, top - 0.5, z + dz * d, 6.0, 1.0, 0.66, doorAngle, GRANITE);
  }

  // парапет с решёткой по краю, кроме стороны лестницы
  for (let i = 0; i < SIDES; i++) {
    if (i === DOOR_FACET) continue;
    const a0 = vertexAngle(i), a1 = vertexAngle(i + 1);
    const p0 = [x + Math.cos(a0) * (PLATFORM_R - 0.15), z + Math.sin(a0) * (PLATFORM_R - 0.15)];
    const p1 = [x + Math.cos(a1) * (PLATFORM_R - 0.15), z + Math.sin(a1) * (PLATFORM_R - 0.15)];
    const len = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
    const ang = Math.atan2(p1[1] - p0[1], p1[0] - p0[0]);
    const mx = (p0[0] + p1[0]) / 2, mz = (p0[1] + p1[1]) / 2;
    rotBox(mb, mx, deck + 0.18, mz, len, 0.36, 0.5, ang, GRANITE_DARK);
    rotBox(mb, mx, deck + 0.94, mz, len - 0.1, 0.08, 0.08, ang, METAL);
    rotBox(mb, mx, deck + 0.62, mz, len - 0.1, 0.06, 0.06, ang, METAL);
    const posts = Math.max(2, Math.round(len / 1.9));
    for (let k = 1; k < posts; k++) {
      const t = k / posts;
      rotBox(mb, p0[0] + (p1[0] - p0[0]) * t, deck + 0.64, p0[1] + (p1[1] - p0[1]) * t, 0.09, 1.0, 0.09, ang, METAL);
    }
  }

  // столп: серый цоколь, белый восьмерик, карниз
  prism(mb, x, z, deck, deck + 1.0, BODY_R + 0.4, BODY_R + 0.4, PLINTH, { cap: false });
  prism(mb, x, z, deck + 1.0, deck + 7.2, BODY_R, BODY_R, WHITE);
  const bodyTop = deck + 7.2;
  prism(mb, x, z, bodyTop, bodyTop + 0.45, BODY_R + 0.34, BODY_R + 0.34, WHITE_SHADE);
  const cornice = bodyTop + 0.45;

  // окна и киоты по граням, дверь — на грань к городу
  const apothem = BODY_R * Math.cos(FACET / 2) - 0.02;
  for (let i = 0; i < SIDES; i++) {
    const a = facetAngle(i);
    const frame = 0.16; // белая рамка вокруг проёма — читается издалека
    if (i === DOOR_FACET) {
      facetPlate(mb, x, z, apothem, deck + 1.0, 1.6, 3.2, WOOD, a);
      facetPlate(mb, x, z, apothem, deck + 4.5, 1.0, 1.6, GLASS, a);
      facetPlate(mb, x, z, apothem, deck + 6.1, 1.32, 0.14, WHITE_SHADE, a);
      continue;
    }
    // арочное окно: проём, архивольт и подоконник
    facetPlate(mb, x, z, apothem, deck + 2.2, 1.0, 2.3, GLASS, a);
    facetPlate(mb, x, z, apothem, deck + 4.5, 0.62, 0.55, GLASS, a); // верх арки
    facetPlate(mb, x, z, apothem, deck + 5.02, 0.78, 0.14, WHITE_SHADE, a); // замок арки
    facetPlate(mb, x, z, apothem, deck + 2.2 - frame, 1.28, 0.14, WHITE_SHADE, a); // подоконник
    for (const sd of [-1, 1]) {
      facetPlate(mb, x, z, apothem, deck + 2.0, 0.14, 2.2, WHITE_SHADE, a + sd * 0.0001);
    }
    facetPlate(mb, x, z, apothem, deck + 5.9, 0.8, 0.9, WHITE_SHADE, a); // киот над окном
  }

  // зелёный шатёр, кокошники у основания, фонарик, яблоко и крест
  const tentBase = cornice;
  prism(mb, x, z, tentBase, tentBase + 7.6, BODY_R + 0.3, 0.3, GREEN);
  const kok = (BODY_R + 0.3) * Math.cos(FACET / 2) - 0.1;
  for (let i = 0; i < SIDES; i++) {
    const a = facetAngle(i);
    const cx = x + Math.cos(a) * kok, cz = z + Math.sin(a) * kok;
    rotBox(mb, cx, tentBase + 0.34, cz, 1.55, 0.62, 0.26, -a + Math.PI / 2, WHITE); // кокошник
    rotBox(mb, cx, tentBase + 0.04, cz, 1.95, 0.18, 0.42, -a + Math.PI / 2, WHITE_SHADE);
  }
  const tentTop = tentBase + 7.6;
  prism(mb, x, z, tentTop - 0.05, tentTop + 0.85, 0.62, 0.52, WHITE);
  prism(mb, x, z, tentTop + 0.85, tentTop + 1.6, 0.58, 0.12, GREEN_DARK);
  const crossBase = tentTop + 1.7;
  boxInto(mb, x, crossBase + 0.22, z, 0.62, 0.62, 0.62, GOLD);
  boxInto(mb, x, crossBase + 1.35, z, 0.14, 1.75, 0.14, GOLD);
  boxInto(mb, x, crossBase + 1.55, z, 0.92, 0.14, 0.14, GOLD);

  // фонари по краю площадки
  for (const deg of [-58, -18, 62, 118, 152]) {
    const a = (deg * Math.PI) / 180;
    const lx = x + Math.cos(a) * 8.7, lz = z + Math.sin(a) * 8.7;
    boxInto(mb, lx, deck + 1.7, lz, 0.16, 3.4, 0.16, METAL);
    boxInto(mb, lx, deck + 3.5, lz, 0.6, 0.16, 0.6, METAL);
    boxInto(mb, lx, deck + 3.72, lz, 0.42, 0.32, 0.42, LAMP);
  }

  // лавки лицом к городу
  for (const deg of [-72, -36, 152]) {
    const a = (deg * Math.PI) / 180;
    const bx = x + Math.cos(a) * 7.6, bz = z + Math.sin(a) * 7.6;
    const ang = -a + Math.PI / 2;
    rotBox(mb, bx, deck + 0.46, bz, 2.0, 0.12, 0.52, ang, WOOD);
    rotBox(mb, bx, deck + 0.74, bz, 2.0, 0.42, 0.1, ang, WOOD);
    for (const s of [-1, 1]) {
      const px = bx + Math.cos(ang) * 0.78 * s, pz = bz + Math.sin(ang) * 0.78 * s;
      boxInto(mb, px, deck + 0.22, pz, 0.12, 0.44, 0.42, METAL);
    }
  }

  // флагштоки у входа
  for (const deg of [196, 232]) {
    const a = (deg * Math.PI) / 180;
    const fx = x + Math.cos(a) * 6.4, fz = z + Math.sin(a) * 6.4;
    boxInto(mb, fx, deck + 2.9, fz, 0.12, 5.8, 0.12, WHITE);
    boxInto(mb, fx, deck + 5.9, fz, 0.2, 0.2, 0.2, GOLD);
    rotBox(mb, fx + 0.6, deck + 5.3, fz, 1.1, 0.8, 0.05, -a, WHITE_SHADE);
  }

  // деревья на склоне вокруг площадки
  const trees = [
    [10, 20.0, 0.62], [34, 24.0, 0.7], [62, 21.0, 0.6], [92, 23.0, 0.66],
    [118, 26.0, 0.62], [146, 21.5, 0.7], [212, 24.0, 0.66], [244, 20.5, 0.6],
    [272, 25.0, 0.72], [300, 22.0, 0.64], [332, 27.0, 0.68],
  ];
  for (const [deg, r, s] of trees) {
    const a = (deg * Math.PI) / 180;
    tree(mb, x + Math.cos(a) * r, z + Math.sin(a) * r, s);
  }

  const mesh = new THREE.Mesh(mb.geometry(), MAT);
  mesh.name = 'chapel';
  mesh.frustumCulled = true;
  return mesh;
}
