/**
 * Маска воды из water.js. Нужна всем слоям, которые не должны лежать на реке:
 * дублям проезжей части без bridge=yes, газонам и опорам мостов.
 */
let mask = null;

export function setWaterMask(fn) { mask = fn; }

export const hasWaterMask = () => !!mask;

export function isWater(x, z) {
  return mask ? mask(x, z) : false;
}
