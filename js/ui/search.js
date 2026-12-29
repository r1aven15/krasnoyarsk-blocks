import { fetchJSON } from '../core/net.js';

const MAX_RESULTS = 14;

const KIND_LABEL = {
  street: 'улица',
  poi: 'место',
  district: 'район',
  address: 'адрес',
};

function normalize(s) {
  return s.toLowerCase().replace(/ё/g, 'е').trim();
}

/**
 * Поиск по улицам, местам и районам. Улицы берутся из data/streets.json,
 * места и районы — из data/landmarks.json, который уже загружен миром.
 */
export class Search {
  // панелей поиска две (телепорт и маршрут), поэтому элементы передаются снаружи
  constructor(world, { box = 'tp-search', list = 'tp-results' } = {}) {
    this.world = world;
    this.streets = [];
    this.items = [];
    this.box = document.getElementById(box);
    this.list = document.getElementById(list);
    this.onPick = null;
    this.onRoute = null;
    this._bind();
  }

  async load() {
    try {
      const streets = await fetchJSON('data/streets.json');
      this.streets = streets.map(([name, x, z]) => ({ name, x, z, kind: 'street' }));
    } catch {
      this.streets = [];
    }
    // адреса домов («Мира 100») собираются из addr:* в tools/build_city_data.py
    let addresses = [];
    try {
      addresses = (await fetchJSON('data/addresses.json'))
        .map(([name, x, z]) => ({ name, x, z, kind: 'address' }));
    } catch {
      addresses = [];
    }
    const places = [];
    for (const p of this.world.poi || []) places.push({ name: p.n, x: p.x, z: p.z, kind: 'poi' });
    for (const d of this.world.districts || []) places.push({ name: d.n, x: d.x, z: d.z, kind: 'district' });
    this.items = [...places, ...addresses, ...this.streets];
    return this.items.length;
  }

  find(query) {
    const q = normalize(query);
    if (q.length < 2) return [];
    const starts = [];
    const contains = [];
    for (const item of this.items) {
      const name = normalize(item.name);
      if (name.startsWith(q)) starts.push(item);
      else if (name.includes(q)) contains.push(item);
      if (starts.length + contains.length > 400) break;
    }
    const order = { district: 0, poi: 1, street: 2, address: 3 };
    return [...starts, ...contains]
      .sort((a, b) => (order[a.kind] - order[b.kind]) || a.name.length - b.name.length)
      .slice(0, MAX_RESULTS);
  }

  render(results) {
    const list = this.list;
    if (!list) return;
    list.innerHTML = '';
    if (!results.length) {
      list.classList.add('hidden');
      return;
    }
    for (const item of results) {
      const row = document.createElement('div');
      row.className = 'tp-result';

      const go = document.createElement('button');
      go.className = 'tp-go';
      go.innerHTML = `<b>${item.name}</b><span>${KIND_LABEL[item.kind] || ''}</span>`;
      go.addEventListener('click', () => this.onPick && this.onPick(item));
      row.appendChild(go);

      if (this.onRoute && item.kind !== 'district') {
        const route = document.createElement('button');
        route.className = 'tp-route';
        route.title = 'Проложить пешеходный маршрут';
        route.textContent = '→';
        route.addEventListener('click', () => this.onRoute && this.onRoute(item));
        row.appendChild(route);
      }
      list.appendChild(row);
    }
    list.classList.remove('hidden');
  }

  _bind() {
    if (!this.box) return;
    let timer = 0;
    const run = () => {
      const results = this.find(this.box.value);
      this.render(results);
    };
    this.box.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(run, 120);
    });
    this.box.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        const first = this.find(this.box.value)[0];
        if (first && this.onPick) this.onPick(first);
      }
      if (e.key === 'Escape') {
        this.box.blur();
        this.list.classList.add('hidden');
      }
    });
  }

  clear() {
    if (this.box) this.box.value = '';
    if (this.list) {
      this.list.innerHTML = '';
      this.list.classList.add('hidden');
    }
  }
}
