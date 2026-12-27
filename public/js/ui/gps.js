/**
 * Геолокация: настоящее место человека переводим в координаты мира,
 * чтобы показать его на карте и дойти до него по улицам.
 */
import { latLonToWorld, worldToLatLon } from '../core/geo.js';

// границы собранных данных (data/meta.json → map)
const AREA = { minX: -13400, maxX: 10710, minZ: -11820, maxZ: 10760 };

export const inCity = (x, z) => x > AREA.minX && x < AREA.maxX && z > AREA.minZ && z < AREA.maxZ;

export class Gps {
  constructor({ onChange = () => {}, onStatus = () => {} } = {}) {
    this.onChange = onChange;
    this.onStatus = onStatus;
    this.fix = null;
    this.error = null;
    this.watchId = null;
  }

  get available() {
    return !!navigator.geolocation;
  }

  start() {
    if (!this.available) {
      this.onStatus('браузер не умеет геолокацию');
      return;
    }
    if (this.watchId !== null) return;
    this.watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const { latitude: lat, longitude: lon, accuracy } = pos.coords;
        const [x, z] = latLonToWorld(lat, lon);
        this.error = null;
        this.fix = { x, z, lat, lon, accuracy, at: pos.timestamp || Date.now(), inCity: inCity(x, z) };
        this.onChange(this.fix);
      },
      (err) => {
        const denied = err.code === 1;
        this.error = denied
          ? 'нет разрешения: нажмите замок в адресной строке → «Геолокация: разрешить», затем «Искать заново»'
          : 'браузер не смог определить место — попробуйте ещё раз на улице';
        this.onStatus(this.error);
      },
      { enableHighAccuracy: true, maximumAge: 4000, timeout: 20000 },
    );
  }

  stop() {
    if (this.watchId !== null) navigator.geolocation.clearWatch(this.watchId);
    this.watchId = null;
  }

  /** Куда указывает фикс словами: координаты и точность. */
  describe() {
    if (!this.fix) return null;
    const f = this.fix;
    const ns = f.lat >= 0 ? 'N' : 'S';
    const ew = f.lon >= 0 ? 'E' : 'W';
    const coord = `${Math.abs(f.lat).toFixed(5)}°${ns} ${Math.abs(f.lon).toFixed(5)}°${ew}`;
    return { coord, accuracy: Math.round(f.accuracy), inCity: f.inCity };
  }

  /** Точка карты, если нужно показать её как «я тут» на обзорной карте. */
  toLatLon(x, z) {
    return worldToLatLon(x, z);
  }
}
