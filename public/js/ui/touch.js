/**
 * Сенсорное управление: плавающий джойстик слева, обзор свайпом по экрану,
 * кнопки прыжка, бега, полёта, полного экрана и панелей справа.
 */

export function detectTouch() {
  const forced = new URLSearchParams(location.search).get('touch');
  if (forced === '0') return false;
  if (forced === '1') return true;
  const coarse = window.matchMedia('(pointer: coarse)').matches;
  const fine = window.matchMedia('(pointer: fine)').matches;
  if (coarse && !fine) return true;
  return !fine && (navigator.maxTouchPoints || 0) > 0;
}

import { goFullscreen } from './mobile.js';

const LOOK_SPEED = 1.7;
// палец, ушедший за кольцо джойстика, включает бег: на телефоне это привычнее кнопки
const RUN_AT = 1.3;

function buzz(ms) {
  try { navigator.vibrate?.(ms); } catch { /* на iOS вибрации нет */ }
}

/** Захват указателя не критичен: если палец уже ушёл, браузер бросает исключение. */
function capture(el, id) {
  try {
    el?.setPointerCapture?.(id);
  } catch { /* указателя уже нет */ }
}
const STICK_RADIUS = 58;

function div(className, html) {
  const el = document.createElement('div');
  el.className = className;
  if (html) el.innerHTML = html;
  return el;
}

