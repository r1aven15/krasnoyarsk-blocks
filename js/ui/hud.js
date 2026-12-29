import { latLonToWorld, formatCoord } from '../core/geo.js';

export const TELEPORTS = [
  ['Площадь Мира', 56.0136, 92.8724, 'сердце центра, проспект Мира'],
  ['Красная площадь', 56.0091, 92.8723, 'БКЗ и театр оперы и балета'],
  ['Стрелка', 56.0075, 92.8755, 'слияние Качи и Енисея'],
  ['Коммунальный мост', 56.0092, 92.8840, 'главный мост через Енисей'],
  ['Остров Татышев', 56.0110, 92.9080, 'парк на острове'],
  ['Остров Отдыха', 56.0180, 92.8960, 'Центральный стадион'],
  ['Николаевская сопка', 56.0320, 92.8580, 'вид на город'],
  ['Караульная гора', 56.0146, 92.8732, 'часовня Параскевы Пятницы'],
  ['Академгородок', 55.9945, 92.7780, 'научный центр'],
  ['Студгородок', 56.0035, 92.7730, 'кампусы у Енисея'],
  ['Ж/д вокзал', 56.0155, 92.8850, 'Красноярск-Пассажирский'],
  ['Столбы', 55.9480, 92.7050, 'заповедник, скалы'],
  ['Бобровый лог', 55.9400, 92.7900, 'фанпарк'],
  ['Красноярская ГЭС', 55.9333, 92.7500, 'плотина и судоподъёмник'],
  ['Северный', 56.0790, 92.9130, 'север города'],
  ['Солнечный', 56.0880, 92.9480, 'новые микрорайоны'],
  ['Взлётка', 56.0700, 92.8780, 'микрорайон'],
  ['Покровка', 56.02813, 92.87302, 'высокий левый берег, вид на Енисей'],
];

const $ = (id) => document.getElementById(id);

export class UI {
  constructor(meta) {
    this.meta = meta;
    this.el = {
      loading: $('loading'),
      loadbar: $('loadbar'),
      loadtext: $('loadtext'),
      loadpct: $('loadpct'),
      tip: $('tip'),
      enter: $('enter'),
      hud: $('hud'),
      street: $('street'),
      coords: $('coords'),
      clock: $('clock'),
      daystate: $('daystate'),
      fps: $('fps'),
      speed: $('speed'),
      menu: $('menu'),
      menustat: $('menustat'),
      teleport: $('teleport'),
      tpList: $('tp-list'),
      settings: $('settings'),
      map: $('map'),
      route: $('route'),
      gps: $('gps'),
      help: $('help'),
      hintbar: $('hintbar'),
      mmlabel: $('mmlabel'),
    };
    this.tips = [
      'Совет: нажмите <kbd>H</kbd>, чтобы увидеть всё управление',
      'Совет: <kbd>T</kbd> — телепорт к любому району Красноярска',
      'Совет: <kbd>M</kbd> открывает карту города, клик по ней — телепорт',
      'Совет: <kbd>F</kbd> включает полёт — удобно осматривать город сверху',
      'Совет: <kbd>[</kbd> и <kbd>]</kbd> меняют время суток, ночью горят окна',
      'Совет: масштаб 1:1 — расстояние до домов и ширина улиц настоящие',
    ];
    this._tipIndex = 0;
    this._tipTimer = setInterval(() => {
      this._tipIndex = (this._tipIndex + 1) % this.tips.length;
      if (this.el.tip) this.el.tip.innerHTML = this.tips[this._tipIndex];
    }, 4200);

    this.onTeleport = null;
    this.onSetting = null;
    this.onResume = null;
    this.onMapClose = null;
    this.onMapOpen = null;
    this.onRequest = null;
    this.onClose = null;

    this._buildTeleports();
    this._bind();
  }

  _buildTeleports() {
    const list = this.el.tpList;
    for (const [name, lat, lon, desc] of TELEPORTS) {
      const [x, z] = latLonToWorld(lat, lon);
      const btn = document.createElement('button');
      btn.innerHTML = `${name}<small>${desc}</small>`;
      btn.addEventListener('click', () => {
        this.hide('teleport');
        if (this.onTeleport) this.onTeleport(x, z, name);
      });
      list.appendChild(btn);
    }
  }

