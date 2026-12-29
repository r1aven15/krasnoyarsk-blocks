import * as THREE from 'three';
import { heightAt } from '../core/terrain.js';

const _v2a = new THREE.Vector2();
const _v2b = new THREE.Vector2();

/** Быстрый сборщик неиндексированной геометрии с цветом и доп. атрибутом. */
export class MeshBuilder {
  constructor(withInfo = false) {
    this.pos = [];
    this.nrm = [];
    this.col = [];
    this.info = withInfo ? [] : null;
  }

  tri(ax, ay, az, bx, by, bz, cx, cy, cz, nx, ny, nz, color, info) {
    this.pos.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    this.nrm.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
    this.col.push(color.r, color.g, color.b, color.r, color.g, color.b, color.r, color.g, color.b);
    if (this.info) {
      this.info.push(info[0], info[1], info[2], info[0], info[1], info[2], info[0], info[1], info[2]);
    }
  }

  quad(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz, nx, ny, nz, color, info) {
    this.tri(ax, ay, az, bx, by, bz, cx, cy, cz, nx, ny, nz, color, info);
    this.tri(ax, ay, az, cx, cy, cz, dx, dy, dz, nx, ny, nz, color, info);
  }

  get empty() {
    return this.pos.length === 0;
  }

  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    if (this.info) g.setAttribute('aInfo', new THREE.Float32BufferAttribute(this.info, 3));
    g.computeBoundingSphere();
    return g;
  }
}

/** Плоская полоса по ломаной (pts: [x,z,x,z,...]); поперёк дробится под рельеф. */
export function stripInto(mb, pts, halfWidth, y, color, info) {
  const n = pts.length / 2;
  if (n < 2) return;
  const lanes = Math.max(1, Math.min(4, Math.round(halfWidth / 6)));
  const left = new Float64Array(n * 2);
  const right = new Float64Array(n * 2);
  for (let i = 0; i < n; i++) {
    const x = pts[i * 2], z = pts[i * 2 + 1];
    let dx = 0, dz = 0;
    if (i > 0) { dx += x - pts[i * 2 - 2]; dz += z - pts[i * 2 - 1]; }
    if (i < n - 1) { dx += pts[i * 2 + 2] - x; dz += pts[i * 2 + 3] - z; }
    let len = Math.hypot(dx, dz);
    if (len < 1e-6) { dx = 1; dz = 0; len = 1; }
    const nx = -dz / len, nz = dx / len;
    let scale = 1;
    if (i > 0 && i < n - 1) {
      const ax = x - pts[i * 2 - 2], az = z - pts[i * 2 - 1];
      const bx = pts[i * 2 + 2] - x, bz = pts[i * 2 + 3] - z;
      const la = Math.hypot(ax, az) || 1, lb = Math.hypot(bx, bz) || 1;
      const dot = (ax / la) * (bx / lb) + (az / la) * (bz / lb);
      scale = Math.min(2.6, 1 / Math.max(0.38, Math.sqrt((1 + dot) / 2)));
    }
    left[i * 2] = x + nx * halfWidth * scale;
    left[i * 2 + 1] = z + nz * halfWidth * scale;
    right[i * 2] = x - nx * halfWidth * scale;
    right[i * 2 + 1] = z - nz * halfWidth * scale;
  }
  for (let i = 0; i < n - 1; i++) {
    const lx0 = left[i * 2], lz0 = left[i * 2 + 1];
    const rx0 = right[i * 2], rz0 = right[i * 2 + 1];
    const lx1 = left[i * 2 + 2], lz1 = left[i * 2 + 3];
    const rx1 = right[i * 2 + 2], rz1 = right[i * 2 + 3];
    for (let k = 0; k < lanes; k++) {
      const t0 = k / lanes, t1 = (k + 1) / lanes;
      mb.quad(
        lx0 + (rx0 - lx0) * t0, y, lz0 + (rz0 - lz0) * t0,
        lx0 + (rx0 - lx0) * t1, y, lz0 + (rz0 - lz0) * t1,
        lx1 + (rx1 - lx1) * t1, y, lz1 + (rz1 - lz1) * t1,
        lx1 + (rx1 - lx1) * t0, y, lz1 + (rz1 - lz1) * t0,
        0, 1, 0, color, info,
      );
    }
  }
}

