import * as THREE from 'three';
import { MeshBuilder, boxInto } from './gfx.js';
import { makeFlatMaterial } from '../core/materials.js';
import { heightAt } from '../core/terrain.js';

/**
 * Красноярский «Биг-Бен» — часовая башня на крыле здания администрации
 * (ул. Вейнбаума, 1976, арх. А. С. Демирханов): 30 м по шпилю над крышей,
 * четыре циферблата по 6,5 м, стрелки с 8 сентября 2001 года.
 */

export const BIGBEN = { x: 168, z: 52, name: 'Красноярский Биг-Бен' };
export const isBigBen = (poi) => Math.hypot(poi.x - BIGBEN.x, poi.z - BIGBEN.z) < 30;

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


/**
 * Башня стоит на крыше административного корпуса, поэтому низ задаётся
 * вызывающей стороной: `base` — отметка крыши, от неё вверх 30 м.
 */
export function buildBigBen({ base = heightAt(BIGBEN.x, BIGBEN.z) } = {}) {
  const mb = new MeshBuilder();
  const x = BIGBEN.x, z = BIGBEN.z;
  const y0 = base;

  const PLINTH = 10.6, SHAFT = 8.8, CLOCKW = 9.2;
  const yPlinth = y0 + 1.4;
  const yShaft = y0 + 12.4;
  const yCornice1 = y0 + 13.6;
  const yClock = y0 + 21.6;
  const yCornice2 = y0 + 22.8;
  const yLantern = y0 + 23.8;
  const ySpire = y0 + 28.4;
  const yTop = y0 + 30.0;

  // балюстрада галереи по краю крыши вокруг башни
  const gw = 7.8;
  for (const [dx, dz, w, d] of [
    [0, gw, gw * 2 + 0.8, 0.5],
    [0, -gw, gw * 2 + 0.8, 0.5],
    [gw, 0, 0.5, gw * 2 + 0.8],
    [-gw, 0, 0.5, gw * 2 + 0.8],
  ]) {
    boxInto(mb, x + dx, y0 + 0.5, z + dz, w, 1.0, d, STONE_DARK);
    boxInto(mb, x + dx, y0 + 1.12, z + dz, w + 0.3, 0.24, d + 0.3, WHITE);
  }
  for (let i = -3; i <= 3; i++) {
    const o = i * (gw / 3);
    for (const [dx, dz] of [[o, gw], [o, -gw], [gw, o], [-gw, o]]) {
      boxInto(mb, x + dx, y0 + 1.35, z + dz, 0.5, 0.7, 0.5, WHITE);
    }
  }

  // цоколь уходит в крышу на 2 м — стык не гуляет по высоте рельефа
  boxInto(mb, x, (y0 - 2 + yPlinth) / 2, z, PLINTH, yPlinth - y0 + 2, PLINTH, STONE);
  boxInto(mb, x, yPlinth - 0.25, z, PLINTH + 0.4, 0.5, PLINTH + 0.4, WHITE);

  // ствол с пилястрами
  boxInto(mb, x, (yPlinth + yShaft) / 2, z, SHAFT, yShaft - yPlinth, SHAFT, STONE);
  for (const [dx, dz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    boxInto(mb, x + dx * (SHAFT / 2 - 0.5), (yPlinth + yShaft + 0.6) / 2, z + dz * (SHAFT / 2 - 0.5),
      1.0, yShaft - yPlinth + 0.6, 1.0, STONE);
  }
  for (let i = -2; i <= 2; i++) {
    const o = i * 1.75;
    for (const side of [1, -1]) {
      boxInto(mb, x + o, (yPlinth + yShaft + 0.6) / 2, z + side * (SHAFT / 2 + 0.08), 0.55, yShaft - yPlinth + 0.6, 0.3, STONE_DARK);
      boxInto(mb, x + side * (SHAFT / 2 + 0.08), (yPlinth + yShaft + 0.6) / 2, z + o, 0.3, yShaft - yPlinth + 0.6, 0.55, STONE_DARK);
    }
  }

  // карниз под часами
  boxInto(mb, x, yShaft + 0.6, z, 10.0, 1.2, 10.0, WHITE);
  boxInto(mb, x, yShaft + 1.0, z, 10.3, 0.3, 10.3, STONE_DARK);

  // ярус часов: четыре циферблата по 6,5 м
  boxInto(mb, x, (yCornice1 + yClock) / 2, z, CLOCKW, yClock - yCornice1, CLOCKW, STONE);
  const dialY = (yCornice1 + yClock) / 2;
  const off = CLOCKW / 2 + 0.02;
  for (const [nx, nz] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
    const ox = x + nx * off, oz = z + nz * off;
    disc(mb, ox, dialY, oz, 3.25, [nx, 0, nz], DIAL_RING, 26);
    disc(mb, ox + nx * 0.06, dialY, oz + nz * 0.06, 3.0, [nx, 0, nz], DIAL, 26);
    for (let h = 0; h < 12; h++) {
      const a = (h / 12) * Math.PI * 2;
      const r1 = 2.55, r2 = 2.9;
      const cx0 = ox + nx * 0.1 + (nz) * Math.cos(a) * r1;
      const cz0 = oz + nz * 0.1 + (-nx) * Math.cos(a) * r1;
      const cx1 = ox + nx * 0.1 + (nz) * Math.cos(a) * r2;
      const cz1 = oz + nz * 0.1 + (-nx) * Math.cos(a) * r2;
      const y1 = dialY + Math.sin(a) * r1, y2 = dialY + Math.sin(a) * r2;
      boxInto(mb, (cx0 + cx1) / 2, (y1 + y2) / 2, (cz0 + cz1) / 2,
        Math.abs(cx1 - cx0) + 0.16, Math.abs(y2 - y1) + 0.16, Math.abs(cz1 - cz0) + 0.16, HAND);
    }
    handInto(mb, ox, dialY, oz, [nx, 0, nz], Math.PI * 0.42, 2.3, 0.14, HAND);
    handInto(mb, ox, dialY, oz, [nx, 0, nz], Math.PI * 0.06, 2.8, 0.1, HAND);
  }

  // подсвеченный карниз, фонарь, шатёр, шпиль
  boxInto(mb, x, yClock + 0.3, z, 10.45, 0.6, 10.45, LIGHT);
  boxInto(mb, x, yClock + 0.9, z, 10.2, 0.6, 10.2, WHITE);
  polyPrism(mb, x, z, yCornice2, yLantern, 4.7, 4.6, WHITE, 8, Math.PI / 8);
  for (let i = 0; i < 8; i++) {
    const a = Math.PI / 8 + (i / 8) * Math.PI * 2;
    boxInto(mb, x + Math.cos(a) * 4.5, (yCornice2 + yLantern) / 2, z + Math.sin(a) * 4.5, 0.4, yLantern - yCornice2, 0.4, STONE_DARK);
  }
  polyPrism(mb, x, z, yLantern, yLantern + 0.3, 4.8, 4.8, WHITE, 8, Math.PI / 8);
  polyPrism(mb, x, z, yLantern + 0.3, ySpire, 4.35, 0.45, SPIRE, 8, Math.PI / 8);
  for (let i = 0; i < 8; i++) {
    const a = Math.PI / 8 + (i / 8) * Math.PI * 2;
    boxInto(mb, x + Math.cos(a) * 4.1, yLantern + 0.9, z + Math.sin(a) * 4.1, 0.28, 1.6, 0.28, SPIRE);
  }
  boxInto(mb, x, (ySpire + yTop) / 2, z, 0.22, yTop - ySpire, 0.22, METAL);
  boxInto(mb, x, ySpire + 0.3, z, 0.7, 0.6, 0.7, METAL);

  const group = new THREE.Group();
  group.name = 'bigben';
  group.add(new THREE.Mesh(mb.geometry(), MAT));
  return group;
}
