import { formatCoord, worldToLatLon } from '../core/geo.js';

const REPO = 'r1aven15/krasnoyarsk-blocks';
const PAGES = 'https://r1aven15.github.io/krasnoyarsk-blocks/';
const DRAFT_KEY = 'krasnoyarsk.request.draft';
const TOKEN_KEY = 'krasnoyarsk.request.token';
const MAX_PHOTOS = 6;
const MAX_SIDE = 1600;

const $ = (id) => document.getElementById(id);

/**
 * Заявка «улучшить место» из самого приложения.
 *
 * Статика на GitHub Pages не умеет принимать файлы, поэтому панель готовит
 * заявку целиком: адрес, координаты, ссылку на точку в игре, текст и сжатые
 * фотографии. Отправка открывает форму issue в репозитории с заполненным
 * телом — фото остаётся перетащить в поле комментария. Дальше заявка живёт
 * в GitHub, откуда её читает tools/read_requests.py.
 */
export class RequestPanel {
  constructor({ getPos, findAddress, toast }) {
    this.getPos = getPos;
    this.findAddress = findAddress;
    this.toast = toast || (() => {});
    this.photos = [];
    this._bind();
    this._restoreDraft();
  }

  get open() {
    return !$('request').classList.contains('hidden');
  }

  show() {
    $('request').classList.remove('hidden');
    this._updateHere();
    setTimeout(() => $('req-addr').focus(), 60);
  }

  hide() {
    $('request').classList.add('hidden');
  }

  _bind() {
    $('req-here').addEventListener('click', () => {
      const [x, z] = this.getPos();
      const near = this.findAddress(x, z);
      if (near) {
        $('req-addr').value = near.name;
        this._setState(`адрес подставлен: ${near.name} · ${Math.round(near.dist)} м от вас`);
      } else {
        this._setState(`рядом адресов нет, впишите улицу руками · вы на ${formatCoord(x, z)}`);
      }
      this._saveDraft();
    });

    $('req-addr').addEventListener('input', () => this._saveDraft());
    $('req-token').addEventListener('change', () => this._saveToken());
    $('req-text').addEventListener('input', () => this._saveDraft());

    $('req-files').addEventListener('change', (e) => this._addPhotos([...e.target.files]));
    $('req-share').addEventListener('click', () => this._share());
    $('req-send').addEventListener('click', () => this._send());
    $('req-save').addEventListener('click', () => this._download());
  }

  _setState(text) {
    $('req-state').textContent = text || '';
  }

  _updateHere() {
    const [x, z] = this.getPos();
    const near = this.findAddress(x, z);
    $('req-here-label').textContent = near
      ? `${near.name} · ${Math.round(near.dist)} м`
      : formatCoord(x, z);
  }

  async _addPhotos(files) {
    const room = MAX_PHOTOS - this.photos.length;
    if (room <= 0) {
      this._setState(`больше ${MAX_PHOTOS} фото не нужно — хватит пары ракурсов`);
      return;
    }
    for (const file of files.slice(0, room)) {
      try {
        this.photos.push(await shrink(file));
      } catch {
        this._setState(`не получилось прочитать ${file.name}`);
      }
    }
    $('req-files').value = '';
    this._renderThumbs();
    this._setState(`фото: ${this.photos.length} из ${MAX_PHOTOS}`);
  }

  _renderThumbs() {
    const box = $('req-thumbs');
    box.textContent = '';
    this.photos.forEach((photo, i) => {
      const fig = document.createElement('figure');
      const img = document.createElement('img');
      img.src = photo.dataUrl;
      img.alt = photo.name;
      const del = document.createElement('button');
      del.type = 'button';
      del.textContent = '×';
      del.setAttribute('aria-label', `убрать ${photo.name}`);
      del.addEventListener('click', () => {
        this.photos.splice(i, 1);
        this._renderThumbs();
        this._setState(`фото: ${this.photos.length} из ${MAX_PHOTOS}`);
      });
      fig.append(img, del);
      box.appendChild(fig);
    });
  }

  _saveToken() {
    const value = $('req-token').value.trim();
    try {
      if (value) localStorage.setItem(TOKEN_KEY, value);
      else localStorage.removeItem(TOKEN_KEY);
    } catch {
      /* приватный режим — токен проживёт до перезагрузки */
    }
  }