/** Вертикальная стена вдоль ломаной. */
export function wallInto(mb, pts, halfWidth, y0, y1, color, info) {
  const n = pts.length / 2;
  for (let i = 0; i < n - 1; i++) {
    const ax = pts[i * 2], az = pts[i * 2 + 1];
    const bx = pts[i * 2 + 2], bz = pts[i * 2 + 3];
    const dx = bx - ax, dz = bz - az;
    const len = Math.hypot(dx, dz);
    if (len < 1e-6) continue;
    const nx = (-dz / len) * halfWidth, nz = (dx / len) * halfWidth;
    mb.quad(
      ax + nx, y0, az + nz, bx + nx, y0, bz + nz, bx + nx, y1, bz + nz, ax + nx, y1, az + nz,
      -dz / len, 0, dx / len, color, info,
    );
  }
}

/** Полигон (ring: [x,z,...]) горизонтально на высоте y. */
export function polygonInto(mb, ring, y, color, info, holes = null) {
  const n = ring.length / 2;
  if (n < 3) return;
  const contour = [];
  for (let i = 0; i < n; i++) contour.push(new THREE.Vector2(ring[i * 2], ring[i * 2 + 1]));
  let holeVerts = null;
  if (holes && holes.length) {
    holeVerts = holes.map((h) => {
      const arr = [];
      for (let i = 0; i < h.length / 2; i++) arr.push(new THREE.Vector2(h[i * 2], h[i * 2 + 1]));
      return arr;
    });
  }
  let faces;
  try {
    faces = THREE.ShapeUtils.triangulateShape(contour, holeVerts || []);
  } catch (e) {
    faces = null;
  }
  if (!faces || !faces.length) return;
  const verts = contour.concat(...(holeVerts || []));
  for (const f of faces) {
    const a = verts[f[0]], b = verts[f[1]], c = verts[f[2]];
    _v2a.set(b.x - a.x, b.y - a.y);
    _v2b.set(c.x - a.x, c.y - a.y);
    const cy = _v2a.x * _v2b.y - _v2a.y * _v2b.x;
    if (cy >= 0) {
      mb.tri(a.x, y, a.y, c.x, y, c.y, b.x, y, b.y, 0, 1, 0, color, info);
    } else {
      mb.tri(a.x, y, a.y, b.x, y, b.y, c.x, y, c.y, 0, 1, 0, color, info);
    }
  }
}

/** Прямоугольный параллелепипед. `info` — доп. атрибут (например [seed, height]). */
export function boxInto(mb, cx, cy, cz, sx, sy, sz, color, info) {
  const x0 = cx - sx / 2, x1 = cx + sx / 2;
  const y0 = cy - sy / 2, y1 = cy + sy / 2;
  const z0 = cz - sz / 2, z1 = cz + sz / 2;
  mb.quad(x0, y1, z1, x1, y1, z1, x1, y1, z0, x0, y1, z0, 0, 1, 0, color, info);   // верх
  mb.quad(x0, y0, z0, x1, y0, z0, x1, y0, z1, x0, y0, z1, 0, -1, 0, color, info);  // низ
  mb.quad(x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1, 0, 0, 1, color, info);   // юг
  mb.quad(x1, y0, z0, x0, y0, z0, x0, y1, z0, x1, y1, z0, 0, 0, -1, color, info);  // север
  mb.quad(x1, y0, z1, x1, y0, z0, x1, y1, z0, x1, y1, z1, 1, 0, 0, color, info);   // восток
  mb.quad(x0, y0, z0, x0, y0, z1, x0, y1, z1, x0, y1, z0, -1, 0, 0, color, info);  // запад
}

