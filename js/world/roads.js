import * as THREE from 'three';
import { MeshBuilder, stripInto, wallInto, boxInto } from './gfx.js';
import { makeFlatMaterial } from '../core/materials.js';
import { WATER_LEVEL } from '../core/geo.js';
import { heightAt } from '../core/terrain.js';
import { hasWaterMask, isWater } from '../core/watermask.js';

const FLAT_MAT = makeFlatMaterial();
// настил чуть выше травы: на склонах газон иначе местами перекрывает асфальт
const ROAD_LIFT = 0.28;
// речной мост должен висеть над водой, как Коммунальный, а путепроводу хватает
// просвета, чтобы под ним проехала машина
const RIVER_LIFT = 14;
const OVERPASS_LIFT = 7;
const RIVER_RAMP = 62;
const OVERPASS_RAMP = 30;

const ROAD_STYLE = {
  highway: { color: 0x3a3d42, y: 0.060, sidewalk: 4.5 },
  street: { color: 0x43474c, y: 0.062, sidewalk: 4.0 },
  service: { color: 0x4b4e51, y: 0.064, sidewalk: 0 },
  pedestrian: { color: 0x6d675c, y: 0.066, sidewalk: 0 },
  foot: { color: 0x8a8375, y: 0.072, sidewalk: 0 },
  steps: { color: 0x7b7468, y: 0.074, sidewalk: 0 },
  dirt: { color: 0x6a6052, y: 0.068, sidewalk: 0 },
  rail: { color: 0x544f49, y: 0.050, sidewalk: 0 },
};

const SIDEWALK = new THREE.Color(0x76766e);
const CONCRETE = new THREE.Color(0x8e8d86);
const RAIL = new THREE.Color(0x9aa0a4);
const ARCH = new THREE.Color(0x938f85);
const ARCH_SHADE = new THREE.Color(0x7b776e);

/** Съезд: наклонный настил от края моста вниз до земли (иначе у моста обрыв). */
function rampInto(mb, px, pz, dx, dz, half, deck, len, color) {
  const ex = px + dx * len, ez = pz + dz * len;
  const gy = heightAt(ex, ez) + ROAD_LIFT;
  if (deck - gy < 0.4) return;
  const nx = -dz * half, nz = dx * half;
  mb.quad(
    px - nx, deck, pz - nz,
    ex - nx, gy, ez - nz,
    ex + nx, gy, ez + nz,
    px + nx, deck, pz + nz,
    0, 1, 0, color,
  );
}

/**
 * Берег, к которому мост приходит: шагаем от конца куска по его оси, пока не
 * выйдем на сушу. Куски одного моста лежат в разных клетках, и без общего
 * берега у них получаются разные высоты настила — ступенька посреди реки.
 */
function shoreOf(pts, n, fromStart) {
  const i0 = fromStart ? 0 : n - 1;
  const i1 = fromStart ? 1 : n - 2;
  if (n < 2) return { x: pts[0], z: pts[1], y: heightAt(pts[0], pts[1]), dry: !isWater(pts[0], pts[1]) };
  let dx = pts[i0 * 2] - pts[i1 * 2];
  let dz = pts[i0 * 2 + 1] - pts[i1 * 2 + 1];
  const l = Math.hypot(dx, dz) || 1;
  dx /= l; dz /= l;
  let x = pts[i0 * 2], z = pts[i0 * 2 + 1];
  for (let s = 0; s < 2400; s += 20) {
    x += dx * 20;
    z += dz * 20;
    if (!isWater(x, z)) return { x, z, y: heightAt(x, z), dry: true };
  }
  return { x: pts[i0 * 2], z: pts[i0 * 2 + 1], y: heightAt(x, z), dry: false };
}

/**
 * Арочный пролёт длинного моста: сплошная надсводная стенка между настилом и
 * кривой свода плюс сам свод. Так Коммунальный мост получает свои шесть арок,
 * а не плоскую плиту на сваях.
 */
