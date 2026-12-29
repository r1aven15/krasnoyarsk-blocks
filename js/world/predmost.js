import * as THREE from 'three';
import { MeshBuilder, boxInto } from './gfx.js';
import { makeFlatMaterial } from '../core/materials.js';
import { heightAt } from '../core/terrain.js';

/**
 * Предмостная площадь — кольцо Коммунального моста (55.991881, 92.886695).
 * Внутри кольца газон с клумбами, дорожками и белой стелой, по краю — ели
 * и фонари. Разметка кольца (пунктир полос и зебры на въездах) тоже здесь:
 * дороги рисуются в клетках, а площадь живёт отдельной моделью.
 */

export const PREDMOST = { x: 1039.2, z: 2016.7, r: 52 };

const MAT = makeFlatMaterial();
const PAINT_MAT = makeFlatMaterial({ offset: 1 });

const GRASS = new THREE.Color(0x4c7a3c);
const GRASS_DARK = new THREE.Color(0x436e35);
const KERB = new THREE.Color(0x9d988d);
const PATH = new THREE.Color(0xb0aa9c);
const FLOWER_ORANGE = new THREE.Color(0xd4782c);
const FLOWER_RED = new THREE.Color(0xb5472f);
const FLOWER_GREEN = new THREE.Color(0x3f6a33);
const WHITE = new THREE.Color(0xe8e4d8);
const WHITE_DARK = new THREE.Color(0xd3cec0);
const PLAQUE = new THREE.Color(0x2f3a44);
const METAL = new THREE.Color(0x41464b);
const LAMP = new THREE.Color(0xfff1c4);
const TRUNK = new THREE.Color(0x4a3b2c);
const FIR = new THREE.Color(0x2f5233);
const FIR_LIGHT = new THREE.Color(0x386143);
const PAINT = new THREE.Color(0xd9d7cd);

/** Верх асфальта кольца: heightAt + ROAD_LIFT(0.28) + style.y(0.06) + CURB(0.05). */
const ROAD_TOP = 0.39;
const ISLE = 0.45; // газон острова чуть выше проезжей части

const normalOf = (a, b, c) => {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  const nx = uy * vz - uz * vy;
  const ny = uz * vx - ux * vz;
  const nz = ux * vy - uy * vx;
  const l = Math.hypot(nx, ny, nz) || 1;
  return [nx / l, ny / l, nz / l];
};

function quad(mb, a, b, c, d, color) {
  const n = normalOf(a, b, c);
  mb.quad(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2], d[0], d[1], d[2], n[0], n[1], n[2], color);
}

/** Диск газона: веер треугольников вверх. */
function discInto(mb, cx, cz, r, y, color, segments = 48) {
  const pts = [];
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    pts.push([cx + Math.cos(a) * r, y, cz + Math.sin(a) * r]);
  }
  for (let i = 0; i < segments; i++) {
    const p0 = pts[i];
    const p1 = pts[(i + 1) % segments];
    mb.tri(cx, y, cz, p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], 0, 1, 0, color);
  }
}

/** Кольцо-бордюр: верхняя полоса и наружная стенка. */
function ringInto(mb, cx, cz, r0, r1, y, h, color, segments = 64) {
  for (let i = 0; i < segments; i++) {
    const a0 = (i / segments) * Math.PI * 2;
    const a1 = ((i + 1) / segments) * Math.PI * 2;
    const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
    quad(mb,
      [cx + c0 * r0, y + h, cz + s0 * r0], [cx + c1 * r0, y + h, cz + s1 * r0],
      [cx + c1 * r1, y + h, cz + s1 * r1], [cx + c0 * r1, y + h, cz + s0 * r1], color);
    quad(mb,
      [cx + c0 * r1, y, cz + s0 * r1], [cx + c1 * r1, y, cz + s1 * r1],
      [cx + c1 * r1, y + h, cz + s1 * r1], [cx + c0 * r1, y + h, cz + s0 * r1], color);
  }
}

