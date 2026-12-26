import * as THREE from 'three';
import { MeshBuilder, boxInto } from './gfx.js';
import { makeFlatMaterial } from '../core/materials.js';
import { heightAt } from '../core/terrain.js';

/**
 * Парк флоры и фауны «Роев ручей» и его колесо обозрения: склон над Енисеем
 * в 8,5 км юго-западнее центра. Ворота с зелёной аркой, колесо на 25 м,
 * канатная дорога, пруды, деревянный форт «Остров Сокровищ», карусель,
 * вольеры и аллеи — по фотографиям и схеме парка.
 */

export const ROEV = { x: -8573, z: 4917, name: 'Роев ручей' };
export const WHEEL = { x: -8700, z: 4770, name: 'Колесо обозрения' };

const PARK = new THREE.Color(0xcfc7b4); // плитка аллей
const WATER = new THREE.Color(0x2f5f6e);
const WATER_RIM = new THREE.Color(0x8d8778);
const WOOD = new THREE.Color(0x6d4c30);
const WOOD_DARK = new THREE.Color(0x53381f);
const WHITE = new THREE.Color(0xf0ece2);
const METAL = new THREE.Color(0x848b91);
const METAL_DARK = new THREE.Color(0x4a5157);
const GREEN = new THREE.Color(0x4f9c35);
const RED = new THREE.Color(0xb83a2b);
const YELLOW = new THREE.Color(0xd9a52b);
const ORANGE = new THREE.Color(0xc9702a);
const GLASS = new THREE.Color(0x2c3a44);
const CONCRETE = new THREE.Color(0xa9a49a);
const TRUNK = new THREE.Color(0x4a3a2b);
const PINE = new THREE.Color(0x2f5730);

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

/** Брус между двумя точками: спицы колеса, ноги опор, тросы, столбы. */
function beam(mb, a, b, w, h, color) {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
  const len = Math.hypot(dx, dy, dz) || 1;
  const dir = [dx / len, dy / len, dz / len];
  let up = Math.abs(dir[1]) > 0.94 ? [1, 0, 0] : [0, 1, 0];
  let rx = dir[1] * up[2] - dir[2] * up[1];
  let ry = dir[2] * up[0] - dir[0] * up[2];
  let rz = dir[0] * up[1] - dir[1] * up[0];
  const rl = Math.hypot(rx, ry, rz) || 1;
  rx /= rl; ry /= rl; rz /= rl;
  const ux = ry * dir[2] - rz * dir[1];
  const uy = rz * dir[0] - rx * dir[2];
  const uz = rx * dir[1] - ry * dir[0];
  const hw = w / 2, hh = h / 2;
  const corner = (p, sx, sy) => [p[0] + rx * hw * sx + ux * hh * sy, p[1] + ry * hw * sx + uy * hh * sy, p[2] + rz * hw * sx + uz * hh * sy];
  const a0 = corner(a, -1, -1), a1 = corner(a, 1, -1), a2 = corner(a, 1, 1), a3 = corner(a, -1, 1);
  const b0 = corner(b, -1, -1), b1 = corner(b, 1, -1), b2 = corner(b, 1, 1), b3 = corner(b, -1, 1);
  quad(mb, a0, a1, b1, b0, color);
  quad(mb, a1, a2, b2, b1, color);
  quad(mb, a2, a3, b3, b2, color);
  quad(mb, a3, a0, b0, b3, color);
}

/** Горизонтальный многоугольник на земле (с подъёмом над рельефом). */
function groundPoly(mb, pts, lift, color) {
  const n = pts.length / 2;
  let cx = 0, cz = 0;
  for (let i = 0; i < n; i++) { cx += pts[i * 2]; cz += pts[i * 2 + 1]; }
  cx /= n; cz /= n;
  const cy = heightAt(cx, cz) + lift;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    tri(
      mb,
      [cx, cy, cz],
      [pts[i * 2], heightAt(pts[i * 2], pts[i * 2 + 1]) + lift, pts[i * 2 + 1]],
      [pts[j * 2], heightAt(pts[j * 2], pts[j * 2 + 1]) + lift, pts[j * 2 + 1]],
      color,
    );
  }
}

function ellipseRing(cx, cz, rx, rz, seg) {
  const pts = [];
  for (let i = 0; i < seg; i++) {
    const a = (i / seg) * Math.PI * 2;
    pts.push(cx + Math.cos(a) * rx, cz + Math.sin(a) * rz);
  }
  return pts;
}