function archSpan(target, ax, az, bx, bz, half, deck, springY, rise, samples = 12) {
  const dx = bx - ax, dz = bz - az;
  const len = Math.hypot(dx, dz) || 1;
  const nx = -dz / len, nz = dx / len;
  const top = deck - 1.7;
  const curve = (t) => springY + rise * Math.sin(Math.PI * t);
  for (const sgn of [1, -1]) {
    const ox = nx * half * sgn, oz = nz * half * sgn;
    const inx = nx * sgn, inz = nz * sgn;
    for (let i = 0; i < samples; i++) {
      const t0 = i / samples, t1 = (i + 1) / samples;
      const x0 = ax + dx * t0, z0 = az + dz * t0;
      const x1 = ax + dx * t1, z1 = az + dz * t1;
      const y0 = curve(t0), y1 = curve(t1);
      // надсводная стенка
      target.quad(
        x0 + ox, y0, z0 + oz,
        x1 + ox, y1, z1 + oz,
        x1 + ox, top, z1 + oz,
        x0 + ox, top, z0 + oz,
        inx, 0, inz, ARCH,
      );
      // свод (внутренняя поверхность)
      target.quad(
        x0 - ox, y0, z0 - oz,
        x1 - ox, y1, z1 - oz,
        x1 + ox, y1, z1 + oz,
        x0 + ox, y0, z0 + oz,
        0, -1, 0, ARCH_SHADE,
      );
    }
    // лобовая полоса по своду — чтобы кромка читалась на просвет
    target.quad(
      ax + ox, springY, az + oz,
      bx + ox, springY, bz + oz,
      bx + ox, springY + 0.5, bz + oz,
      ax + ox, springY + 0.5, az + oz,
      inx, 0, inz, ARCH_SHADE,
    );
  }
}

function bridgeRing(pts, half) {
  const n = pts.length / 2;
  const left = [], right = [];
  for (let i = 0; i < n; i++) {
    const x = pts[i * 2], z = pts[i * 2 + 1];
    let dx = 0, dz = 0;
    if (i > 0) { dx += x - pts[i * 2 - 2]; dz += z - pts[i * 2 - 1]; }
    if (i < n - 1) { dx += pts[i * 2 + 2] - x; dz += pts[i * 2 + 3] - z; }
    const len = Math.hypot(dx, dz) || 1;
    const nx = -dz / len, nz = dx / len;
    left.push(x + nx * half, z + nz * half);
    right.push(x - nx * half, z - nz * half);
  }
  const ring = new Float64Array(left.length + right.length);
  for (let i = 0; i < left.length; i += 2) {
    ring[i] = left[i];
    ring[i + 1] = left[i + 1];
  }
  for (let i = right.length - 2, k = left.length; i >= 0; i -= 2, k += 2) {
    ring[k] = right[i];
    ring[k + 1] = right[i + 1];
  }
  return ring;
}

const MARK = new THREE.Color(0xd7d5ca);

/**
 * Пунктир по оси магистрали: штрих 6 м через 6 м. Кладём в тот же мешб,
 * что и лента асфальта, поэтому разметка проходит через то же поднятие
 * на рельеф, что и сама дорога.
 */
function centreDashes(mb, pts, n, y) {
  let total = 0;
  for (let i = 1; i < n; i++) total += Math.hypot(pts[i * 2] - pts[i * 2 - 2], pts[i * 2 + 1] - pts[i * 2 - 1]);
  if (total < 40) return;

  const at = (d) => {
    let run = 0;
    for (let i = 1; i < n; i++) {
      const ax = pts[i * 2 - 2], az = pts[i * 2 - 1];
      const bx = pts[i * 2], bz = pts[i * 2 + 1];
      const seg = Math.hypot(bx - ax, bz - az) || 1e-6;
      if (run + seg >= d) {
        const t = (d - run) / seg;
        const dx = (bx - ax) / seg, dz = (bz - az) / seg;
        return [ax + (bx - ax) * t, az + (bz - az) * t, dx, dz];
      }
      run += seg;
    }
    return null;
  };

  for (let d = 4; d + 6 < total; d += 12) {
    const a = at(d);
    const b = at(d + 6);
    if (!a || !b) continue;
    const nx = -a[3] * 0.16, nz = a[2] * 0.16;
    mb.quad(a[0] - nx, y, a[1] - nz, b[0] - nx, y, b[1] - nz,
      b[0] + nx, y, b[1] + nz, a[0] + nx, y, a[1] + nz, 0, 1, 0, MARK);
  }
}

