// Una prueba por herramienta, sobre la versión compilada (npm run build + npm run start).
// Cada una carga un archivo de prueba, usa la herramienta y revisa lo descargado.
// Todas fallan si hay alguna petición a una dirección externa (ver helpers.ts).

import {
  clickOnPage, download, dragOnPage, expect, expectCleanPdf, fontNames, HEIC_MESSAGE, mainButton, openTool, pdfText, readPdf, test, testFile, upload,
} from './helpers';

test.describe('Organizar', () => {
  test('Unir PDF', async ({ page }) => {
    await openTool(page, 'merge');
    await upload(page, ['prueba_una-pagina.pdf', 'prueba_5-paginas.pdf']);
    await expect(page.locator('.file-card')).toHaveCount(2);
    const out = await download(page, () => mainButton(page).click());
    expect(out.name).toMatch(/_unido\.pdf$/);
    expect((await expectCleanPdf(out.bytes)).getPageCount()).toBe(6);
  });

  test('Separar PDF', async ({ page }) => {
    await openTool(page, 'split');
    await upload(page, ['prueba_5-paginas.pdf']);
    await page.locator('#split-range, .results input.text-input').first().fill('2-3');
    const out = await download(page, () => mainButton(page).click());
    expect(out.name).toMatch(/\.pdf$/);
    expect((await expectCleanPdf(out.bytes)).getPageCount()).toBe(2);
  });

  test('Organizar páginas', async ({ page }) => {
    await openTool(page, 'organize');
    await upload(page, ['prueba_rotadas.pdf']);
    await expect(mainButton(page)).toBeEnabled();
    const out = await download(page, () => mainButton(page).click());
    expect((await expectCleanPdf(out.bytes)).getPageCount()).toBe(4);
  });

  test('PDF de 300 páginas: las miniaturas lejos de la pantalla se liberan y vuelven', async ({ page }) => {
    await openTool(page, 'organize');
    await upload(page, ['prueba_grande_300-paginas.pdf']);
    const thumbs = page.locator('.page-card .thumb');
    await expect(thumbs).toHaveCount(300, { timeout: 60_000 });
    await expect(thumbs.first().locator('canvas')).toBeVisible();
    // Se baja hasta el final, de a una pantalla.
    for (;;) {
      const atEnd = await page.evaluate(() => {
        window.scrollBy(0, innerHeight);
        return window.scrollY + innerHeight >= document.documentElement.scrollHeight - 2;
      });
      await page.waitForTimeout(150);
      if (atEnd) break;
    }
    await expect(thumbs.last().locator('canvas')).toBeVisible({ timeout: 30_000 });
    // Solo quedan dibujadas las cercanas a la pantalla, no las 300.
    const drawn = await page.locator('.page-card .thumb canvas').count();
    expect(drawn).toBeGreaterThan(0);
    expect(drawn).toBeLessThan(120);
    await expect(thumbs.first().locator('canvas')).toHaveCount(0);
    // Al volver arriba, la primera se dibuja otra vez.
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(thumbs.first().locator('canvas')).toBeVisible();
  });

  test('Comparar PDF', async ({ page }) => {
    await openTool(page, 'compare');
    await upload(page, ['contrato_version-1.pdf'], 0);
    await expect(page.locator('.cmp-file').first()).toBeVisible();
    await upload(page, ['contrato_version-2.pdf'], 1);
    await page.getByRole('button', { name: 'Comparar', exact: true }).click();
    await expect(page.locator('.cmp-summary .summary')).toContainText('Se encontraron 6 cambios');
    await page.getByRole('button', { name: 'Siguiente' }).click();
    await expect(page.locator('.cmp-counter')).toHaveText('Cambio 1 de 6');
    await expect(page.locator('.cmp-mark.is-current').first()).toBeVisible();
  });
});

