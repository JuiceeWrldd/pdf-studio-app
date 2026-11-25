// Versión de un solo archivo HTML (dist-single/PDF Studio.html), abierta con
// file:// como si se abriera con doble clic. Se revisan las partes que más
// pueden fallar en ese formato: qpdf (WebAssembly en un worker), las fuentes,
// pdf.js y sus recursos, y los demás workers.

import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Page } from '@playwright/test';
import { clickOnPage, download, expect, expectCleanPdf, fontNames, pdfText, test, upload } from './helpers';

const file = join(process.cwd(), 'dist-single', 'PDF Studio.html');
const url = pathToFileURL(file).href;

/** Errores de la consola: bloqueos de la CSP, recursos que no cargan, etc. */
function watchConsole(page: Page): string[] {
  const problems: string[] = [];
  page.on('console', (message) => {
    const text = message.text();
    if (message.type() === 'error' || /Refused|Content Security Policy|Unable to load|Worker error|standardFontDataUrl|BinaryDataFactory/i.test(text)) {
      problems.push(`${message.type()}: ${text}`);
    }
  });
  page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`));
  return problems;
}

async function open(page: Page, tool: string): Promise<void> {
  await page.goto(`${url}#/${tool}`);
  await expect(page.locator('.tool-header h1')).toBeVisible();
}

test.beforeAll(() => {
  if (!existsSync(file)) throw new Error('Falta dist-single/PDF Studio.html. Ejecuta "npm run build:single".');
});

