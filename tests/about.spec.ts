// Pantalla "Acerca de y licencias" (#/acerca): enlace discreto al pie del
// inicio, con cada librería, fuente y recurso incluido, y los textos completos
// de las licencias OFL, Apache 2.0 y GPL v2 (Liberation Sans). La lista se
// arma al compilar (scripts/licenses.mjs).

import { readFileSync } from 'node:fs';
import { expect, test } from './helpers';

const REQUIRED = ['pdf.js', 'pdf-lib', 'fontkit', 'qpdf-wasm', 'qpdf', 'JSZip', 'Lucide', 'SortableJS', 'PT Serif', 'Courier Prime', 'Liberation Sans'];

test('Acerca de y licencias: desde el pie del inicio, completa y sin internet', async ({ page, context }) => {
  await page.goto('/');
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  const link = page.locator('.home-footer').getByRole('link', { name: 'Acerca de y licencias' });
  await expect(link).toBeVisible();
  await link.click();
  await expect(page.locator('.about-title')).toHaveText('Acerca de PDF Studio');
  const version = JSON.parse(readFileSync('package.json', 'utf8')).version;
  await expect(page.locator('.about')).toContainText(`Versión ${version}`);

  // Cada componente pedido, con versión, autor, licencia y enlace.
  const names = await page.locator('.about-name strong').allTextContents();
  for (const name of REQUIRED) expect(names, name).toContain(name);
  for (const card of await page.locator('.about-item').all()) {
    await expect(card.locator('.about-version')).not.toBeEmpty();
    await expect(card.locator('dd').nth(0)).not.toBeEmpty();
    await expect(card.locator('dd').nth(1)).not.toBeEmpty();
    await expect(card.locator('dd a')).toHaveAttribute('href', /^https:\/\//);
  }
  const cardOf = (name: string) => page.locator('.about-item').filter({ has: page.locator('.about-name strong', { hasText: name }) }).filter({ has: page.locator('.about-name strong').getByText(name, { exact: true }) });
  await expect(cardOf('Liberation Sans')).toContainText('OFL-1.1');
  await expect(cardOf('Liberation Sans')).toContainText('2.1.5');
  await expect(page.locator('.about')).not.toContainText('GPL v2 con excepción');
  await expect(cardOf('PT Serif')).toContainText('OFL-1.1');
  await expect(cardOf('Courier Prime')).toContainText('OFL-1.1');
  await expect(cardOf('pdf.js')).toContainText('Apache-2.0');
  await expect(cardOf('qpdf')).toContainText('Apache-2.0');

  // Textos completos de las licencias.
  const texts = page.locator('.about-section').last();
  await texts.getByText('SIL Open Font License 1.1').click();
  await expect(texts.locator('pre').first()).toContainText('PERMISSION & CONDITIONS');
  await texts.getByText('Apache License 2.0').click();
  await expect(texts.locator('pre').nth(1)).toContainText('TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION');

  // Sin internet también se abre.
  const sw = await (await page.request.get('/sw.js')).text();
  const total = JSON.parse(sw.match(/const FILES = (\[[\s\S]*?\]);/)![1]).length + 1;
  await expect.poll(() => page.evaluate(async () => {
    let n = 0;
    for (const key of await caches.keys()) n += (await (await caches.open(key)).keys()).length;
    return n;
  }), { timeout: 60_000 }).toBeGreaterThanOrEqual(total);
  await context.setOffline(true);
  await page.goto('/#/');
  await page.reload();
  await page.locator('.home-footer-link[href="#/acerca"]').click();
  await expect(page.locator('.about-item')).not.toHaveCount(0);
  await context.setOffline(false);
});

test('LICENCIAS-TERCEROS.md tiene lo mismo que la app', async () => {
  const md = readFileSync('LICENCIAS-TERCEROS.md', 'utf8');
  for (const name of REQUIRED) expect(md, name).toContain(`| ${name} |`);
  expect(md).toContain('SIL OPEN FONT LICENSE Version 1.1');
  expect(md).toContain('Apache License');
  expect(md).toContain('TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION');
  expect(md).not.toMatch(/heic/i);
  // Liberation Sans 2.1.5, con licencia OFL (ya no la 1.07 con GPL).
  expect(md).toContain('| Liberation Sans | 2.1.5 |');
  expect(md).not.toContain('GNU GENERAL PUBLIC LICENSE');
});
