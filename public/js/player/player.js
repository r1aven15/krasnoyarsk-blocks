import * as THREE from 'three';
import { clamp } from '../core/geo.js';
import { heightAt } from '../core/terrain.js';

const EYE_STAND = 1.72;
const EYE_CROUCH = 1.05;

/** Фокус в поле ввода: событие клавиатуры принадлежит тексту, а не игре. */
function isTyping(target) {
  if (!target || !target.tagName) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || !!target.isContentEditable;
}

export class Player {
  constructor(camera, world, dom) {
    this.camera = camera;
    this.world = world;
    this.dom = dom;

    this.pos = new THREE.Vector3(0, EYE_STAND, 0);
    this.vel = new THREE.Vector3();
    this.yaw = 0;
    this.pitch = 0;
    this.flying = false;
    this.onGround = true;
    this.crouch = false;
    this.flySpeed = 55;
    this.walkSpeed = 3.6;
    this.runSpeed = 9.5;
    this.sensitivity = 1;
    this.enabled = false;
    this.locked = false;
    this.touchMode = false;
    this.keys = new Set();
    // виртуальные оси для сенсорного управления: -1..1
    this.virtual = { fwd: 0, side: 0, run: false, jump: false, down: false };
    this.bob = 0;
    this.speed = 0;
    this.eye = EYE_STAND;

    this._onMouseMove = this._onMouseMove.bind(this);
    this._onKeyDown = this._onKeyDown.bind(this);
    this._onKeyUp = this._onKeyUp.bind(this);
    this._onWheel = this._onWheel.bind(this);
    this._onLockChange = this._onLockChange.bind(this);

    document.addEventListener('mousemove', this._onMouseMove);
    document.addEventListener('keydown', this._onKeyDown);
    document.addEventListener('keyup', this._onKeyUp);
    document.addEventListener('wheel', this._onWheel, { passive: false });
    document.addEventListener('pointerlockchange', this._onLockChange);
    document.addEventListener('mousedown', (e) => {
      if (e.button !== 0 || !this.enabled || this.locked) return;
      // клик по диалогу или карте не должен забирать курсор в pointer lock
      if (e.target.closest?.('.overlay')) return;
      this.lock();
    });
  }

  lock() {
    if (this.touchMode || !this.dom.requestPointerLock) return;
    try {
      const p = this.dom.requestPointerLock();
      if (p && p.catch) p.catch(() => {});
    } catch (e) { /* браузер может запретить захват без клика */ }
  }

  unlock() {
    if (document.pointerLockElement) document.exitPointerLock();
  }

  _onLockChange() {
    this.locked = document.pointerLockElement === this.dom;
    if (this.onLockChange) this.onLockChange(this.locked);
  }

  _onMouseMove(e) {
    if (!this.locked) return;
    this.lookBy(e.movementX, e.movementY);
  }

  /** Поворот взгляда на смещение в пикселях (мышь или палец). */
  lookBy(dx, dy, mult = 1) {
    const k = 0.0022 * this.sensitivity * mult;
    this.yaw -= dx * k;
    this.pitch = clamp(this.pitch - dy * k, -1.5, 1.5);
  }

  _onWheel(e) {
    if (!this.enabled || !this.flying) return;
    e.preventDefault();
    const factor = e.deltaY > 0 ? 1 / 1.18 : 1.18;
    this.flySpeed = clamp(this.flySpeed * factor, 6, 500);
  }

  _onKeyDown(e) {
    // в поле ввода клавиши печатают, а не двигают героя: пробел должен вставляться
    if (isTyping(e.target)) return;
    if (e.code === 'Space') e.preventDefault();
    this.keys.add(e.code);
    if (e.code === 'KeyC') this.crouch = !this.crouch;
  }

  _onKeyUp(e) {
    this.keys.delete(e.code);
  }

  setPosition(x, z, yaw = this.yaw) {
    this.pos.set(x, heightAt(x, z) + EYE_STAND, z);
    this.vel.set(0, 0, 0);
    this.yaw = yaw;
    this.pitch = 0;
    this.flying = false;
    this.resetInput();
  }

  resetInput() {
    this.virtual.fwd = 0;
    this.virtual.side = 0;
    this.virtual.jump = false;
    this.virtual.down = false;
  }

  _groundHeight() {
    // на мосту стоим на настиле, иначе — на земле по рельефу
    const deck = this.world.bridgeDeckAt(this.pos.x, this.pos.z);
    return deck === null ? heightAt(this.pos.x, this.pos.z) : deck;
  }

  update(dt) {
    dt = Math.min(dt, 0.05);
    if (!this.enabled) return;

    const k = this.keys;
    const v = this.virtual;
    let ix = v.side;
    let iz = v.fwd;
    if (k.has('KeyW') || k.has('ArrowUp')) iz += 1;
    if (k.has('KeyS') || k.has('ArrowDown')) iz -= 1;
    if (k.has('KeyD') || k.has('ArrowRight')) ix += 1;
    if (k.has('KeyA') || k.has('ArrowLeft')) ix -= 1;
    ix = clamp(ix, -1, 1);
    iz = clamp(iz, -1, 1);
    const running = v.run || k.has('ShiftLeft') || k.has('ShiftRight');

    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);

