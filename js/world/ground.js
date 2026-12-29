import * as THREE from 'three';
import { CELL } from '../core/geo.js';
import { heightAt, hasTerrain, slopeAt } from '../core/terrain.js';
import { env } from '../core/materials.js';
import { isWater } from '../core/watermask.js';

const GROUND_STEP = 40;
const FAR_STEP = 400;
const FAR_EXTENT = 6000;
const FAR_HOLE = 1000;
const TEX_PERIOD = 80;

/**
 * Пиксельная трава. Ближняя текстура — мелкие блоки в пиксель, дальняя —
 * крупная и мягкая: иначе на горизонте сетка 10×10 м превращается в рябь.
 * Палитра нарочно низкоконтрастная: резкие пятна читались как «шахматка».
 */
function makeGroundTexture(blocks, cell, colors, { smooth = false } = {}) {
  const size = blocks * cell;
  const cv = document.createElement('canvas');
  cv.width = size;
  cv.height = size;
  const ctx = cv.getContext('2d');
  let seed = 987654321;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let by = 0; by < blocks; by++) {
    for (let bx = 0; bx < blocks; bx++) {
      // полосы полей поперёк клетки — трава перестаёт быть шахматкой
      const stripe = (by % 3 === 0) ? 1 : 0;
      const idx = Math.min(colors.length - 1, Math.floor(rnd() * colors.length * 0.7) + stripe);
      ctx.fillStyle = colors[idx];
      ctx.fillRect(bx * cell, by * cell, cell, cell);
    }
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = smooth ? THREE.LinearFilter : THREE.NearestFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

const NEAR_COLORS = ['#3d6a32', '#446f36', '#3a6430', '#4a7539', '#416b34', '#48713a'];
const FAR_COLORS = ['#40693a', '#476f3f', '#3c6337', '#4b7341'];

// свет вклеен в цвет вершин (scene lights настроены под собственные шейдеры
// и в Lambert пересвечивают землю до плоского пятна)
export const GROUND_MAT = new THREE.MeshBasicMaterial({
  color: 0xffffff,
  map: makeGroundTexture(8, 8, NEAR_COLORS),
  vertexColors: true,
  fog: true,
});

// дальний план: крупные пятна и мягкая фильтрация, туман гасит горизонт
const FAR_MAT = new THREE.MeshBasicMaterial({
  color: 0xffffff,
  map: makeGroundTexture(4, 8, FAR_COLORS, { smooth: true }),
  vertexColors: true,
  fog: true,
});
const FAR_TEX_PERIOD = TEX_PERIOD * 3;
// подложка уходит назад по глубине: иначе с высоты она перекрывает дороги и парки
GROUND_MAT.polygonOffset = true;
GROUND_MAT.polygonOffsetFactor = 4;
GROUND_MAT.polygonOffsetUnits = 8;

const LOW_COLOR = new THREE.Color(0xdfe6d8);
const FLAT_COLOR = new THREE.Color(0xffffff);
const STEEP_COLOR = new THREE.Color(0x9a8f6a);
const HIGH_COLOR = new THREE.Color(0xd8d8c8);

/**
 * Цвет земли: низины светлее, склоны в охру, высокие места светлее.
 * Солнце вклеено в цвет — иначе ровный ambient съедает рельеф.
 */
function macro(x, z) {
  // плавная «пятнистость» с периодом ~230 м: сбивает повтор текстуры
  const a = Math.sin(x * 0.0043 + Math.cos(z * 0.0031) * 1.7);
  const b = Math.sin(z * 0.0051 - Math.cos(x * 0.0037) * 1.3);
  return 1 + (a + b) * 0.028;
}

function shade(x, z, color, n) {
  const slope = slopeAt(x, z);
  const h = heightAt(x, z);
  color.copy(LOW_COLOR).lerp(FLAT_COLOR, Math.min(1, Math.max(0, (h - 135) / 45)));
  color.lerp(STEEP_COLOR, Math.min(0.85, slope * 4));
  if (h > 260) color.lerp(HIGH_COLOR, Math.min(0.5, (h - 260) / 380));
  const sun = Math.max(0, n[0] * env.sunDir.x + n[1] * env.sunDir.y + n[2] * env.sunDir.z);
  color.multiplyScalar((0.80 + 0.36 * sun) * macro(x, z));
  return color;
}

function normalAt(x, z, step) {
  const nx = (heightAt(x - step, z) - heightAt(x + step, z)) / (2 * step);
  const nz = (heightAt(x, z - step) - heightAt(x, z + step)) / (2 * step);
  const len = Math.hypot(nx, 1, nz) || 1;
  return [nx / len, 1 / len, nz / len];
}

/** Земля одной клетки: сетка 40 м, повторяет рельеф. */
export function buildCellGround(cx, cz) {
  const ox = cx * CELL;
  const oz = cz * CELL;
  const n = Math.round(CELL / GROUND_STEP);
  const count = (n + 1) * (n + 1);

  const pos = new Float32Array(count * 3);
  const nrm = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  const uv = new Float32Array(count * 2);
  const color = new THREE.Color();

  for (let j = 0; j <= n; j++) {
    for (let i = 0; i <= n; i++) {
      const k = j * (n + 1) + i;
      const x = ox + i * GROUND_STEP;
      const z = oz + j * GROUND_STEP;
      // под водой землю топим: DEM шумит в русле, и без этого берег
      // прорезает поверхность реки зелёными клиньями
      const h = heightAt(x, z);
      pos[k * 3] = x;
      pos[k * 3 + 1] = isWater(x, z) ? h - 3 : h;
      pos[k * 3 + 2] = z;
      const nn = normalAt(x, z, GROUND_STEP);
      nrm[k * 3] = nn[0];
      nrm[k * 3 + 1] = nn[1];
      nrm[k * 3 + 2] = nn[2];
      shade(x, z, color, nn);
      col[k * 3] = color.r;
      col[k * 3 + 1] = color.g;
      col[k * 3 + 2] = color.b;
      uv[k * 2] = x / TEX_PERIOD;
      uv[k * 2 + 1] = z / TEX_PERIOD;
    }
  }

  const index = [];
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const a = j * (n + 1) + i;
      const b = a + 1;
      const c = a + n + 1;
      const d = c + 1;
      index.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex(index);
  geo.computeBoundingSphere();

  const mesh = new THREE.Mesh(geo, GROUND_MAT);
  mesh.name = 'ground';
  return mesh;
}

/**
 * Дальняя земля: крупная сетка вокруг камеры, чтобы рельеф не обрывался
 * на границе загруженных клеток. Внутри радиуса загрузки её не рисуем.
 */
export class FarTerrain {
  constructor(scene) {
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), FAR_MAT);
    this.mesh.name = 'far-ground';
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
    this._x = 1e9;
    this._z = 1e9;
  }

  update(x, z) {
    if (Math.hypot(x - this._x, z - this._z) < 200) return;
    this._x = x;
    this._z = z;
    this._build(x, z);
  }

  _build(cx, cz) {
    const half = FAR_EXTENT;
    const n = Math.round((half * 2) / FAR_STEP);
    const ox = Math.round(cx / FAR_STEP) * FAR_STEP - half;
    const oz = Math.round(cz / FAR_STEP) * FAR_STEP - half;

    const pos = [];
    const nrm = [];
    const col = [];
    const uv = [];
    const index = [];
    const color = new THREE.Color();
    const grid = new Array((n + 1) * (n + 1)).fill(0);

    for (let j = 0; j <= n; j++) {
      for (let i = 0; i <= n; i++) {
        const k = j * (n + 1) + i;
        const x = ox + i * FAR_STEP;
        const z = oz + j * FAR_STEP;
        // на 2 м ниже: клетки с мелкой сеткой рисуются поверх
        const y = heightAt(x, z) - 2;
        grid[k] = y;
        pos.push(x, y, z);
        const nn = normalAt(x, z, FAR_STEP);
        nrm.push(nn[0], nn[1], nn[2]);
        shade(x, z, color, nn);
        col.push(color.r, color.g, color.b);
        uv.push(x / FAR_TEX_PERIOD, z / FAR_TEX_PERIOD);
      }
    }

    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const a = j * (n + 1) + i;
        const b = a + 1;
        const c = a + n + 1;
        const d = c + 1;
        const mx = ox + (i + 0.5) * FAR_STEP;
        const mz = oz + (j + 0.5) * FAR_STEP;
        if (Math.hypot(mx - cx, mz - cz) < FAR_HOLE) continue;
        index.push(a, c, b, b, c, d);
      }
    }

    const geo = this.mesh.geometry;
    geo.dispose();
    const next = new THREE.BufferGeometry();
    next.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    next.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    next.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    next.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    next.setIndex(index);
    next.computeBoundingSphere();
    this.mesh.geometry = next;
  }
}

export { hasTerrain };
