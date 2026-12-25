import * as THREE from 'three';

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
    if (this.info) this.info.push(info[0], info[1], info[0], info[1], info[0], info[1]);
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
    if (this.info) g.setAttribute('aInfo', new THREE.Float32BufferAttribute(this.info, 2));
    g.computeBoundingSphere();
    return g;
  }
}

/** Плоская горизонтальная полоса по ломаной (pts: [x,z,x,z,...]). */
export function stripInto(mb, pts, halfWidth, y, color, info) {
  const n = pts.length / 2;
  if (n < 2) return;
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
    mb.quad(lx0, y, lz0, rx0, y, rz0, rx1, y, rz1, lx1, y, lz1, 0, 1, 0, color, info);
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
      mb.tri(a.x, y, a.y, b.x, y, b.y, c.x, y, c.y, 0, 1, 0, color, info);
    } else {
      mb.tri(a.x, y, a.y, c.x, y, c.y, b.x, y, b.y, 0, 1, 0, color, info);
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
