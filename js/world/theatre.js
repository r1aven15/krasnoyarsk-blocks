import * as THREE from 'three';
import { MeshBuilder, boxInto } from './gfx.js';
import { makeFlatMaterial } from '../core/materials.js';
import { heightAt } from '../core/terrain.js';

/**
 * Красноярский театр оперы и балета (1978) и Театральная площадь.
 *
 * По фото: широкий белый объём с плоской кровлей на тонких круглых колоннах,
 * за стеклянной стеной вестибюля — белый барабан зрительного зала с малым
 * барабаном сверху, за ним приземистая коробка сцены. Перед фасадом —
 * колонна Аполлона и круглый фонтан на площади.
 */

export const THEATRE = { x: -100.4, z: 149.6, name: 'Красноярский государственный театр оперы и балета' };
export const THEATRE_ANGLE = (-5 * Math.PI) / 180;

export const isTheatre = (poi) => Math.hypot(poi.x - THEATRE.x, poi.z - THEATRE.z) < 20 && /опер|балет/i.test(poi.n);

const STONE = new THREE.Color(0xe9e5db);
const STONE_SHADE = new THREE.Color(0xd7d2c5);
const GLASS = new THREE.Color(0x33434f);
const GLASS_LIGHT = new THREE.Color(0x59717f);
const GRANITE = new THREE.Color(0xa8a296);
const GRANITE_DARK = new THREE.Color(0x8b857a);
const GRANITE_LIGHT = new THREE.Color(0xc7c1b4);
const WATER = new THREE.Color(0x3f8493);
const FOAM = new THREE.Color(0xdff1f5);
const STONE_WET = new THREE.Color(0x7d848a);
const STONE_WET_DARK = new THREE.Color(0x5f666c);
const BRONZE = new THREE.Color(0x4a4038);
const SNOW = new THREE.Color(0xf3f4f4);
const PAVE = new THREE.Color(0x9a9282);
const PAVE_DARK = new THREE.Color(0x847d6e);
const TRUNK = new THREE.Color(0x4a3b2c);
const NEEDLE = new THREE.Color(0x2f5a3c);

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

/** Вертикальный цилиндр с крышкой и дном. */
function cyl(mb, x, z, y0, y1, r0, r1, color, sides = 20) {
  for (let i = 0; i < sides; i++) {
    const a0 = (i / sides) * Math.PI * 2;
    const a1 = ((i + 1) / sides) * Math.PI * 2;
    quad(
      mb,
      [x + Math.cos(a1) * r0, y0, z + Math.sin(a1) * r0],
      [x + Math.cos(a0) * r0, y0, z + Math.sin(a0) * r0],
      [x + Math.cos(a0) * r1, y1, z + Math.sin(a0) * r1],
      [x + Math.cos(a1) * r1, y1, z + Math.sin(a1) * r1],
      color,
    );
  }
  const ring = (y, r) => {
    const pts = [];
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2;
      pts.push([x + Math.cos(a) * r, y, z + Math.sin(a) * r]);
    }
    return pts;
  };
  const top = ring(y1, r1);
  for (let i = 1; i < sides - 1; i++) {
    mb.tri(top[0][0], top[0][1], top[0][2], top[i][0], top[i][1], top[i][2], top[i + 1][0], top[i + 1][1], top[i + 1][2], 0, 1, 0, color);
  }
  const bot = ring(y0, r0);
  for (let i = 1; i < sides - 1; i++) {
    mb.tri(bot[0][0], bot[0][1], bot[0][2], bot[i + 1][0], bot[i + 1][1], bot[i + 1][2], bot[i][0], bot[i][1], bot[i][2], 0, -1, 0, color);
  }
}

/** Плита (кровля, козырёк, ступень) с боковинами. */
function slab(mb, cx, cy, cz, sx, sy, sz, top, side) {
  const x0 = cx - sx / 2, x1 = cx + sx / 2;
  const z0 = cz - sz / 2, z1 = cz + sz / 2;
  const y0 = cy - sy / 2, y1 = cy + sy / 2;
  quad(mb, [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], top);
  quad(mb, [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], side);
  quad(mb, [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], side);
  quad(mb, [x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], side);
  quad(mb, [x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], side);
  quad(mb, [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], side);
}

function fir(mb, x, z, y, scale) {
  boxInto(mb, x, y + 1.1 * scale, z, 0.5 * scale, 2.2 * scale, 0.5 * scale, TRUNK);
  for (let i = 0; i < 3; i++) {
    const h = 2.6 * scale * (1 - i * 0.22);
    const r = 1.9 * scale * (1 - i * 0.26);
    cyl(mb, x, z, y + (1.4 + i * 1.9) * scale, y + (1.4 + i * 1.9) * scale + h, r, r * 0.2, NEEDLE, 8);
  }
}