    if (this.flying) {
      const cp = Math.cos(this.pitch);
      const fx = -sinY * cp, fy = Math.sin(this.pitch), fz = -cosY * cp;
      const rx = cosY, rz = -sinY;
      let mx = fx * iz + rx * ix;
      let my = fy * iz;
      let mz = fz * iz + rz * ix;
      const len = Math.hypot(mx, my, mz);
      if (len > 0.001) { mx /= len; my /= len; mz /= len; }
      const sp = this.flySpeed * (running ? 3 : 1);
      this.vel.set(mx * sp, my * sp, mz * sp);
      this.pos.addScaledVector(this.vel, dt);
      if (k.has('Space') || v.jump) this.pos.y += sp * dt;
      if (k.has('ControlLeft') || v.down) this.pos.y -= sp * dt;
      this.pos.y = Math.max(this.pos.y, heightAt(this.pos.x, this.pos.z) + 1.0);
      this.speed = this.vel.length();
      this._applyCamera(0);
      return;
    }

    // на телефоне джойстик аналоговый: чуть отклонён — идём медленно,
    // а не «в пол» с первого миллиметра
    const push = Math.min(1, Math.hypot(ix, iz));
    const targetSpeed = (this.crouch ? 1.7 : (running ? this.runSpeed : this.walkSpeed)) * push;
    const wantX = (-sinY * iz + cosY * ix);
    const wantZ = (-cosY * iz - sinY * ix);
    let wl = Math.hypot(wantX, wantZ);
    const dirX = wl > 0.001 ? wantX / wl : 0;
    const dirZ = wl > 0.001 ? wantZ / wl : 0;

    const accel = this.onGround ? 42 : 12;
    const targetVX = dirX * targetSpeed;
    const targetVZ = dirZ * targetSpeed;
    this.vel.x += (targetVX - this.vel.x) * Math.min(1, accel * dt);
    this.vel.z += (targetVZ - this.vel.z) * Math.min(1, accel * dt);
    if (this.onGround && wl < 0.001) {
      this.vel.x *= Math.max(0, 1 - 12 * dt);
      this.vel.z *= Math.max(0, 1 - 12 * dt);
    }

    if ((k.has('Space') || v.jump) && this.onGround) {
      this.vel.y = 7.0;
      this.onGround = false;
      v.jump = false;
    }
    this.vel.y -= 24 * dt;

    const prevX = this.pos.x;
    const prevZ = this.pos.z;

    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;
    this.pos.y += this.vel.y * dt;

    this._collide(prevX, prevZ);

    const ground = this._groundHeight() + (this.crouch ? EYE_CROUCH : EYE_STAND);
    if (this.pos.y <= ground) {
      this.pos.y = ground;
      this.vel.y = 0;
      this.onGround = true;
    } else {
      this.onGround = false;
    }

    this.speed = Math.hypot(this.vel.x, this.vel.z);
    if (this.onGround && this.speed > 0.4) {
      this.bob += dt * (2.2 + this.speed * 0.75);
    }
    const bobY = this.onGround ? Math.sin(this.bob) * Math.min(0.055, this.speed * 0.007) : 0;
    this._applyCamera(bobY);
  }

  _applyCamera(bobY) {
    this.camera.position.set(this.pos.x, this.pos.y + bobY, this.pos.z);
    this.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
  }

  _collide(prevX, prevZ) {
    const r = 0.42;
    const buildings = this.world.queryBuildings(this.pos.x, this.pos.z, 2.2);
    for (const b of buildings) {
      if (b.h < 2.2) continue;
      const hx = b.w / 2;
      const hz = b.d / 2;
      // в осях дома коробка снова прямая — считаем ближайшую точку там
      const dx = this.pos.x - b.cx;
      const dz = this.pos.z - b.cz;
      const lx = dx * b.cos + dz * b.sin;
      const lz = -dx * b.sin + dz * b.cos;
      const inside = Math.abs(lx) < hx && Math.abs(lz) < hz;
      let nx = 0, nz = 0, push = 0;
      if (inside) {
        // внутри: выдавливаем через ближайшую стену
        const toX = hx - Math.abs(lx);
        const toZ = hz - Math.abs(lz);
        if (toX < toZ) { nx = Math.sign(lx) || 1; push = toX + r; } else { nz = Math.sign(lz) || 1; push = toZ + r; }
      } else {
        const qx = clamp(lx, -hx, hx);
        const qz = clamp(lz, -hz, hz);
        const ox = lx - qx;
        const oz = lz - qz;
        const d2 = Math.hypot(ox, oz);
        if (d2 > r) continue;
        if (d2 < 1e-4) { nx = 1; push = r; } else { nx = ox / d2; nz = oz / d2; push = r - d2; }
      }
      // нормаль обратно в мировые оси
      const wx = nx * b.cos - nz * b.sin;
      const wz = nx * b.sin + nz * b.cos;
      this.pos.x += wx * push;
      this.pos.z += wz * push;
    }

    // вода: нельзя зайти, кроме мостов
    if (this.world.isWater(this.pos.x, this.pos.z) && !this.world.isOnBridge(this.pos.x, this.pos.z)) {
      const wasWater = this.world.isWater(prevX, prevZ);
      if (!wasWater) {
        this.pos.x = prevX;
        this.pos.z = prevZ;
        this.vel.x *= 0.2;
        this.vel.z *= 0.2;
      }
    }
  }
}
