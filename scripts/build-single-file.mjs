// Arma la versión de un solo archivo HTML ("dist-single/PDF Studio.html"),
// que se abre con doble clic, sin servidor y sin internet.
//
// Uso: npm run build:single (primero compila con "vite build --mode single",
// que deja todo el código en un solo .js y un solo .css; luego este script los
// mete dentro del HTML).
//
// La política de seguridad (CSP) no cambia, salvo un detalle: en vez de
// permitir scripts de la propia dirección ('self'), que un archivo local no
// tiene, se permite exactamente el script incrustado, identificado por su
// huella SHA-256. Cualquier otro script sigue bloqueado.
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = join(root, 'dist-single-tmp');
const outDir = join(root, 'dist-single');
const outFile = join(outDir, 'PDF Studio.html');

let html = await readFile(join(tmp, 'index.html'), 'utf8');
const assets = await readdir(join(tmp, 'assets'));
const jsFiles = assets.filter((name) => name.endsWith('.js'));
const cssFiles = assets.filter((name) => name.endsWith('.css'));
const others = assets.filter((name) => !name.endsWith('.js') && !name.endsWith('.css'));
if (jsFiles.length !== 1 || cssFiles.length > 1 || others.length) {
  throw new Error(`Se esperaba un solo .js y un .css; hay: ${assets.join(', ')}`);
}

let js = await readFile(join(tmp, 'assets', jsFiles[0]), 'utf8');
// Dentro de un <script> no puede aparecer "</script" ni "<!--".
js = js.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');
const css = cssFiles.length ? await readFile(join(tmp, 'assets', cssFiles[0]), 'utf8') : '';
const hash = createHash('sha256').update(js, 'utf8').digest('base64');

const replaceOnce = (pattern, replacement) => {
  const before = html;
  html = html.replace(pattern, replacement);
  if (html === before) throw new Error(`No se encontró en index.html: ${pattern}`);
};

replaceOnce(/<script type="module" crossorigin src="[^"]+"><\/script>\s*/, '');
if (cssFiles.length) replaceOnce(/<link rel="stylesheet" crossorigin href="[^"]+">/, () => `<style>\n${css}\n</style>`);
// Sin service worker ni app instalable: un archivo local no puede tenerlos.
replaceOnce(/\s*<link rel="manifest"[^>]*>/, '');
replaceOnce(/\s*<link rel="apple-touch-icon"[^>]*>/, '');
const favicon = await readFile(join(root, 'public', 'favicon.svg'));
replaceOnce('href="./favicon.svg"', `href="data:image/svg+xml;base64,${favicon.toString('base64')}"`);
replaceOnce("script-src 'self' 'wasm-unsafe-eval'", `script-src 'sha256-${hash}' 'wasm-unsafe-eval'`);
// El script va al final del <body>, cuando la página ya existe.
replaceOnce('</body>', () => `<script type="module">${js}</script>\n  </body>`);

await rm(outDir, { recursive: true, force: true });
await mkdir(outDir, { recursive: true });
await writeFile(outFile, html, 'utf8');
await rm(tmp, { recursive: true, force: true });
const size = (await readFile(outFile)).length;
console.log(`Creado dist-single/PDF Studio.html (${(size / 1024 / 1024).toFixed(1)} MB)`);
