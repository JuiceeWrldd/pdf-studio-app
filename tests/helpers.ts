// Ayudas compartidas por las pruebas.
//
// Toda prueba que use `test` de este archivo falla si la página hace una sola
// petición a una dirección que no sea la propia app (regla de privacidad 1).

import { test as base, expect, type Download, type Page } from '@playwright/test';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { PDFDict, PDFDocument, PDFName } from 'pdf-lib';

export const FILES = join(process.cwd(), 'test-files');

export function testFile(name: string): string {
  const path = join(FILES, name);
  if (!existsSync(path)) throw new Error(`Falta ${path}. Ejecuta "npm run test-files" antes de las pruebas.`);
  return path;
}

/** Peticiones que salieron de la app (debe quedar vacío). */
export const test = base.extend<{ external: string[] }>({
  external: [async ({ page }, use) => {
    const external: string[] = [];
    page.on('request', (request) => {
      const url = request.url();
      if (/^(blob|data|file):/.test(url)) return;
      const { hostname } = new URL(url);
      if (hostname !== 'localhost' && hostname !== '127.0.0.1') external.push(url);
    });
    await use(external);
    expect(external, 'La app no debe conectarse a ninguna dirección externa').toEqual([]);
  }, { auto: true }],
});

export { expect };

/** Mensaje al elegir o compartir una foto HEIC (formato de iPhone). */
export const HEIC_MESSAGE = 'Las fotos HEIC (formato de iPhone) no se pueden abrir aquí. Conviértela a JPG o envíala por WhatsApp, que la convierte sola.';

export async function openTool(page: Page, id: string, base = '/'): Promise<void> {
  await page.goto(`${base}#/${id}`);
  await expect(page.locator('.tool-header h1')).toBeVisible();
}

export async function upload(page: Page, names: string[], index = 0): Promise<void> {
  await page.locator('input[type=file]').nth(index).setInputFiles(names.map(testFile));
}

/** Hace clic y espera la descarga; devuelve el nombre y el contenido. */
export async function download(page: Page, click: () => Promise<unknown>): Promise<{ name: string; bytes: Buffer; download: Download }> {
  const [file] = await Promise.all([page.waitForEvent('download'), click()]);
  const path = await file.path();
  return { name: file.suggestedFilename(), bytes: await readFile(path), download: file };
}

export async function readPdf(bytes: Buffer): Promise<PDFDocument> {
  return PDFDocument.load(bytes, { updateMetadata: false });
}

/** Revisa la regla de metadatos (1.10): sin autor ni título y con PDF Studio como productor. */
export async function expectCleanPdf(bytes: Buffer): Promise<PDFDocument> {
  const doc = await readPdf(bytes);
  expect(doc.getProducer()).toBe('PDF Studio');
  expect(doc.getCreator()).toBe('PDF Studio');
  expect(doc.getAuthor() ?? '').toBe('');
  expect(doc.getTitle() ?? '').toBe('');
  return doc;
}

/** Nombres de las fuentes incrustadas en un PDF (BaseFont de cada fuente). */
export async function fontNames(bytes: Buffer): Promise<string> {
  const doc = await readPdf(bytes);
  const names: string[] = [];
  for (const [, object] of doc.context.enumerateIndirectObjects()) {
    if (object instanceof PDFDict && object.get(PDFName.of('Type')) === PDFName.of('Font')) {
      names.push(String(object.get(PDFName.of('BaseFont'))));
    }
  }
  return names.join(' ');
}

/** Texto de todas las páginas de un PDF (con pdf.js, en Node). */
export async function pdfText(bytes: Buffer): Promise<string> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes), useSystemFonts: false, standardFontDataUrl: 'node_modules/pdfjs-dist/standard_fonts/' }).promise;
  let text = '';
  for (let n = 1; n <= doc.numPages; n++) {
    const content = await (await doc.getPage(n)).getTextContent();
    text += content.items.map((item) => ('str' in item ? item.str : '')).join(' ') + '\n';
  }
  await doc.loadingTask.destroy();
  return text;
}

/** Botón principal visible (grande) de la herramienta. */
export function mainButton(page: Page) {
  return page.locator('.actions .btn-primary:visible').first();
}

/**
 * Punto de la página del editor (en fracciones de su tamaño) en coordenadas de
 * la pantalla. Antes desplaza la ventana para que ese punto quede a la vista:
 * la página del editor puede ser más alta que la ventana.
 */
async function pagePoint(page: Page, x: number, y: number): Promise<[number, number]> {
  await page.evaluate((fy) => {
    const rect = document.querySelector('.editor-page')!.getBoundingClientRect();
    window.scrollBy(0, rect.top + rect.height * fy - window.innerHeight / 2);
  }, y);
  const box = (await page.locator('.editor-page').boundingBox())!;
  return [box.x + box.width * x, box.y + box.height * y];
}

/** Arrastra el ratón sobre la página del editor, en fracciones de su tamaño. */
export async function dragOnPage(page: Page, from: [number, number], to: [number, number]): Promise<void> {
  // Se desplaza al punto medio y se calculan ambos extremos con la misma posición.
  const [mx, my] = await pagePoint(page, (from[0] + to[0]) / 2, (from[1] + to[1]) / 2);
  const box = (await page.locator('.editor-page').boundingBox())!;
  const at = (p: [number, number]): [number, number] => [box.x + box.width * p[0], box.y + box.height * p[1]];
  const [x0, y0] = at(from);
  const [x1, y1] = at(to);
  await page.mouse.move(x0, y0);
  await page.mouse.down();
  await page.mouse.move(mx, my, { steps: 4 });
  await page.mouse.move(x1, y1, { steps: 4 });
  await page.mouse.up();
}

export async function clickOnPage(page: Page, x: number, y: number): Promise<void> {
  const [px, py] = await pagePoint(page, x, y);
  await page.mouse.click(px, py);
}
