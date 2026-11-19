// Sirve dist/ en http://localhost:4173 aplicando los encabezados de
// firebase.json, para probar la app con los mismos encabezados que en Firebase
// Hosting. (El emulador de Firebase no los aplica en Windows: convierte las
// rutas a barras invertidas y ninguna regla coincide.) Uso:
//
//   node scripts/serve-with-headers.mjs
//
// y en otra terminal `npx playwright test` (usa este servidor si ya está
// corriendo en el puerto 4173).
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const require = createRequire(join(root, 'package.json'));
const patterns = require('superstatic/lib/utils/patterns');
const config = JSON.parse(await readFile(join(root, 'firebase.json'), 'utf8')).hosting;
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.wasm': 'application/wasm', '.ttf': 'font/ttf',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.bcmap': 'application/octet-stream', '.pfb': 'application/octet-stream', '.icc': 'application/vnd.iccprofile',
};

createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  for (const rule of config.headers) {
    if (patterns.configMatcher(path, rule)) for (const h of rule.headers) res.setHeader(h.key, h.value);
  }
  let file = join(root, config.public, path);
  try {
    if ((await stat(file)).isDirectory()) file = join(file, 'index.html');
    const body = await readFile(file);
    res.setHeader('Content-Type', types[extname(file)] ?? 'application/octet-stream');
    res.end(body);
  } catch {
    res.statusCode = 404;
    res.end('no');
  }
}).listen(4173, () => console.log('listo en 4173'));
