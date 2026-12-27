import * as THREE from 'three';
import { heightAt } from '../core/terrain.js';
import { mergeGeometries } from './gfx.js';
import { buildChapel, isChapel } from './chapel.js';
import { buildTheatre, isTheatre } from './theatre.js';

const GOLD = 0xd9b45c;
const WHITE_STONE = 0xe6e0d2;
const DARK_METAL = 0x53585c;
const ROCK = 0x6b6660;

const labelCache = new Map();

function labelTexture(text, accent = '#f2c078', big = false) {
  const key = `${text}|${accent}|${big}`;
  if (labelCache.has(key)) return labelCache.get(key);

  const pad = 18;
  const font = big ? '600 44px system-ui, Segoe UI, sans-serif' : '500 34px system-ui, Segoe UI, sans-serif';
  const measure = document.createElement('canvas').getContext('2d');
  measure.font = font;
  const w = Math.ceil(measure.measureText(text).width) + pad * 2;
  const h = big ? 74 : 60;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.font = font;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const r = 14;
  ctx.fillStyle = 'rgba(8, 14, 20, 0.72)';
  ctx.beginPath();
  ctx.moveTo(r, 0);
  ctx.arcTo(w, 0, w, h, r);
  ctx.arcTo(w, h, 0, h, r);
  ctx.arcTo(0, h, 0, 0, r);
  ctx.arcTo(0, 0, w, 0, r);
  ctx.fill();
  ctx.strokeStyle = 'rgba(160, 200, 225, 0.28)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = accent;
  ctx.fillText(text, w / 2, h / 2 + 1);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const aspect = w / h;
  labelCache.set(key, { tex, aspect });
  return { tex, aspect };
}

export class Landmarks {
  constructor(scene, data, poiKinds) {
    this.group = new THREE.Group();
    this.group.name = 'landmarks';
    scene.add(this.group);
    this.labels = [];
    this.showLabels = true;
    this.poiKinds = poiKinds;

    const geoms = [];
    const mats = {
      gold: new THREE.MeshLambertMaterial({ color: GOLD, emissive: 0x241a08 }),
      stone: new THREE.MeshLambertMaterial({ color: WHITE_STONE }),
      metal: new THREE.MeshLambertMaterial({ color: DARK_METAL }),
      rock: new THREE.MeshLambertMaterial({ color: ROCK }),
      light: new THREE.MeshBasicMaterial({ color: 0xfff0c0 }),
    };

    const add = (geo, mat, x, y, z) => {
      geo.translate(x, y + heightAt(x, z), z);
      geoms.push({ geo, mat });
    };

    for (const poi of data.poi) {
      const kind = poiKinds[poi.k] || poi.k;
      const x = poi.x, z = poi.z;
      const h = poi.h || 0;

      if (isTheatre(poi)) {
        // рукотворная модель: вестибюль за стеклом, барабан зала, сцена, площадь
        this.group.add(buildTheatre(x, z));
      } else if (isChapel(poi)) {
        // рукотворная модель: восьмерик под зелёным шатром, площадка, лестница
        this.group.add(buildChapel(x, z));
      } else if (kind === 'church') {
        const base = Math.max(8, h || 12);
        const drum = new THREE.CylinderGeometry(4.6, 5.0, 3.2, 10);
        add(drum, mats.stone, x, base + 1.6, z);
        const dome = new THREE.SphereGeometry(4.8, 12, 9, 0, Math.PI * 2, 0, Math.PI * 0.62);
        add(dome, mats.gold, x, base + 3.0, z);
        const crossV = new THREE.BoxGeometry(0.28, 2.6, 0.28);
        add(crossV, mats.gold, x, base + 9.6, z);
        const crossH = new THREE.BoxGeometry(1.5, 0.28, 0.28);
        add(crossH, mats.gold, x, base + 10.1, z);
      } else if (kind === 'tower') {
        const hh = Math.max(18, h || 45);
        const shaft = new THREE.CylinderGeometry(1.1, 3.4, hh, 6, 1, true);
        add(shaft, mats.metal, x, hh / 2, z);
        const ant = new THREE.CylinderGeometry(0.16, 0.34, hh * 0.3, 5);
        add(ant, mats.metal, x, hh + hh * 0.15, z);
        const beacon = new THREE.SphereGeometry(0.7, 6, 5);
        add(beacon, mats.light, x, hh + hh * 0.3, z);
      } else if (kind === 'stadium') {
        const r = 78;
        for (let i = 0; i < 4; i++) {
          const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
          const mx = x + Math.cos(a) * r;
          const mz = z + Math.sin(a) * r;
          const mast = new THREE.CylinderGeometry(0.5, 0.8, 30, 5);
          add(mast, mats.metal, mx, 15, mz);
          const head = new THREE.BoxGeometry(4.4, 1.6, 1.0);
          add(head, mats.light, mx, 30.4, mz);
        }
      } else if (kind === 'rock') {
        const hh = Math.max(30, h || 70);
        const rock = new THREE.CylinderGeometry(5, 11, hh, 7, 2);
        add(rock, mats.rock, x, hh / 2, z);
        const top = new THREE.CylinderGeometry(2.5, 5.5, hh * 0.35, 6);
        add(top, mats.rock, x, hh + hh * 0.15, z);
      }

      if (kind !== 'historic' && kind !== 'viewpoint') {
        const accent = kind === 'church' ? '#f4d79a'
          : kind === 'tower' ? '#c8d4dd'
            : kind === 'stadium' ? '#a9e0c8'
              : '#f2c078';
        const { tex, aspect } = labelTexture(poi.n, accent);
        const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
          map: tex, transparent: true, depthTest: true, depthWrite: false, opacity: 0.95,
        }));
        const height = 4.6;
        sprite.scale.set(height * aspect, height, 1);
        sprite.position.set(x, (h || 10) + (kind === 'tower' ? (poi.h || 45) * 0.45 : 16), z);
        sprite.visible = false;
        this.group.add(sprite);
        this.labels.push({ sprite, x, z, base: sprite.position.y, kind, aspect });
      }
    }

    // группируем геометрию по материалам — минимум draw calls
    const byMat = new Map();
    for (const { geo, mat } of geoms) {
      if (!byMat.has(mat)) byMat.set(mat, []);
      byMat.get(mat).push(geo);
    }
    for (const [mat, list] of byMat) {
      const merged = list.length === 1 ? list[0] : mergeGeometries(list);
      const mesh = new THREE.Mesh(merged, mat);
      mesh.frustumCulled = true;
      this.group.add(mesh);
    }
  }

  update(camPos, labelsOn) {
    const on = labelsOn && this.showLabels;
    for (const l of this.labels) {
      if (!on) {
        if (l.sprite.visible) l.sprite.visible = false;
        continue;
      }
      const dx = l.x - camPos.x;
      const dz = l.z - camPos.z;
      const d2 = dx * dx + dz * dz;
      const vis = d2 < 900 * 900;
      l.sprite.visible = vis;
      if (vis) {
        const d = Math.sqrt(d2);
        const s = THREE.MathUtils.clamp(d / 220, 1, 3.4);
        l.sprite.scale.set(4.6 * l.aspect * s, 4.6 * s, 1);
        l.sprite.position.y = l.base + s * 1.5;
      }
    }
  }
}
