import * as THREE from 'three';
import { MeshBuilder, boxInto } from './gfx.js';
import { makeFlatMaterial } from '../core/materials.js';
import { heightAt } from '../core/terrain.js';

/**
 * Остров Отдыха — Ярыгина: Дворец спорта имени Ивана Ярыгина (1981, арх.
 * В. В. Орехов, В. Г. Агафонов; остров Отдыха, 12), пляж под Коммунальным
 * мостом, причал, сосны и указатель. Пятно дворца 177×158 м, повёрнуто на −13°.
 */

export const ARENA = { x: 288.5, z: 1622.5, rot: (-13.2 * Math.PI) / 180, name: 'Дворец спорта им. И. Ярыгина' };
export const ISLAND = { x: 300, z: 1430, name: 'Остров Ярыгина' };
export const isArena = (poi) => Math.hypot(poi.x - ARENA.x, poi.z - ARENA.z) < 95;

const WHITE = new THREE.Color(0xe7e4db);
const WHITE_DARK = new THREE.Color(0xcfccc2);
const GLASS = new THREE.Color(0x35505e);
const GLASS_DARK = new THREE.Color(0x243942);
const ROOF = new THREE.Color(0xb9bcb8);
const ROOF_DARK = new THREE.Color(0x8f938f);
const SAND = new THREE.Color(0xd8c8a4);
const PAVE = new THREE.Color(0xb0aca2);
const METAL = new THREE.Color(0x8a9198);
const WOOD = new THREE.Color(0x6d4c30);
const RED = new THREE.Color(0xa8342a);
const GREEN = new THREE.Color(0x4d7a3e);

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

function tri(mb, a, b, c, color) {
  const n = normalOf(a, b, c);
  mb.tri(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2], n[0], n[1], n[2], color);
}

function textPlane(text, { width, height, color = '#ffffff', bg = null, pad = 30, font = '700 140px system-ui, Segoe UI, sans-serif' }) {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  ctx.font = font;
  canvas.width = Math.ceil(ctx.measureText(text).width) + pad * 2;
  canvas.height = 180;
  const c = canvas.getContext('2d');
  if (bg) {
    c.fillStyle = bg;
    c.fillRect(0, 0, canvas.width, canvas.height);
  }
  c.font = font;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillStyle = color;
  c.fillText(text, canvas.width / 2, canvas.height / 2 + 4);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return new THREE.Mesh(
    new THREE.PlaneGeometry(width, height),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.DoubleSide, fog: true }),
  );
}

function makeFrame() {
  const c = Math.cos(ARENA.rot), s = Math.sin(ARENA.rot);
  const y0 = heightAt(ARENA.x, ARENA.z);
  const at = (u, v, y = 0) => [ARENA.x + u * c - v * s, y0 + y, ARENA.z + u * s + v * c];
  return { at, y0 };
}

function slab(mb, at, u0, u1, v0, v1, y0, y1, color) {
  quad(mb, at(u0, v0, y1), at(u1, v0, y1), at(u1, v1, y1), at(u0, v1, y1), color);
  quad(mb, at(u0, v0, y0), at(u1, v0, y0), at(u1, v1, y0), at(u0, v1, y0), color);
  quad(mb, at(u0, v0, y0), at(u1, v0, y0), at(u1, v0, y1), at(u0, v0, y1), color);
  quad(mb, at(u1, v0, y0), at(u1, v1, y0), at(u1, v1, y1), at(u1, v0, y1), color);
  quad(mb, at(u1, v1, y0), at(u0, v1, y0), at(u0, v1, y1), at(u1, v1, y1), color);
  quad(mb, at(u0, v1, y0), at(u0, v0, y0), at(u0, v0, y1), at(u0, v1, y1), color);
}

function faceUU(mb, at, u0, u1, v, y0, y1, color) {
  quad(mb, at(u0, v, y0), at(u1, v, y0), at(u1, v, y1), at(u0, v, y1), color);
}

function faceVV(mb, at, u, v0, v1, y0, y1, color) {
  quad(mb, at(u, v0, y0), at(u, v1, y0), at(u, v1, y1), at(u, v0, y1), color);
}

