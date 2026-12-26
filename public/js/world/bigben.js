import * as THREE from 'three';
import { MeshBuilder, boxInto } from './gfx.js';
import { makeFlatMaterial } from '../core/materials.js';
import { heightAt } from '../core/terrain.js';

/**
 * Красноярский «Биг-Бен» на Вейнбаума: башня с часами высотой 30 м по шпилю,
 * четыре циферблата диаметром 6,5 м. Квадратный ствол с пилястрами, карниз,
 * ярус часов, белый фонарь и тёмный шатёр со шпилем. Часы запущены 8.09.2001.
 */

export const BIGBEN = { x: 153, z: 55.3, name: 'Красноярский Биг-Бен' };
export const isBigBen = (poi) => Math.hypot(poi.x - BIGBEN.x, poi.z - BIGBEN.z) < 22;

const STONE = new THREE.Color(0xb9b1a2);
const STONE_DARK = new THREE.Color(0x9d9586);
const WHITE = new THREE.Color(0xeeeae0);
const LIGHT = new THREE.Color(0xf7f2e4);
const DIAL = new THREE.Color(0x1d2226);
const DIAL_RING = new THREE.Color(0xe8e4d8);
const HAND = new THREE.Color(0xf2efe6);
const SPIRE = new THREE.Color(0x2f3a34);
const PAVE = new THREE.Color(0xb5b0a5);
const METAL = new THREE.Color(0x6d757c);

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

function quad(mb, a, b, c, d, color) {
  const n = normalOf(a, b, c);
  mb.quad(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2], d[0], d[1], d[2], n[0], n[1], n[2], color);
}

/** Диск на вертикальной плоскости (циферблат): базис — вправо и вверх. */
function disc(mb, cx, cy, cz, r, normal, color, sides = 22) {
  const [nx, ny, nz] = normal;
  const rx = nz, rz = -nx;
  for (let i = 0; i < sides; i++) {
    const a0 = (i / sides) * Math.PI * 2;
    const a1 = ((i + 1) / sides) * Math.PI * 2;
    const p0 = [cx + rx * Math.cos(a0) * r, cy + Math.sin(a0) * r, cz + rz * Math.cos(a0) * r];
    const p1 = [cx + rx * Math.cos(a1) * r, cy + Math.sin(a1) * r, cz + rz * Math.cos(a1) * r];
    mb.tri(cx, cy, cz, p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], nx, ny, nz, color);
  }
}

/** Стрелка на циферблате: сужающийся клин от центра. */
function handInto(mb, cx, cy, cz, normal, angle, len, w, color) {
  const [nx, ny, nz] = normal;
  const rx = nz, rz = -nx;
  const ca = Math.cos(angle), sa = Math.sin(angle);
  const ox = cx + nx * 0.09, oz = cz + nz * 0.09;
  const tipx = ox + rx * ca * len, tipy = cy + sa * len, tipz = oz + rz * ca * len;
  const bx = rx * -sa * w, by = ca * w, bz = rz * -sa * w;
  quad(mb,
    [ox - bx, cy - by, oz - bz],
    [ox + bx, cy + by, oz + bz],
    [tipx + bx * 0.3, tipy + by * 0.3, tipz + bz * 0.3],
    [tipx - bx * 0.3, tipy - by * 0.3, tipz - bz * 0.3],
    color);
}

/** Правильный многоугольник (фонарь, шатёр). */
function polyPrism(mb, cx, cz, y0, y1, r0, r1, color, sides = 8, rot = Math.PI / 8) {
  for (let i = 0; i < sides; i++) {
    const a0 = rot + (i / sides) * Math.PI * 2;
    const a1 = rot + ((i + 1) / sides) * Math.PI * 2;
    const b0 = [cx + Math.cos(a0) * r0, y0, cz + Math.sin(a0) * r0];
    const b1 = [cx + Math.cos(a1) * r0, y0, cz + Math.sin(a1) * r0];
    const t0 = [cx + Math.cos(a0) * r1, y1, cz + Math.sin(a0) * r1];
    if (r1 > 0.05) {
      const t1 = [cx + Math.cos(a1) * r1, y1, cz + Math.sin(a1) * r1];
      quad(mb, b0, b1, t1, t0, color);
    } else {
      const n = normalOf(b0, b1, t0);
      mb.tri(b0[0], b0[1], b0[2], b1[0], b1[1], b1[2], t0[0], t0[1], t0[2], n[0], n[1], n[2], color);
    }
  }
}

