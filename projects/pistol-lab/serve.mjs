/**
 * Tiny dependency-free static server for PISTOL LAB.
 * Usage: node serve.mjs [port]
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.argv[2] || 5185);
const HOST = process.env.HOST || '127.0.0.1';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
  '.ico': 'image/x-icon',
};

if (!fs.existsSync(path.join(ROOT, 'index.html'))) {
  console.error('index.html was not found next to serve.mjs.');
  process.exit(1);
}

const server = http.createServer((request, response) => {
  try {
    const rawPath = decodeURIComponent((request.url || '/').split('?')[0]);
    const relative = path.normalize(rawPath).replace(/^([/\\])+/, '');
    let target = path.resolve(ROOT, relative);
    if (!target.startsWith(ROOT + path.sep) && target !== ROOT) {
      response.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' });
      response.end('403 — forbidden');
      return;
    }
    if (fs.existsSync(target) && fs.statSync(target).isDirectory()) {
      target = path.join(target, 'index.html');
    }
    if (!fs.existsSync(target) || !fs.statSync(target).isFile()) {
      response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      response.end('404 — not found');
      return;
    }
    const extension = path.extname(target).toLowerCase();
    response.writeHead(200, {
      'content-type': MIME[extension] || 'application/octet-stream',
      'cache-control': 'no-cache',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
    });
    fs.createReadStream(target).pipe(response);
  } catch (error) {
    response.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
    response.end(`500 — ${error.message}`);
  }
});

server.listen(PORT, HOST, () => {
  console.log(`PISTOL LAB: http://${HOST}:${PORT}/`);
});
