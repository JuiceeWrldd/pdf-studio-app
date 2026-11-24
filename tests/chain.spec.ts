// Encadenar herramientas (sección 12.2): "Usar en otra herramienta" pasa el
// resultado en memoria a la siguiente, sin descargarlo ni volver a cargarlo.

import { devices, type Page } from '@playwright/test';
import { download, dragOnPage, expect, expectCleanPdf, mainButton, openTool, pdfText, test, testFile, upload } from './helpers';

const chain = (page: Page) => page.getByRole('button', { name: 'Usar en otra herramienta' });
const dialog = (page: Page) => page.locator('dialog.chain-dialog');

/** Cuenta las descargas: al encadenar no debe haber ninguna. */
function countDownloads(page: Page): { count: number } {
  const counter = { count: 0 };
  page.on('download', () => counter.count++);
  return counter;
}

async function passTo(page: Page, title: string): Promise<void> {
  await expect(dialog(page)).toBeVisible();
  await dialog(page).getByRole('button', { name: new RegExp(`^${title}`) }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.locator('.tool-header h1')).toHaveText(title);
}

test.describe('Encadenar herramientas', () => {
  test('Unir → Organizar → Tapar datos → Proteger, sin descargar en el camino', async ({ page }) => {
    const downloads = countDownloads(page);
    await openTool(page, 'merge');
    await upload(page, ['prueba_una-pagina.pdf', 'prueba_5-paginas.pdf']);
    await expect(page.locator('.file-card')).toHaveCount(2);
    await chain(page).click();

    // La ventana muestra el archivo y solo herramientas que reciben un PDF.
    await expect(dialog(page)).toContainText('prueba_una-pagina_unido.pdf');
    await expect(dialog(page).locator('.chain-steps')).toHaveText(/Unido/);
    const offered = await dialog(page).locator('.chain-option').evaluateAll((items) => items.map((i) => i.getAttribute('data-tool')));
    expect(offered).toContain('protect');
    expect(offered).not.toContain('merge');
    expect(offered).not.toContain('images-to-pdf');
    expect(offered).not.toContain('id-copy');
    await passTo(page, 'Organizar páginas');

    // Llega el PDF unido (6 páginas) y se ve el recorrido.
    await expect(page.locator('.chain-trail-tool')).toHaveText(/Unido.*Ahora: Organizar páginas/);
    await expect(page.locator('.page-card')).toHaveCount(6);
    await page.locator('.page-card').first().hover();
    await page.locator('.page-card').first().getByRole('button', { name: /^Eliminar/ }).click();
    await expect(page.locator('.page-card')).toHaveCount(5);
    await chain(page).click();
    await passTo(page, 'Tapar datos');

    await expect(page.locator('.chain-trail-tool')).toHaveText(/Unido.*Organizado.*Ahora: Tapar datos/);
    await expect(page.locator('.editor-page canvas').first()).toBeVisible();
    await page.getByRole('button', { name: 'Tapar', exact: true }).click();
    await dragOnPage(page, [0.05, 0.05], [0.95, 0.95]);
    await chain(page).click();
    await expect(dialog(page).locator('.chain-steps')).toHaveText(/Unido.*Organizado.*Datos tapados/);
    await passTo(page, 'Proteger PDF');

    await expect(page.locator('.chain-trail-tool')).toHaveText(/Unido.*Organizado.*Datos tapados.*Ahora: Proteger PDF/);
    // Proteger es el final del camino: no ofrece pasar el PDF cifrado.
    await expect(chain(page)).toHaveCount(0);
    expect(downloads.count).toBe(0);

    const fields = page.locator('input[type=password]');
    await fields.nth(0).fill('Clave-de-prueba-2026');
    await fields.nth(1).fill('Clave-de-prueba-2026');
    const out = await download(page, () => page.getByRole('button', { name: 'Proteger PDF' }).click());
    // El nombre conserva el original con el sufijo de cada paso.
    expect(out.name).toBe('prueba_una-pagina_unido_organizado_datos-tapados_protegido.pdf');
    expect(out.bytes.toString('latin1')).toContain('/Encrypt');
    expect(downloads.count).toBe(1);
  });

  test('El resultado pasado es el mismo que se descargaría', async ({ page }) => {
    await openTool(page, 'redact');
    await upload(page, ['prueba_una-pagina.pdf']);
    await expect(page.locator('.editor-page canvas')).toBeVisible();
    await page.getByRole('button', { name: 'Tapar', exact: true }).click();
    await dragOnPage(page, [0.05, 0.05], [0.95, 0.95]);
    await chain(page).click();
    await passTo(page, 'Numerar páginas');
    await expect(page.locator('.results .summary').first()).toContainText('prueba_una-pagina_datos-tapados.pdf');
    const out = await download(page, () => mainButton(page).click());
    expect(out.name).toBe('prueba_una-pagina_datos-tapados_numerado.pdf');
    await expectCleanPdf(out.bytes);
    // El texto tapado no vuelve: solo queda el número de página.
    expect((await pdfText(out.bytes)).trim()).toMatch(/^[\d\s/de]*$/);
  });

  test('Cancelar no descarga y el botón principal sigue descargando', async ({ page }) => {
    const downloads = countDownloads(page);
    await openTool(page, 'merge');
    await upload(page, ['prueba_una-pagina.pdf', 'prueba_5-paginas.pdf']);
    await chain(page).click();
    await expect(dialog(page)).toBeVisible();
    await dialog(page).getByRole('button', { name: 'Cancelar' }).click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(page.locator('.tool-header h1')).toHaveText('Unir PDF');
    expect(downloads.count).toBe(0);
    // Sin mensaje de "se descargó".
    await expect(page.locator('.notice-ok')).toHaveCount(0);
    const out = await download(page, () => mainButton(page).click());
    expect(out.name).toBe('prueba_una-pagina_unido.pdf');
  });

  test('Comprimir y Reparar pasan el resultado que ya tienen', async ({ page }) => {
    await openTool(page, 'compress');
    await upload(page, ['prueba_con-fotos.pdf']);
    await mainButton(page).click();
    await expect(page.locator('.result-panel')).toBeVisible({ timeout: 60_000 });
    await page.locator('.result-panel').getByRole('button', { name: 'Usar en otra herramienta' }).click();
    await passTo(page, 'Reparar PDF');
    await expect(page.locator('.chain-trail-tool')).toHaveText(/Comprimido.*Ahora: Reparar PDF/);
    await expect(page.locator('.page-grid .page-card').first()).toBeVisible({ timeout: 30_000 });
    await page.locator('.results').getByRole('button', { name: 'Usar en otra herramienta' }).click();
    await expect(dialog(page).locator('.chain-steps')).toHaveText(/Comprimido.*Reparado/);
    await passTo(page, 'Comparar PDF');
    await expect(page.locator('.chain-trail-tool')).toHaveText(/Comprimido.*Reparado/);
  });

  test('Se libera al salir, al empezar de nuevo y no se guarda nada', async ({ page }) => {
    await openTool(page, 'merge');
    await upload(page, ['prueba_una-pagina.pdf', 'prueba_5-paginas.pdf']);
    await chain(page).click();
    await passTo(page, 'Organizar páginas');
    await expect(page.locator('.page-card')).toHaveCount(6);

    // "Empezar de nuevo": la herramienta queda vacía y sin recorrido.
    await page.getByRole('button', { name: 'Empezar de nuevo' }).click();
    await expect(page.locator('.page-card')).toHaveCount(0);
    await expect(page.locator('.chain-trail-tool')).toBeHidden();
    await expect(page.locator('.dropzone')).toBeVisible();

    // Volver al inicio y entrar otra vez: el archivo ya no está.
    await page.goto('/#/merge');
    await upload(page, ['prueba_una-pagina.pdf', 'prueba_5-paginas.pdf']);
    await chain(page).click();
    await passTo(page, 'Organizar páginas');
    await page.getByRole('link', { name: 'Volver' }).click();
    await page.locator('.tool-card', { hasText: 'Organizar páginas' }).click();
    await expect(page.locator('.page-card')).toHaveCount(0);
    await expect(page.locator('.chain-trail-tool')).toBeHidden();

    // Nada en el almacenamiento del navegador; la caché solo tiene archivos de la app.
    const stored = await page.evaluate(async () => {
      const cached: string[] = [];
      for (const key of await caches.keys()) {
        for (const request of await (await caches.open(key)).keys()) cached.push(request.url);
      }
      const databases = indexedDB.databases ? await indexedDB.databases() : [];
      return { local: localStorage.length, session: sessionStorage.length, databases: databases.length, cached, cookies: document.cookie };
    });
    expect(stored.local).toBe(0);
    expect(stored.session).toBe(0);
    expect(stored.databases).toBe(0);
    expect(stored.cookies).toBe('');
    expect(stored.cached.filter((url) => /prueba_|unido|blob:/.test(url))).toEqual([]);
  });
});

