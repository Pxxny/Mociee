// Minimal static file server (no dependencies). usage: node server/serve.js [dir] [port]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const root = path.resolve(process.argv[2] && !/^\d+$/.test(process.argv[2]) ? process.argv[2] : path.join(path.dirname(fileURLToPath(import.meta.url)), '..'));
const port = +(process.env.PORT || process.argv.find((a, i) => i > 1 && /^\d+$/.test(a)) || 5173);
const ALLOW = ['index.html', 'styles.css', 'src', 'data', 'samples', 'favicon.ico'];
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.txt': 'text/plain; charset=utf-8', '.wasm': 'application/wasm', '.gcg': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml' };

http.createServer((req, res) => {
  try {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname); if (p === '/') p = '/index.html';
    const file = path.join(root, p);
    const rel = path.relative(root, file);
    if (rel.startsWith('..') || !ALLOW.includes(rel.split(path.sep)[0])) { res.writeHead(404); return res.end('Not found'); }
    fs.stat(file, (err, st) => {
      if (err || !st.isFile()) { res.writeHead(404); return res.end('Not found'); }
      const type = TYPES[path.extname(file)] || 'application/octet-stream';
      const headers = { 'Content-Type': type, 'Cache-Control': 'no-cache' };
      if (req.method === 'HEAD') { res.writeHead(200, { ...headers, 'Content-Length': st.size }); return res.end(); }
      const gz = /\bgzip\b/.test(req.headers['accept-encoding'] || '') && /text|javascript|json/.test(type);
      if (gz) { res.writeHead(200, { ...headers, 'Content-Encoding': 'gzip' }); fs.createReadStream(file).pipe(zlib.createGzip()).pipe(res); }
      else { res.writeHead(200, { ...headers, 'Content-Length': st.size }); fs.createReadStream(file).pipe(res); }
    });
  } catch { res.writeHead(400); res.end('Bad request'); }
}).listen(port, () => console.log(`Scrabble Analyzer: http://localhost:${port}  (serving ${root})`));
