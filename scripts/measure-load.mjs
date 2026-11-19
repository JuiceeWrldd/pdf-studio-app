// Mide cuánto se descarga al abrir la app por primera vez (perfil nuevo, sin
// caché ni service worker). Uso:
//
//   node scripts/measure-load.mjs [dirección] [--mobile]
//
// Por defecto mide http://localhost:4173/ (npm run start). Con la dirección de
// Firebase mide lo que de verdad viaja por internet (comprimido).
// Separa dos momentos:
//   1. "Para ver el inicio": lo que pide la página hasta mostrar las herramientas.
//   2. "Total primera visita": además, lo que el service worker guarda para
//      que la app funcione sin internet.
// Usa el Microsoft Edge instalado; no guarda nada.

import { chromium, devices } from '@playwright/test';

process.env.PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS = '1';

const args = process.argv.slice(2);
const url = args.find((arg) => !arg.startsWith('--')) ?? 'http://localhost:4173/';
const mobile = args.includes('--mobile');
const detail = args.includes('--detalle');

const browser = await chromium.launch({ channel: 'msedge' });
const context = await browser.newContext(mobile ? { ...devices['Pixel 7'] } : { viewport: { width: 1280, height: 900 } });
const page = await context.newPage();

/** @type {{ url: string; fromWorker: boolean; bytes: number; at: number }[]} */
const log = [];
const start = Date.now();
context.on('requestfinished', async (request) => {
  const at = Date.now() - start;
  try {
    const sizes = await request.sizes();
    log.push({
      url: request.url(),
      fromWorker: Boolean(request.serviceWorker()),
      bytes: sizes.responseBodySize + sizes.responseHeadersSize,
      at,
    });
  } catch { /* petición cancelada */ }
});

await page.goto(url);
await page.locator('.tool-card').first().waitFor();
const homeAt = Date.now() - start;
const homeUrls = new Set(log.filter((entry) => !entry.fromWorker).map((entry) => entry.url));

// Se espera a que el service worker termine de guardar la app (la caché deja
// de crecer durante 4 segundos).
await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
let last = -1;
let stableSince = Date.now();
for (;;) {
  const count = await page.evaluate(async () => {
    let total = 0;
    for (const key of await caches.keys()) total += (await (await caches.open(key)).keys()).length;
    return total;
  });
  if (count !== last) {
    last = count;
    stableSince = Date.now();
  } else if (Date.now() - stableSince > 4000) break;
  await page.waitForTimeout(250);
}
const totalBytes = log.reduce((sum, entry) => sum + entry.bytes, 0);
// La página y el service worker comparten la caché HTTP: si uno ya descargó un
// archivo, el otro lo recibe sin red. Por eso, para lo que necesita la página,
// se cuenta el tamaño real de cada archivo sin importar quién lo trajo.
const sizeOf = (fileUrl) => Math.max(...log.filter((entry) => entry.url === fileUrl).map((entry) => entry.bytes));
// Todo lo que la página pidió por sí sola, sin que se abriera ninguna herramienta.
const pageUrls = [...new Set(log.filter((entry) => !entry.fromWorker).map((entry) => entry.url))];
const pageBytes = pageUrls.reduce((sum, fileUrl) => sum + sizeOf(fileUrl), 0);
const homeBytes = [...homeUrls].reduce((sum, fileUrl) => sum + sizeOf(fileUrl), 0);

const kb = (bytes) => `${(bytes / 1024).toLocaleString('es-CO', { maximumFractionDigits: 0 })} KB`;
console.log(JSON.stringify({
  url,
  mobile,
  inicioVisibleMs: homeAt,
  paraVerElInicio: { archivos: homeUrls.size, bytes: homeBytes, texto: kb(homeBytes) },
  loQuePideLaPagina: { archivos: pageUrls.length, bytes: pageBytes, texto: kb(pageBytes) },
  totalPrimeraVisita: { archivos: log.length, bytes: totalBytes, texto: kb(totalBytes) },
  archivosEnCache: last,
  porArchivo: pageUrls.map((fileUrl) => `${fileUrl.replace(/^.*\//, '') || '(página)'} ${kb(sizeOf(fileUrl))}`),
}, null, 2));
if (detail) {
  // Los 25 archivos más pesados de toda la primera visita.
  for (const entry of [...log].sort((a, b) => b.bytes - a.bytes).slice(0, 25)) {
    console.log(`${kb(entry.bytes).padStart(9)}  ${entry.fromWorker ? 'sw    ' : 'página'}  ${entry.url.replace(/^https?:\/\/[^/]+\//, '')}`);
  }
}

await browser.close();
