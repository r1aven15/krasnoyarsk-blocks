import * as THREE from 'three';
import { MeshBuilder, boxRotInto } from './gfx.js';
import { makeFacadeMaterial } from '../core/materials.js';
import { heightAt } from '../core/terrain.js';
import { CHAPEL } from './chapel.js';
import { WHEEL } from './roev.js';
import { BKZ } from './bkz.js';
import { ARENA } from './yarygin.js';
import { THEATRE } from './theatre.js';

const BUILDING_MAT = makeFacadeMaterial();

/** Высота квантуется: кубический город строится блоками по 3 м. */
const STEP = 3;

const PALETTE = {
  house: [0xa9663f, 0x9b5a37, 0xb5764a, 0x8a5334, 0xc08a5a],
  sand: [0xc2a878, 0xb59263, 0xcbb489, 0xbfa06e],
  concrete: [0xb9b3a4, 0xc7c0ae, 0xa9a396, 0xd0c8b4],
  glass: [0x8fa3b5, 0x9fb0bf, 0x7d94a8, 0xa8bcc9],
  industrial: [0x8b8f8b, 0x9aa0a0, 0x7f8481, 0xa39c8e],
  civic: [0xd6cdb8, 0xc9bfa6, 0xdfd8c6],
};

const ROOF = [0x8a5348, 0x6f7a5e, 0x5f6b7a, 0x8a7f6a, 0x9a9285, 0x7a5a4a];
/** Порядок совпадает с meta.roofKinds в сборке данных. */
const ROOF_SHAPES = ['flat', 'gabled', 'hipped', 'pyramidal', 'skillion', 'dome', 'round'];
const ROOF_BIG = [0x9a9285, 0x8b8378, 0x8a7f6a];

const INDUSTRIAL_KINDS = new Set(['industrial', 'warehouse', 'garage', 'garages', 'shed', 'retail']);
const CIVIC_KINDS = new Set(['church', 'civic', 'school', 'university', 'hospital']);

const bodyColor = new THREE.Color();
const roofColor = new THREE.Color();

function pick(list, rnd) {
  bodyColor.setHex(list[Math.floor(rnd() * list.length) % list.length]);
  bodyColor.multiplyScalar(0.86 + rnd() * 0.26);
  return bodyColor;
}

/** Палитра по типу и высоте: изба — дерево, девятиэтажка — бетон, башня — стекло. */
function bodyPalette(kind, height) {
  if (INDUSTRIAL_KINDS.has(kind)) return PALETTE.industrial;
  if (CIVIC_KINDS.has(kind)) return PALETTE.civic;
  if (height >= 40) return PALETTE.glass;
  if (height >= 12) return PALETTE.concrete;
  if (height >= 6) return PALETTE.sand;
  return PALETTE.house;
}

/**
 * Кубические дома: каждый дом — прямоугольный блок по габаритам контура.
 * Двенадцать треугольников на дом вместо экструзии контура — город легче
 * по памяти и по кадрам, а силуэт получается воксельный.
 */
