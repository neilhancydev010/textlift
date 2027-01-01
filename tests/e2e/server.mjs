// Serves dist/ the way GitHub Pages does: under a repository path, with no
// special headers, and .gz files as plain downloads.
// Usage: node tests/e2e/server.mjs [port] [path]
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../dist');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.gz': 'application/gzip' };

export function serve(port = 0, base = '/some-repo/') {
  /** Text files served with a change, to stand in for a newer release. */
  const edits = new Map();
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === base.slice(0, -1)) return res.writeHead(301, { location: base }).end();
    let file = path.normalize(path.join(dist, decodeURIComponent(url.pathname.slice(base.length))));
    if (url.pathname.startsWith(base) && url.pathname.endsWith('/')) file = path.join(file, 'index.html');
    if (!url.pathname.startsWith(base) || !file.startsWith(dist) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      return res.writeHead(404, { 'content-type': 'text/plain' }).end('Not found');
    }
    const edit = edits.get(path.relative(dist, file));
    if (edit) return res.writeHead(200, { 'content-type': TYPES[path.extname(file)], 'cache-control': 'no-cache' }).end(edit(fs.readFileSync(file, 'utf8')));
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'content-length': fs.statSync(file).size, 'cache-control': 'max-age=600' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(port, 'localhost', () => resolve({
    url: `http://localhost:${server.address().port}${base}`,
    edit: (name, change) => edits.set(name, change),
    stop: () => new Promise((done) => {
      server.close(done);
      server.closeAllConnections();
    }),
  })));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) console.log((await serve(Number(process.argv[2] ?? 4180), process.argv[3] ?? '/some-repo/')).url);
