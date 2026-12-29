import * as THREE from 'three';
import { MeshBuilder, boxInto } from './gfx.js';
import { makeFlatMaterial } from '../core/materials.js';
import { heightAt } from '../core/terrain.js';

/**
 * Большой концертный зал Красноярской краевой филармонии на площади Мира
 * (пр. Мира, 2Б; 1984, арх. А. С. Демирханов, Т. М. Изотова). Гранитный стилобат
 * с широкой лестницей, слева белый стеклянный фойе-объём с баннером, в центре
 * коричневая башня-доминанта, справа кремовые ступенчатые объёмы с косой кровлей
 * и террасой. Пятно в плане 108×72 м, повёрнуто на −8° к осям карты.
 */

export const BKZ = { x: 1525.2, z: -275.9, rot: (-8 * Math.PI) / 180, name: 'Большой концертный зал' };
export const isBkz = (poi) => Math.hypot(poi.x - BKZ.x, poi.z - BKZ.z) < 70;

const GRANITE = new THREE.Color(0x9d7f76);
const GRANITE_DARK = new THREE.Color(0x87695f);
const WHITE = new THREE.Color(0xefece4);
const CREAM = new THREE.Color(0xe2d9c1);
const BROWN = new THREE.Color(0xa2675a);
const BROWN_DARK = new THREE.Color(0x8b544a);
const GLASS = new THREE.Color(0x2b3c48);
const GLASS_LIGHT = new THREE.Color(0x4a6273);
const METAL = new THREE.Color(0x8d949a);
const PAVE = new THREE.Color(0xb8b3a7);
const RED = new THREE.Color(0xa8291f);
const DARK = new THREE.Color(0x2a2f33);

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