test.describe('Optimizar', () => {
  test('Comprimir PDF', async ({ page }) => {
    await openTool(page, 'compress');
    await upload(page, ['prueba_con-fotos.pdf']);
    await page.getByRole('button', { name: 'Comprimir PDF' }).click();
    const button = page.getByRole('button', { name: /Descargar (PDF comprimido|de todas formas)/ });
    await expect(button).toBeVisible({ timeout: 60_000 });
    const out = await download(page, () => button.click());
    expect(out.bytes.length).toBeLessThan((await import('node:fs')).statSync(testFile('prueba_con-fotos.pdf')).size);
    await expectCleanPdf(out.bytes);
  });

  test('Reparar PDF', async ({ page }) => {
    await openTool(page, 'repair');
    await upload(page, ['prueba_danado-recuperable.pdf']);
    const button = page.getByRole('button', { name: 'Descargar PDF reparado' });
    await expect(button).toBeVisible({ timeout: 60_000 });
    const out = await download(page, () => button.click());
    expect((await readPdf(out.bytes)).getPageCount()).toBe(5);
  });
});

test.describe('Convertir', () => {
  test('Imágenes a PDF', async ({ page }) => {
    await openTool(page, 'images-to-pdf');
    await upload(page, ['foto_horizontal.jpg', 'imagen_transparente.png', 'foto_celular_exif-girada.jpg']);
    await expect(page.locator('.image-card, .file-card')).toHaveCount(3);
    const out = await download(page, () => page.getByRole('button', { name: 'Crear PDF' }).click());
    expect((await expectCleanPdf(out.bytes)).getPageCount()).toBe(3);
  });

  test('PDF a imágenes', async ({ page }) => {
    await openTool(page, 'pdf-to-images');
    await upload(page, ['prueba_una-pagina.pdf']);
    const out = await download(page, () => mainButton(page).click());
    expect(out.name).toMatch(/_pagina-01\.jpg$/);
    expect(out.bytes.subarray(0, 3)).toEqual(Buffer.from([0xff, 0xd8, 0xff]));
  });

  test('PDF a texto', async ({ page }) => {
    await openTool(page, 'pdf-to-text');
    await upload(page, ['contrato_version-1.pdf']);
    await expect(page.locator('.text-preview')).toHaveValue(/Contrato de arrendamiento de vivienda/);
    await page.getByRole('radio', { name: 'Markdown (.md)' }).click();
    const out = await download(page, () => page.getByRole('button', { name: 'Descargar .md' }).click());
    expect(out.name).toBe('contrato_version-1_texto.md');
    const text = out.bytes.toString('utf8');
    expect(text).toContain('# Contrato de arrendamiento de vivienda');
    expect(text).toContain('- Pagar el canon en las fechas acordadas.');
    expect(text).toContain('encuentran conforme');
  });

  test('Escanear con cámara (cámara simulada)', async ({ page }) => {
    await openTool(page, 'camera-scan');
    await page.getByRole('button', { name: 'Abrir la cámara' }).click();
    const shutter = page.locator('.camera-shutter');
    await expect(shutter).toBeEnabled({ timeout: 30_000 });
    await shutter.click();
    await expect(shutter).toBeEnabled();
    await shutter.click();
    await page.getByRole('button', { name: 'Listo' }).click();
    await expect(page.locator('.scan-card')).toHaveCount(2, { timeout: 30_000 });
    // La cámara queda apagada al tocar "Listo".
    expect(await page.evaluate(() => [...document.querySelectorAll('video')].every((v) => !v.srcObject))).toBe(true);
    const out = await download(page, () => page.getByRole('button', { name: 'Crear PDF' }).click());
    expect(out.name).toMatch(/^escaneo_\d{4}-\d{2}-\d{2}\.pdf$/);
    expect((await expectCleanPdf(out.bytes)).getPageCount()).toBe(2);
  });

  test('Mejorar fotos de documentos', async ({ page }) => {
    await openTool(page, 'scan-enhance');
    await upload(page, ['foto_documento_inclinada.jpg']);
    await expect(page.locator('.scan-card')).toHaveCount(1, { timeout: 30_000 });
    await page.getByRole('radio', { name: 'Blanco y negro' }).click();
    const out = await download(page, () => page.getByRole('button', { name: 'Crear PDF' }).click());
    expect((await expectCleanPdf(out.bytes)).getPageCount()).toBe(1);
  });
});

