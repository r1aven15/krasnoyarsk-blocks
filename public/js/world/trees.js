import * as THREE from 'three';
import { mergeGeometries, paint } from './gfx.js';
import { TREE_KINDS } from './landuse.js';
import { pointInFlat, rng } from '../core/geo.js';
import { heightAt } from '../core/terrain.js';
import { isWater } from '../core/watermask.js';

const SPACING = {
  forest: 13, park: 17, scrub: 12, grass: 27, campus: 32, sport: 45, cemetery: 24,
};

const TRUNK_MAT = new THREE.MeshLambertMaterial({ vertexColors: true });
const CROWN_MAT = new THREE.MeshLambertMaterial({ vertexColors: true });

let trunkGeo = null;
let crownGeo = null;

function treeGeometry() {
  if (trunkGeo) return;
  // кубические деревья: столбик и два блока кроны
  trunkGeo = paint(new THREE.BoxGeometry(0.7, 2.6, 0.7).translate(0, 1.3, 0), new THREE.Color(0x5b4028));
  const c1 = paint(new THREE.BoxGeometry(3.8, 3.4, 3.8).translate(0, 4.2, 0), new THREE.Color(0xffffff));
  const c2 = paint(new THREE.BoxGeometry(2.4, 1.8, 2.4).translate(0, 6.6, 0), new THREE.Color(0xffffff));
  crownGeo = mergeGeometries([c1, c2]);
}

const CROWN_COLORS = [0x3f7d34, 0x4b8f3a, 0x35702c, 0x568f3f, 0x2f6b2c];

export function buildTrees(list, ox, oz, kinds, density = 1) {
  if (density <= 0) return null;
  treeGeometry();

  const spots = [];
  for (const [flat, kindIdx] of list) {
    const kind = kinds[kindIdx];
    if (!TREE_KINDS.has(kind)) continue;
    const spacing = (SPACING[kind] || 20) / density;
    const n = flat.length / 2;
    if (n < 3) continue;
    let minx = Infinity, maxx = -Infinity, minz = Infinity, maxz = -Infinity;
    for (let i = 0; i < n; i++) {
      const x = flat[i * 2] / 10 + ox;
      const z = flat[i * 2 + 1] / 10 + oz;
      if (x < minx) minx = x;
      if (x > maxx) maxx = x;
      if (z < minz) minz = z;
      if (z > maxz) maxz = z;
    }
    if (!isFinite(minx)) continue;
    const w = maxx - minx, h = maxz - minz;
    if (w < 4 || h < 4) continue;
    if ((w * h) / (spacing * spacing) > 900) continue;

    const rnd = rng((Math.round(minx) * 73856093) ^ (Math.round(minz) * 19349663));
    for (let z = minz + spacing * 0.5; z < maxz; z += spacing) {
      for (let x = minx + spacing * 0.5; x < maxx; x += spacing) {
        const px = x + (rnd() - 0.5) * spacing * 0.75;
        const pz = z + (rnd() - 0.5) * spacing * 0.75;
        if (!pointInFlat(px, pz, flat, ox, oz)) continue;
        if (isWater(px, pz)) continue;
        spots.push(px, pz, 0.75 + rnd() * 0.85, Math.floor(rnd() * CROWN_COLORS.length));
        if (spots.length > 4200) break;
      }
      if (spots.length > 4200) break;
    }
    if (spots.length > 4200) break;
  }

  const count = spots.length / 4;
  if (count < 1) return null;

  const trunks = new THREE.InstancedMesh(trunkGeo, TRUNK_MAT, count);
  const crowns = new THREE.InstancedMesh(crownGeo, CROWN_MAT, count);
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  for (let i = 0; i < count; i++) {
    const x = spots[i * 4];
    const z = spots[i * 4 + 1];
    const s = spots[i * 4 + 2];
    dummy.position.set(x, heightAt(x, z), z);
    dummy.rotation.y = (i * 1.7) % (Math.PI * 2);
    dummy.scale.set(s, s * (0.9 + ((i * 37) % 10) / 40), s);
    dummy.updateMatrix();
    trunks.setMatrixAt(i, dummy.matrix);
    crowns.setMatrixAt(i, dummy.matrix);
    color.setHex(CROWN_COLORS[spots[i * 4 + 3]]).multiplyScalar(0.85 + ((i * 13) % 10) / 40);
    crowns.setColorAt(i, color);
  }
  trunks.instanceMatrix.needsUpdate = true;
  crowns.instanceMatrix.needsUpdate = true;
  if (crowns.instanceColor) crowns.instanceColor.needsUpdate = true;
  trunks.frustumCulled = true;
  crowns.frustumCulled = true;
  trunks.name = 'trunks';
  crowns.name = 'crowns';
  return { trunks, crowns };
}
