// Créditos: «Hecho por JuiceeWrldd» al pie del inicio y «Creada por
// JuiceeWrldd» arriba de "Acerca de y licencias", con el enlace al repositorio.
// Solo son enlaces de texto a GitHub: la app no carga nada de GitHub y la CSP no cambia.
// (Como todas las pruebas, falla si hay una petición a una dirección externa.)

import { readFileSync } from 'node:fs';
import { expect, test } from './helpers';

const PROFILE = 'https://github.com/JuiceeWrldd';
const REPO = 'https://github.com/JuiceeWrldd/pdf-studio-app';

/** La CSP que la app tenía antes de los créditos (igual en index.html y firebase.json). */
const CSP = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; connect-src 'self' blob: data:; font-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'";

async function expectProfileLink(link: import('@playwright/test').Locator, href = PROFILE): Promise<void> {
  await expect(link).toBeVisible();
  await expect(link).toHaveAttribute('href', href);
  await expect(link).toHaveAttribute('target', '_blank');
  await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
}

test('Créditos al pie del inicio y en Acerca de, sin cargar nada de GitHub', async ({ page }) => {
  const requested: string[] = [];
  page.on('request', (request) => requested.push(request.url()));

  await page.goto('/');
  const footer = page.locator('.home-footer');
  await expectProfileLink(footer.getByRole('link', { name: 'Hecho por JuiceeWrldd', exact: true }));
  await expect(footer.getByRole('link', { name: 'Acerca de y licencias' })).toBeVisible();

  await footer.getByRole('link', { name: 'Acerca de y licencias' }).click();
  const credits = page.locator('.about-credits');
  await expect(credits).toContainText('PDF Studio');
  const version = JSON.parse(readFileSync('package.json', 'utf8')).version;
  await expect(credits).toContainText(`Versión ${version}`);
  await expect(credits).toContainText('Creada por JuiceeWrldd');
  await expect(credits).toContainText('Herramientas PDF privadas: tus archivos nunca salen de tu dispositivo');
  await expectProfileLink(credits.getByRole('link', { name: 'JuiceeWrldd', exact: true }));
  // Y el enlace al código fuente (repositorio público), con su licencia.
  await expectProfileLink(credits.getByRole('link', { name: 'github.com/JuiceeWrldd/pdf-studio-app', exact: true }), REPO);
  await expect(credits).toContainText('Licencia MIT');
  // Los créditos van arriba de todo, antes de las listas de licencias.
  const order = await page.evaluate(() => {
    const creditsBox = document.querySelector('.about-credits')!;
    const firstSection = document.querySelector('.about-section')!;
    return creditsBox.compareDocumentPosition(firstSection) & Node.DOCUMENT_POSITION_FOLLOWING;
  });
  expect(order).toBeTruthy();

  // Solo texto: ninguna imagen, ícono ni recurso de GitHub, y ninguna petición fuera de la app.
  expect(await page.locator('img[src*="github"], image[href*="github"], link[href*="github"], script[src*="github"]').count()).toBe(0);
  expect(requested.filter((url) => /github/i.test(url))).toEqual([]);
  expect(requested.filter((url) => !url.startsWith(new URL(page.url()).origin))).toEqual([]);
});

test('Créditos en el celular: el pie se ve completo y sin desbordar', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/');
  const author = page.locator('.home-footer').getByRole('link', { name: 'Hecho por JuiceeWrldd', exact: true });
  await author.scrollIntoViewIfNeeded();
  await expect(author).toBeInViewport();
  const box = (await author.boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(44);
  expect(box.x + box.width).toBeLessThanOrEqual(360);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});

test('La CSP sigue igual en index.html y en firebase.json', async () => {
  const html = readFileSync('index.html', 'utf8');
  const meta = html.match(/http-equiv="Content-Security-Policy"\s+content="([^"]+)"/)?.[1];
  expect(meta).toBe(CSP);
  const firebase = JSON.parse(readFileSync('firebase.json', 'utf8'));
  const headers = firebase.hosting.headers.flatMap((entry: { headers: { key: string; value: string }[] }) => entry.headers);
  expect(headers.find((header: { key: string }) => header.key === 'Content-Security-Policy')?.value).toBe(CSP);
  expect(meta).not.toMatch(/github/i);
});
