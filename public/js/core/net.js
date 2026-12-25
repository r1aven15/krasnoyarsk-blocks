/**
 * Загрузка игровых данных.
 *
 * Данные лежат в двух видах: обычный `.json` (dev-сервер отдаёт его из `.json.gz`
 * с заголовком Content-Encoding) и сам `.json.gz` на статическом хостинге вроде
 * GitHub Pages, где заголовок Content-Encoding никто не выставит. Поэтому здесь
 * всё сводится к одному: получить байты и распаковать их, если это gzip.
 */

// data/manifest.json пишет сборка для статического хостинга: там данные лежат
// только упакованными. Dev-сервер отдаёт packed: false и распаковывает сам.
let packedPromise = null;

async function isPacked() {
  if (!packedPromise) {
    packedPromise = (async () => {
      try {
        const res = await fetch('data/manifest.json', { cache: 'no-store' });
        if (res.ok) return !!(await res.json()).packed;
      } catch (e) { /* манифеста нет — считаем, что данные упакованы */ }
      return true;
    })();
  }
  return packedPromise;
}

async function gunzip(bytes) {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('браузер не поддерживает DecompressionStream — нечего распаковать gzip');
  }
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function readJSON(res) {
  const bytes = new Uint8Array(await res.arrayBuffer());
  const gzipped = bytes.length > 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
  const raw = gzipped ? await gunzip(bytes) : bytes;
  return JSON.parse(new TextDecoder().decode(raw));
}

async function getJSON(url) {
  const packed = await isPacked();
  const candidates = packed ? [`${url}.gz`, url] : [url, `${url}.gz`];
  for (const candidate of candidates) {
    const res = await fetch(candidate);
    if (!res.ok) continue;
    return await readJSON(res);
  }
  throw new Error(`не найдено: ${url}`);
}

export async function fetchJSON(url, tries = 3) {
  let lastErr;
  for (let i = 0; i < tries; i++) {
    try {
      return await getJSON(url);
    } catch (e) {
      lastErr = e;
      await new Promise((r) => setTimeout(r, 150 * (i + 1)));
    }
  }
  throw lastErr;
}
