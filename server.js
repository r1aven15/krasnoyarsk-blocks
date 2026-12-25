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