/** Коробка, повёрнутая вокруг вертикали: дом стоит по своему пятну, а не по осям. */
export function boxRotInto(mb, cx, cy, cz, sx, sy, sz, cos, sin, color, info) {
  const hx = sx / 2, hz = sz / 2;
  const y0 = cy - sy / 2, y1 = cy + sy / 2;
  const wx = (lx, lz) => cx + lx * cos - lz * sin;
  const wz = (lx, lz) => cz + lx * sin + lz * cos;
  // обход углов в том же порядке, что у осевой коробки: (x0,z1), (x1,z1), (x1,z0), (x0,z0)
  const px = [wx(-hx, hz), wx(hx, hz), wx(hx, -hz), wx(-hx, -hz)];
  const pz = [wz(-hx, hz), wz(hx, hz), wz(hx, -hz), wz(-hx, -hz)];
  // нормали наружу: +z, +x, -z, -x в локальных осях, повёрнутые в мир
  const nx = [-sin, cos, sin, -cos];
  const nz = [cos, sin, -cos, -sin];

  mb.quad(px[0], y1, pz[0], px[1], y1, pz[1], px[2], y1, pz[2], px[3], y1, pz[3], 0, 1, 0, color, info);
  mb.quad(px[3], y0, pz[3], px[2], y0, pz[2], px[1], y0, pz[1], px[0], y0, pz[0], 0, -1, 0, color, info);
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    mb.quad(px[i], y0, pz[i], px[j], y0, pz[j], px[j], y1, pz[j], px[i], y1, pz[i],
      nx[i], 0, nz[i], color, info);
  }
}