export function buildRoads(list, ox, oz, names) {
  const mb = new MeshBuilder();
  // мосты живут отдельным мешем: их настил держим на уровне берега, а не рельефа
  const bm = new MeshBuilder();
  const bridges = [];
  const segments = [];
  const color = new THREE.Color();

  for (let ri = 0; ri < list.length; ri++) {
    const [flat, group, flags, nameIdx, widthDm] = list[ri];
    const n = flat.length / 2;
    if (n < 2) continue;
    const style = ROAD_STYLE[group] || ROAD_STYLE.street;
    const pts = new Float64Array(n * 2);
    for (let i = 0; i < n; i++) {
      pts[i * 2] = flat[i * 2] / 10 + ox;
      pts[i * 2 + 1] = flat[i * 2 + 1] / 10 + oz;
    }
    const half = Math.max(1.0, widthDm / 20);
    const isBridge = (flags & 1) !== 0;

    // мост над водой и путепровод над улицей выглядят по-разному: над рекой
    // высокая эстакада с быками, над дорогой — низкая, без опор на проезжей части
    let overWater = false;
    if (isBridge && hasWaterMask()) {
      let wet = 0, all = 0;
      for (let i = 0; i < n; i++) {
        if (isWater(pts[i * 2], pts[i * 2 + 1])) wet++;
        all++;
        if (i < n - 1) {
          if (isWater((pts[i * 2] + pts[i * 2 + 2]) / 2, (pts[i * 2 + 1] + pts[i * 2 + 3]) / 2)) wet++;
          all++;
        }
      }
      overWater = wet > all * 0.15;
    }
    const lift = isBridge ? (overWater ? RIVER_LIFT : OVERPASS_LIFT) : 0;

    // уровень настила моста — по самому высокому берегу
    let shoreA = null;
    let shoreB = null;
    if (isBridge) {
      shoreA = shoreOf(pts, n, true);
      shoreB = shoreOf(pts, n, false);
    }
    const base = isBridge ? Math.max(shoreA.y, shoreB.y) : 0;
    const target = isBridge ? bm : mb;
    const deck = isBridge ? base + style.y + ROAD_LIFT + lift : style.y + ROAD_LIFT;

    if (style.sidewalk > 0) {
      stripInto(target, pts, half + style.sidewalk, deck - 0.012, SIDEWALK);
    }
    color.setHex(style.color);
    stripInto(target, pts, half, deck, color);

    // осевой пунктир только на магистралях и улицах от 12 м шириной
    if (!isBridge && (group === 'highway' || group === 'street') && widthDm >= 120) {
      centreDashes(mb, pts, n, deck + 0.02);
    }

    if (isBridge) {
      const rev = new Float64Array(n * 2);
      for (let i = 0; i < n; i++) {
        rev[i * 2] = pts[(n - 1 - i) * 2];
        rev[i * 2 + 1] = pts[(n - 1 - i) * 2 + 1];
      }
      wallInto(bm, pts, half, deck, deck - 1.7, CONCRETE);
      wallInto(bm, rev, half, deck, deck - 1.7, CONCRETE);
      for (let i = 0; i < n - 1; i++) {
        const ax = pts[i * 2], az = pts[i * 2 + 1];
        const bx = pts[i * 2 + 2], bz = pts[i * 2 + 3];
        const dx = bx - ax, dz = bz - az;
        const len = Math.hypot(dx, dz) || 1;
        const nx = -dz / len, nz = dx / len;
        for (const sgn of [1, -1]) {
          const offx = nx * half * sgn, offz = nz * half * sgn;
          bm.quad(
            ax + offx, deck, az + offz,
            bx + offx, deck, bz + offz,
            bx + offx, deck + 1.05, bz + offz,
            ax + offx, deck + 1.05, az + offz,
            -nx * sgn, 0, -nz * sgn, RAIL,
          );
        }
      }
      let total = 0;
      for (let i = 0; i < n - 1; i++) {
        total += Math.hypot(pts[i * 2 + 2] - pts[i * 2], pts[i * 2 + 3] - pts[i * 2 + 1]);
      }
      const foot = base + WATER_LEVEL - 3;
      if (overWater && total > 140) {
        // длинный мост через большую воду: арочные пролёты на быках
        const spans = Math.max(2, Math.round(total / 105));
        // вода в городе лежит на рельефе, поэтому низ арки берём по низшей точке трассы
        let waterY = Infinity;
        for (let i = 0; i < n; i++) {
          waterY = Math.min(waterY, heightAt(pts[i * 2], pts[i * 2 + 1]));
        }
        for (let i = 0; i < n - 1; i++) {
          waterY = Math.min(waterY, heightAt(
            (pts[i * 2] + pts[i * 2 + 2]) / 2,
            (pts[i * 2 + 1] + pts[i * 2 + 3]) / 2,
          ));
        }
        const spring = waterY + 1.6;
        const rise = Math.min(9.5, Math.max(2.5, deck - 1.7 - spring - 0.8));
        // точки деления на пролёты по накопленной длине
        const cut = [0];
        let run = 0;
        const step = total / spans;
        let next = step;
        for (let i = 0; i < n - 1; i++) {
          const seglen = Math.hypot(pts[i * 2 + 2] - pts[i * 2], pts[i * 2 + 3] - pts[i * 2 + 1]);
          run += seglen;
          if (run >= next && i < n - 2) {
            cut.push(run);
            next += step;
          }
        }
        cut.push(total);
        const pointAt = (dist) => {
          let acc = 0;
          for (let i = 0; i < n - 1; i++) {
            const ax = pts[i * 2], az = pts[i * 2 + 1];
            const bx = pts[i * 2 + 2], bz = pts[i * 2 + 3];
            const seglen = Math.hypot(bx - ax, bz - az);
            if (acc + seglen >= dist) {
              const t = seglen ? (dist - acc) / seglen : 0;
              return [ax + (bx - ax) * t, az + (bz - az) * t];
            }
            acc += seglen;
          }
          return [pts[(n - 1) * 2], pts[(n - 1) * 2 + 1]];
        };
        for (let k = 0; k < cut.length - 1; k++) {
          const [ax, az] = pointAt(cut[k]);
          const [bx, bz] = pointAt(cut[k + 1]);
          archSpan(bm, ax, az, bx, bz, half, deck, spring, rise);
        }
        for (let k = 0; k <= cut.length - 1; k++) {
          const [px, pz] = pointAt(cut[k]);
          const bottom = Math.min(foot, heightAt(px, pz) - 4);
          boxInto(bm, px, (bottom + deck - 1.7) / 2, pz,
            Math.max(5.5, half * 1.5), Math.max(1, deck - 1.7 - bottom), Math.max(6, half * 1.6), CONCRETE);
        }
        // откосы береговых устоев
        for (const k of [0, cut.length - 1]) {
          const [px, pz] = pointAt(cut[k]);
          const bottom = heightAt(px, pz) - 3;
          boxInto(bm, px, (bottom + deck - 1.7) / 2, pz,
            Math.max(9, half * 2.4), Math.max(1, deck - 1.7 - bottom),
            Math.max(10, half * 2.6), ARCH_SHADE);
        }
      } else {
        // короткие мосты: обычные опоры через 34 м
        let acc = 0;
        for (let i = 0; i < n - 1; i++) {
          const ax = pts[i * 2], az = pts[i * 2 + 1];
          const bx = pts[i * 2 + 2], bz = pts[i * 2 + 3];
          const len = Math.hypot(bx - ax, bz - az);
          acc += len;
          if (acc > 34) {
            acc = 0;
            const px = (ax + bx) / 2, pz = (az + bz) / 2;
            const ground = heightAt(px, pz);
            const bottom = Math.min(foot, ground - 2);
            if (deck - 1.7 - bottom > 1.5) {
              boxInto(bm, px, (bottom + deck - 1.7) / 2, pz,
                3.6, deck - 1.7 - bottom, 3.6, CONCRETE);
            }
          }
        }
      }
      // съезды только там, где кусок моста упирается в настоящий берег:
      // посреди реки настил продолжает соседняя клетка
      const rampLen = overWater ? RIVER_RAMP : OVERPASS_RAMP;
      if (shoreA.dry) {
        const sx = pts[0], sz = pts[1];
        const sdx = sx - pts[2], sdz = sz - pts[3];
        const sl = Math.hypot(sdx, sdz) || 1;
        rampInto(bm, sx, sz, sdx / sl, sdz / sl, half + style.sidewalk, deck, rampLen, CONCRETE);
      }
      if (shoreB.dry) {
        const ex = pts[(n - 1) * 2], ez = pts[(n - 1) * 2 + 1];
        const edx = ex - pts[(n - 2) * 2], edz = ez - pts[(n - 2) * 2 + 1];
        const el = Math.hypot(edx, edz) || 1;
        rampInto(bm, ex, ez, edx / el, edz / el, half + style.sidewalk, deck, rampLen, CONCRETE);
      }

      bridges.push({ ring: bridgeRing(pts, half + 2.5), y: deck });
    }

    if (nameIdx >= 0) {
      const name = names[nameIdx];
      if (name) {
        for (let i = 0; i < n - 1; i++) {
          segments.push(pts[i * 2], pts[i * 2 + 1], pts[i * 2 + 2], pts[i * 2 + 3], name);
        }
      }
    }
  }

  const mesh = new THREE.Mesh(mb.geometry(), FLAT_MAT);
  mesh.name = 'roads';
  const bridgeMesh = bm.empty ? null : new THREE.Mesh(bm.geometry(), FLAT_MAT);
  if (bridgeMesh) bridgeMesh.name = 'bridges';
  return { mesh, bridgeMesh, bridges, segments };
}
