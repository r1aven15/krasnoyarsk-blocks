import * as THREE from 'three';
import { CELL } from '../core/geo.js';
import { buildBuildings } from './buildings.js';
import { buildRoads } from './roads.js';
import { buildLanduse } from './landuse.js';
import { buildTrees } from './trees.js';
import { buildLamps } from './props.js';
import { buildYardProps } from './yards.js';
import { buildParkedCars } from './cars.js';
import { buildCellGround } from './ground.js';
import { displaceToTerrain, refineForTerrain } from './gfx.js';

/**
 * Собирает все меши одной клетки 1×1 км.
 * @returns {{group: THREE.Group, colliders: Array, bridges: Array, segments: Array, dispose: Function}}
 */
export function buildCell(data, cx, cz, meta, opts) {
  const group = new THREE.Group();
  group.name = `cell ${cx}_${cz}`;
  const ox = cx * CELL;
  const oz = cz * CELL;
  const colliders = [];
  const geoms = [];
  let bridges = [];
  let segments = [];

  const ground = buildCellGround(cx, cz);
  // в режиме «спутник» крашеную землю прячем: вместо неё ложится снимок
  ground.visible = !opts.satellite;
  group.add(ground);
  geoms.push(ground.geometry);

  if (data.l && data.l.length) {
    const mesh = buildLanduse(data.l, ox, oz, meta.landuseKinds);
    if (mesh) {
      mesh.geometry = refineForTerrain(mesh.geometry, 0.15, 10);
      displaceToTerrain(mesh.geometry, 0);
      mesh.visible = !opts.satellite;
      group.add(mesh);
      geoms.push(mesh.geometry);
    }
  }

  if (data.b && data.b.length) {
    const mesh = buildBuildings(data.b, ox, oz, meta.buildingKinds, colliders);
    group.add(mesh);
    geoms.push(mesh.geometry);
  }

  if (data.r && data.r.length) {
    const res = buildRoads(data.r, ox, oz, data.names || []);
    res.mesh.geometry = refineForTerrain(res.mesh.geometry, 0.08);
    displaceToTerrain(res.mesh.geometry, 0);
    group.add(res.mesh);
    geoms.push(res.mesh.geometry);
    if (res.bridgeMesh) {
      group.add(res.bridgeMesh);
      geoms.push(res.bridgeMesh.geometry);
    }
    bridges = res.bridges;
    segments = res.segments;

    if (opts.lamps !== false) {
      const lamps = buildLamps(data.r, ox, oz);
      if (lamps) {
        group.add(lamps.poles, lamps.lamps);
        group.userData.lampGlow = lamps.lamps;
      }
    }
  }

  if (data.l && data.l.length) {
    const yards = buildYardProps(data.l, ox, oz, meta.landuseKinds);
    if (yards.solid) {
      yards.solid.visible = !opts.satellite;
      group.add(yards.solid);
      geoms.push(yards.solid.geometry);
    }
    if (yards.flat) {
      yards.flat.geometry = refineForTerrain(yards.flat.geometry, 0.08);
      displaceToTerrain(yards.flat.geometry, 0);
      yards.flat.visible = !opts.satellite;
      group.add(yards.flat);
      geoms.push(yards.flat.geometry);
    }
  }

  if (segments.length) {
    const parked = buildParkedCars(segments);
    if (parked) {
      group.add(parked);
      group.userData.parked = parked;
    }
  }

  if (data.l && data.l.length && opts.trees > 0) {
    const trees = buildTrees(data.l, ox, oz, meta.landuseKinds, opts.trees / 100);
    if (trees) {
      group.add(trees.trunks, trees.crowns);
    }
  }

  const dispose = () => {
    for (const g of geoms) g.dispose();
    group.traverse((o) => {
      if (o.isInstancedMesh) o.dispose();
      if (o.geometry && !geoms.includes(o.geometry)) o.geometry.dispose();
    });
    group.clear();
  };

  return { group, colliders, bridges, segments, dispose };
}