export function buildBigBen() {
  const mb = new MeshBuilder();
  const x = BIGBEN.x, z = BIGBEN.z;
  const g = heightAt(x, z);

  // площадка и газон вокруг
  boxInto(mb, x, g + 0.06, z, 26, 0.16, 26, PAVE);
  boxInto(mb, x, g + 0.02, z, 30, 0.1, 30, new THREE.Color(0x4c7a3c));

  // ствол с пилястрами
  const shaft = 4.0;
  boxInto(mb, x, g + 2.4 + 14.2 / 2, z, shaft * 2, 14.2, shaft * 2, STONE);
  boxInto(mb, x, g + 2.4, z, shaft * 2 + 1.2, 0.9, shaft * 2 + 1.2, STONE_DARK);
  for (const [dx, dz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    boxInto(mb, x + dx * (shaft - 0.35), g + 2.4 + 15.4 / 2, z + dz * (shaft - 0.35), 0.9, 15.4, 0.9, STONE);
  }
  for (let i = -1; i <= 1; i++) {
    for (const side of [1, -1]) {
      boxInto(mb, x + i * 2.2, g + 2.4 + 14.4 / 2, z + side * (shaft + 0.12), 0.55, 14.4, 0.28, STONE_DARK);
      boxInto(mb, x + side * (shaft + 0.12), g + 2.4 + 14.4 / 2, z + i * 2.2, 0.28, 14.4, 0.55, STONE_DARK);
    }
  }
  // карниз под часами
  boxInto(mb, x, g + 17.2, z, 9.6, 1.0, 9.6, WHITE);
  boxInto(mb, x, g + 18.2, z, 8.6, 0.5, 8.6, STONE_DARK);

  // ярус часов
  const cy = g + 21.6;
  boxInto(mb, x, cy, z, 8.6, 5.8, 8.6, STONE);
  for (const [nx, nz] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
    const ox = x + nx * 4.42, oz = z + nz * 4.42;
    disc(mb, ox, cy, oz, 3.1, [nx, 0, nz], DIAL_RING, 22);
    disc(mb, ox + nx * 0.06, cy, oz + nz * 0.06, 2.85, [nx, 0, nz], DIAL, 22);
    // стрелки: 10:10, как на фото
    handInto(mb, ox, cy, oz, [nx, 0, nz], Math.PI * 0.42, 2.2, 0.13, HAND);
    handInto(mb, ox, cy, oz, [nx, 0, nz], Math.PI * 0.06, 2.7, 0.1, HAND);
  }

  // верхний карниз, фонарь, шатёр, шпиль
  boxInto(mb, x, g + 25.3, z, 10.2, 1.1, 10.2, WHITE);
  polyPrism(mb, x, z, g + 25.8, g + 26.6, 4.4, 4.4, WHITE, 8, Math.PI / 8);
  polyPrism(mb, x, z, g + 26.6, g + 28.6, 4.2, 3.6, LIGHT, 8, Math.PI / 8);
  for (let i = 0; i < 8; i++) {
    const a = Math.PI / 8 + (i / 8) * Math.PI * 2;
    boxInto(mb, x + Math.cos(a) * 3.85, g + 27.6, z + Math.sin(a) * 3.85, 0.5, 2.0, 0.5, WHITE);
  }
  polyPrism(mb, x, z, g + 28.6, g + 29.0, 3.9, 3.9, WHITE, 8, Math.PI / 8);
  polyPrism(mb, x, z, g + 29.0, g + 33.4, 3.7, 0.0, SPIRE, 8, Math.PI / 8);
  boxInto(mb, x, g + 34.2, z, 0.22, 1.8, 0.22, METAL);

  // фонари и лавки на площадке
  for (const [dx, dz] of [[-9, -9], [9, -9], [-9, 9], [9, 9]]) {
    boxInto(mb, x + dx, g + 2.2, z + dz, 0.34, 4.2, 0.34, METAL);
    boxInto(mb, x + dx, g + 4.5, z + dz, 0.9, 0.5, 0.9, LIGHT);
  }
  for (const [dx, dz] of [[-7, 10], [7, 10]]) {
    boxInto(mb, x + dx, g + 0.55, z + dz, 2.4, 0.16, 0.7, new THREE.Color(0x7a5a3a));
    boxInto(mb, x + dx, g + 0.95, z + dz - 0.3, 2.4, 0.7, 0.14, new THREE.Color(0x7a5a3a));
  }

  const group = new THREE.Group();
  group.name = 'bigben';
  group.add(new THREE.Mesh(mb.geometry(), MAT));
  return group;
}
