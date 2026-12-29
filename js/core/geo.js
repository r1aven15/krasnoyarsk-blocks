import * as THREE from 'three';

export const CELL = 1000;
export const WATER_LEVEL = -0.02;
export const ORIGIN_LAT = 56.010;
export const ORIGIN_LON = 92.870;
const R_EARTH = 6378137;
const COS_LAT = Math.cos((ORIGIN_LAT * Math.PI) / 180);

export const cellKey = (cx, cz) => `${cx}_${cz}`;
export const cellOf = (x, z) => [Math.floor(x / CELL), Math.floor(z / CELL)];

export function latLonToWorld(lat, lon) {
  return [
    ((lon - ORIGIN_LON) * Math.PI / 180) * R_EARTH * COS_LAT,
    -((lat - ORIGIN_LAT) * Math.PI / 180) * R_EARTH,
  ];
}

export function worldToLatLon(x, z) {
  const lat = ORIGIN_LAT + (-z / R_EARTH) * 180 / Math.PI;
  const lon = ORIGIN_LON + (x / (R_EARTH * COS_LAT)) * 180 / Math.PI;
  return [lat, lon];
}

export function formatCoord(x, z) {
  const [lat, lon] = worldToLatLon(x, z);
  const ns = lat >= 0 ? 'N' : 'S';
  const ew = lon >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(5)}°${ns}  ${Math.abs(lon).toFixed(5)}°${ew}`;
}

/** Детерминированный псевдослучайный генератор. */
export function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

export function pointInRing(x, z, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const xi = ring[i], zi = ring[i + 1];
    const xj = ring[j], zj = ring[j + 1];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/** Точка внутри полигона, заданного «плоским» массивом дм + смещение клетки. */
export function pointInFlat(px, pz, flat, ox, oz) {
  let inside = false;
  const len = flat.length;
  for (let i = 0, j = len - 2; i < len; j = i, i += 2) {
    const xi = flat[i] / 10 + ox, zi = flat[i + 1] / 10 + oz;
    const xj = flat[j] / 10 + ox, zj = flat[j + 1] / 10 + oz;
    if ((zi > pz) !== (zj > pz) && px < ((xj - xi) * (pz - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

/**
 * Точка в повёрнутой коробке (габаритный прямоугольник дома).
 * b: { cx, cz, w, d, cos, sin } — центр, стороны и поворот.
 */
export function insideBox(x, z, b) {
  const dx = x - b.cx, dz = z - b.cz;
  const lx = dx * b.cos + dz * b.sin;
  const lz = -dx * b.sin + dz * b.cos;
  return Math.abs(lx) <= b.w / 2 && Math.abs(lz) <= b.d / 2;
}
export const lerp = (a, b, t) => a + (b - a) * t;

export function smoothstep(e0, e1, x) {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Расстояние от точки до отрезка (x,z). */
export function distToSegment(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const len2 = dx * dx + dz * dz;
  let t = len2 > 0 ? ((px - ax) * dx + (pz - az) * dz) / len2 : 0;
  t = clamp(t, 0, 1);
  const cx = ax + dx * t, cz = az + dz * t;
  return Math.hypot(px - cx, pz - cz);
}

export const UP = new THREE.Vector3(0, 1, 0);
