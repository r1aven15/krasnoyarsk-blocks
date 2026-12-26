import * as THREE from 'three';
import { MeshBuilder } from './gfx.js';
import { makeFlatMaterial } from '../core/materials.js';

const MAT = makeFlatMaterial();

/**
 * Кольцо сопок вокруг города: дальний план, чтобы мир не обрывался в пустоту.
 * Три гряды на разной дистанции, высота задаётся суммой синусов.
 */
function ridge(radius, baseH, amp, phase, color) {
  const mb = new MeshBuilder();
  const n = 240;
  const c = new THREE.Color(color);
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    const k = 0.5
      + 0.30 * Math.sin(a * 3.1 + phase)
      + 0.14 * Math.sin(a * 7.3 + phase * 1.7)
      + 0.06 * Math.sin(a * 13.7 + phase * 2.3);
    const h = baseH + amp * Math.max(0.05, k);
    pts.push([Math.cos(a) * radius, h, Math.sin(a) * radius]);
  }
  const base = -12;
  for (let i = 0; i < n; i++) {
    const [x0, y0, z0] = pts[i];
    const [x1, y1, z1] = pts[i + 1];
    const aMid = ((i + 0.5) / n) * Math.PI * 2;
    const nx = -Math.cos(aMid);
    const nz = -Math.sin(aMid);
    mb.quad(x0, base, z0, x1, base, z1, x1, y1, z1, x0, y0, z0, nx, 0.3, nz, c);
  }
  const mesh = new THREE.Mesh(mb.geometry(), MAT);
  mesh.name = 'ridge';
  mesh.frustumCulled = false;
  return mesh;
}

export function buildHorizon() {
  const group = new THREE.Group();
  group.name = 'horizon';
  // дальше дальнего рельефа (6 км): рельеф уже настоящий, кольца — только фон в дымке
  group.add(ridge(6500, 60, 320, 0.7, 0x4d5a49));
  group.add(ridge(7600, 120, 420, 2.1, 0x5d6f77));
  group.add(ridge(8700, 190, 520, 4.3, 0x7c8f9d));
  return group;
}