test.describe('Encadenar desde fotos y escaneos', () => {
  test('Escanear con cámara → Tapar datos', async ({ page }) => {
    const downloads = countDownloads(page);
    await openTool(page, 'camera-scan');
    await page.getByRole('button', { name: 'Abrir la cámara' }).click();
    const shutter = page.locator('.camera-shutter');
    await expect(shutter).toBeEnabled({ timeout: 30_000 });
    await shutter.click();
    await page.getByRole('button', { name: 'Listo' }).click();
    await expect(page.locator('.scan-card')).toHaveCount(1, { timeout: 30_000 });
    await chain(page).click();
    await expect(dialog(page)).toContainText(/escaneo_\d{4}-\d{2}-\d{2}\.pdf/);
    await expect(dialog(page).locator('.chain-steps')).toHaveText('Escaneado');
    await passTo(page, 'Tapar datos');
    await expect(page.locator('.chain-trail-tool')).toHaveText(/Escaneado.*Ahora: Tapar datos/);
    await expect(page.locator('.editor-page canvas').first()).toBeVisible();
    // La cámara quedó apagada al salir de la herramienta.
    expect(await page.evaluate(() => [...document.querySelectorAll('video')].every((v) => !v.srcObject))).toBe(true);
    expect(downloads.count).toBe(0);
  });

  test('Mejorar fotos pasa el PDF, o las imágenes a Imágenes a PDF', async ({ page }) => {
    await openTool(page, 'scan-enhance');
    await upload(page, ['foto_documento_inclinada.jpg']);
    await expect(page.locator('.scan-card')).toHaveCount(1, { timeout: 30_000 });
    await chain(page).click();
    await passTo(page, 'Numerar páginas');
    await expect(page.locator('.chain-trail-tool')).toHaveText(/Fotos mejoradas.*Ahora: Numerar páginas/);
    const out = await download(page, () => mainButton(page).click());
    expect(out.name).toMatch(/_numerado\.pdf$/);
    expect((await expectCleanPdf(out.bytes)).getPageCount()).toBe(1);

    // Guardando como imágenes, pasan a las herramientas de imágenes.
    await page.goto('/#/scan-enhance');
    await upload(page, ['foto_documento_inclinada.jpg', 'foto_documento_sombra.jpg']);
    await expect(page.locator('.scan-card')).toHaveCount(2, { timeout: 30_000 });
    await page.getByRole('radio', { name: 'Imágenes (JPG o PNG)' }).click();
    await chain(page).click();
    await expect(dialog(page).locator('.chain-file')).toContainText('2 imágenes');
    const offered = await dialog(page).locator('.chain-option').evaluateAll((items) => items.map((i) => i.getAttribute('data-tool')));
    expect(offered).toEqual(['images-to-pdf']);
    await passTo(page, 'Imágenes a PDF');
    await expect(page.locator('.image-card, .file-card')).toHaveCount(2, { timeout: 30_000 });
  });

  test('Imágenes a PDF → Marca de agua', async ({ page }) => {
    await openTool(page, 'images-to-pdf');
    await upload(page, ['foto_horizontal.jpg', 'imagen_transparente.png']);
    await expect(page.locator('.image-card, .file-card')).toHaveCount(2);
    await chain(page).click();
    await passTo(page, 'Marca de agua');
    await expect(page.locator('.chain-trail-tool')).toHaveText(/Fotos en PDF.*Ahora: Marca de agua/);
    await expect(page.locator('.results .summary').first()).toContainText('foto_horizontal_imagenes.pdf · 2 páginas');
  });

  test('Copia de cédula → Proteger PDF', async ({ page }) => {
    const downloads = countDownloads(page);
    await openTool(page, 'id-copy');
    for (const [index, side] of [[0, 'frente'], [1, 'reverso']] as const) {
      const face = page.locator('.id-face').nth(index);
      const [chooser] = await Promise.all([page.waitForEvent('filechooser'), face.getByRole('button', { name: /Elegir/ }).click()]);
      await chooser.setFiles(testFile(`cedula-prueba_${side}.jpg`));
      await expect(face).toHaveClass(/is-ready/, { timeout: 30_000 });
    }
    await chain(page).click();
    await expect(dialog(page)).toContainText(/copia-cedula_\d{4}-\d{2}-\d{2}\.pdf/);
    await passTo(page, 'Proteger PDF');
    await expect(page.locator('.chain-trail-tool')).toHaveText(/Copia de cédula.*Ahora: Proteger PDF/);
    const fields = page.locator('input[type=password]');
    await fields.nth(0).fill('Clave-de-prueba-2026');
    await fields.nth(1).fill('Clave-de-prueba-2026');
    const out = await download(page, () => page.getByRole('button', { name: 'Proteger PDF' }).click());
    expect(out.name).toMatch(/^copia-cedula_\d{4}-\d{2}-\d{2}_protegido\.pdf$/);
    expect(downloads.count).toBe(1);
  });
});