/** Аллея по ломаной, повторяющая уклон. */
function alley(mb, pts, halfWidth, color = PARK) {
  const n = pts.length / 2;
  for (let i = 0; i < n - 1; i++) {
    const ax = pts[i * 2], az = pts[i * 2 + 1];
    const bx = pts[i * 2 + 2], bz = pts[i * 2 + 3];
    const len = Math.hypot(bx - ax, bz - az);
    const steps = Math.max(1, Math.ceil(len / 8));
    const nx = -(bz - az) / len, nz = (bx - ax) / len;
    for (let s = 0; s < steps; s++) {
      const t0 = s / steps, t1 = (s + 1) / steps;
      const p0 = [ax + (bx - ax) * t0, az + (bz - az) * t0];
      const p1 = [ax + (bx - ax) * t1, az + (bz - az) * t1];
      const l0 = [p0[0] + nx * halfWidth, p0[1] + nz * halfWidth];
      const r0 = [p0[0] - nx * halfWidth, p0[1] - nz * halfWidth];
      const l1 = [p1[0] + nx * halfWidth, p1[1] + nz * halfWidth];
      const r1 = [p1[0] - nx * halfWidth, p1[1] - nz * halfWidth];
      quad(
        mb,
        [l0[0], heightAt(l0[0], l0[1]) + 0.12, l0[1]],
        [r0[0], heightAt(r0[0], r0[1]) + 0.12, r0[1]],
        [r1[0], heightAt(r1[0], r1[1]) + 0.12, r1[1]],
        [l1[0], heightAt(l1[0], l1[1]) + 0.12, l1[1]],
        color,
      );
    }
  }
}

function cone(mb, x, z, y0, y1, r0, r1, color, sides = 7) {
  for (let i = 0; i < sides; i++) {
    const a0 = i * (Math.PI * 2 / sides);
    const a1 = (i + 1) * (Math.PI * 2 / sides);
    const b0 = [x + Math.cos(a0) * r0, y0, z + Math.sin(a0) * r0];
    const b1 = [x + Math.cos(a1) * r0, y0, z + Math.sin(a1) * r0];
    const t0 = [x + Math.cos(a0) * r1, y1, z + Math.sin(a0) * r1];
    if (r1 > 1e-3) {
      const t1 = [x + Math.cos(a1) * r1, y1, z + Math.sin(a1) * r1];
      quad(mb, b0, b1, t1, t0, color);
    } else {
      tri(mb, b0, b1, t0, color);
    }
  }
}

function pine(mb, x, z, scale = 1) {
  const y = heightAt(x, z);
  const h = 12 * scale;
  boxInto(mb, x, y + h * 0.09, z, 0.5 * scale, h * 0.2, 0.5 * scale, TRUNK);
  cone(mb, x, z, y + h * 0.16, y + h * 0.62, 2.5 * scale, 0.05, PINE);
  cone(mb, x, z, y + h * 0.5, y + h * 0.9, 1.9 * scale, 0.05, new THREE.Color(0x35633a));
  cone(mb, x, z, y + h * 0.78, y + h, 1.25 * scale, 0.04, PINE);
}

function textPlane(text, { width, height, color = '#ffffff', bg = null, pad = 26, font = '700 132px system-ui, Segoe UI, sans-serif' }) {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  ctx.font = font;
  const tw = Math.ceil(ctx.measureText(text).width);
  canvas.width = tw + pad * 2;
  canvas.height = 170;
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
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.DoubleSide, fog: true });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), mat);
  return mesh;
}

