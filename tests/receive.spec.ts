// Recibir desde el menú Compartir del celular (sección 12.3): con la app
// instalada, el sistema envía los archivos (POST multipart) a
// ./recibir-archivo; el service worker los tiene solo en memoria, abre
// #/recibir y la app pregunta con qué herramienta abrirlos.
//
// Aquí se simula el envío del sistema con un formulario en una página en
// blanco (fuera de la app), igual que lo haría el menú Compartir.

import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { expect, HEIC_MESSAGE, test, testFile } from './helpers';

/** Abre la app y espera a que el service worker la controle (como la app instalada). */
async function installApp(page: Page): Promise<void> {
  await page.goto('/');
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
}

/** Lo que hace el menú Compartir del celular: enviar los archivos a la app. */
async function shareFromPhone(page: Page, names: string[]): Promise<void> {
  const action = new URL('/recibir-archivo', page.url()).href;
  await page.goto('about:blank');
  await page.setContent(`<form method="post" action="${action}" enctype="multipart/form-data"><input type="file" name="archivos" multiple></form>`);
  await page.locator('input[type=file]').setInputFiles(names.map(testFile));
  await page.evaluate(() => document.querySelector('form')!.submit());
  await page.waitForURL(/#\/recibir$/);
}

const dialog = (page: Page) => page.locator('dialog.chain-dialog');

test.describe('Recibir desde el menú Compartir', () => {
  test('Un PDF: pregunta la herramienta y lo abre ahí', async ({ page }) => {
    await installApp(page);
    await shareFromPhone(page, ['prueba_5-paginas.pdf']);
    await expect(page.locator('.receive-title')).toHaveText('Archivos recibidos');
    // Con un solo tipo de archivo, la ventana se abre sola.
    await expect(dialog(page)).toContainText('prueba_5-paginas.pdf');
    await expect(dialog(page).locator('.chain-steps')).toHaveText('Compartido desde otra app');
    await dialog(page).locator('.chain-option[data-tool=organize]').click();
    await expect(page.locator('.tool-header h1')).toHaveText('Organizar páginas');
    await expect(page.locator('.page-card')).toHaveCount(5);
    await expect(page.locator('.chain-trail-tool')).toHaveText(/Compartido desde otra app.*Ahora: Organizar páginas/);

    // No queda guardado: ni en la caché ni en el service worker (se entrega una sola vez).
    const cached = await page.evaluate(async () => {
      const urls: string[] = [];
      for (const key of await caches.keys()) for (const request of await (await caches.open(key)).keys()) urls.push(request.url);
      return urls.filter((url) => /prueba_|recibir/.test(url));
    });
    expect(cached).toEqual([]);
    await page.goto('/#/');
    await page.goto('/#/recibir');
    await expect(page.locator('.receive-body')).toContainText('No llegó ningún archivo');
  });

  test('Fotos: se ofrecen las herramientas de imágenes', async ({ page }) => {
    await installApp(page);
    await shareFromPhone(page, ['foto_horizontal.jpg', 'imagen_transparente.png']);
    await expect(dialog(page)).toContainText('2 imágenes');
    const offered = await dialog(page).locator('.chain-option').evaluateAll((items) => items.map((i) => i.getAttribute('data-tool')));
    expect(offered.sort()).toEqual(['images-to-pdf', 'scan-enhance']);
    await dialog(page).locator('.chain-option[data-tool=images-to-pdf]').click();
    await expect(page.locator('.image-card, .file-card')).toHaveCount(2, { timeout: 30_000 });
  });

  test('PDF y fotos juntos, y un archivo que no se puede abrir', async ({ page }) => {
    await installApp(page);
    await shareFromPhone(page, ['prueba_una-pagina.pdf', 'foto_horizontal.jpg', 'archivo_que-no-es-imagen.jpg']);
    // "archivo_que-no-es-imagen.jpg" tiene extensión de imagen: se ofrece y la herramienta avisa si no abre.
    const groups = page.locator('.receive-group');
    await expect(groups).toHaveCount(2);
    await expect(dialog(page)).toHaveCount(0);
    await groups.nth(1).getByRole('button', { name: 'Elegir la herramienta' }).click();
    await expect(dialog(page)).toContainText('2 imágenes');
    await dialog(page).getByRole('button', { name: 'Cancelar' }).click();
    await groups.nth(0).getByRole('button', { name: 'Elegir la herramienta' }).click();
    await expect(dialog(page)).toContainText('prueba_una-pagina.pdf');
    await dialog(page).locator('.chain-option[data-tool=protect]').click();
    await expect(page.locator('.tool-header h1')).toHaveText('Proteger PDF');
    await expect(page.locator('input[type=password]').first()).toBeVisible();
  });

  test('Un archivo que no es PDF ni imagen: lo explica', async ({ page }) => {
    await installApp(page);
    await shareFromPhone(page, ['../package.json']);
    await expect(page.locator('.receive-body')).toContainText('Un archivo no se puede abrir aquí');
    await expect(page.locator('.receive-body')).not.toContainText('No llegó ningún archivo');
    await expect(page.getByRole('link', { name: 'Ir al inicio', exact: true })).toBeVisible();
  });

  test('Una foto HEIC compartida: se explica cómo convertirla', async ({ page }) => {
    await installApp(page);
    // El celular comparte la foto HEIC junto con un PDF.
    const action = new URL('/recibir-archivo', page.url()).href;
    await page.goto('about:blank');
    await page.setContent(`<form method="post" action="${action}" enctype="multipart/form-data"><input type="file" name="archivos" multiple></form>`);
    await page.locator('input[type=file]').setInputFiles([
      { name: 'foto_iphone.heic', mimeType: 'image/heic', buffer: Buffer.from('foto HEIC de prueba') },
      { name: 'prueba_una-pagina.pdf', mimeType: 'application/pdf', buffer: readFileSync(testFile('prueba_una-pagina.pdf')) },
    ]);
    await page.evaluate(() => document.querySelector('form')!.submit());
    await page.waitForURL(/#\/recibir$/);
    await expect(page.locator('.receive-body .notice-warn')).toHaveText(`"foto_iphone.heic": ${HEIC_MESSAGE}`);
    await expect(dialog(page)).toContainText('prueba_una-pagina.pdf');
  });

  test('Abrir #/recibir sin haber compartido nada', async ({ page }) => {
    await page.goto('/#/recibir');
    await expect(page.locator('.receive-body')).toContainText('No llegó ningún archivo');
    await page.getByRole('link', { name: 'Ir al inicio', exact: true }).click();
    await expect(page.locator('.tool-card').first()).toBeVisible();
  });
});