test('Abre sin servidor y sin errores', async ({ page }) => {
  const problems = watchConsole(page);
  await page.goto(url);
  await expect(page.locator('.tool-card')).toHaveCount(21);
  await expect(page.locator('.brand-logo')).toHaveJSProperty('complete', true);
  expect(await page.locator('.brand-logo').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  await page.waitForTimeout(1500); // por si algo fallara un momento después de abrir
  expect(problems).toEqual([]);
});

test('qpdf: abrir un PDF con contraseña y proteger otro', async ({ page }) => {
  const problems = watchConsole(page);
  await open(page, 'merge');
  await upload(page, ['prueba_con-contrasena.pdf']);
  const field = page.locator('input[type=password]').first();
  await field.fill('prueba123');
  await field.press('Enter');
  await expect(page.locator('.file-card')).toHaveCount(1);
  await upload(page, ['prueba_protegido-contra-cambios.pdf']);
  await expect(page.locator('.file-card')).toHaveCount(2);
  const merged = await download(page, () => page.locator('.actions .btn-primary:visible').first().click());
  await expectCleanPdf(merged.bytes);

  await open(page, 'protect');
  await upload(page, ['prueba_una-pagina.pdf']);
  const fields = page.locator('input[type=password]');
  await fields.nth(0).fill('Archivo-unico-2026');
  await fields.nth(1).fill('Archivo-unico-2026');
  const out = await download(page, () => page.getByRole('button', { name: 'Proteger PDF' }).click());
  expect(out.bytes.toString('latin1')).toContain('/Encrypt');

  await open(page, 'repair');
  await upload(page, ['prueba_danado-recuperable.pdf']);
  await expect(page.getByRole('button', { name: 'Descargar PDF reparado' })).toBeVisible({ timeout: 60_000 });
  expect(problems).toEqual([]);
});

test('Fotos: HEIC se explica y las fotos normales funcionan', async ({ page }) => {
  const problems = watchConsole(page);
  await open(page, 'images-to-pdf');
  await page.locator('input[type=file]').first().setInputFiles({
    name: 'foto_iphone.heic', mimeType: 'image/heic', buffer: Buffer.from('foto HEIC de prueba'),
  });
  await expect(page.locator('.notice-error')).toContainText('Las fotos HEIC (formato de iPhone) no se pueden abrir aquí.');
  expect(problems.filter((line) => /Refused|pageerror/i.test(line))).toEqual([]);
  await upload(page, ['foto_celular_exif-girada.jpg']);
  const out = await download(page, () => page.getByRole('button', { name: 'Crear PDF' }).click());
  expect((await expectCleanPdf(out.bytes)).getPageCount()).toBe(1);
});

test('Fuentes: texto con tildes en las tres fuentes', async ({ page }) => {
  const problems = watchConsole(page);
  await open(page, 'edit');
  await upload(page, ['prueba_una-pagina.pdf']);
  await expect(page.locator('.editor-page canvas')).toBeVisible();
  const fonts = ['Sencilla', 'Clásica', 'Máquina de escribir'];
  for (let i = 0; i < fonts.length; i++) {
    await page.getByRole('button', { name: 'Texto', exact: true }).click();
    await clickOnPage(page, 0.15, 0.25 + i * 0.1);
    await page.keyboard.type(`Archivo único ñ ¡${i + 1}!`);
    await page.getByRole('radio', { name: fonts[i] }).click();
    await clickOnPage(page, 0.9, 0.95);
  }
  const out = await download(page, () => page.getByRole('button', { name: 'Guardar cambios y descargar' }).click());
  const text = await pdfText(out.bytes);
  for (let i = 1; i <= 3; i++) expect(text).toContain(`Archivo único ñ ¡${i}!`);
  const embedded = await fontNames(out.bytes);
  for (const name of ['LiberationSans', 'PTSerif', 'CourierPrime']) expect(embedded).toContain(name);

  // Marca de agua y números de página usan las mismas fuentes.
  await open(page, 'page-numbers');
  await upload(page, ['prueba_5-paginas.pdf']);
  const numbered = await download(page, () => page.locator('.actions .btn-primary:visible').first().click());
  expect(await fontNames(numbered.bytes)).toContain('LiberationSans');
  expect(problems).toEqual([]);
});

test('pdf.js, fotos de documentos y comparar (workers incrustados)', async ({ page }) => {
  const problems = watchConsole(page);
  await open(page, 'pdf-to-images');
  await upload(page, ['prueba_una-pagina.pdf']);
  const image = await download(page, () => page.locator('.actions .btn-primary:visible').first().click());
  expect(image.bytes.subarray(0, 3)).toEqual(Buffer.from([0xff, 0xd8, 0xff]));

  await open(page, 'scan-enhance');
  await upload(page, ['foto_documento_inclinada.jpg']);
  await expect(page.locator('.scan-card')).toHaveCount(1, { timeout: 30_000 });
  await download(page, () => page.getByRole('button', { name: 'Crear PDF' }).click());

  await open(page, 'compare');
  await upload(page, ['contrato_version-1.pdf'], 0);
  await expect(page.locator('.cmp-file').first()).toBeVisible();
  await upload(page, ['contrato_version-2.pdf'], 1);
  await page.getByRole('button', { name: 'Comparar', exact: true }).click();
  await expect(page.locator('.cmp-summary .summary')).toContainText('Se encontraron 6 cambios');
  expect(problems).toEqual([]);
});

test('Acerca de y licencias también en el archivo único', async ({ page }) => {
  const problems = watchConsole(page);
  await page.goto(url);
  await expect(page.locator('.home-footer').getByRole('link', { name: 'Hecho por JuiceeWrldd', exact: true })).toHaveAttribute('href', 'https://github.com/JuiceeWrldd');
  await page.locator('.home-footer-link[href="#/acerca"]').click();
  await expect(page.locator('.about-title')).toHaveText('Acerca de PDF Studio');
  await expect(page.locator('.about-credits')).toContainText('Creada por JuiceeWrldd');
  const names = await page.locator('.about-name strong').allTextContents();
  expect(names).toEqual(expect.arrayContaining(['pdf.js', 'qpdf-wasm', 'Liberation Sans', 'PT Serif', 'Courier Prime']));
  expect(problems).toEqual([]);
});

test('Reparar y continuar también en el archivo único', async ({ page }) => {
  const problems = watchConsole(page);
  await open(page, 'page-numbers');
  await upload(page, ['prueba_xref-danada.pdf']);
  await page.locator('.repair-panel').getByRole('button', { name: 'Reparar y continuar' }).click();
  await expect(page.locator('.notice-warn')).toContainText('tenía daños y se reparó');
  await expect(page.locator('.notice-error')).toHaveCount(0);
  expect(problems).toEqual([]);
});