export function buildBuildings(list, ox, oz, kinds, colliders) {
  const mb = new MeshBuilder(true);

  for (let bi = 0; bi < list.length; bi++) {
    const entry = list[bi];
    // [cx, cz, ширина, глубина, угол] в десятых долях метра и сотых градуса
    const spec = entry[0];
    if (!spec || spec.length < 5) continue;

    const height = Math.max(2.5, entry[1] / 10);
    const kind = kinds[entry[2]] || 'yes';

    let s = (entry[3] * 2654435761 + bi * 40503) >>> 0;
    const rnd = () => {
      s ^= s << 13; s >>>= 0;
      s ^= s >> 17;
      s ^= s << 5; s >>>= 0;
      return s / 4294967296;
    };

    const bcx = spec[0] / 10 + ox;
    const bcz = spec[1] / 10 + oz;
    const w0 = Math.max(1.5, spec[2] / 10);
    const d0 = Math.max(1.5, spec[3] / 10);
    const ang = (spec[4] / 100) * Math.PI / 180;
    const cos = Math.cos(ang);
    const sin = Math.sin(ang);
    // габарит повёрнутой коробки — для широкой фазы столкновений и отсечения
    const ex = Math.abs(w0 / 2 * cos) + Math.abs(d0 / 2 * sin);
    const ez = Math.abs(w0 / 2 * sin) + Math.abs(d0 / 2 * cos);
    const minx = bcx - ex, maxx = bcx + ex, minz = bcz - ez, maxz = bcz + ez;

    // пятна рукотворных моделей (часовня, колесо обозрения) рисуют свои модули
    const ccx = bcx;
    const ccz = bcz;
    // вся площадка часовни с лестницей: коробка из OSM тут лишняя
    if (Math.hypot(ccx - CHAPEL.x, ccz - CHAPEL.z) < 17) continue;
    if (Math.hypot(ccx - WHEEL.x, ccz - WHEEL.z) < 24) continue;
    if (Math.hypot(ccx - BKZ.x, ccz - BKZ.z) < 62) continue;
    if (Math.hypot(ccx - ARENA.x, ccz - ARENA.z) < 95) continue;
    // театр целиком рисует рукотворная модель, но стены должны остаться непроходимыми
    if (Math.hypot(ccx - THEATRE.x, ccz - THEATRE.z) < 56) {
      colliders.push({
        cx: bcx, cz: bcz, w: w0, d: d0, cos, sin, minx, maxx, minz, maxz,
        h: Math.max(STEP, Math.round(height / STEP) * STEP), ground: heightAt(bcx, bcz),
      });
      continue;
    }

    const w = w0;
    const d = d0;
    const cx = bcx;
    const cz = bcz;
    const h = Math.max(STEP, Math.round(height / STEP) * STEP);

    // дом стоит по средней высоте пятна, а вниз уходит цоколь на 3 м:
    // на склоне не висит в воздухе и не тонет по окна
    const gx = w / 2 * cos, gz = w / 2 * sin;
    const hx2 = d / 2 * sin, hz2 = d / 2 * cos;
    const ground = (heightAt(cx, cz) * 2
      + heightAt(cx - gx - hx2, cz - gz - hz2) + heightAt(cx + gx - hx2, cz + gz - hz2)
      + heightAt(cx - gx + hx2, cz - gz + hz2) + heightAt(cx + gx + hx2, cz + gz + hz2)) / 6;
    const foot = ground - 3;
    const info = [((entry[3] % 997) / 997) * 31.0, h, ground];
    // цвет фасада из OSM (`building:colour`), иначе палитра по типу и высоте
    const facadeHex = entry[5] | 0;
    let body;
    if (facadeHex) {
      body = bodyColor.setHex(facadeHex).multiplyScalar(0.92 + rnd() * 0.16);
    } else {
      body = pick(bodyPalette(kind, h), rnd);
    }
    boxRotInto(mb, cx, (foot + ground + h) / 2, cz, w, h + 3, d, cos, sin, body, info);

    // у больших плоских крыш (заводы, склады) серый цвет, иначе они читаются как провалы
    const big = w * d > 700;
    const roofList = big ? ROOF_BIG : ROOF;
    const roofHex = entry[6] | 0;
    if (roofHex) roofColor.setHex(roofHex);
    else roofColor.setHex(roofList[Math.floor(rnd() * roofList.length) % roofList.length]);
    roofColor.multiplyScalar(0.9 + rnd() * 0.2);
    const roofH = Math.max(0.6, Math.min(1.6, h * 0.08));
    const shape = ROOF_SHAPES[entry[4]] || 'flat';
    // 9-е поле: 1 — плоская кровля без верхнего уступа (правка по фото)
    const noTier = (entry[8] | 0) & 1;

    // крыша-плита чуть меньше коробки: читается как отдельный блок
    boxRotInto(mb, cx, ground + h + roofH / 2, cz, Math.max(1, w - 0.8), roofH, Math.max(1, d - 0.8), cos, sin, roofColor, info);

    if (shape === 'gabled' || shape === 'skillion') {
      // двускатная/односкатная: два-три уступа вдоль короткой оси
      const alongX = w >= d;
      const slope = Math.max(1.2, Math.min(3.2, (alongX ? d : w) * 0.22));
      const steps = 2;
      let y = ground + h + roofH;
      for (let step = 0; step < steps; step++) {
        const f = 1 - (step + 1) / (steps + 1);
        const sw = alongX ? w * 0.98 : w * (0.4 + f * 0.6);
        const sd = alongX ? d * (0.4 + f * 0.6) : d * 0.98;
        const sx0 = shape === 'skillion' && alongX ? w * 0.1 * (step + 1) : 0;
        const sz0 = shape === 'skillion' && !alongX ? d * 0.1 * (step + 1) : 0;
        // сдвиг уступа задан в осях дома, поэтому поворачиваем его вместе с домом
        const ox = sx0 * cos - sz0 * sin;
        const oz = sx0 * sin + sz0 * cos;
        boxRotInto(mb, cx + ox, y + slope / 2, cz + oz, Math.max(1, sw), slope, Math.max(1, sd), cos, sin, roofColor, info);
        y += slope;
      }
    } else if (shape === 'hipped' || shape === 'pyramidal' || shape === 'dome' || shape === 'round') {
      // шатёр/купол: ступенчатая пирамида, у купола шаги мелкие и их больше
      const steps = shape === 'pyramidal' ? 2 : 3;
      const stepH = Math.max(0.9, Math.min(2.6, h * 0.12));
      let sw = w * 0.92, sd = d * 0.92, y = ground + h + roofH;
      for (let step = 0; step < steps; step++) {
        sw *= 0.68;
        sd *= 0.68;
        if (sw < 1.2 || sd < 1.2) break;
        boxRotInto(mb, cx, y + stepH / 2, cz, sw, stepH, sd, cos, sin, roofColor, info);
        y += stepH;
      }
    } else if (h <= 12 && w <= 20 && d <= 20) {
      // плоская кровля у малого дома всё равно читается лучше со ступенькой
      const stepH = Math.max(0.8, Math.min(1.6, h * 0.18));
      const steps = h <= 6 ? 1 : 2;
      let sw = w, sd = d, y = ground + h + roofH;
      for (let step = 0; step < steps; step++) {
        sw *= 0.74;
        sd *= 0.74;
        if (sw < 1.6 || sd < 1.6) break;
        boxRotInto(mb, cx, y + stepH / 2, cz, sw, stepH, sd, cos, sin, roofColor, info);
        y += stepH;
      }
    }

    // высокие дома получают второй уступ — силуэт становится ступенчатым
    if (!noTier && shape === 'flat' && h >= 15 && w > 12 && d > 12) {
      const h2 = h + STEP * (1 + Math.floor(rnd() * 3));
      const upper = body.clone().multiplyScalar(1.04);
      boxRotInto(mb, cx, ground + (h + h2) / 2, cz, w * 0.62, h2 - h, d * 0.62, cos, sin, upper, [info[0], h2, ground]);
      boxRotInto(mb, cx, ground + h2 + roofH / 2, cz, Math.max(1, w * 0.62 - 0.8), roofH,
        Math.max(1, d * 0.62 - 0.8), cos, sin, roofColor, [info[0], h2, ground]);
    }

    colliders.push({ cx, cz, w, d, cos, sin, minx, maxx, minz, maxz, h, ground });
  }

  const mesh = new THREE.Mesh(mb.geometry(), BUILDING_MAT);
  mesh.frustumCulled = true;
  mesh.name = 'buildings';
  return mesh;
}