/** Колесо обозрения: две обоймы, спицы, 20 кабин, две А-опоры. */
function ferrisWheel(mb, cx, cz) {
  const R = 25;
  const hubH = 28;
  const base = heightAt(cx, cz);
  const hub = [cx, base + hubH, cz];
  const half = 2.2; // расстояние между обоймами по оси
  const segs = 30;
  const gondolas = 20;

  // площадка и ограждение
  boxInto(mb, cx, base + 0.35, cz, 24, 0.7, 22, CONCRETE);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const px = cx + Math.cos(a) * 13, pz = cz + Math.sin(a) * 11.5;
    const py = heightAt(px, pz);
    boxInto(mb, px, py + 0.5, pz, 0.16, 1.0, 0.16, METAL_DARK);
  }

  // опоры-А: четыре ноги от площадки к ступице
  for (const sz of [-1, 1]) {
    for (const sx of [-1, 1]) {
      beam(mb, [cx + sx * 9.5, base + 0.6, cz + sz * 7], [hub[0], hub[1] - 0.4, hub[2]], 0.75, 0.75, YELLOW);
      beam(mb, [cx + sx * 8.2, base + 0.6, cz + sz * 5.6], [hub[0] + sx * 0.6, hub[1] - 3, hub[2]], 0.4, 0.4, GREEN);
    }
    // поперечины между ногами
    beam(mb, [cx - 7.5, base + 9, cz + sz * 6.6], [cx + 7.5, base + 9, cz + sz * 6.6], 0.35, 0.35, YELLOW);
    beam(mb, [cx - 4.2, base + 18, cz + sz * 4.4], [cx + 4.2, base + 18, cz + sz * 4.4], 0.3, 0.3, YELLOW);
  }

  // ступица
  boxInto(mb, hub[0], hub[1], hub[2], 3.0, 3.0, half * 2 + 1.6, METAL_DARK);

  // обоймы и спицы
  for (const sz of [-1, 1]) {
    const z = cz + sz * half;
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2, a1 = ((i + 1) / segs) * Math.PI * 2;
      beam(
        mb,
        [cx + Math.cos(a0) * R, base + hubH + Math.sin(a0) * R, z],
        [cx + Math.cos(a1) * R, base + hubH + Math.sin(a1) * R, z],
        0.34, 0.5, WHITE,
      );
      // внутренняя обойма поменьше — «спицы» становятся жёстче
      if (i % 2 === 0) {
        beam(
          mb,
          [cx + Math.cos(a0) * R * 0.55, base + hubH + Math.sin(a0) * R * 0.55, z],
          [cx + Math.cos(a1) * R * 0.55, base + hubH + Math.sin(a1) * R * 0.55, z],
          0.2, 0.28, WHITE,
        );
      }
      beam(
        mb,
        [cx + Math.cos((a0 + a1) / 2) * R * 0.16, base + hubH + Math.sin((a0 + a1) / 2) * R * 0.16, z],
        [cx + Math.cos(a0) * R, base + hubH + Math.sin(a0) * R, z],
        0.16, 0.24, WHITE,
      );
    }
  }

  // кабины на равных углах
  for (let i = 0; i < gondolas; i++) {
    const a = (i / gondolas) * Math.PI * 2 + 0.12;
    const gx = cx + Math.cos(a) * R;
    const gy = base + hubH + Math.sin(a) * R;
    const gz = cz;
    const body = i % 3 === 0 ? RED : i % 3 === 1 ? YELLOW : ORANGE;
    beam(mb, [gx, gy, cz - half], [gx, gy - 1.1, gz], 0.14, 0.14, METAL_DARK);
    beam(mb, [gx, gy, cz + half], [gx, gy - 1.1, gz], 0.14, 0.14, METAL_DARK);
    boxInto(mb, gx, gy - 1.35, gz, 2.5, 0.22, 2.3, WHITE); // крыша
    boxInto(mb, gx, gy - 2.5, gz, 2.3, 0.75, 2.1, GLASS); // окна
    boxInto(mb, gx, gy - 3.15, gz, 2.4, 0.55, 2.2, body); // низ кабины
    boxInto(mb, gx, gy - 2.0, gz, 2.35, 0.18, 2.15, body); // пояс
  }
}

/** Ворота парка: зелёная арка с надписью, кассы. */
function gate(mb, cx, cz) {
  const base = heightAt(cx, cz);
  const half = 13;
  for (const sx of [-1, 1]) {
    boxInto(mb, cx + sx * half, base + 2.6, cz, 1.6, 5.2, 1.6, GREEN);
    boxInto(mb, cx + sx * half, base + 0.25, cz, 2.4, 0.5, 2.4, CONCRETE);
    // касса-будка у входа
    boxInto(mb, cx + sx * (half + 4), base + 1.4, cz + 2, 4.2, 2.8, 4.2, WOOD);
    boxInto(mb, cx + sx * (half + 4), base + 3.0, cz + 2, 4.8, 0.35, 4.8, WHITE);
    boxInto(mb, cx + sx * (half + 4), base + 1.6, cz + 4.15, 2.6, 1.2, 0.12, GLASS);
  }
  beam(mb, [cx - half, base + 5.3, cz], [cx + half, base + 5.3, cz], 1.1, 1.1, GREEN);
  beam(mb, [cx - half + 2, base + 7.2, cz], [cx + half - 2, base + 7.2, cz], 0.5, 0.5, GREEN);
  boxInto(mb, cx, base + 6.3, cz, 20, 1.9, 0.35, GREEN); // щит под надпись
}

