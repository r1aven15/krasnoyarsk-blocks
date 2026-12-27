import * as THREE from 'three';
import { mergeGeometries, paint } from './gfx.js';
import { rng } from '../core/geo.js';
import { heightAt } from '../core/terrain.js';

const CAR_COLORS = [0xb8b8bc, 0x9aa1ad, 0x7a3f3a, 0x35506b, 0x2f4a38, 0xd8d8d0, 0x9c7a3f, 0x4a4a50, 0xa8b0b8];

const CAR_MAT = new THREE.MeshLambertMaterial({ vertexColors: true });

let carGeo = null;

function geometry() {
  if (carGeo) return carGeo;
  // нос машины смотрит в +Z: поворот считается как atan2(dx, dz) по всему коду
  const body = paint(new THREE.BoxGeometry(1.85, 0.95, 4.3).translate(0, 0.72, 0), new THREE.Color(0xffffff));
  const cabin = paint(new THREE.BoxGeometry(1.7, 0.75, 2.3).translate(0, 1.55, -0.25), new THREE.Color(0x9aa4ad));
  carGeo = mergeGeometries([body, cabin]);
  return carGeo;
}

/** Припаркованные машины вдоль улиц: один InstancedMesh на клетку. */
export function buildParkedCars(segments) {
  const spots = [];
  for (let i = 0; i < segments.length; i += 5) {
    const x1 = segments[i], z1 = segments[i + 1], x2 = segments[i + 2], z2 = segments[i + 3];
    const dx = x2 - x1, dz = z2 - z1;
    const len = Math.hypot(dx, dz);
    if (len < 28) continue;
    const nx = -dz / len, nz = dx / len;
    const count = Math.min(6, Math.floor(len / 45));
    const rnd = rng((Math.round(x1) * 73856093) ^ (Math.round(z1) * 19349663));
    for (let k = 0; k < count; k++) {
      if (rnd() > 0.55) continue;
      const t = (k + 0.6) / count;
      const px = x1 + dx * t + nx * 2.7;
      const pz = z1 + dz * t + nz * 2.7;
      const side = rnd() > 0.5 ? 1 : -1;
      spots.push([px, pz, Math.atan2(dx * side, dz * side), Math.floor(rnd() * CAR_COLORS.length)]);
    }
    if (spots.length > 90) break;
  }
  if (!spots.length) return null;

  const count = spots.length;
  const mesh = new THREE.InstancedMesh(geometry(), CAR_MAT, count);
  const dummy = new THREE.Object3D();
  const col = new THREE.Color();
  for (let i = 0; i < count; i++) {
    const [x, z, a, ci] = spots[i];
    dummy.position.set(x, heightAt(x, z) + 0.33, z);
    dummy.rotation.set(0, a, 0);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    mesh.setColorAt(i, col.setHex(CAR_COLORS[ci]));
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.name = 'parked';
  return mesh;
}

/**
 * Поток машин: пул ограниченной ёмкости, машины катаются по сегментам
 * загруженных клеток и заворачивают в начало, когда кончается отрезок.
 */
export class Traffic {
  constructor(scene, capacity = 90) {
    this.mesh = new THREE.InstancedMesh(geometry(), CAR_MAT, capacity);
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.name = 'traffic';
    scene.add(this.mesh);
    this.cars = [];
    this.capacity = capacity;
    this.density = 1;
    this.timer = 0;
    this._dummy = new THREE.Object3D();
    this._col = new THREE.Color();
    this._segments = [];
    this.mesh.count = 0;
  }

  _refill(world, px, pz) {
    this._segments.length = 0;
    for (const cell of world.cells.values()) {
      const segs = cell.segments;
      if (!segs || !segs.length) continue;
      const cx = cell.cx * 1000 + 500;
      const cz = cell.cz * 1000 + 500;
      if (Math.hypot(cx - px, cz - pz) > 1400) continue;
      this._segments.push(segs);
    }
    for (const car of this.cars) car.dead = true;
    this.cars.length = 0;

    const want = Math.min(this.capacity, Math.round(70 * this.density));
    let guard = 0;
    while (this.cars.length < want && guard++ < want * 40) {
      const segs = this._segments[Math.floor(Math.random() * this._segments.length)];
      if (!segs) break;
      const i = Math.floor(Math.random() * (segs.length / 5)) * 5;
      const x1 = segs[i], z1 = segs[i + 1], x2 = segs[i + 2], z2 = segs[i + 3];
      const len = Math.hypot(x2 - x1, z2 - z1);
      if (len < 30) continue;
      this.cars.push({
        x1, z1, x2, z2, len,
        t: Math.random(),
        speed: 7 + Math.random() * 9,
        dir: Math.random() > 0.5 ? 1 : -1,
        color: Math.floor(Math.random() * CAR_COLORS.length),
        dead: false,
      });
    }
  }

  update(dt, world, px, pz) {
    this.timer -= dt;
    if (this.timer <= 0) {
      this.timer = 3;
      this._refill(world, px, pz);
    }
    const dummy = this._dummy;
    let n = 0;
    for (const car of this.cars) {
      car.t += (car.speed * dt * car.dir) / car.len;
      if (car.t > 1) car.t -= 1;
      if (car.t < 0) car.t += 1;
      const x = car.x1 + (car.x2 - car.x1) * car.t;
      const z = car.z1 + (car.z2 - car.z1) * car.t;
      const fx = ((car.x2 - car.x1) / car.len) * car.dir;
      const fz = ((car.z2 - car.z1) / car.len) * car.dir;
      // каждое направление едет по своей полосе, иначе встречные проходят сквозь
      const off = 1.9;
      const px2 = x + fz * off;
      const pz2 = z - fx * off;
      const a = Math.atan2(fx, fz);
      dummy.position.set(px2, heightAt(px2, pz2) + 0.33, pz2);
      dummy.rotation.set(0, a, 0);
      dummy.updateMatrix();
      this.mesh.setMatrixAt(n, dummy.matrix);
      this.mesh.setColorAt(n, this._col.setHex(CAR_COLORS[car.color]));
      n++;
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}