export function mergeGeometries(geoms) {
  let total = 0;
  const hasColor = geoms.every((g) => g.getAttribute('color'));
  for (const g of geoms) total += g.getAttribute('position').count;
  const pos = new Float32Array(total * 3);
  const nrm = new Float32Array(total * 3);
  const col = hasColor ? new Float32Array(total * 3) : null;
  let offset = 0;
  for (const g of geoms) {
    const p = g.getAttribute('position');
    const n = g.getAttribute('normal');
    const c = g.getAttribute('color');
    pos.set(p.array, offset * 3);
    nrm.set(n.array, offset * 3);
    if (col && c) col.set(c.array, offset * 3);
    offset += p.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  if (col) out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.computeBoundingSphere();
  return out;
}

export function paint(geometry, color) {
  const count = geometry.getAttribute('position').count;
  const arr = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    arr[i * 3] = color.r;
    arr[i * 3 + 1] = color.g;
    arr[i * 3 + 2] = color.b;
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geometry;
}

/**
 * Дробит треугольники, пока они не лягут на рельеф: крупный полигон иначе режет
 * склон хордой и всплывает над дорогами. Режем по самому длинному ребру,
 * пока отклонение от земли в середине не станет меньше допуска.
 */
export function refineForTerrain(geo, tolerance = 0.04, maxDepth = 10, maxEdge = 60, maxTris = 25000) {
  const MAX_TRIS = maxTris;
  const maxEdge2 = maxEdge * maxEdge;
  const pos = geo.attributes.position.array;
  const col = geo.attributes.color.array;
  const nrm = geo.attributes.normal.array;
  const outP = [];
  const outC = [];
  const outN = [];

  const push = (p0, p1, p2, color, normal) => {
    outP.push(p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], p2[0], p2[1], p2[2]);
    for (let i = 0; i < 3; i++) outC.push(color[0], color[1], color[2]);
    for (let i = 0; i < 3; i++) outN.push(normal[0], normal[1], normal[2]);
  };
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
  const len2 = (a, b) => (a[0] - b[0]) ** 2 + (a[2] - b[2]) ** 2;

  for (let i = 0; i < pos.length; i += 9) {
    const color = [col[i], col[i + 1], col[i + 2]];
    const normal = [nrm[i], nrm[i + 1], nrm[i + 2]];
    // стены и бордюры не лежат на земле — их не дробим
    const flatFace = Math.abs(nrm[i + 1]) > 0.35 && outP.length / 9 < MAX_TRIS;
    const stack = [[[pos[i], pos[i + 1], pos[i + 2]], [pos[i + 3], pos[i + 4], pos[i + 5]],
      [pos[i + 6], pos[i + 7], pos[i + 8]], 0]];
    while (stack.length) {
      const [a, b, c, depth] = stack.pop();
      let error = 0;
      if (flatFace && depth < maxDepth) {
        // плоскость по вершинам против реальной земли: середины рёбер и центр
        const mx = (a[0] + b[0] + c[0]) / 3;
        const my = (a[1] + b[1] + c[1]) / 3;
        const mz = (a[2] + b[2] + c[2]) / 3;
        const samples = [mid(a, b), mid(b, c), mid(c, a), [mx, my, mz]];
        for (const m of samples) {
          const e = Math.abs(m[1] - heightAt(m[0], m[2]));
          if (e > error) error = e;
        }
      }
      if (!flatFace || (error <= tolerance && Math.max(len2(a, b), len2(b, c), len2(c, a)) <= maxEdge2)
        || depth >= maxDepth) {
        push(a, b, c, color, normal);
        continue;
      }
      const l0 = len2(a, b);
      const l1 = len2(b, c);
      const l2 = len2(c, a);
      if (Math.max(l0, l1, l2) <= maxEdge2) {
        push(a, b, c, color, normal);
        continue;
      }
      if (l0 >= l1 && l0 >= l2) {
        const m = mid(a, b);
        stack.push([b, c, m, depth + 1], [c, a, m, depth + 1]);
      } else if (l1 >= l2) {
        const m = mid(b, c);
        stack.push([c, a, m, depth + 1], [a, b, m, depth + 1]);
      } else {
        const m = mid(c, a);
        stack.push([a, b, m, depth + 1], [b, c, m, depth + 1]);
      }
    }
  }

  const next = new THREE.BufferGeometry();
  next.setAttribute('position', new THREE.Float32BufferAttribute(outP, 3));
  next.setAttribute('normal', new THREE.Float32BufferAttribute(outN, 3));
  next.setAttribute('color', new THREE.Float32BufferAttribute(outC, 3));
  next.computeBoundingSphere();
  return next;
}

/**
 * Поднимает уже собранный плоский слой (дороги, парки, дворы, вода) на рельеф:
 * каждая вершина получает высоту земли в своих координатах.
 */
export function displaceToTerrain(geo, offset = 0) {
  const pos = geo.attributes.position;
  const arr = pos.array;
  for (let i = 0; i < arr.length; i += 3) {
    arr[i + 1] += heightAt(arr[i], arr[i + 2]) + offset;
  }
  pos.needsUpdate = true;
  // нормали считаем сами и разворачиваем вверх: слои горизонтальные,
  // а computeVertexNormals на развёрнутой геометрии даёт нормаль вниз и чёрные дороги
  const nrm = geo.attributes.normal.array;
  for (let i = 0; i < arr.length; i += 9) {
    const ax = arr[i], ay = arr[i + 1], az = arr[i + 2];
    const bx = arr[i + 3], by = arr[i + 4], bz = arr[i + 5];
    const cx = arr[i + 6], cy = arr[i + 7], cz = arr[i + 8];
    let nx = (by - ay) * (cz - az) - (bz - az) * (cy - ay);
    let ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
    let nz = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; }
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len; ny /= len; nz /= len;
    for (let k = 0; k < 9; k += 3) {
      nrm[i + k] = nx;
      nrm[i + k + 1] = ny;
      nrm[i + k + 2] = nz;
    }
  }
  geo.attributes.normal.needsUpdate = true;
  geo.computeBoundingSphere();
  return geo;
}