/** Карусель с полосатым шатром. */
function carousel(mb, cx, cz) {
  const base = heightAt(cx, cz);
  boxInto(mb, cx, base + 0.35, cz, 19, 0.7, 19, CONCRETE);
  beam(mb, [cx, base + 0.6, cz], [cx, base + 8.4, cz], 0.7, 0.7, WOOD);
  const r = 8.6;
  const seg = 16;
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
    const c = i % 2 === 0 ? RED : WHITE;
    tri(
      mb,
      [cx, base + 8.4, cz],
      [cx + Math.cos(a0) * r, base + 5.6, cz + Math.sin(a0) * r],
      [cx + Math.cos(a1) * r, base + 5.6, cz + Math.sin(a1) * r],
      c,
    );
  }
  boxInto(mb, cx, base + 8.8, cz, 1.6, 1.2, 1.6, YELLOW);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const px = cx + Math.cos(a) * 6.4, pz = cz + Math.sin(a) * 6.4;
    boxInto(mb, px, base + 2.2, pz, 0.16, 4.4, 0.16, YELLOW);
    boxInto(mb, px, base + 1.1, pz, 1.1, 1.0, 0.35, i % 2 ? WHITE : RED);
  }
}

/** Канатная дорога через весь парк. */
function chairlift(mb, ax, az, bx, bz) {
  const ay = heightAt(ax, az) + 8;
  const by = heightAt(bx, bz) + 10;
  const pylons = 3;
  const tops = [[ax, ay, az]];
  for (let i = 1; i <= pylons; i++) {
    const t = i / (pylons + 1);
    const px = ax + (bx - ax) * t, pz = az + (bz - az) * t;
    const py = heightAt(px, pz) + 13;
    beam(mb, [px, heightAt(px, pz), pz], [px, py, pz], 0.9, 0.9, METAL);
    beam(mb, [px - 3, py - 1.6, pz], [px + 3, py - 1.6, pz], 0.35, 0.35, METAL_DARK);
    tops.push([px + (ay - by) * 0, py, pz]);
  }
  tops.push([bx, by, bz]);
  for (let i = 0; i < tops.length - 1; i++) {
    const a = tops[i], b = tops[i + 1];
    for (const off of [-1.1, 1.1]) {
      beam(mb, [a[0], a[1], a[2] + off], [b[0], b[1], b[2] + off], 0.12, 0.12, METAL_DARK);
    }
  }
  // кабинки вдоль линии
  for (let i = 1; i < 10; i++) {
    const t = i / 10;
    const px = ax + (bx - ax) * t;
    const pz = az + (bz - az) * t;
    const seg = Math.min(tops.length - 2, Math.floor(t * (tops.length - 1)));
    const a = tops[seg], b = tops[seg + 1];
    const lt = t * (tops.length - 1) - seg;
    const py = a[1] + (b[1] - a[1]) * lt - 0.4;
    const c = i % 2 ? RED : YELLOW;
    beam(mb, [px, py, pz], [px, py - 1.2, pz], 0.12, 0.12, METAL_DARK);
    boxInto(mb, px, py - 2.0, pz, 1.9, 1.5, 1.9, c);
    boxInto(mb, px, py - 1.7, pz, 1.95, 0.5, 0.8, GLASS);
  }
  // станции
  for (const [sx, sy, sz] of [[ax, ay, az], [bx, by, bz]]) {
    const gy = heightAt(sx, sz);
    boxInto(mb, sx, gy + 1.6, sz, 7, 3.2, 7, WOOD);
    boxInto(mb, sx, gy + 3.5, sz, 8, 0.4, 8, WHITE);
  }
}