function textPlane(text, { width, height, color = '#ffffff', bg = null, pad = 30, font = '700 150px system-ui, Segoe UI, sans-serif' }) {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  ctx.font = font;
  canvas.width = Math.ceil(ctx.measureText(text).width) + pad * 2;
  canvas.height = 190;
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

/** Местная рамка зала: u — вдоль длинной оси, v — поперёк, y — от земли. */
function makeFrame() {
  const c = Math.cos(BKZ.rot), s = Math.sin(BKZ.rot);
  const y0 = heightAt(BKZ.x, BKZ.z);
  const at = (u, v, y = 0) => [BKZ.x + u * c - v * s, y0 + y, BKZ.z + u * s + v * c];
  return { at, y0 };
}

/** Повёрнутая к осям карты коробка в местных координатах. */
function slab(mb, at, u0, u1, v0, v1, y0, y1, color) {
  const a = at(u0, v0, y0), b = at(u1, v0, y0), c = at(u1, v1, y0), d = at(u0, v1, y0);
  const A = at(u0, v0, y1), B = at(u1, v0, y1), C = at(u1, v1, y1), D = at(u0, v1, y1);
  quad(mb, A, B, C, D, color); // верх
  quad(mb, a, b, c, d, color); // низ
  quad(mb, a, B, A, d, color); // сторона v0
  quad(mb, b, C, B, a, color);
  quad(mb, c, D, C, b, color);
  quad(mb, d, A, D, c, color);
  return { A, B, C, D, a, b, c, d };
}

/** Вертикальная плоскость-фасад в местных координатах (для стёкол и баннеров). */
function faceUU(mb, at, u0, u1, v, y0, y1, color) {
  quad(mb, at(u0, v, y0), at(u1, v, y0), at(u1, v, y1), at(u0, v, y1), color);
}

function faceVV(mb, at, u, v0, v1, y0, y1, color) {
  quad(mb, at(u, v0, y0), at(u, v1, y0), at(u, v1, y1), at(u, v0, y1), color);
}

/** Односторонняя скатная кровля: от (u0..u1) с высоты y0 до y1 у края u1. */
function slope(mb, at, u0, u1, v0, v1, y0, y1, color) {
  quad(mb, at(u0, v0, y0), at(u0, v1, y0), at(u1, v1, y1), at(u1, v0, y1), color);
}

export function buildBkz() {
  const mb = new MeshBuilder();
  const { at, y0 } = makeFrame();

  // площадь перед залом
  slab(mb, at, -62, 62, -54, 44, -1.2, 0.05, PAVE);

  // стилобат из розового гранита
  slab(mb, at, -54, 54, -36, 36, -1, 2.6, GRANITE);
  slab(mb, at, -54, 54, -36, 36, 2.6, 2.7, GRANITE_DARK);

  // широкая лестница на юг, с красной дорожкой
  for (let i = 0; i < 10; i++) {
    const v = -36 - i * 1.1;
    slab(mb, at, -56, 22, v - 1.1, v, -1, 2.6 - i * 0.26, GRANITE);
  }
  slab(mb, at, -46, -26, -47, -36, 2.5, 2.56, RED);

  // левый объём: белое фойе со стеклянной стеной
  slab(mb, at, -54, -8, -30, 4, 2.7, 15.4, WHITE);
  faceUU(mb, at, -51, -11, -30.15, 5.2, 14.2, GLASS);
  for (let u = -50; u <= -12; u += 4.5) faceVV(mb, at, u, -30.3, -30.1, 5.2, 14.2, WHITE);
  faceVV(mb, at, -54.2, -4, 4.1, 5.2, 14.2, GLASS);
  // плита-козырёк
  slab(mb, at, -56, -6, -31.6, 5.4, 15.4, 16.2, WHITE);

  // башня-доминанта
  slab(mb, at, -12, 6, -2, 16, 2.7, 28, BROWN);
  slab(mb, at, -13, 7, -3, 17, 28, 28.8, BROWN_DARK);
  for (let i = 0; i < 5; i++) {
    const u = -10 + i * 4;
    slab(mb, at, u, u + 0.9, -2.4, -2, 3.2, 27.4, BROWN_DARK);
  }
  faceUU(mb, at, 0.2, 1.4, -2.3, 12, 24, DARK);

  // правый кремовый корпус в три этажа
  slab(mb, at, 6, 52, -30, 16, 2.7, 12.4, CREAM);
  slab(mb, at, 6, 52, -30, 16, 12.4, 13.1, WHITE);
  for (let u = 10; u < 50; u += 6) faceUU(mb, at, u, u + 4.2, -30.2, 3.6, 6.4, GLASS);
  for (let u = 10; u < 50; u += 6) faceUU(mb, at, u, u + 4.2, -30.2, 7.4, 11, GLASS);
  // терраса с ограждением на кровле
  for (let u = 8; u < 52; u += 1.6) faceVV(mb, at, u, -30, -29.8, 13.1, 14.1, METAL);
  faceUU(mb, at, 8, 52, -29.9, 14.05, 14.2, METAL);
  // косая белая кровля над дальним концом
  slope(mb, at, 24, 52, -30, 16, 13.1, 19.6, WHITE);
  tri(mb, at(24, -30, 13.1), at(24, 16, 13.1), at(52, 16, 19.6), CREAM);
  tri(mb, at(24, -30, 13.1), at(52, 16, 19.6), at(52, -30, 19.6), CREAM);
  slab(mb, at, 44, 52, -30, 16, 13.1, 19.9, CREAM);

  // стеклянный лестничный объём у правого края
  slab(mb, at, 46, 54, 18, 34, 2.7, 12.4, GLASS);
  faceUU(mb, at, 46, 54, 18, 3.2, 12, GLASS_LIGHT);
  for (let y = 3.4; y < 12; y += 2.2) slab(mb, at, 45.6, 54.4, 17.6, 18.2, y, y + 0.22, WHITE);
  // наружная металлическая лестница
  for (let i = 0; i < 12; i++) {
    slab(mb, at, 54.2, 56.2, 20 + i * 1.1, 21 + i * 1.1, 2.7 + i * 0.4, 3, METAL);
  }

  // входы и мелочь у подножия
  faceUU(mb, at, 26, 32, -36.2, 2.7, 6, GLASS);
  slab(mb, at, 25, 33, -37.4, -36, 2.6, 6.4, GRANITE_DARK);
  for (const u of [-50, -20, 4, 30]) {
    slab(mb, at, u - 0.5, u + 0.5, -40, -38.8, 0.05, 4.6, METAL);
    boxInto(mb, ...at(u, -39.4, 4.9), 1.6, 0.5, 1.6, DARK);
  }

  const group = new THREE.Group();
  group.name = 'bkz';
  const mesh = new THREE.Mesh(mb.geometry(), MAT);
  group.add(mesh);

  const banner = textPlane('БКЗ', { width: 7.6, height: 7.8, color: '#f4f8fb', bg: '#26303a' });
  const [bx, by, bz] = at(-31, -30.5, 10.1);
  banner.position.set(bx, by, bz);
  banner.rotation.y = Math.PI - BKZ.rot;
  group.add(banner);

  const sub = textPlane('ФИЛАРМОНИЯ', { width: 10.5, height: 1.9, color: '#e8eef2', bg: null, font: '600 120px system-ui, Segoe UI, sans-serif' });
  const [sx, sy, sz] = at(-31, -32.2, 4.6);
  sub.position.set(sx, sy, sz);
  sub.rotation.y = Math.PI - BKZ.rot;
  group.add(sub);

  return group;
}