test.describe('Editar', () => {
  test('Editar PDF (texto con tildes en las tres fuentes)', async ({ page }) => {
    await openTool(page, 'edit');
    await upload(page, ['prueba_una-pagina.pdf']);
    await expect(page.locator('.editor-page canvas')).toBeVisible();
    const fonts = ['Sencilla', 'Clásica', 'Máquina de escribir'];
    for (let i = 0; i < fonts.length; i++) {
      await page.getByRole('button', { name: 'Texto', exact: true }).click();
      await clickOnPage(page, 0.15, 0.25 + i * 0.1);
      await page.keyboard.type(`Prueba ñandú ¿sí? ${i + 1}`);
      await page.getByRole('radio', { name: fonts[i] }).click();
      await clickOnPage(page, 0.9, 0.95);
    }
    const out = await download(page, () => page.getByRole('button', { name: 'Guardar cambios y descargar' }).click());
    expect(out.name).toMatch(/_editado\.pdf$/);
    await expectCleanPdf(out.bytes);
    const text = await pdfText(out.bytes);
    for (let i = 1; i <= 3; i++) expect(text).toContain(`Prueba ñandú ¿sí? ${i}`);
    const embedded = await fontNames(out.bytes);
    expect(embedded).toMatch(/LiberationSans/);
    expect(embedded).toMatch(/PTSerif/);
    expect(embedded).toMatch(/CourierPrime/);
  });

  test('Marca de agua', async ({ page }) => {
    await openTool(page, 'watermark');
    await upload(page, ['prueba_5-paginas.pdf']);
    await page.getByLabel('Texto de la marca de agua').fill('Copia solo para trámite – 18/11/2026');
    const out = await download(page, () => page.getByRole('button', { name: /Aplicar marca de agua/ }).click());
    expect(out.name).toMatch(/_marca-agua\.pdf$/);
    expect((await expectCleanPdf(out.bytes)).getPageCount()).toBe(5);
  });

  test('Numerar páginas', async ({ page }) => {
    await openTool(page, 'page-numbers');
    await upload(page, ['prueba_5-paginas.pdf']);
    const out = await download(page, () => mainButton(page).click());
    const text = await pdfText(out.bytes);
    for (const n of ['1', '2', '3', '4', '5']) expect(text).toContain(n);
    await expectCleanPdf(out.bytes);
  });

  test('Recortar PDF', async ({ page }) => {
    await openTool(page, 'crop');
    await upload(page, ['prueba_una-pagina.pdf']);
    await expect(page.locator('.editor-page canvas')).toBeVisible();
    const out = await download(page, () => mainButton(page).click());
    const doc = await expectCleanPdf(out.bytes);
    const crop = doc.getPage(0).getCropBox();
    const media = doc.getPage(0).getMediaBox();
    expect(crop.width).toBeLessThan(media.width);
  });

  test('Firmar PDF (firma dibujada)', async ({ page }) => {
    await openTool(page, 'sign');
    await upload(page, ['prueba_una-pagina.pdf']);
    const pad = page.locator('.signature-pad');
    await expect(pad).toBeVisible();
    const box = (await pad.boundingBox())!;
    await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.6);
    await page.mouse.down();
    for (let i = 1; i <= 12; i++) {
      await page.mouse.move(box.x + box.width * (0.2 + i * 0.05), box.y + box.height * (0.6 - Math.sin(i) * 0.2));
    }
    await page.mouse.up();
    await page.getByRole('button', { name: 'Usar esta firma' }).first().click();
    await page.getByRole('button', { name: 'Poner la firma 1 en la página' }).click();
    await expect(page.getByRole('button', { name: 'Guardar y descargar' })).toBeEnabled();
    const out = await download(page, () => page.getByRole('button', { name: 'Guardar y descargar' }).click());
    await expectCleanPdf(out.bytes);
    expect(out.bytes.toString('latin1')).toMatch(/\/Subtype\s*\/Image/);
  });

  test('Rellenar formularios', async ({ page }) => {
    await openTool(page, 'fill-form');
    await upload(page, ['prueba_formulario.pdf']);
    const field = page.getByLabel('Nombre completo');
    await field.fill('María José Núñez');
    const out = await download(page, () => page.getByRole('button', { name: 'Guardar y descargar' }).click());
    const doc = await expectCleanPdf(out.bytes);
    expect(doc.getForm().getTextField('topmostSubform[0].Page1[0].nombre_completo[0]').getText()).toBe('María José Núñez');
  });

  test('Crear formularios', async ({ page }) => {
    await openTool(page, 'create-form');
    await upload(page, ['prueba_una-pagina.pdf']);
    await expect(page.locator('.editor-page canvas')).toBeVisible();
    await page.getByRole('button', { name: 'Texto', exact: true }).click();
    await dragOnPage(page, [0.2, 0.3], [0.6, 0.35]);
    await page.getByRole('button', { name: 'Casilla', exact: true }).click();
    await dragOnPage(page, [0.2, 0.5], [0.25, 0.53]);
    const out = await download(page, () => page.getByRole('button', { name: 'Guardar y descargar' }).click());
    const doc = await expectCleanPdf(out.bytes);
    expect(doc.getForm().getFields().length).toBe(2);
  });
});

