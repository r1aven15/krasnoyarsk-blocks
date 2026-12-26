/**
 * Телефонные мелочи, без которых играть неудобно: полноэкранный режим,
 * блокировка альбома и подсказка «поверните телефон», пока экран вертикальный.
 */

const ROTATE_HTML = `
  <div class="rot-icon"><i></i></div>
  <b>Поверните телефон</b>
  <span>горизонтально — обзор шире, джойстик под большим пальцем</span>
  <small>играть можно и так, но в альбоме удобнее</small>
`;

let rotateEl = null;
let dismissed = false;

function isPortrait() {
  const mq = window.matchMedia('(orientation: portrait)');
  if (mq.matches) return true;
  return window.innerHeight > window.innerWidth;
}

function syncRotate() {
  if (!rotateEl) return;
  const show = !dismissed && isPortrait() && document.body.classList.contains('playing');
  rotateEl.classList.toggle('shown', show);
}

export async function goFullscreen() {
  if (document.fullscreenElement || document.webkitFullscreenElement) return;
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
    /* iOS и Firefox не умеют — просто играем как есть */
  }
  return true;
}

export function setupMobile() {
  rotateEl = document.createElement('div');
  rotateEl.id = 'rotate';
  rotateEl.innerHTML = ROTATE_HTML;
  rotateEl.addEventListener('pointerdown', () => {
    dismissed = true;
    syncRotate();
  });
  document.body.append(rotateEl);

  window.addEventListener('orientationchange', () => setTimeout(syncRotate, 120));
  window.addEventListener('resize', syncRotate);
  const mq = window.matchMedia('(orientation: portrait)');
  mq.addEventListener?.('change', syncRotate);

  return { syncRotate, goFullscreen };
}

export const syncRotateHint = syncRotate;