/** Полоса-клумба между радиусами r0..r1 на угле a0..a1. */
function arcBand(mb, cx, cz, r0, r1, a0, a1, y, color, steps = 10) {
  for (let i = 0; i < steps; i++) {
    const t0 = a0 + ((a1 - a0) * i) / steps;
    const t1 = a0 + ((a1 - a0) * (i + 1)) / steps;
    const p = (r, t) => [cx + Math.cos(t) * r, y, cz + Math.sin(t) * r];
    quad(mb, p(r0, t0), p(r0, t1), p(r1, t1), p(r1, t0), color);
  }
}

/** Прямоугольник на земле, повёрнутый на angle (дорожки, разметка). */
function padInto(mb, x, z, w, l, angle, y, color) {
  const c = Math.cos(angle), s = Math.sin(angle);
  const p = (u, v) => [x + u * c - v * s, y, z + u * s + v * c];
  quad(mb, p(-w / 2, -l / 2), p(-w / 2, l / 2), p(w / 2, l / 2), p(w / 2, -l / 2), color);
}

function tree(mb, x, z, y, scale, rnd) {
  const h = (7 + rnd() * 4) * scale;
  boxInto(mb, x, y + h * 0.18, z, 0.5, h * 0.4, 0.5, TRUNK);
  const leaf = FIR.clone().lerp(FIR_LIGHT, rnd() * 0.7);
  const w = (2.6 + rnd() * 0.8) * scale;
  boxInto(mb, x, y + h * 0.45, z, w, h * 0.42, w, leaf);
  boxInto(mb, x, y + h * 0.72, z, w * 0.68, h * 0.3, w * 0.68, leaf.clone().multiplyScalar(1.08));
  if (h > 9) boxInto(mb, x, y + h * 0.9, z, w * 0.4, h * 0.2, w * 0.4, leaf.clone().multiplyScalar(1.12));
}

function lampPost(mb, x, z, y) {
  boxInto(mb, x, y + 0.25, z, 0.55, 0.5, 0.55, KERB);
  boxInto(mb, x, y + 3.6, z, 0.28, 6.8, 0.28, METAL);
  boxInto(mb, x, y + 7.3, z, 1.5, 0.42, 1.5, METAL);
  boxInto(mb, x, y + 7.05, z, 1.15, 0.3, 1.15, LAMP);
}

/** Белая стела в центре острова: ступенчатый постамент и трёхгранный шпиль. */
function stele(mb, x, z, y) {
  boxInto(mb, x, y + 0.35, z, 12, 0.7, 12, KERB);
  boxInto(mb, x, y + 1.4, z, 8.4, 1.6, 8.4, WHITE_DARK);
  boxInto(mb, x, y + 3.2, z, 5.6, 2.0, 5.6, WHITE);
  boxInto(mb, x, y + 12.4, z, 3.0, 16.4, 3.0, WHITE);
  boxInto(mb, x, y + 16.2, z, 3.1, 3.4, 3.1, PLAQUE);
  boxInto(mb, x, y + 21.4, z, 2.1, 1.4, 2.1, WHITE_DARK);
  boxInto(mb, x, y + 22.6, z, 1.1, 1.0, 1.1, WHITE);
}

/**
 * Разметка кольца: пунктир между полосами и зебры на въездах.
 * Углы въездов посчитаны по OSM — где магистрали подходят к кругу.
 */