/** Деревянный форт «Остров Сокровищ». */
function fort(mb, cx, cz) {
  const base = heightAt(cx, cz);
  const half = 8;
  boxInto(mb, cx, base + 0.2, cz, half * 2 + 2, 0.4, half * 2 + 2, WOOD_DARK);
  for (let i = 0; i < 26; i++) {
    const t = i / 26;
    const px = cx - half + t * half * 2;
    boxInto(mb, px, base + 1.3, cz - half, 0.4, 2.6, 0.4, WOOD);
    boxInto(mb, px, base + 1.3, cz + half, 0.4, 2.6, 0.4, WOOD);
    const pz = cz - half + t * half * 2;
    boxInto(mb, cx - half, base + 1.3, pz, 0.4, 2.6, 0.4, WOOD);
    boxInto(mb, cx + half, base + 1.3, pz, 0.4, 2.6, 0.4, WOOD);
  }
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      boxInto(mb, cx + sx * half, base + 2.2, cz + sz * half, 2.4, 4.4, 2.4, WOOD);
      beam(mb, [cx + sx * half, base + 4.4, cz + sz * half], [cx + sx * half, base + 6.4, cz + sz * half], 3.4, 3.4, RED);
    }
  }
  boxInto(mb, cx, base + 3.6, cz, 5.5, 7.2, 5.5, WOOD);
  beam(mb, [cx, base + 7.2, cz], [cx, base + 9.8, cz], 7, 7, WOOD_DARK);
  beam(mb, [cx, base + 9.8, cz], [cx, base + 12.6, cz], 0.16, 0.16, METAL_DARK);
  boxInto(mb, cx + 1.0, base + 12.2, cz, 1.9, 1.2, 0.1, RED);
}

/** Вольер-купол и загоны с животными. */
function paddocks(mb) {
  const rows = [
    [-8700, 4960, 40, 26], [-8700, 5000, 40, 26], [-8640, 5010, 34, 24],
    [-8560, 5030, 44, 28], [-8480, 5040, 40, 26], [-8420, 4980, 34, 26],
    [-8620, 5080, 44, 24],
  ];
  for (let r = 0; r < rows.length; r++) {
    const [cx, cz, w, d] = rows[r];
    const base = heightAt(cx, cz);
    groundPoly(mb, [cx - w / 2, cz - d / 2, cx + w / 2, cz - d / 2, cx + w / 2, cz + d / 2, cx - w / 2, cz + d / 2], 0.08, new THREE.Color(0x6f7a52));
    // изгородь
    const posts = Math.round(w / 3);
    for (let i = 0; i <= posts; i++) {
      const px = cx - w / 2 + (i / posts) * w;
      for (const pz of [cz - d / 2, cz + d / 2]) {
        const py = heightAt(px, pz);
        boxInto(mb, px, py + 0.7, pz, 0.14, 1.4, 0.14, WOOD);
      }
    }
    for (let i = 0; i < 2; i++) {
      const y = base + 0.55 + i * 0.5;
      beam(mb, [cx - w / 2, y, cz - d / 2], [cx + w / 2, y, cz - d / 2], 0.09, 0.09, WOOD);
      beam(mb, [cx - w / 2, y, cz + d / 2], [cx + w / 2, y, cz + d / 2], 0.09, 0.09, WOOD);
    }
    // домик-навес
    const hx = cx + (r % 2 ? -w * 0.28 : w * 0.28);
    const hy = heightAt(hx, cz);
    boxInto(mb, hx, hy + 1.2, cz, 6, 2.4, 4.4, WOOD);
    beam(mb, [hx, hy + 2.4, cz], [hx, hy + 3.6, cz], 7, 5.2, WOOD_DARK);
    // животные: олень/лось из коробок
    for (let k = 0; k < 3; k++) {
      const ax = cx - w * 0.3 + k * (w * 0.3);
      const az = cz + (k % 2 ? d * 0.18 : -d * 0.15);
      const ay = heightAt(ax, az);
      boxInto(mb, ax, ay + 1.1, az, 1.9, 1.0, 0.8, new THREE.Color(0x8a7050));
      boxInto(mb, ax + 1.0, ay + 1.55, az, 0.55, 0.75, 0.5, new THREE.Color(0x7c6446));
      for (const sx of [-0.7, 0.7]) {
        for (const sz of [-0.28, 0.28]) {
          boxInto(mb, ax + sx, ay + 0.32, az + sz, 0.18, 0.64, 0.18, new THREE.Color(0x6f5941));
        }
      }
      beam(mb, [ax + 1.05, ay + 1.9, az], [ax + 1.2, ay + 2.5, az + 0.25], 0.12, 0.12, new THREE.Color(0x8a7050));
    }
  }
  // купол-вольер
  const ax = -8416, az = 5082, ar = 13, abase = heightAt(ax, az);
  const rings = 5;
  for (let i = 0; i < rings; i++) {
    const r0 = ar * Math.cos((i / rings) * Math.PI / 2);
    const r1 = ar * Math.cos(((i + 1) / rings) * Math.PI / 2);
    const y0 = abase + ar * Math.sin((i / rings) * Math.PI / 2);
    const y1 = abase + ar * Math.sin(((i + 1) / rings) * Math.PI / 2);
    for (let s = 0; s < 12; s++) {
      const a0 = (s / 12) * Math.PI * 2, a1 = ((s + 1) / 12) * Math.PI * 2;
      quad(
        mb,
        [ax + Math.cos(a0) * r0, y0, az + Math.sin(a0) * r0],
        [ax + Math.cos(a1) * r0, y0, az + Math.sin(a1) * r0],
        [ax + Math.cos(a1) * r1, y1, az + Math.sin(a1) * r1],
        [ax + Math.cos(a0) * r1, y1, az + Math.sin(a0) * r1],
        new THREE.Color(0x9fb2b8),
      );
    }
  }
}