  _bind() {
    document.querySelectorAll('[data-close]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.hide(btn.dataset.close);
        if (this.onClose) this.onClose(btn.dataset.close);
      });
    });
    $('resume').addEventListener('click', () => {
      this.hide('menu');
      if (this.onResume) this.onResume();
    });
    $('btn-teleport').addEventListener('click', () => { this.hide('menu'); this.show('teleport'); });
    $('btn-map').addEventListener('click', () => { this.hide('menu'); if (this.onMapOpen) this.onMapOpen(); });
    $('btn-help').addEventListener('click', () => { this.hide('menu'); this.show('help'); });
    $('btn-settings').addEventListener('click', () => { this.hide('menu'); this.show('settings'); });
    $('btn-request').addEventListener('click', () => {
      this.hide('menu');
      if (this.onRequest) this.onRequest();
    });

    const bindSlider = (id, out, fmt, cb) => {
      const input = $(id);
      const output = $(out);
      const update = () => {
        output.textContent = fmt(Number(input.value));
        if (this.onSetting) this.onSetting(id, Number(input.value));
      };
      input.addEventListener('input', update);
      return { input, update };
    };
    this.sliders = {
      's-dist': bindSlider('s-dist', 'o-dist', (v) => `${(v / 1000).toFixed(1)} км`),
      's-trees': bindSlider('s-trees', 'o-trees', (v) => `${v}%`),
      's-fov': bindSlider('s-fov', 'o-fov', (v) => `${v}°`),
      's-sens': bindSlider('s-sens', 'o-sens', (v) => `${v}%`),
      's-cars': bindSlider('s-cars', 'o-cars', (v) => (v ? `${v}%` : 'выкл')),
      's-time': bindSlider('s-time', 'o-time', (v) => `${v}×`),
    };
  }

  initSlider(id, value) {
    const s = this.sliders[id];
    if (!s) return;
    s.input.value = String(value);
    s.input.dispatchEvent(new Event('input'));
  }

  setSlider(id, value) {
    const s = this.sliders[id];
    if (!s) return;
    s.input.value = String(value);
    s.input.dispatchEvent(new Event('input'));
  }

  setProgress(p, text) {
    const pct = Math.round(Math.min(1, Math.max(0, p)) * 100);
    this.el.loadbar.style.width = `${pct}%`;
    this.el.loadpct.textContent = `${pct}%`;
    if (text) this.el.loadtext.textContent = text;
  }

  ready(stats) {
    this.el.enter.disabled = false;
    this.el.loadtext.textContent = 'город готов';
    this.el.tip.innerHTML = `Загружено ${stats.cells} клеток · ${stats.buildings.toLocaleString('ru-RU')} зданий · Енисей на месте`;
    clearInterval(this._tipTimer);
  }

  enterGame() {
    this.el.loading.classList.add('hidden');
    this.el.hud.classList.remove('hidden');
    setTimeout(() => this.el.hintbar.classList.add('fade'), 9000);
  }

  show(id) {
    const el = this.el[id] || document.getElementById(id);
    if (el) el.classList.remove('hidden');
  }

  hide(id) {
    const el = this.el[id] || document.getElementById(id);
    if (el) el.classList.add('hidden');
  }

  isOpen(id) {
    const el = this.el[id] || document.getElementById(id);
    return !!el && !el.classList.contains('hidden');
  }

  updateHUD({ player, sky, fps, street, district }) {
    this.el.street.textContent = street || district || 'Красноярск';
    this.el.coords.textContent = `${formatCoord(player.pos.x, player.pos.z)} · ${Math.round(player.pos.y - 1.7)} м`;
    this.el.clock.textContent = sky.clock;
    this.el.daystate.textContent = sky.phase;
    this.el.fps.textContent = `${fps} fps`;
    const kmh = Math.round(player.speed * 3.6);
    this.el.speed.textContent = player.flying ? `полёт ${kmh} км/ч` : `${kmh} км/ч`;
    this.el.mmlabel.textContent = street || '';
  }

  setMenuStats(text) {
    this.el.menustat.textContent = text;
  }
}
