// Capturas de pantalla del README (docs/capturas/). Usa la app compilada y los
// archivos de prueba inventados de test-files/ (nada de documentos reales).
//
// Antes: npm run build, npm run test-files y, en otra terminal, npm run start.
// Luego: node scripts/make-screenshots.mjs

import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from '@playwright/test';

const BASE = 'http://localhost:4173/';
const OUT = 'docs/capturas';
const testFile = (name) => join('test-files', name);
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ channel: 'msedge' });

async function open(options) {
  const context = await browser.newContext({ locale: 'es-CO', ...options });
  const page = await context.newPage();
  // Igual que en las pruebas: ninguna petición fuera de la app.
  page.on('request', (request) => {
    if (!request.url().startsWith(BASE) && !/^(blob|data):/.test(request.url())) throw new Error(`Petición externa: ${request.url()}`);
  });
  return { context, page };
}

const desktop = { viewport: { width: 1280, height: 800 } };

// 1 y 2. Inicio en modo claro y oscuro.
for (const scheme of ['light', 'dark']) {
  const { context, page } = await open({ ...desktop, colorScheme: scheme });
  await page.goto(BASE);
  await page.locator('.tool-card').first().waitFor();
  await page.screenshot({ path: `${OUT}/inicio-${scheme === 'light' ? 'claro' : 'oscuro'}.png` });
  await context.close();
}

// 3. Editar PDF con un par de textos escritos (contrato inventado de prueba).
{
  const { context, page } = await open({ viewport: { width: 1280, height: 1000 } });
  await page.goto(`${BASE}#/edit`);
  await page.locator('input[type=file]').first().setInputFiles(testFile('contrato_version-1.pdf'));
  const canvas = page.locator('.editor-page canvas').first();
  await canvas.waitFor();
  await page.getByRole('button', { name: 'Alejar' }).click().catch(() => {});
  await page.waitForTimeout(800);
  const write = async (x, y, text, color) => {
    await page.getByRole('button', { name: 'Texto', exact: true }).click();
    const box = await canvas.boundingBox();
    await page.mouse.click(box.x + box.width * x, box.y + box.height * y);
    await page.keyboard.type(text);
    if (color) await page.getByRole('radio', { name: color }).click();
  };
  await write(0.6, 0.06, 'Revisado – 4/12/2026', 'Azul');
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/editor.png` });
  await context.close();
}

// 4. Copia de cédula en el celular, con el documento inventado de prueba.
{
  const { context, page } = await open({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.goto(`${BASE}#/id-copy`);
  for (const [index, side] of [[0, 'frente'], [1, 'reverso']]) {
    const face = page.locator('.id-face').nth(index);
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      face.getByRole('button', { name: /Elegir (archivo|otra)/ }).click(),
    ]);
    await chooser.setFiles(testFile(`cedula-prueba_${side}.jpg`));
    await face.locator('xpath=.').and(page.locator('.is-ready')).waitFor({ timeout: 30_000 });
  }
  await page.getByRole('button', { name: 'Banco', exact: true }).click();
  // La hoja lista, justo debajo del aviso de privacidad (que queda fijo arriba).
  await page.evaluate(() => {
    const panel = document.querySelector('.id-sheet-preview');
    const banner = document.querySelector('.privacy-banner');
    const offset = banner ? banner.getBoundingClientRect().bottom + 24 : 0;
    window.scrollTo(0, panel.getBoundingClientRect().top + window.scrollY - offset);
  });
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${OUT}/copia-cedula-celular.png` });
  await context.close();
}

await browser.close();
console.log(`Listo: capturas en ${OUT}/`);