/** Пруды с островками и мостиками. */
function ponds(mb) {
  const list = [
    [-8462, 4800, 36, 21],
    [-8404, 4862, 27, 17],
    [-8438, 4922, 22, 14],
  ];
  for (const [cx, cz, rx, rz] of list) {
    const ring = ellipseRing(cx, cz, rx, rz, 20);
    groundPoly(mb, ring, 0.02, WATER);
    // каменный бортик
    const n = ring.length / 2;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const ax = ring[i * 2], az = ring[i * 2 + 1];
      const bx = ring[j * 2], bz = ring[j * 2 + 1];
      const ay = heightAt(ax, az);
      beam(mb, [ax, ay - 0.2, az], [bx, ay - 0.2, bz], 0.9, 1.0, WATER_RIM);
    }
  }
  // островок и мостик на первом пруду
  const [ix, iz] = [-8462, 4800];
  groundPoly(mb, ellipseRing(ix + 4, iz - 2, 8, 5, 10), 0.3, new THREE.Color(0x4a6b3a));
  pine(mb, ix + 4, iz - 2, 0.8);
  const by = heightAt(ix - 22, iz);
  beam(mb, [ix - 22, by + 1.2, iz], [ix - 8, by + 0.6, iz], 2.4, 0.3, WOOD);
  for (const px of [ix - 21, ix - 15, ix - 9]) {
    boxInto(mb, px, heightAt(px, iz) + 0.55, iz, 0.25, 1.1, 0.25, WOOD_DARK);
  }
}

