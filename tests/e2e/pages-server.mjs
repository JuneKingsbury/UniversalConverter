// A tiny static server that behaves like GitHub Pages for a project site:
//  - serves the build under /<repo>/ (not at the domain root)
//  - sends NO Cross-Origin-Opener/Embedder-Policy headers
//  - hides files/dirs starting with "_" unless the site has a .nojekyll file
//    (that's what the default Jekyll build does)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(process.argv[2] || 'docs');
const port = Number(process.argv[3] || 4317);
const base = '/UniversalConverter/';
const noJekyll = fs.existsSync(path.join(root, '.nojekyll'));

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.wasm': 'application/wasm',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
};

http
  .createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    if (!url.pathname.startsWith(base)) {
      res.writeHead(404).end('Not found');
      return;
    }
    let rel = decodeURIComponent(url.pathname.slice(base.length)) || 'index.html';
    if (rel.endsWith('/')) rel += 'index.html';
    const file = path.join(root, rel);
    const hiddenByJekyll = !noJekyll && rel.split('/').some((seg) => seg.startsWith('_') || (seg.startsWith('.') && seg !== '.nojekyll'));
    if (!file.startsWith(root) || hiddenByJekyll || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404).end('Not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  })
  .listen(port, () => console.log(`Pages-like server: http://localhost:${port}${base} (nojekyll=${noJekyll})`));
