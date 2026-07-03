import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import http from 'node:http';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildImportMap } from './resolve-import-map.mjs';

// Serves the repo root so Playwright's browser tests can load the built library from
// /dist and @huggingface/transformers' browser build from /node_modules via an import map,
// without needing a bundler in the test harness page itself.
const root = fileURLToPath(new URL('..', import.meta.url));
const port = Number(process.env.PORT ?? 4173);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.cjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.map': 'application/json; charset=utf-8',
};

const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent((req.url ?? '/').split('?')[0] ?? '/');
  const safePath = normalize(urlPath).replace(/^(\.\.[/\\])+/, '');
  const filePath = join(root, safePath);

  if (!filePath.startsWith(root) || !existsSync(filePath) || statSync(filePath).isDirectory()) {
    res.writeHead(404);
    res.end('Not found');
    return;
  }

  const contentType = MIME_TYPES[extname(filePath)] ?? 'application/octet-stream';

  if (extname(filePath) === '.html') {
    const html = readFileSync(filePath, 'utf8').replace(
      '%%IMPORT_MAP%%',
      JSON.stringify(buildImportMap(root)),
    );
    res.writeHead(200, { 'Content-Type': contentType });
    res.end(html);
    return;
  }

  res.writeHead(200, { 'Content-Type': contentType });
  createReadStream(filePath).pipe(res);
});

server.listen(port, () => {
  console.log(`Static server listening on http://localhost:${port}`);
});
