import { fetchJSON } from './net.js';

/**
 * Рельеф города: сетка высот из data/heightmap.json (см. tools/build_heightmap.py).
 * Пока файла нет, heightAt() возвращает 0 — город остаётся плоским, ничего не падает.
 */

let field = null;

export async function loadTerrain() {
  try {
    const d = await fetchJSON('data/heightmap.json');
    const bin = atob(d.data);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    field = {
      step: d.step,
      x0: d.x0,
      z0: d.z0,
      w: d.w,
      h: d.h,
      min: d.min,
      view: new DataView(bytes.buffer),
    };
    return true;
  } catch (e) {
    console.warn('рельеф не загружен', e);
    return false;
  }
}

export const hasTerrain = () => !!field;

/**
 * Высота земли в мировых метрах. Интерполяция повторяет триангуляцию земли
 * в клетках (диагональ u+v=1): игрок стоит ровно на нарисованной поверхности.
 */
export function heightAt(x, z) {
  if (!field) return 0;
  const { step, x0, z0, w, h, min, view } = field;
  let fx = (x - x0) / step;
  let fz = (z - z0) / step;
  if (fx < 0) fx = 0;
  if (fz < 0) fz = 0;
  if (fx > w - 1.001) fx = w - 1.001;
  if (fz > h - 1.001) fz = h - 1.001;
  const i = fx | 0;
  const j = fz | 0;
  const dx = fx - i;
  const dz = fz - j;
  const o = (j * w + i) * 2;
  const row = w * 2;
  const v00 = view.getUint16(o, true);
  const v11 = view.getUint16(o + row + 2, true);
  if (dx + dz <= 1) {
    const v10 = view.getUint16(o + 2, true);
    const v01 = view.getUint16(o + row, true);
    return min + v00 + dx * (v10 - v00) + dz * (v01 - v00);
  }
  const v10 = view.getUint16(o + 2, true);
  const v01 = view.getUint16(o + row, true);
  return min + v11 + (1 - dx) * (v01 - v11) + (1 - dz) * (v10 - v11);
}

/** Нижняя точка рельефа под прямоугольником — на неё ставим дом. */
export function lowestAround(x, z, halfX, halfZ) {
  let lower = Infinity;
  for (let i = -1; i <= 1; i++) {
    for (let j = -1; j <= 1; j++) {
      const h = heightAt(x + i * halfX, z + j * halfZ);
      if (h < lower) lower = h;
    }
  }
  return lower === Infinity ? 0 : lower;
}

/** Крутизна в точке (0 — ровно, 1 — почти стена): нужна цвету склонов. */
export function slopeAt(x, z, d = 25) {
  if (!field) return 0;
  const hx = heightAt(x + d, z) - heightAt(x - d, z);
  const hz = heightAt(x, z + d) - heightAt(x, z - d);
  return Math.min(1, Math.hypot(hx, hz) / (2 * d) * 1.6);
}