export class TouchControls {
  constructor({ player, ui, canvas, onAction = () => {} }) {
    this.player = player;
    this.ui = ui;
    this.canvas = canvas;
    this.onAction = onAction;
    this.root = document.getElementById('touch');
    this.stickZone = div('tc-zone tc-left');
    this.stick = div('tc-stick', '<i></i>');
    this.knob = this.stick.firstElementChild;
    this.actions = div('tc-actions');
    this.top = div('tc-top');
    this.tip = div('tc-tip', 'слева — идти · справа — осмотреться');
    this.root.append(this.stickZone, this.stick, this.actions, this.top, this.tip);

    this.stickPointer = null;
    this.lookPointer = null;
    this.lookX = 0;
    this.lookY = 0;
    this.run = false;
    this.stickRun = false;
    this.keepAwake();
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') this.keepAwake();
    });
    document.addEventListener('gesturestart', (e) => e.preventDefault());
    document.addEventListener('dblclick', (e) => e.preventDefault(), { passive: false });
    // тап по кнопке открывает панель, и синтетический click того же тапа
    // попадает уже в неё (кнопка «Закрыть» под пальцем) — гасим его
    this.swallowUntil = 0;
    window.addEventListener('click', (e) => {
      if (performance.now() < this.swallowUntil) {
        e.stopPropagation();
        e.preventDefault();
      }
    }, true);

    this._buildButtons();
    this._bindStick();
    this._bindLook();

    player.touchMode = true;
    this.stick.classList.add('idle');
    this.root.classList.remove('hidden');
    setTimeout(() => this.tip.classList.add('fade'), 6000);
  }

  _button(label, hint, action, size = '') {
    const btn = div(`tc-btn ${size}`.trim(), `${label}${hint ? `<small>${hint}</small>` : ''}`);
    btn.dataset.action = action;
    btn.addEventListener('contextmenu', (e) => e.preventDefault());
    return btn;
  }

  _buildButtons() {
    this.btnRun = this._button('»', 'бег', 'run');
    this.btnJump = this._button('↑', 'прыжок', 'jump', 'big');
    this.btnFly = this._button('✈', 'полёт', 'fly');
    this.btnDown = this._button('↓', 'вниз', 'down');
    this.btnDown.classList.add('hidden');
    this.actions.append(this.btnRun, this.btnJump, this.btnFly, this.btnDown);

    this.btnMenu = this._button('☰', '', 'menu', 'small');
    this.btnMap = this._button('▦', '', 'map', 'small');
    this.btnTeleport = this._button('⇱', '', 'teleport', 'small');
    this.btnFull = this._button('<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>', '', 'fullscreen', 'small');
    this.top.append(this.btnMenu, this.btnMap, this.btnTeleport, this.btnFull);
    this.btnFull.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (this.blocked()) return;
      goFullscreen();
    });

    for (const btn of [this.btnRun, this.btnJump, this.btnFly, this.btnDown]) {
      this._bindHold(btn);
    }
    for (const btn of [this.btnMenu, this.btnMap, this.btnTeleport]) {
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        if (this.blocked()) return;
        this.swallowUntil = performance.now() + 400;
        this.onAction(btn.dataset.action);
      });
    }
  }

  _bindHold(btn) {
    const action = btn.dataset.action;
    const press = (e) => {
      e.preventDefault();
      if (this.blocked()) return;
      capture(btn, e.pointerId);
      if (action === 'jump') {
        btn.classList.add('on');
        this.player.virtual.jump = true;
        buzz(12);
      } else if (action === 'down') {
        btn.classList.add('on');
        this.player.virtual.down = true;
      } else if (action === 'run') {
        this.run = !this.run;
        this.player.virtual.run = this.run;
        btn.classList.toggle('on', this.run);
        buzz(8);
      } else if (action === 'fly') {
        this.setFlying(!this.player.flying);
      }
    };
    const release = (e) => {
      if (action === 'jump') {
        this.player.virtual.jump = false;
        btn.classList.remove('on');
      } else if (action === 'down') {
        this.player.virtual.down = false;
        btn.classList.remove('on');
      }
    };
    btn.addEventListener('pointerdown', press);
    btn.addEventListener('pointerup', release);
    btn.addEventListener('pointercancel', release);
    btn.addEventListener('pointerleave', release);
  }

  setFlying(fly) {
    const p = this.player;
    p.flying = fly;
    p.vel.set(0, 0, 0);
    if (fly) p.pos.y = Math.max(p.pos.y, 12);
    this.btnFly.classList.toggle('on', fly);
    this.btnDown.classList.toggle('hidden', !fly);
    if (!fly) p.virtual.down = false;
  }

  _bindStick() {
    const zone = this.stickZone;
    const place = (x, y) => {
      this.stick.style.left = `${x}px`;
      this.stick.style.top = `${y}px`;
    };
    zone.addEventListener('pointerdown', (e) => {
      if (this.blocked() || this.stickPointer !== null) return;
      e.preventDefault();
      this.stickPointer = e.pointerId;
      capture(zone, e.pointerId);
      this.stick.classList.remove('hidden', 'idle');
      this.stickOrigin = { x: e.clientX, y: e.clientY };
      place(e.clientX, e.clientY);
      this._moveKnob(0, 0);
    });
    zone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.stickPointer) return;
      e.preventDefault();
      const dx = e.clientX - this.stickOrigin.x;
      const dy = e.clientY - this.stickOrigin.y;
      const len = Math.hypot(dx, dy);
      const k = len > STICK_RADIUS ? STICK_RADIUS / len : 1;
      this._moveKnob(dx * k, dy * k);
      const side = (dx * k) / STICK_RADIUS;
      const fwd = (-dy * k) / STICK_RADIUS;
      this.player.virtual.side = side;
      this.player.virtual.fwd = fwd;
      // бег — только если палец ушёл за кольцо джойстика, а не просто до края
      const pushRun = Math.hypot(dx, dy) / STICK_RADIUS >= RUN_AT;
      if (pushRun !== this.stickRun) {
        this.stickRun = pushRun;
        if (pushRun) buzz(8);
        this.player.virtual.run = this.run || pushRun;
        this.btnRun.classList.toggle('on', this.player.virtual.run);
      }
    });
    const end = (e) => {
      if (e.pointerId !== this.stickPointer) return;
      this.stickPointer = null;
      this.stick.classList.remove('hidden');
      this.stick.classList.add('idle');
      this.stick.style.left = '';
      this.stick.style.top = '';
      this.stickRun = false;
      this.player.virtual.side = 0;
      this.player.virtual.fwd = 0;
      this.player.virtual.run = this.run;
      this.btnRun.classList.toggle('on', this.run);
    };
    zone.addEventListener('pointerup', end);
    zone.addEventListener('pointercancel', end);
  }

  /** Экран не должен гаснуть, пока человек гуляет: на телефоне это бесит. */
  async keepAwake() {
    try {
      this.wakeLock = await navigator.wakeLock?.request('screen');
    } catch { /* не поддерживается или запрещено */ }
  }

  _moveKnob(dx, dy) {
    this.knob.style.transform = `translate(${dx}px, ${dy}px)`;
  }

  _bindLook() {
    const canvas = this.canvas;
    canvas.addEventListener('pointerdown', (e) => {
      if (this.blocked()) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (this.lookPointer !== null) return;
      this.lookPointer = e.pointerId;
      this.lookX = e.clientX;
      this.lookY = e.clientY;
      capture(canvas, e.pointerId);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.lookPointer) return;
      e.preventDefault();
      const dx = e.clientX - this.lookX;
      const dy = e.clientY - this.lookY;
      this.lookX = e.clientX;
      this.lookY = e.clientY;
      this.player.lookBy(dx, dy, LOOK_SPEED);
    });
    const end = (e) => {
      if (e.pointerId === this.lookPointer) this.lookPointer = null;
    };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
  }

  blocked() {
    for (const id of ['loading', 'menu', 'map', 'teleport', 'route', 'gps', 'settings', 'help', 'request']) {
      if (this.ui.isOpen(id)) {
        this.releaseAll();
        return true;
      }
    }
    return false;
  }

  releaseAll() {
    this.player.resetInput();
    this.stickPointer = null;
    this.lookPointer = null;
    this.stick.classList.add('hidden');
  }

  hide() {
    this.releaseAll();
    this.root.classList.add('hidden');
  }

  show() {
    this.root.classList.remove('hidden');
  }

  syncFlying() {
    this.btnFly.classList.toggle('on', this.player.flying);
    this.btnDown.classList.toggle('hidden', !this.player.flying);
  }
}
