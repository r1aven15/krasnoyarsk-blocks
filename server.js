import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 12000);
const HOST = process.env.HOST || '0.0.0.0';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.pmtiles': 'application/octet-stream',
};

function safeJoin(base, target) {
  const p = path.normalize(path.join(base, target));
  return p.startsWith(base) ? p : null;
}

function pickFile(urlPath) {
  const roots = [path.join(ROOT, 'public'), ROOT];
  const candidates = [];
  for (const root of roots) {
    const p = safeJoin(root, urlPath);
    if (p) candidates.push(p);
  }
  for (const c of candidates) {
    try {
      if (fs.statSync(c).isFile()) return { file: c, gzip: c.endsWith('.gz') };
    } catch (e) { /* нет файла */ }
  }
  for (const c of candidates) {
    try {
      if (fs.statSync(c + '.gz').isFile()) return { file: c + '.gz', gzip: true };
    } catch (e) { /* нет файла */ }
  }
  return null;
}

const server = http.createServer((req, res) => {
  let urlPath;
  try {
    urlPath = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  } catch (e) {
    res.writeHead(400).end('bad request');
    return;
  }
  if (urlPath.endsWith('/')) urlPath += 'index.html';

  // клиент спрашивает манифест, чтобы понять, лежат данные упакованными или нет
  if (urlPath === '/data/manifest.json') {
    res.writeHead(200, { 'Content-Type': MIME['.json'], 'Cache-Control': 'no-cache' });
    res.end(JSON.stringify({ packed: false }));
    return;
  }

  const found = pickFile(urlPath);
  if (!found) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('404');
    return;
  }

  const ext = path.extname(found.file.replace(/\.gz$/, ''));
  const headers = {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Cache-Control': urlPath.startsWith('/data/')
      ? 'public, max-age=86400'
      : 'no-cache, must-revalidate',
  };
  if (found.gzip) headers['Content-Encoding'] = 'gzip';

  fs.stat(found.file, (err, st) => {
    if (err) {
      res.writeHead(500).end('stat error');
      return;
    }
    // pmtiles читает один большой файл кусками: без Range локальная карта не работает
    const range = !found.gzip && req.headers.range && /^bytes=\d*-\d*$/.test(req.headers.range)
      ? req.headers.range.slice(6).split('-').map((v) => (v === '' ? null : Number(v)))
      : null;
    if (range) {
      const [fromRaw, toRaw] = range;
      const start = fromRaw === null ? Math.max(0, st.size - (toRaw || 0)) : fromRaw;
      const end = fromRaw === null || toRaw === null ? st.size - 1 : Math.min(toRaw, st.size - 1);
      if (start > end || start >= st.size) {
        res.writeHead(416, { 'Content-Range': `bytes */${st.size}` }).end();
        return;
      }
      headers['Content-Range'] = `bytes ${start}-${end}/${st.size}`;
      headers['Accept-Ranges'] = 'bytes';
      headers['Content-Length'] = end - start + 1;
      res.writeHead(206, headers);
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      fs.createReadStream(found.file, { start, end }).pipe(res);
      return;
    }
    headers['Accept-Ranges'] = 'bytes';
    headers['Content-Length'] = st.size;
    res.writeHead(200, headers);
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    fs.createReadStream(found.file).pipe(res);
  });
});

server.listen(PORT, HOST, () => {
  console.log(`Красноярск 1:1 → http://localhost:${PORT}`);
});