  get token() {
    try {
      return $('req-token').value.trim() || localStorage.getItem(TOKEN_KEY) || '';
    } catch {
      return $('req-token').value.trim();
    }
  }

  _saveDraft() {
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify({
        address: $('req-addr').value,
        text: $('req-text').value,
      }));
    } catch {
      /* приватный режим — черновик просто не сохранится */
    }
  }

  _restoreDraft() {
    try {
      const draft = JSON.parse(localStorage.getItem(DRAFT_KEY) || '{}');
      if (draft.address) $('req-addr').value = draft.address;
      if (draft.text) $('req-text').value = draft.text;
      const token = localStorage.getItem(TOKEN_KEY);
      if (token) $('req-token').value = token;
    } catch {
      /* мусор в черновике — начинаем с чистого листа */
    }
  }

  _body() {
    const [x, z] = this.getPos();
    const [lat, lon] = worldToLatLon(x, z);
    const address = $('req-addr').value.trim() || '—';
    const text = $('req-text').value.trim() || '—';
    const link = `${PAGES}?debug=1&auto=1&cam=fly&pos=${x.toFixed(0)},${z.toFixed(0)}&y=120&pitch=-45&yaw=0`;
    return [
      `**Адрес:** ${address}`,
      `**Где это в игре:** ${lat.toFixed(5)}°N ${lon.toFixed(5)}°E · [точка на карте](${link})`,
      '',
      '**Что улучшить:**',
      text,
      '',
      `**Фото:** ${this.photos.length ? 'прикладываю ниже' : 'нет'}`,
      '',
      '---',
      'Заявка собрана в приложении «Кубический Красноярск».',
    ].join('\n');
  }

  _send() {
    if (!$('req-addr').value.trim()) {
      this._setState('без адреса не разберусь, куда это — впишите улицу и дом');
      $('req-addr').focus();
      return;
    }
    if (!this.photos.length) {
      this._setState('нужно хотя бы одно фото: по описанию дом не перестроить');
      return;
    }
    const title = `[место] ${$('req-addr').value.trim()}`;
    if (this.token) {
      this._sendFast(title);
      return;
    }
    const url = `https://github.com/${REPO}/issues/new`
      + `?labels=${encodeURIComponent('место')}`
      + `&title=${encodeURIComponent(title)}`
      + `&body=${encodeURIComponent(this._body())}`;
    window.open(url, '_blank', 'noopener');
    this._setState('открылся GitHub: перетащите эти фото в поле комментария и нажмите Submit. Потом скажите в чате — «отправил заявку»');
    this._saveDraft();
    this.toast('Заявка открыта в GitHub — прикрепите фото и отправьте');
  }

  /** С токеном: фото уходят в репозиторий, заявка открывается через API. */
  async _sendFast(title) {
    const btn = $('req-send');
    btn.disabled = true;
    this._setState('загружаю фото в репозиторий…');
    const headers = {
      Authorization: `Bearer ${this.token}`,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json',
    };
    const links = [];
    try {
      const stamp = Date.now();
      for (const [i, photo] of this.photos.entries()) {
        const path = `docs/photos/req-${stamp}-${i + 1}.jpg`;
        const res = await fetch(`https://api.github.com/repos/${REPO}/contents/${path}`, {
          method: 'PUT',
          headers,
          body: JSON.stringify({
            message: `фото к заявке: ${$('req-addr').value.trim()}`,
            content: photo.dataUrl.split(',')[1],
          }),
        });
        if (!res.ok) throw await apiError(res, `фото ${i + 1}`);
        links.push(`![${photo.name}](https://raw.githubusercontent.com/${REPO}/main/${path})`);
      }
      this._setState('создаю заявку…');
      const body = `${this._body()}\n\n${links.join('\n')}`;
      const res = await fetch(`https://api.github.com/repos/${REPO}/issues`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ title, body, labels: ['место'] }),
      });
      if (!res.ok) throw await apiError(res, 'заявка');
      const issue = await res.json();
      this._setState(`заявка №${issue.number} сохранена в GitHub вместе с фото — я увижу её в следующей сессии`);
      this.toast(`Заявка №${issue.number} ушла в GitHub`);
      this.photos = [];
      this._renderThumbs();
    } catch (e) {
      this._setState(`не вышло: ${e.message.slice(0, 120)}. Проверьте токен или отправьте через форму GitHub`);
      this.tokenBroken = true;
      try { localStorage.removeItem(TOKEN_KEY); } catch { /* нечего чистить */ }
      $('req-token').value = '';
    } finally {
      btn.disabled = false;
    }
  }

  _payload() {
    const [x, z] = this.getPos();
    const [lat, lon] = worldToLatLon(x, z);
    return {
      address: $('req-addr').value.trim(),
      text: $('req-text').value.trim(),
      pos: [Math.round(x), Math.round(z)],
      latlon: [Number(lat.toFixed(6)), Number(lon.toFixed(6))],
      photos: this.photos.map((p) => ({ name: p.name, dataUrl: p.dataUrl })),
    };
  }

  _fileName(payload) {
    const safe = payload.address.replace(/[^\wа-яА-ЯёЁ -]/g, '').trim() || 'место';
    return `заявка-${safe}.json`;
  }

  _download() {
    const payload = this._payload();
    const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = this._fileName(payload);
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    this._setState('файл со фото скачан — его можно приложить к заявке или прислать в чат');
  }

  /** Без аккаунта и токена: системное «Поделиться» с фото и файлом заявки. */
  _share() {
    const payload = this._payload();
    if (!payload.address) {
      this._setState('без адреса не разберусь, куда это — впишите улицу и дом');
      $('req-addr').focus();
      return;
    }
    const files = this.photos.map((photo, i) => new File(
      [dataUrlBlob(photo.dataUrl)], `фото-${i + 1}.jpg`, { type: 'image/jpeg' },
    ));
    files.push(new File([JSON.stringify(payload, null, 1)], this._fileName(payload),
      { type: 'application/json' }));
    const text = [
      'Заявка: улучшить место в «Кубическом Красноярске»',
      `Адрес: ${payload.address}`,
      `Точка: ${payload.latlon[0]}, ${payload.latlon[1]}`,
      payload.text ? `Что сделать: ${payload.text}` : '',
      `Вложений: ${this.photos.length} фото + файл заявки`,
    ].filter(Boolean).join('\n');

    if (!navigator.canShare || !navigator.canShare({ files })) {
      this._download();
      navigator.clipboard?.writeText(text).catch(() => {});
      this._setState('телефон не умеет делиться файлами — заявка скачана и текст скопирован, пришлите их мне в чат');
      return;
    }
    navigator.share({ files, text, title: payload.address }).then(
      () => {
        this._setState('ушло — спасибо! заявку разберу в следующей сессии');
        this.toast('Заявка отправлена');
      },
      (e) => {
        if (e?.name === 'AbortError') this._setState('отправка отменена — можно попробовать снова');
        else this._setState(`не вышло поделиться: ${String(e?.message || e).slice(0, 90)} — скачайте файлом`);
      },
    );
  }
}

/** data-url → Blob без ожидания сети: «Поделиться» должно стартовать из жеста. */
function dataUrlBlob(dataUrl) {
  const [head, body] = dataUrl.split(',');
  const mime = head.slice(5, head.indexOf(';'));
  const bin = atob(body);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime || 'image/jpeg' });
}

/** Ответ GitHub приходит с json-ошибкой: достаём сообщение, остальное не показываем. */
async function apiError(res, prefix) {
  let text = await res.text();
  try {
    text = JSON.parse(text).message || text;
  } catch {
    /* не json — покажем как есть */
  }
  return new Error(`${prefix}: ${res.status} ${text}`.slice(0, 140));
}

/** Ужимает фото с телефона: 1600 px по длинной стороне и jpeg 0.82. */
function shrink(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('read'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('decode'));
      img.onload = () => {
        const k = Math.min(1, MAX_SIDE / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * k);
        canvas.height = Math.round(img.height * k);
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve({
          name: file.name,
          dataUrl: canvas.toDataURL('image/jpeg', 0.82),
        });
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}