export function buildRoevRuchei() {
  const mb = new MeshBuilder();

  // аллеи: от ворот к колесу, к прудам и в глубину парка
  alley(mb, [-8660, 4706, -8692, 4760, -8690, 4830, -8640, 4890, -8600, 4930], 4.5);
  alley(mb, [-8690, 4830, -8620, 4846, -8560, 4860, -8500, 4866], 4.0);
  alley(mb, [-8500, 4866, -8462, 4846, -8440, 4900, -8450, 4950], 3.6);
  alley(mb, [-8600, 4930, -8580, 4980, -8600, 5040, -8640, 5080], 3.6);
  alley(mb, [-8620, 4846, -8620, 4790, -8660, 4770], 3.2);
  alley(mb, [-8462, 4846, -8410, 4790, -8360, 4760], 3.0);

  ferrisWheel(mb, WHEEL.x, WHEEL.z);
  gate(mb, -8660, 4702);
  carousel(mb, -8518, 4738);
  chairlift(mb, -8722, 4892, -8482, 5020);
  fort(mb, -8580, 4852);
  paddocks(mb);
  ponds(mb);

  // деревья вдоль аллей и вокруг площадок
  const trees = [
    [-8698, 4716, 1.0], [-8626, 4718, 1.0], [-8706, 4800, 1.1], [-8672, 4812, 0.9],
    [-8646, 4858, 1.0], [-8660, 4886, 0.95], [-8630, 4906, 1.05], [-8590, 4900, 1.0],
    [-8552, 4830, 0.95], [-8530, 4852, 1.0], [-8492, 4826, 1.05], [-8470, 4770, 1.0],
    [-8540, 4760, 0.95], [-8580, 4780, 1.0], [-8610, 4750, 0.9], [-8640, 4730, 1.0],
    [-8460, 4930, 1.0], [-8410, 4930, 1.1], [-8380, 4880, 1.0], [-8368, 4820, 1.05],
    [-8440, 4760, 1.0], [-8486, 4700, 1.0], [-8544, 4700, 1.0], [-8602, 4690, 1.0],
    [-8666, 4940, 1.1], [-8700, 4920, 1.0], [-8720, 4860, 1.0], [-8730, 4800, 1.1],
    [-8560, 4960, 1.1], [-8520, 4990, 1.0], [-8480, 4980, 1.05], [-8452, 5020, 1.0],
    [-8640, 5010, 1.0], [-8680, 5060, 1.05], [-8600, 5100, 1.0], [-8560, 5120, 1.1],
    [-8500, 5080, 1.0], [-8440, 5120, 1.0], [-8380, 5060, 1.05], [-8360, 4980, 1.0],
    // внутренние посадки: в «Роевом ручье» парк утопает в зелени
    [-8686, 4742, 0.8], [-8652, 4762, 0.75], [-8622, 4746, 0.85], [-8596, 4772, 0.8],
    [-8598, 4812, 0.75], [-8634, 4822, 0.8], [-8566, 4802, 0.7], [-8534, 4796, 0.8],
    [-8508, 4782, 0.75], [-8496, 4812, 0.8], [-8522, 4840, 0.7], [-8552, 4866, 0.75],
    [-8580, 4894, 0.8], [-8626, 4864, 0.75], [-8648, 4840, 0.8], [-8608, 4876, 0.7],
    [-8436, 4828, 0.8], [-8408, 4804, 0.75], [-8392, 4852, 0.8], [-8424, 4872, 0.7],
    [-8470, 4886, 0.75], [-8500, 4916, 0.8], [-8536, 4924, 0.7], [-8572, 4946, 0.8],
    [-8520, 4958, 0.75], [-8556, 4990, 0.7], [-8592, 4972, 0.8], [-8626, 4948, 0.7],
    [-8662, 4978, 0.8], [-8692, 5000, 0.75], [-8656, 5032, 0.7], [-8688, 5044, 0.8],
    [-8618, 5062, 0.75], [-8576, 5082, 0.8], [-8534, 5064, 0.7], [-8494, 5042, 0.75],
    [-8462, 5064, 0.8], [-8426, 5042, 0.7], [-8398, 5006, 0.8], [-8372, 4920, 0.75],
    [-8400, 4788, 0.7], [-8446, 4776, 0.8], [-8482, 4752, 0.75], [-8528, 4730, 0.8],
    [-8578, 4724, 0.7], [-8620, 4704, 0.75], [-8652, 4692, 0.7], [-8696, 4698, 0.8],
  ];
  for (const [x, z, s] of trees) pine(mb, x, z, s * 1.45);

  const group = new THREE.Group();
  group.name = 'roev';
  const mesh = new THREE.Mesh(mb.geometry(), MAT);
  mesh.frustumCulled = true;
  group.add(mesh);

  const gateBase = heightAt(-8660, 4702);
  const sign = textPlane('РОЕВ РУЧЕЙ', { width: 19, height: 1.9, color: '#ffffff', bg: '#3f8a2c' });
  sign.position.set(-8660, gateBase + 6.3, 4701.7);
  sign.rotation.y = Math.PI;
  group.add(sign);
  const sub = textPlane('ПАРК ФЛОРЫ И ФАУНЫ', { width: 13, height: 1.2, color: '#eaf5df', bg: null, font: '600 96px system-ui, Segoe UI, sans-serif' });
  sub.position.set(-8660, gateBase + 4.9, 4701.6);
  sub.rotation.y = Math.PI;
  group.add(sub);

  const isle = textPlane('ОСТРОВ СОКРОВИЩ', { width: 46, height: 6, color: '#ffffff', bg: null, font: '700 110px system-ui, Segoe UI, sans-serif' });
  isle.rotation.x = -Math.PI / 2;
  isle.position.set(-8562, heightAt(-8562, 4878) + 0.35, 4878);
  group.add(isle);

  return group;
}