function ringMarkings(mb, cx, cz, angles) {
  for (const r of [56.5, 63.5]) {
    const step = 8 / r;
    for (let a = 0; a < Math.PI * 2; a += step) {
      const am = a + 1.5 / r;
      padInto(mb, cx + Math.cos(am) * r, cz + Math.sin(am) * r, 0.4, 3.0, am,
        heightAt(cx + Math.cos(am) * r, cz + Math.sin(am) * r) + ROAD_TOP + 0.03, PAINT);
    }
  }
  for (const deg of angles) {
    const a = (deg * Math.PI) / 180;
    for (let k = -3; k <= 3; k += 1) {
      const r = 60 + k * 1.5;
      const x = cx + Math.cos(a) * r;
      const z = cz + Math.sin(a) * r;
      padInto(mb, x, z, 0.55, 12.6, a, heightAt(x, z) + ROAD_TOP + 0.03, PAINT);
    }
  }
}

export function buildPredmost() {
  const cx = PREDMOST.x;
  const cz = PREDMOST.z;
  const R = PREDMOST.r;
  const y = heightAt(cx, cz);
  const group = new THREE.Group();
  group.name = 'predmost';

  const mb = new MeshBuilder();
  let s = 20260101;
  const rnd = () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };

  // газон острова и бордюр по краю
  discInto(mb, cx, cz, R, y + ISLE, GRASS, 56);
  ringInto(mb, cx, cz, R - 1.2, R, y + ISLE - 0.05, 0.28, KERB, 64);

  // кольцевая дорожка и четыре луча к стеле
  ringInto(mb, cx, cz, 26.5, 30, y + ISLE + 0.02, 0.06, PATH, 48);
  for (const deg of [15, 105, 195, 285]) {
    const a = (deg * Math.PI) / 180;
    padInto(mb, cx + Math.cos(a) * 41, cz + Math.sin(a) * 41, 4.2, 24, a + Math.PI / 2,
      y + ISLE + 0.02, PATH);
  }

  // клумбы: оранжевые дуги вокруг стелы и зелёные «букеты» между ними
  for (const [a0, a1] of [[-0.55, 0.35], [1.0, 1.9], [2.6, 3.5], [4.2, 5.1]]) {
    arcBand(mb, cx, cz, 36, 43.5, a0, a1, y + ISLE + 0.05, FLOWER_ORANGE, 12);
    arcBand(mb, cx, cz, 43.5, 45.5, a0, a1, y + ISLE + 0.05, FLOWER_GREEN, 12);
  }
  for (const [a0, a1] of [[0.45, 0.85], [2.0, 2.4], [3.6, 4.0], [5.2, 5.6]]) {
    arcBand(mb, cx, cz, 33, 37, a0, a1, y + ISLE + 0.06, FLOWER_RED, 8);
  }

  stele(mb, cx, cz, y + ISLE);

  // фонари по внутреннему кольцу и по краю
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.4;
    lampPost(mb, cx + Math.cos(a) * 21, cz + Math.sin(a) * 21, y + ISLE);
  }
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    lampPost(mb, cx + Math.cos(a) * 47.5, cz + Math.sin(a) * 47.5, y + ISLE);
  }

  // ели по краю острова, между клумбами и бордюром
  for (let i = 0; i < 40; i++) {
    const a = (i / 40) * Math.PI * 2 + 0.03;
    const r = 46.5 + rnd() * 2.2;
    tree(mb, cx + Math.cos(a) * r, cz + Math.sin(a) * r, y + ISLE, 0.85, rnd);
  }
  for (let i = 0; i < 10; i++) {
    const a = rnd() * Math.PI * 2;
    const r = 8 + rnd() * 14;
    tree(mb, cx + Math.cos(a) * r, cz + Math.sin(a) * r, y + ISLE, 0.6, rnd);
  }

  const mesh = new THREE.Mesh(mb.geometry(), MAT);
  mesh.name = 'predmost-isle';
  group.add(mesh);

  // разметка на проезжей части — отдельным мешем со своим смещением по глубине
  const marks = new MeshBuilder();
  ringMarkings(marks, cx, cz, [10, 65, 130, 195, 250, 300]);
  const markMesh = new THREE.Mesh(marks.geometry(), PAINT_MAT);
  markMesh.name = 'predmost-marks';
  group.add(markMesh);

  return group;
}
