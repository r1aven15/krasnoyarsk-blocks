import * as THREE from 'three';
import { mergeGeometries, paint } from './gfx.js';
import { rng } from '../core/geo.js';
import { heightAt } from '../core/terrain.js';

const LAMP_SPACING = 46;
const LIGHT_GROUP = new Set(['highway', 'street']);

const POLE_MAT = new THREE.MeshLambertMaterial({ vertexColors: true });
const LAMP_MAT = new THREE.MeshBasicMaterial({ color: 0x2a2a28 });

let poleGeo = null;

function lampGeometry() {
  if (poleGeo) return;
  const pole = paint(new THREE.CylinderGeometry(0.09, 0.14, 8.6, 5).translate(0, 4.3, 0), new THREE.Color(0x4a4d50));
  const arm = paint(new THREE.BoxGeometry(0.14, 0.14, 1.7).translate(0, 8.5, 0.85), new THREE.Color(0x4a4d50));
  poleGeo = mergeGeometries([pole, arm]);
}

export function buildLamps(roads, ox, oz) {
  lampGeometry();
  const spots = [];
  for (const [flat, group, flags, , widthDm] of roads) {
    if (!LIGHT_GROUP.has(group)) continue;
    if (flags & 1) continue;
    const n = flat.length / 2;
    if (n < 2) continue;
    const half = Math.max(1, widthDm / 20) + 1.6;
    let acc = 0;
    const rnd = rng((flat.length * 7919 + Math.round(flat[0])) >>> 0);
    let side = 1;
    for (let i = 0; i < n - 1; i++) {
      const ax = flat[i * 2] / 10 + ox, az = flat[i * 2 + 1] / 10 + oz;
      const bx = flat[i * 2 + 2] / 10 + ox, bz = flat[i * 2 + 3] / 10 + oz;
      const dx = bx - ax, dz = bz - az;
      const len = Math.hypot(dx, dz);
      if (len < 0.1) continue;
      acc += len;
      if (acc < LAMP_SPACING) continue;
      acc = 0;
      side = -side;
      const t = 0.5;
      const px = ax + dx * t, pz = az + dz * t;
      const nx = -dz / len * half * side, nz = dx / len * half * side;
      spots.push(px + nx, pz + nz, Math.atan2(dx, dz));
      if (spots.length > 900) break;
    }
    if (spots.length > 900) break;
  }
  const count = spots.length / 3;
  if (!count) return null;

  const poles = new THREE.InstancedMesh(poleGeo, POLE_MAT, count);
  const lamps = new THREE.InstancedMesh(new THREE.BoxGeometry(0.55, 0.16, 0.3), LAMP_MAT, count);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < count; i++) {
    const x = spots[i * 3], z = spots[i * 3 + 1], rot = spots[i * 3 + 2];
    const gy = heightAt(x, z) + 0.28;
    dummy.position.set(x, gy, z);
    dummy.rotation.set(0, rot, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    poles.setMatrixAt(i, dummy.matrix);
    dummy.position.set(x, gy + 8.42, z);
    dummy.rotation.set(0, rot, 0);
    dummy.updateMatrix();
    lamps.setMatrixAt(i, dummy.matrix);
  }
  poles.instanceMatrix.needsUpdate = true;
  lamps.instanceMatrix.needsUpdate = true;
  poles.name = 'lamps';
  lamps.name = 'lampglow';
  return { poles, lamps };
}


const DAY_LAMP = new THREE.Color(0x2a2a28);
const NIGHT_LAMP = new THREE.Color(0xffdda2);

/** Цвет плафонов: днём тёмные, ночью светятся. */
export function updateLamps(night) {
  LAMP_MAT.color.copy(DAY_LAMP).lerp(NIGHT_LAMP, night * night);
}