test.describe('Seguridad', () => {
  test('Proteger PDF', async ({ page }) => {
    await openTool(page, 'protect');
    await upload(page, ['prueba_una-pagina.pdf']);
    const fields = page.locator('input[type=password]');
    await fields.nth(0).fill('Clave-de-prueba-2026');
    await fields.nth(1).fill('Clave-de-prueba-2026');
    const out = await download(page, () => page.getByRole('button', { name: 'Proteger PDF' }).click());
    expect(out.bytes.toString('latin1')).toContain('/Encrypt');
    // Los campos de contraseña quedan vacíos al terminar (regla de privacidad 8).
    await expect(fields.nth(0)).toHaveValue('');
  });

  test('Tapar datos (el texto tapado desaparece del archivo)', async ({ page }) => {
    await openTool(page, 'redact');
    await upload(page, ['prueba_una-pagina.pdf']);
    await expect(page.locator('.editor-page canvas')).toBeVisible();
    await page.getByRole('button', { name: 'Tapar', exact: true }).click();
    await dragOnPage(page, [0.05, 0.05], [0.95, 0.95]);
    const out = await download(page, () => page.getByRole('button', { name: 'Tapar y descargar' }).click());
    await expectCleanPdf(out.bytes);
    expect((await pdfText(out.bytes)).trim()).toBe('');
  });
});

test.describe('Archivos especiales', () => {
  test('PDF con contraseña: se pide, se abre y el resultado avisa que no tiene contraseña', async ({ page }) => {
    await openTool(page, 'merge');
    await upload(page, ['prueba_con-contrasena.pdf']);
    const field = page.locator('.password-prompt input[type=password], input[type=password]').first();
    await field.fill('incorrecta');
    await field.press('Enter');
    await expect(page.getByText(/no es correcta/i).first()).toBeVisible();
    await field.fill('prueba123');
    await field.press('Enter');
    await expect(page.locator('.file-card')).toHaveCount(1);
    await expect(page.getByText(/se abrió con tu contraseña/)).toBeVisible();
  });

  test('Foto HEIC: no se abre y se explica cómo convertirla', async ({ page }) => {
    const heic = { name: 'foto_iphone.heic', mimeType: 'image/heic', buffer: Buffer.from('foto HEIC de prueba') };
    // En las zonas de fotos (Imágenes a PDF, Mejorar fotos)…
    for (const tool of ['images-to-pdf', 'scan-enhance']) {
      await openTool(page, tool);
      await page.locator('input[type=file]').first().setInputFiles(heic);
      await expect(page.locator('.notice-error')).toHaveText(`"foto_iphone.heic": ${HEIC_MESSAGE}`);
    }
    // …y al poner una imagen en Editar PDF (aunque llegue sin el tipo, solo por el nombre).
    await openTool(page, 'edit');
    await upload(page, ['prueba_una-pagina.pdf']);
    await expect(page.locator('.editor-page canvas').first()).toBeVisible();
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: /Imagen/ }).first().click()]);
    await chooser.setFiles({ ...heic, mimeType: '' });
    await expect(page.locator('.notice-error')).toContainText(HEIC_MESSAGE);
  });
});