/** Надпись на фризе: одна текстура, нужна только вблизи. */
function inscription(text) {
  const canvas = document.createElement('canvas');
  canvas.width = 2048;
  canvas.height = 96;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = 'rgba(52, 52, 48, 0.9)';
  ctx.font = '600 66px system-ui, Segoe UI, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, canvas.width / 2, canvas.height / 2 + 2);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(56, 2.3),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }),
  );
  mesh.rotation.y = Math.PI / 2;
  mesh.name = 'theatre-sign';
  return mesh;
}

export function buildTheatre(x = THEATRE.x, z = THEATRE.z, angle = THEATRE_ANGLE) {
  const mb = new MeshBuilder();
  const y0 = heightAt(x, z);
  // группу крутят как group.rotation.y = -angle, поэтому высоту для мощения
  // берём в мировых координатах — иначе плита уезжает с рельефа под газон
  const cosA = Math.cos(-angle);
  const sinA = Math.sin(-angle);
  const ground = (dx, dz) => heightAt(x + dx * cosA + dz * sinA, z - dx * sinA + dz * cosA);

  const HALF_W = 41; // вдоль фасада
  const HALF_D = 31.5; // в глубину, фасад смотрит в +X — на площадь
  const FRONT = HALF_D;
  const deck = y0 + 0.6;
  const eave = y0 + 12.2;

  // мощение площади повторяет рельеф: плита по сетке, а не плоский блин
  const pave = (x0, x1, z0, z1, step, color) => {
    for (let gx = x0; gx < x1 - 1e-6; gx += step) {
      for (let gz = z0; gz < z1 - 1e-6; gz += step) {
        const ax = Math.min(gx + step, x1), az = Math.min(gz + step, z1);
        const v = (dx, dz) => [dx, ground(dx, dz) + 0.22, dz];
        quad(mb, v(gx, gz), v(gx, az), v(ax, az), v(ax, gz), color);
      }
    }
  };
  const PLAZA_X0 = FRONT + 8;
  pave(PLAZA_X0, 142, -62, 62, 4, PAVE);
  for (const gx of [PLAZA_X0 + 26, PLAZA_X0 + 52, PLAZA_X0 + 78]) {
    pave(gx, gx + 1.6, -62, 62, 4, PAVE_DARK);
  }

  // стилобат с запасом вниз: на склоне театр не висит в воздухе
  slab(mb, 0, y0 - 1.4, 0, HALF_D * 2 + 5, 4.0, HALF_W * 2 + 5, GRANITE, GRANITE_DARK);

  // основной объём под кровлю; фасад отступает, чтобы стекло вестибюля было видно
  const bodyFront = FRONT - 0.9;
  slab(mb, (bodyFront - HALF_D) / 2, (deck + eave) / 2, 0, bodyFront + HALF_D, eave - deck, HALF_W * 2, STONE_SHADE, STONE);

  // стеклянная стена вестибюля с белыми стойками и фризом над ней
  const glassX = FRONT - 0.4;
  const glassY0 = deck + 0.5;
  const glassY1 = y0 + 9.0;
  boxInto(mb, glassX - 0.25, (glassY0 + glassY1) / 2, 0, 0.5, glassY1 - glassY0, 66, GLASS);
  for (let i = -11; i <= 11; i++) {
    boxInto(mb, glassX + 0.1, (glassY0 + glassY1) / 2, i * 3, 0.55, glassY1 - glassY0, 0.4, STONE);
  }
  boxInto(mb, glassX + 0.1, glassY0 + (glassY1 - glassY0) * 0.66, 0, 0.55, 0.45, 66, STONE);
  boxInto(mb, glassX - 0.1, (glassY1 + eave) / 2, 0, 0.7, eave - glassY1, 66, STONE);

  // кровля: плоская плита с выносом на 6 м в сторону площади
  slab(mb, (FRONT + 6) / 2, eave + 0.9, 0, FRONT + 6 + HALF_D, 1.8, HALF_W * 2 + 5, SNOW, STONE);
  for (let i = -4; i <= 4; i++) {
    cyl(mb, FRONT + 5.2, i * 8.4, deck, glassY1, 0.55, 0.55, STONE, 10);
  }

  slab(mb, FRONT + 5.2, glassY1 + 0.4, 0, 1.6, 0.8, HALF_W * 2 + 4, STONE, STONE_SHADE);

  // барабан зрительного зала, его карниз и малый барабан сверху
  cyl(mb, -2, 0, eave, y0 + 20.6, 19, 19, STONE, 24);
  cyl(mb, -2, 0, y0 + 20.6, y0 + 21.5, 19.5, 19.5, STONE_SHADE, 24);
  cyl(mb, -2, 0, y0 + 21.5, y0 + 24.6, 9.4, 9.4, STONE, 20);
  cyl(mb, -2, 0, y0 + 24.6, y0 + 25.2, 9.8, 9.8, GLASS_LIGHT, 20);

  // коробка сцены за барабаном
  slab(mb, -21, (eave + y0 + 30.6) / 2, 0, 21, y0 + 30.6 - eave, 50, STONE_SHADE, STONE);
  slab(mb, -21, y0 + 30.9, 0, 21.6, 0.6, 50.6, SNOW, STONE);

  // широкая лестница с террасы театра на площадь: перепад ~2.5 м
  for (let i = 0; i < 11; i++) {
    const top = deck - 0.12 - i * 0.24;
    slab(mb, HALF_D + 2.5 + 0.5 + i * 0.5, top - 1.4, 0, 1.4, 2.8, 72, GRANITE, GRANITE_DARK);
  }
  slab(mb, FRONT + 3.6, y0 + 5.8, 0, 7.6, 0.7, 22, STONE, STONE_SHADE);
  boxInto(mb, glassX + 0.15, glassY0 + 1.6, 0, 0.6, 3.2, 12, GLASS_LIGHT);

  // колонна Аполлона на площади
  const colX = 84, colZ = -8;
  const cy0 = ground(colX, colZ);
  slab(mb, colX, cy0 + 0.5, colZ, 6.2, 1.0, 6.2, GRANITE_LIGHT, GRANITE_DARK);
  slab(mb, colX, cy0 + 1.7, colZ, 4.6, 1.4, 4.6, GRANITE_LIGHT, GRANITE_DARK);
  slab(mb, colX, cy0 + 3.0, colZ, 3.4, 1.2, 3.4, GRANITE_LIGHT, GRANITE_DARK);
  cyl(mb, colX, colZ, cy0 + 3.6, cy0 + 14.2, 1.05, 0.9, GRANITE_LIGHT, 18);
  slab(mb, colX, cy0 + 14.6, colZ, 2.9, 0.8, 2.9, GRANITE_LIGHT, GRANITE_DARK);
  // статуя Аполлона: ноги, торс, руки, голова
  boxInto(mb, colX, cy0 + 15.7, colZ, 0.85, 1.5, 0.6, BRONZE);
  boxInto(mb, colX, cy0 + 17.2, colZ, 0.9, 1.6, 0.65, BRONZE);
  boxInto(mb, colX, cy0 + 17.6, colZ + 1.0, 2.4, 0.35, 0.35, BRONZE);
  boxInto(mb, colX, cy0 + 17.2, colZ - 0.9, 2.0, 0.32, 0.32, BRONZE);
  boxInto(mb, colX, cy0 + 18.3, colZ, 0.55, 0.65, 0.55, BRONZE);

  // круглый фонтан: чаша, вода, струи
  const fx = 74, fz = -29;
  const fy = ground(fx, fz);
  cyl(mb, fx, fz, fy - 0.4, fy + 1.3, 10.2, 10.2, STONE_WET, 28);
  cyl(mb, fx, fz, fy + 1.3, fy + 1.55, 10.2, 9.2, STONE_WET_DARK, 28);
  cyl(mb, fx, fz, fy + 1.55, fy + 1.62, 9.2, 9.2, WATER, 28);
  cyl(mb, fx, fz, fy + 1.62, fy + 2.4, 1.7, 1.3, STONE_WET, 12);
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    cyl(mb, fx + Math.cos(a) * 4.6, fz + Math.sin(a) * 4.6, fy + 2.0, fy + 5.4, 0.22, 0.05, FOAM, 6);
  }
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.4;
    cyl(mb, fx + Math.cos(a) * 2.0, fz + Math.sin(a) * 2.0, fy + 2.4, fy + 7.6, 0.24, 0.05, FOAM, 6);
  }

  // ели по краю площади
  for (const [dx, dz, s] of [[58, -46, 1.0], [92, -42, 0.9], [64, 18, 0.95], [96, 12, 0.85], [46, -58, 0.8]]) {
    const gy = ground(dx, dz);
    boxInto(mb, dx, gy + 0.26, dz, 2.0, 0.52, 2.0, GRANITE_DARK); // гранитная лунка
    fir(mb, dx, dz, gy + 0.5, s);
  }

  const group = new THREE.Group();
  group.name = 'theatre';

  const body = new THREE.Mesh(mb.geometry(), MAT);
  body.frustumCulled = true;
  group.add(body);

  const sign = inscription('ГОСУДАРСТВЕННЫЙ ТЕАТР ОПЕРЫ И БАЛЕТА');
  sign.position.set(FRONT + 0.12, y0 + 10.95, 0);
  group.add(sign);

  group.position.set(x, 0, z);
  group.rotation.y = -angle;
  return group;
}
