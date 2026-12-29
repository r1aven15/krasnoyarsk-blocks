import * as THREE from 'three';
import { env, makeSkyMaterial, sharedUniforms } from '../core/materials.js';
import { clamp, smoothstep } from '../core/geo.js';

const DAY_SKY = new THREE.Color(0x9dc0e8);
const NIGHT_SKY = new THREE.Color(0x111e30);
const DAY_GROUND = new THREE.Color(0x40453c);
const NIGHT_GROUND = new THREE.Color(0x0a0f14);
const DAY_FOG = new THREE.Color(0xbdd2e2);
const NIGHT_FOG = new THREE.Color(0x0a1220);
const SUN_LOW = new THREE.Color(0xff7b34);
const SUN_HIGH = new THREE.Color(0xfff4e2);
const MOON = new THREE.Color(0x93a9c8);
const DAY_ZENITH = new THREE.Color(0x2f6ea8);
const NIGHT_ZENITH = new THREE.Color(0x081120);

export class Sky {
  constructor(scene) {
    this.scene = scene;
    this.time = 10.5;
    this.speed = 60;      // игровых минут в реальную секунду
    this.paused = false;

    this.material = makeSkyMaterial();
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(5000, 32, 20), this.material);
    this.dome.frustumCulled = false;
    this.dome.renderOrder = -10;
    scene.add(this.dome);

    this.hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1.6);
    this.sun = new THREE.DirectionalLight(0xffffff, 8);
    this.sun.position.set(0.4, 1, 0.3);
    scene.add(this.hemi, this.sun, this.sun.target);

    scene.fog = new THREE.FogExp2(DAY_FOG.getHex(), env.fogDensity);
    this._apply();
  }

  setTime(hours) {
    this.time = ((hours % 24) + 24) % 24;
    this._apply();
  }

  addHours(dh) {
    this.setTime(this.time + dh);
  }

  update(dt) {
    if (!this.paused) {
      this.time = (this.time + (dt * this.speed) / 3600) % 24;
      this._apply();
    }
  }

  _apply() {
    const ang = ((this.time - 6) / 12) * Math.PI;
    const dir = env.sunDir.set(Math.cos(ang), Math.sin(ang), 0.42).normalize();
    const e = dir.y;
    const day = smoothstep(-0.10, 0.20, e);
    const night = 1 - day;
    const horizon = Math.exp(-Math.pow((e - 0.03) / 0.13, 2));

    const sunCol = SUN_LOW.clone().lerp(SUN_HIGH, smoothstep(0.02, 0.42, e));
    env.sunColor.copy(sunCol).multiplyScalar(day * 3.1 + night * 0.22);
    if (night > 0.6) env.sunColor.lerp(MOON, (night - 0.6) * 1.6).multiplyScalar(0.9);

    env.skyColor.copy(NIGHT_SKY).lerp(DAY_SKY, day);
    env.groundColor.copy(NIGHT_GROUND).lerp(DAY_GROUND, day);
    env.fogColor.copy(NIGHT_FOG).lerp(DAY_FOG, day);
    env.fogColor.lerp(new THREE.Color(0xff9d63), horizon * 0.45 * day);
    env.night = night;
    env.time = this.time;
    sharedUniforms.uNight.value = night;
    sharedUniforms.uFogDensity.value = env.fogDensity;

    const u = this.material.uniforms;
    u.uZenith.value.copy(NIGHT_ZENITH).lerp(DAY_ZENITH, day);
    u.uHorizon.value.copy(env.fogColor);

    this.hemi.color.copy(env.skyColor);
    this.hemi.groundColor.copy(env.groundColor);
    this.hemi.intensity = 0.55 * Math.PI;

    const sunPower = day * 3.1 + night * 0.1;
    this.sun.color.copy(env.sunColor).multiplyScalar(1 / Math.max(0.001, sunPower));
    this.sun.intensity = sunPower * Math.PI;
    this.sun.position.copy(dir).multiplyScalar(400);

    this.scene.fog.color.copy(env.fogColor);
    this.scene.fog.density = env.fogDensity;

    // ночью туман плотнее, днём прозрачнее
    this.scene.fog.density = env.fogDensity * (1 + night * 0.5);
  }

  get clock() {
    const h = Math.floor(this.time);
    const m = Math.floor((this.time - h) * 60);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }

  get phase() {
    const e = env.sunDir.y;
    if (e > 0.35) return 'день';
    if (e > 0.08) return this.time < 12 ? 'утро' : 'вечер';
    if (e > -0.05) return this.time < 12 ? 'рассвет' : 'закат';
    return 'ночь';
  }
}

export const skyClamp = clamp;
