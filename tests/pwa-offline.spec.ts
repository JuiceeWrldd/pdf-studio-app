// Base de PWA y funcionamiento sin conexión (versión compilada).
// - El service worker guarda SOLO los archivos de la app: después de usar varias
//   herramientas, la caché no tiene documentos, fotos ni datos.
// - Sin conexión (y sin servidor), la app abre y las herramientas funcionan.

import { download, expect, expectCleanPdf, openTool, test, upload } from './helpers';

test('Caché solo con archivos de la app y todo funciona sin conexión', async ({ page, context }) => {
  await page.goto('/');
  await expect(page.locator('.tool-card').first()).toBeVisible();
  // Carga por partes: el inicio no pide el código de las herramientas, ni
  // qpdf, el conversor HEIC, fontkit, las fuentes o pdf.js.
  const loaded = await page.evaluate(() => performance.getEntriesByType('resource').map((entry) => entry.name));
  expect(loaded.filter((url) => /\.(js|mjs|wasm|ttf)$/.test(url))).toHaveLength(1);
  for (const url of loaded) expect(url).not.toMatch(/heic|qpdf|fontkit|pdf\.worker|task-|\.ttf|\.wasm/);
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await page.reload();
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);

  // Con conexión: se usan varias herramientas, con PDF y con fotos.
  await openTool(page, 'merge');
  await upload(page, ['prueba_una-pagina.pdf', 'prueba_5-paginas.pdf']);
  await download(page, () => page.locator('.actions .btn-primary:visible').first().click());
  await openTool(page, 'images-to-pdf');
  await upload(page, ['foto_horizontal.jpg']);
  await download(page, () => page.getByRole('button', { name: 'Crear PDF' }).click());
  await openTool(page, 'pdf-to-text');
  await upload(page, ['contrato_version-1.pdf']);
  await download(page, () => page.getByRole('button', { name: 'Descargar .txt' }).click());

  // La caché tiene exactamente los archivos que lista el service worker (lo
  // esencial se guarda al instalarse y el resto en segundo plano).
  const swSource = await (await page.request.get('/sw.js')).text();
  const listed: string[] = JSON.parse(swSource.match(/const FILES = (\[[\s\S]*?\]);/)![1]);
  const core: string[] = JSON.parse(swSource.match(/const CORE = (\[[\s\S]*?\]);/)![1]);
  expect(core.length).toBeLessThan(15);
  const allowed = new Set(['http://localhost:4173/', ...listed.map((file) => new URL(file, 'http://localhost:4173/').href)]);
  const cachedUrls = () => page.evaluate(async () => {
    const urls: string[] = [];
    for (const key of await caches.keys()) {
      for (const request of await (await caches.open(key)).keys()) urls.push(`${key} ${request.url}`);
    }
    return urls;
  });
  await expect.poll(async () => (await cachedUrls()).length, { timeout: 30_000 }).toBe(allowed.size);
  const cached = await cachedUrls();
  for (const entry of cached) {
    const [cacheName, url] = entry.split(' ');
    expect(cacheName).toMatch(/^pdf-studio-app-/);
    expect(allowed.has(url), `${url} no es un archivo de la app`).toBe(true);
    expect(url).not.toMatch(/test-files|prueba_|contrato|foto_|blob:|data:/);
  }
  // Tampoco queda nada en otros almacenamientos del navegador.
  const storage = await page.evaluate(async () => ({
    local: localStorage.length,
    session: sessionStorage.length,
    cookies: document.cookie,
    databases: (await indexedDB.databases()).length,
  }));
  expect(storage).toEqual({ local: 0, session: 0, cookies: '', databases: 0 });

  // Sin conexión: la app se vuelve a abrir desde la caché y funciona.
  await context.setOffline(true);
  const offline = await page.evaluate(() => fetch(`./no-existe-${Date.now()}`).then(() => 'respondió', () => 'sin conexión'));
  expect(offline).toBe('sin conexión');
  await page.reload();
  await expect(page.locator('.tool-header h1')).toHaveText('PDF a texto');
  await page.goto('/');
  await expect(page.locator('.tool-card').first()).toBeVisible();

  await openTool(page, 'organize');
  await upload(page, ['prueba_rotadas.pdf']);
  const organized = await download(page, () => page.locator('.actions .btn-primary:visible').first().click());
  expect((await expectCleanPdf(organized.bytes)).getPageCount()).toBe(4);

  // qpdf (WebAssembly) sin conexión.
  await openTool(page, 'protect');
  await upload(page, ['prueba_una-pagina.pdf']);
  const fields = page.locator('input[type=password]');
  await fields.nth(0).fill('Sin-internet-2026');
  await fields.nth(1).fill('Sin-internet-2026');
  const protectedPdf = await download(page, () => page.getByRole('button', { name: 'Proteger PDF' }).click());
  expect(protectedPdf.bytes.toString('latin1')).toContain('/Encrypt');

  // Fuentes y conversor de fotos sin conexión.
  await openTool(page, 'watermark');
  await upload(page, ['prueba_una-pagina.pdf']);
  await page.getByLabel('Texto de la marca de agua').fill('Sin conexión – ñandú');
  await download(page, () => page.getByRole('button', { name: /Aplicar marca de agua/ }).click());

  await context.setOffline(false);
});
