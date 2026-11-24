// Compartir (sección 12.3): el resultado va al menú Compartir del sistema
// (Web Share API) sin pasar por Descargas. El menú real del sistema no se puede
// abrir en una prueba automática: se reemplaza por uno simulado que anota qué
// archivos recibió.

import type { Page } from '@playwright/test';
import { dragOnPage, expect, openTool, test, upload } from './helpers';

interface Shared { name: string; type: string; size: number; head: string }

/** Menú Compartir simulado. `fails`: cuántas veces responde "se necesita un toque nuevo". */
async function fakeShare(page: Page, fails = 0): Promise<void> {
  await page.addInitScript((failures) => {
    const w = window as unknown as { __shared: unknown[]; __fails: number };
    w.__shared = [];
    w.__fails = failures;
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: (data?: ShareData) => !!data?.files?.length });
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: async (data: ShareData) => {
        if (w.__fails > 0) {
          w.__fails--;
          throw new DOMException('Hace falta un toque', 'NotAllowedError');
        }
        w.__shared.push(await Promise.all((data.files ?? []).map(async (file) => ({
          name: file.name, type: file.type, size: file.size, head: new TextDecoder().decode(await file.slice(0, 5).arrayBuffer()),
        }))));
      },
    });
  }, fails);
}

async function shared(page: Page): Promise<Shared[][]> {
  return page.evaluate(() => (window as unknown as { __shared: Shared[][] }).__shared);
}

const share = (page: Page) => page.getByRole('button', { name: 'Compartir', exact: true });

function countDownloads(page: Page): { count: number } {
  const counter = { count: 0 };
  page.on('download', () => counter.count++);
  return counter;
}

test.describe('Compartir', () => {
  test('Unir PDF → Compartir: va al menú, sin descargar', async ({ page }) => {
    await fakeShare(page);
    const downloads = countDownloads(page);
    await openTool(page, 'merge');
    await upload(page, ['prueba_una-pagina.pdf', 'prueba_5-paginas.pdf']);
    await share(page).click();
    await expect.poll(() => shared(page)).toHaveLength(1);
    const [files] = await shared(page);
    expect(files).toEqual([expect.objectContaining({ name: 'prueba_una-pagina_unido.pdf', type: 'application/pdf', head: '%PDF-' })]);
    expect(downloads.count).toBe(0);
    await expect(page.locator('.notice-ok')).toHaveCount(0);
  });

  test('Separar: comparte todos los archivos juntos', async ({ page }) => {
    await fakeShare(page);
    await openTool(page, 'split');
    await upload(page, ['prueba_5-paginas.pdf']);
    await page.getByRole('button', { name: /Cada página por separado/ }).click();
    await share(page).click();
    await expect.poll(() => shared(page)).toHaveLength(1);
    const [files] = await shared(page);
    expect(files).toHaveLength(5);
    expect(files.every((file) => file.type === 'application/pdf' && file.head === '%PDF-')).toBe(true);
  });

  test('Proteger PDF: comparte el PDF con contraseña', async ({ page }) => {
    await fakeShare(page);
    await openTool(page, 'protect');
    await upload(page, ['prueba_una-pagina.pdf']);
    await expect(page.getByRole('button', { name: 'Usar en otra herramienta' })).toHaveCount(0);
    const fields = page.locator('input[type=password]');
    await fields.nth(0).fill('Clave-de-prueba-2026');
    await fields.nth(1).fill('Clave-de-prueba-2026');
    await share(page).click();
    await expect.poll(() => shared(page)).toHaveLength(1);
    const [files] = await shared(page);
    expect(files[0].name).toBe('prueba_una-pagina_protegido.pdf');
    // Los campos de contraseña quedan vacíos igual que al descargar.
    await expect(fields.nth(0)).toHaveValue('');
  });

  test('Comprimir y PDF a texto comparten el resultado que ya tienen', async ({ page }) => {
    await fakeShare(page);
    await openTool(page, 'compress');
    await upload(page, ['prueba_con-fotos.pdf']);
    await page.locator('.actions .btn-primary:visible').first().click();
    await expect(page.locator('.result-panel')).toBeVisible({ timeout: 60_000 });
    await page.locator('.result-panel').getByRole('button', { name: 'Compartir', exact: true }).click();
    await expect.poll(() => shared(page)).toHaveLength(1);
    expect((await shared(page))[0][0].name).toBe('prueba_con-fotos_comprimido.pdf');

    await page.goto('/#/pdf-to-text');
    await upload(page, ['contrato_version-1.pdf']);
    await expect(page.locator('.text-preview')).toHaveValue(/Contrato de arrendamiento/);
    await share(page).click();
    // Misma página (solo cambió la herramienta): es el segundo envío.
    await expect.poll(() => shared(page)).toHaveLength(2);
    const [text] = (await shared(page))[1];
    expect(text).toEqual(expect.objectContaining({ name: 'contrato_version-1_texto.txt', type: 'text/plain' }));
  });

  test('Si el navegador pide un toque nuevo: "Tu archivo está listo"', async ({ page }) => {
    await fakeShare(page, 1);
    await openTool(page, 'redact');
    await upload(page, ['prueba_una-pagina.pdf']);
    await expect(page.locator('.editor-page canvas')).toBeVisible();
    await page.getByRole('button', { name: 'Tapar', exact: true }).click();
    await dragOnPage(page, [0.05, 0.05], [0.95, 0.95]);
    await share(page).click();
    const dialog = page.locator('dialog.share-dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('prueba_una-pagina_datos-tapados.pdf');
    expect(await shared(page)).toHaveLength(0);
    await dialog.getByRole('button', { name: 'Compartir', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    expect((await shared(page))[0][0].name).toBe('prueba_una-pagina_datos-tapados.pdf');
  });

  test('Sin soporte para compartir archivos, el botón no aparece', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'canShare', { configurable: true, value: undefined });
    });
    await openTool(page, 'merge');
    await upload(page, ['prueba_una-pagina.pdf', 'prueba_5-paginas.pdf']);
    await expect(page.getByRole('button', { name: 'Usar en otra herramienta' })).toBeVisible();
    await expect(share(page)).toBeHidden();
  });
});
