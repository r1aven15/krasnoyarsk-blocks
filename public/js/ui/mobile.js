/**
 * Телефонные мелочи: полноэкранный режим с блокировкой альбома и подсказка
 * «поверните телефон» (#rotate в index.html), которую можно убрать тапом.
 */

export async function goFullscreen() {
  if (document.fullscreenElement || document.webkitFullscreenElement) return true;
  const el = document.documentElement;
  try {
    if (el.requestFullscreen) await el.requestFullscreen({ navigationUI: 'hide' });
    else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen();
  } catch (e) {
    return false;
  }
  try {
    await screen.orientation?.lock?.('landscape');
  } catch (e) {
    /* iOS и Firefox не умеют блокировать ориентацию — играем как есть */
  }
  return true;
}

let hint = null;

export function resetHint() {
  if (hint && window.innerHeight <= window.innerWidth) hint.classList.remove('dismissed');
}

/** Подсказка живёт в разметке и показывается CSS в портрете; тап её убирает. */
export function setupMobile() {
  hint = document.getElementById('rotate');
  if (!hint) return;
  hint.addEventListener('pointerdown', () => hint.classList.add('dismissed'));
  window.addEventListener('orientationchange', () => setTimeout(resetHint, 200));
}

export const syncRotateHint = resetHint;