test.describe('Encadenar con varios archivos', () => {
  async function splitEach(page: Page): Promise<void> {
    await openTool(page, 'split');
    await upload(page, ['prueba_5-paginas.pdf']);
    await page.getByRole('button', { name: /Cada página por separado/ }).click();
    await chain(page).click();
    await expect(dialog(page).locator('.chain-file')).toContainText('5 archivos PDF');
  }

  test('Separar: los 5 unidos en un solo PDF pasan a Numerar', async ({ page }) => {
    const downloads = countDownloads(page);
    await splitEach(page);
    await passTo(page, 'Numerar páginas');
    await expect(page.locator('.results .summary').first()).toContainText('prueba_5-paginas_paginas-separadas.pdf · 5 páginas');
    await expect(page.locator('.chain-trail-tool')).toHaveText(/Separado.*Ahora: Numerar páginas/);
    expect(downloads.count).toBe(0);
  });

  test('Separar: solo uno, el elegido', async ({ page }) => {
    await splitEach(page);
    await dialog(page).getByRole('radio', { name: 'Solo uno' }).click();
    await dialog(page).getByLabel('Archivo que se pasa').selectOption({ index: 2 });
    await passTo(page, 'Organizar páginas');
    await expect(page.locator('.page-card')).toHaveCount(1);
    await expect(page.locator('.results .summary').first()).toContainText(/prueba_5-paginas_pagina-0?3.pdf/);
  });

  test('Separar → Unir PDF los recibe por separado, para ordenarlos', async ({ page }) => {
    await splitEach(page);
    await passTo(page, 'Unir PDF');
    await expect(page.locator('.file-card')).toHaveCount(5);
    const out = await download(page, () => mainButton(page).click());
    expect((await expectCleanPdf(out.bytes)).getPageCount()).toBe(5);
  });

  test('PDF a imágenes → Imágenes a PDF', async ({ page }) => {
    const downloads = countDownloads(page);
    await openTool(page, 'pdf-to-images');
    await upload(page, ['prueba_5-paginas.pdf']);
    await expect(mainButton(page)).toBeEnabled();
    await chain(page).click();
    await expect(dialog(page).locator('.chain-file')).toContainText('5 imágenes');
    const offered = await dialog(page).locator('.chain-option').evaluateAll((items) => items.map((i) => i.getAttribute('data-tool')));
    expect(offered.sort()).toEqual(['images-to-pdf', 'scan-enhance']);
    await passTo(page, 'Imágenes a PDF');
    await expect(page.locator('.image-card, .file-card')).toHaveCount(5, { timeout: 30_000 });
    await expect(page.locator('.chain-trail-tool')).toHaveText(/En imágenes.*Ahora: Imágenes a PDF/);
    expect(downloads.count).toBe(0);
    const out = await download(page, () => page.getByRole('button', { name: 'Crear PDF' }).click());
    expect(out.name).toBe('prueba_5-paginas_pagina-01_imagenes.pdf');
    expect((await expectCleanPdf(out.bytes)).getPageCount()).toBe(5);
  });
});

