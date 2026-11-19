// Copia de cédula (versión 1.1). Usa fotos de un documento INVENTADO
// (scripts/make-id-test-photos.mjs) y la cámara simulada del navegador.

import type { Page } from '@playwright/test';
import { expect, openTool, test, testFile } from './helpers';

/** Esquinas reales del documento en cada foto (fracciones), según el script de las fotos. */
const REAL = {
  frente: [[0.1938, 0.275], [0.8063, 0.2417], [0.8313, 0.7917], [0.1688, 0.8]],
  reverso: [[0.1625, 0.25], [0.7813, 0.3], [0.7625, 0.8333], [0.1437, 0.775]],
};

const face = (page: Page, index: number) => page.locator('.id-face').nth(index);

async function choose(page: Page, index: number, file: string | { name: string; mimeType: string; buffer: Buffer }) {
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    face(page, index).getByRole('button', { name: /Elegir (archivo|otra)/ }).click(),
  ]);
  await chooser.setFiles(typeof file === 'string' ? testFile(file) : file);
}

/** Esquinas que muestra el editor (las manijas se ubican en % de la foto). */
async function corners(page: Page): Promise<number[][]> {
  return page.locator('.id-editor .scan-handle').evaluateAll((handles) =>
    handles.map((handle) => [parseFloat((handle as HTMLElement).style.left) / 100, parseFloat((handle as HTMLElement).style.top) / 100]));
}

test.describe('Copia de cédula', () => {
  test('Está destacada en el inicio', async ({ page }) => {
    await page.goto('/');
    const featured = page.locator('.featured .tool-card-featured');
    await expect(featured).toHaveText(/Copia de cédula/);
    await expect(featured.locator('svg')).toBeVisible();
    // Al buscar, aparece en su sección como las demás.
    await page.getByRole('searchbox').fill('cedula');
    await expect(page.locator('.featured')).toBeHidden();
    await expect(page.locator('.tool-section .tool-card', { hasText: 'Copia de cédula' })).toBeVisible();
    await page.locator('.tool-section .tool-card', { hasText: 'Copia de cédula' }).click();
    await expect(page.locator('.tool-header h1')).toHaveText('Copia de cédula');
  });

  test('Fotos desde archivo: se encuentran los bordes y se pueden ajustar', async ({ page }) => {
    await openTool(page, 'id-copy');
    await expect(page.locator('.id-face')).toHaveCount(2);
    await expect(page.locator('.id-summary')).toContainText('frente y la del reverso');

    for (const [index, side] of [[0, 'frente'], [1, 'reverso']] as const) {
      await choose(page, index, `cedula-prueba_${side}.jpg`);
      await expect(face(page, index)).toHaveClass(/is-ready/, { timeout: 30_000 });
      await expect(face(page, index).locator('canvas')).toBeVisible();
      const label = side === 'frente' ? 'Frente' : 'Reverso';
      await expect(page.locator('.id-editor .panel-title')).toHaveText(`Ajustar: ${label} de la cédula`);
      await expect(page.locator('.id-editor .scan-status')).toContainText('Se encontraron los bordes del documento');
      // Las esquinas encontradas quedan a menos de 2 % de las reales.
      const found = await corners(page);
      found.forEach(([x, y], i) => {
        expect(Math.abs(x - REAL[side][i][0]), `esquina ${i} x`).toBeLessThan(0.02);
        expect(Math.abs(y - REAL[side][i][1]), `esquina ${i} y`).toBeLessThan(0.02);
      });
    }
    await expect(page.locator('.id-summary')).toContainText('Listo: las dos caras');

    // Ajuste manual: la esquina se mueve con el teclado (y con el dedo, igual que en Mejorar fotos).
    await face(page, 0).getByRole('button', { name: 'Ajustar esquinas' }).click();
    await expect(page.locator('.id-editor .panel-title')).toHaveText('Ajustar: Frente de la cédula');
    const before = (await corners(page))[0];
    const handle = page.locator('.id-editor .scan-handle').first();
    await handle.focus();
    for (let i = 0; i < 5; i++) await handle.press('Shift+ArrowRight');
    const after = (await corners(page))[0];
    expect(after[0]).toBeGreaterThan(before[0]);

    // Quitar una cara.
    await face(page, 1).getByRole('button', { name: 'Quitar' }).click();
    await expect(face(page, 1)).not.toHaveClass(/is-ready/);
    await expect(page.locator('.id-summary')).toContainText('Falta la foto del reverso');
  });

  test('Cámara: toma el frente, pasa sola al reverso y se apaga', async ({ page }) => {
    await openTool(page, 'id-copy');
    await face(page, 0).getByRole('button', { name: 'Tomar foto' }).click();
    const camera = page.locator('.id-camera');
    await expect(camera).toBeVisible();
    await expect(camera.locator('.id-camera-title')).toHaveText('Foto del frente de la cédula');
    await expect.poll(() => camera.locator('video').evaluate((v: HTMLVideoElement) => v.videoWidth)).toBeGreaterThan(0);
    await camera.getByRole('button', { name: 'Tomar foto' }).click();
    await expect(camera.locator('.id-camera-title')).toHaveText('Foto del reverso de la cédula');
    await camera.getByRole('button', { name: 'Tomar foto' }).click();
    await expect(camera).toBeHidden();
    await expect(face(page, 0)).toHaveClass(/is-ready/, { timeout: 30_000 });
    await expect(face(page, 1)).toHaveClass(/is-ready/, { timeout: 30_000 });
    // La cámara quedó apagada y la primera foto, abierta en el editor.
    expect(await camera.locator('video').evaluate((v: HTMLVideoElement) => v.srcObject)).toBeNull();
    await expect(page.locator('.id-editor .panel-title')).toHaveText('Ajustar: Frente de la cédula');
  });

  test('Foto HEIC dañada: mensaje amable', async ({ page }) => {
    await openTool(page, 'id-copy');
    await choose(page, 0, { name: 'cedula_iphone.heic', mimeType: 'image/heic', buffer: Buffer.from('esto no es una foto HEIC') });
    await expect(page.locator('.notice-error')).toContainText('cedula_iphone.heic');
    await expect(face(page, 0)).not.toHaveClass(/is-ready/);
  });
});
