// "Reparar y continuar": un PDF con la tabla xref dañada (test-files/
// prueba_xref-danada.pdf) se ve con pdf.js, pero pdf-lib no lo puede abrir
// (https://github.com/Hopding/pdf-lib/issues/1802). Las herramientas que
// modifican el PDF ofrecen repararlo con qpdf en memoria y seguir ahí mismo.

import { readFileSync } from 'node:fs';
import { PDFDocument } from 'pdf-lib';
import { download, expect, expectCleanPdf, mainButton, openTool, pdfText, readPdf, test, testFile, upload } from './helpers';

const DAMAGED = 'prueba_xref-danada.pdf';
const panel = (page: import('@playwright/test').Page) => page.locator('.repair-panel');

test('El archivo de prueba de verdad falla con pdf-lib', async () => {
  await expect(PDFDocument.load(readFileSync(testFile(DAMAGED)))).rejects.toThrow(/Failed to parse number/);
});

test('Reparar y continuar: se repara en memoria y se sigue en la misma herramienta', async ({ page }) => {
  await openTool(page, 'page-numbers');
  await upload(page, [DAMAGED]);
  await expect(panel(page)).toContainText('Este PDF tiene daños');
  await expect(panel(page)).toContainText(DAMAGED);
  await panel(page).getByRole('button', { name: 'Reparar y continuar' }).click();
  await expect(panel(page)).toHaveCount(0);
  await expect(page.locator('.notice-warn')).toContainText(`"${DAMAGED}" tenía daños y se reparó`);
  const out = await download(page, () => mainButton(page).click());
  const doc = await expectCleanPdf(out.bytes);
  expect(doc.getPageCount()).toBe(3);
  const text = await pdfText(out.bytes);
  for (const n of ['Pagina 1', 'Pagina 3']) expect(text).toContain(n);
});

test('Reparar y continuar también al unir varios PDF', async ({ page }) => {
  await openTool(page, 'merge');
  await upload(page, [DAMAGED, 'prueba_una-pagina.pdf']);
  await panel(page).getByRole('button', { name: 'Reparar y continuar' }).click();
  await expect(page.locator('.file-card')).toHaveCount(2);
  const out = await download(page, () => mainButton(page).click());
  expect((await readPdf(out.bytes)).getPageCount()).toBe(4);
});

test('Omitir el archivo: no se carga y se explica', async ({ page }) => {
  await openTool(page, 'organize');
  await upload(page, [DAMAGED]);
  await panel(page).getByRole('button', { name: 'Omitir este archivo' }).click();
  await expect(page.locator('.notice-info')).toContainText(`"${DAMAGED}" no se cargó porque no se reparó`);
  await expect(page.locator('.page-card')).toHaveCount(0);
});

test('Reparar PDF también arregla la tabla xref dañada', async ({ page }) => {
  await openTool(page, 'repair');
  await upload(page, [DAMAGED]);
  const button = page.getByRole('button', { name: 'Descargar PDF reparado' });
  await expect(button).toBeVisible({ timeout: 60_000 });
  const out = await download(page, () => button.click());
  expect((await readPdf(out.bytes)).getPageCount()).toBe(3);
});

test('Si la reparación falla, se muestra el mensaje de siempre', async ({ page }) => {
  // Se simula que los dos intentos fallan: qpdf no arranca y pdf-lib no
  // puede dejar en blanco la tabla xref (en la app no pasa con este archivo).
  await page.addInitScript(() => {
    const RealWorker = window.Worker;
    window.Worker = class extends RealWorker {
      constructor(url: string | URL, options?: WorkerOptions) {
        if (String(url).includes('qpdf')) throw new Error('qpdf bloqueado en la prueba');
        super(url, options);
      }
    };
    const RealDecoder = window.TextDecoder;
    window.TextDecoder = class extends RealDecoder {
      constructor(label?: string, options?: TextDecoderOptions) {
        if (label === 'windows-1252') throw new Error('bloqueado en la prueba');
        super(label, options);
      }
    };
  });
  await openTool(page, 'page-numbers');
  await upload(page, [DAMAGED]);
  await panel(page).getByRole('button', { name: 'Reparar y continuar' }).click();
  await expect(page.locator('.notice-error')).toHaveText(`"${DAMAGED}": No se pudo leer este archivo. Parece estar dañado o no es un PDF válido.`);
  await expect(page.locator('.notice-warn')).toHaveCount(0);
});

test('Las herramientas que solo leen el PDF lo abren sin preguntar', async ({ page }) => {
  await openTool(page, 'pdf-to-text');
  await upload(page, [DAMAGED]);
  await expect(page.getByText('3 páginas · 30 palabras')).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('textarea.text-preview')).toHaveValue(/Pagina 1 de un PDF con la tabla xref danada/);
  await expect(panel(page)).toHaveCount(0);
});