test.describe('Encadenar en el celular (con el dedo)', () => {
  const { defaultBrowserType: _browser, ...phone } = devices['Pixel 7'];
  test.use(phone);

  test('Escanear → Tapar datos → Proteger tocando la pantalla', async ({ page }) => {
    const downloads = countDownloads(page);
    await openTool(page, 'camera-scan');
    await page.getByRole('button', { name: 'Abrir la cámara' }).tap();
    const shutter = page.locator('.camera-shutter');
    await expect(shutter).toBeEnabled({ timeout: 30_000 });
    await shutter.tap();
    await page.getByRole('button', { name: 'Listo' }).tap();
    await expect(page.locator('.scan-card')).toHaveCount(1, { timeout: 30_000 });

    // El botón es grande para el dedo.
    const button = chain(page);
    await button.scrollIntoViewIfNeeded();
    expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await button.tap();

    // La ventana cabe en la pantalla (sin desplazamiento a los lados) y cada opción es grande.
    await expect(dialog(page)).toBeVisible();
    const fits = await dialog(page).evaluate((el) => {
      const box = el.getBoundingClientRect();
      return box.left >= 0 && box.right <= innerWidth && el.scrollWidth <= el.clientWidth;
    });
    expect(fits).toBe(true);
    const small = await dialog(page).locator('button:visible').evaluateAll((buttons) =>
      buttons.filter((b) => b.getBoundingClientRect().height < 43.5).map((b) => b.textContent?.trim() || b.getAttribute('aria-label')));
    expect(small).toEqual([]);

    const redact = dialog(page).locator('.chain-option[data-tool=redact]');
    await redact.scrollIntoViewIfNeeded();
    await redact.tap();
    await expect(page.locator('.tool-header h1')).toHaveText('Tapar datos');
    await expect(page.locator('.chain-trail-tool')).toBeVisible();
    await expect(page.locator('.editor-page canvas').first()).toBeVisible();
    await page.getByRole('button', { name: 'Tapar', exact: true }).tap();
    await dragOnPage(page, [0.1, 0.1], [0.6, 0.3]);
    await chain(page).scrollIntoViewIfNeeded();
    await chain(page).tap();
    const protect = dialog(page).locator('.chain-option[data-tool=protect]');
    await protect.scrollIntoViewIfNeeded();
    await protect.tap();
    await expect(page.locator('.chain-trail-tool')).toHaveText(/Escaneado.*Datos tapados.*Ahora: Proteger PDF/);
    expect(downloads.count).toBe(0);
  });
});