/** Сосна: ствол и три яруса кроны. */
function pine(mb, x, z, scale = 1) {
  const y = heightAt(x, z);
  const h = 13 * scale;
  boxInto(mb, x, y + h * 0.1, z, 0.6 * scale, h * 0.24, 0.6 * scale, WOOD);
  const cone = (y0, y1, r, color) => {
    const sides = 8;
    for (let i = 0; i < sides; i++) {
      const a0 = (i / sides) * Math.PI * 2, a1 = ((i + 1) / sides) * Math.PI * 2;
      const b0 = [x + Math.cos(a0) * r, y0, z + Math.sin(a0) * r];
      const b1 = [x + Math.cos(a1) * r, y0, z + Math.sin(a1) * r];
      const t = [x, y1, z];
      const n = normalOf(b0, b1, t);
      mb.tri(b0[0], b0[1], b0[2], b1[0], b1[1], b1[2], t[0], t[1], t[2], n[0], n[1], n[2], color);
    }
  };
  cone(y + h * 0.18, y + h * 0.66, 2.6 * scale, GREEN);
  cone(y + h * 0.44, y + h * 0.86, 2.0 * scale, new THREE.Color(0x568a44));
  cone(y + h * 0.66, y + h, 1.3 * scale, GREEN);
}

export function buildYarygin() {
  const mb = new MeshBuilder();
  const { at, y0 } = makeFrame();

  // площадь перед дворцом и газоны
  slab(mb, at, -95, 95, -85, 85, -1, 0.12, PAVE);

  // главная арена: три яруса-объёма, каждый шире книзу
  slab(mb, at, -62, 62, -42, 42, 0, 15.5, WHITE);
  slab(mb, at, -66, 66, -46, 46, 0, 4.2, WHITE_DARK);
  slab(mb, at, -56, 56, -36, 36, 15.5, 19.5, WHITE);
  // ленточное остекление по фасаду и торцам
  faceUU(mb, at, -54, 54, -42.2, 5.6, 9.4, GLASS);
  faceUU(mb, at, -54, 54, -42.2, 10.6, 14.4, GLASS_DARK);
  faceUU(mb, at, -48, 48, -36.2, 16.6, 18.8, GLASS);
  for (let u = -60; u <= 60; u += 6) faceVV(mb, at, u, -42.4, -42, 5.6, 9.4, WHITE_DARK);
  // вальмовая кровля над ареной
  slab(mb, at, -58, 58, -38, 38, 19.5, 20.4, ROOF);
  const ridge = 24.5;
  quad(mb, at(-58, -38, 20.4), at(58, -38, 20.4), at(58, 0, ridge), at(-58, 0, ridge), ROOF);
  quad(mb, at(-58, 38, 20.4), at(-58, 0, ridge), at(58, 0, ridge), at(58, 38, 20.4), ROOF_DARK);
  tri(mb, at(58, -38, 20.4), at(58, 38, 20.4), at(58, 0, ridge), ROOF);
  tri(mb, at(-58, 38, 20.4), at(-58, -38, 20.4), at(-58, 0, ridge), ROOF);

  // крылья: раздевалки и залы по бокам
  slab(mb, at, -88, -62, -30, 26, 0, 8.6, WHITE);
  slab(mb, at, 62, 88, -26, 30, 0, 8.6, WHITE);
  faceUU(mb, at, -86, -64, -30.2, 2.6, 7.2, GLASS);
  faceUU(mb, at, 64, 86, -26.2, 2.6, 7.2, GLASS);
  slab(mb, at, -89, -61, -31, 27, 8.6, 9.2, ROOF);
  slab(mb, at, 61, 89, -27, 31, 8.6, 9.2, ROOF);

  // главный вход: портик с колоннами и козырьком
  slab(mb, at, -20, 20, -52, -42, 0, 7.2, WHITE);
  slab(mb, at, -23, 23, -56, -44, 7.2, 8.0, WHITE_DARK);
  faceUU(mb, at, -18, 18, -52.2, 0.4, 6.6, GLASS_DARK);
  for (let u = -20; u <= 20; u += 5) {
    boxInto(mb, ...at(u, -50, 3.6), 0.9, 7.2, 0.9, WHITE);
  }
  // вывеска
  const sign = textPlane('ДВОРЕЦ СПОРТА', { width: 26, height: 2.6, color: '#ffffff', bg: '#243942', font: '700 120px system-ui, Segoe UI, sans-serif' });
  const [sx, sy, sz] = at(0, -56.4, 9.2);
  sign.position.set(sx, sy, sz);
  sign.rotation.y = Math.PI - ARENA.rot;
  const group = new THREE.Group();
  group.name = 'yarygin';
  group.add(sign);

  // пляж под мостом и причал
  const beach = { x: 330, z: 1290 };
  const by = heightAt(beach.x, beach.z);
  for (let i = 0; i < 26; i++) {
    const t = i / 25;
    const x = beach.x - 40 + t * 90;
    const z = beach.z - 30 + Math.sin(t * 3) * 18;
    boxInto(mb, x, by + 0.05, z, 11, 0.2, 9, SAND);
  }
  for (let i = 0; i < 9; i++) {
    const x = beach.x - 26 + i * 9;
    boxInto(mb, x, by + 1.6, beach.z - 44 + (i % 3) * 2, 0.3, 3.2, 0.3, METAL);
    boxInto(mb, x, by + 3.3, beach.z - 44 + (i % 3) * 2, 2.2, 0.12, 2.2, i % 2 ? RED : WHITE);
  }
  // причал
  for (let i = 0; i < 7; i++) {
    boxInto(mb, beach.x + 44 + i * 3, by + 0.7, beach.z - 12, 3, 0.22, 3.4, WOOD);
  }
  for (const dz of [-2, 2]) {
    for (let i = 0; i < 4; i++) {
      boxInto(mb, beach.x + 46 + i * 5, by - 0.4, beach.z - 12 + dz, 0.32, 2.4, 0.32, WOOD);
    }
  }

  // указатель на острове у съезда с моста
  const signX = 355, signZ = 1180;
  const sy0 = heightAt(signX, signZ);
  boxInto(mb, signX, sy0 + 1.6, signZ, 0.4, 3.4, 0.4, METAL);
  boxInto(mb, signX, sy0 + 1.9, signZ, 0.4, 3.4, 0.4, METAL);
  const isle = textPlane('ОСТРОВ ЯРЫГИНА', { width: 20, height: 2.4, color: '#123', bg: '#f2efe6', font: '700 130px system-ui, Segoe UI, sans-serif' });
  isle.position.set(signX, sy0 + 3.3, signZ);
  isle.rotation.y = Math.PI * 0.82;
  group.add(isle);

  // сосны и лавки вокруг дворца и пляжа
  const trees = [
    [-110, -60, 1.0], [-108, -20, 0.9], [-104, 30, 1.05], [-96, 70, 0.95],
    [104, -60, 1.0], [110, -10, 0.9], [106, 40, 1.0], [96, 76, 0.95],
    [-70, 96, 1.0], [0, 100, 1.05], [70, 96, 0.95],
    [300, 1250, 1.0], [340, 1240, 0.9], [370, 1235, 1.05], [280, 1310, 0.95],
    [250, 1370, 1.0], [330, 1360, 0.9], [400, 1300, 1.0],
  ];
  for (const [du, v, s] of trees) {
    const p = at(du, v);
    pine(mb, p[0], p[2], s);
  }
  for (const [du, v] of [[-40, -66], [0, -66], [40, -66]]) {
    const p = at(du, v);
    const gy = heightAt(p[0], p[2]);
    boxInto(mb, p[0], gy + 0.5, p[2], 2.6, 0.14, 0.8, WOOD);
    boxInto(mb, p[0], gy + 0.95, p[2] - 0.32, 2.6, 0.7, 0.14, WOOD);
  }
  void y0;

  const mesh = new THREE.Mesh(mb.geometry(), MAT);
  group.add(mesh);
  return group;
}
