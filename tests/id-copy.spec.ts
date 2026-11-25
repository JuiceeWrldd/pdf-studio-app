// Copia de cédula (versión 1.1). Usa fotos de un documento INVENTADO
// (scripts/make-id-test-photos.mjs) y la cámara simulada del navegador.

import { devices, type Page } from '@playwright/test';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { PDFName, PDFRawStream, type PDFDocument } from 'pdf-lib';
import { download, expect, expectCleanPdf, HEIC_MESSAGE, openTool, test, testFile } from './helpers';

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

/** Carga el frente y el reverso de prueba desde archivo. */
async function loadBothFaces(page: Page): Promise<void> {
  for (const [index, side] of [[0, 'frente'], [1, 'reverso']] as const) {
    await choose(page, index, `cedula-prueba_${side}.jpg`);
    await expect(face(page, index)).toHaveClass(/is-ready/, { timeout: 30_000 });
  }
}

/**
 * La hoja del PDF es una sola imagen JPEG: se extrae y se miden las zonas que
 * no son blancas (cada cara del documento), en milímetros.
 */
async function sheetPixels(doc: PDFDocument) {
  const images = doc.context.enumerateIndirectObjects()
    .map(([, object]) => object)
    .filter((object): object is PDFRawStream => object instanceof PDFRawStream && object.dict.get(PDFName.of('Subtype')) === PDFName.of('Image'));
  expect(images).toHaveLength(1);
  const image = await loadImage(Buffer.from(images[0].contents));
  const canvas = createCanvas(image.width, image.height);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(image, 0, 0);
  return ctx.getImageData(0, 0, image.width, image.height);
}

async function measureSheet(doc: PDFDocument, pageWidthMm: number) {
  const { data, width, height } = await sheetPixels(doc);
  const mm = pageWidthMm / width;
  const ink = (x: number, y: number) => {
    const i = (y * width + x) * 4;
    return Math.min(data[i], data[i + 1], data[i + 2]) < 240;
  };
  // Filas con algo dibujado → bandas (una por cara).
  const bands: { top: number; bottom: number; left: number; right: number }[] = [];
  let current: { top: number; bottom: number; left: number; right: number } | null = null;
  for (let y = 0; y < height; y++) {
    let left = -1;
    let right = -1;
    for (let x = 0; x < width; x++) {
      if (ink(x, y)) {
        if (left < 0) left = x;
        right = x;
      }
    }
    if (left >= 0) {
      if (!current) bands.push((current = { top: y, bottom: y, left, right }));
      current.bottom = y;
      current.left = Math.min(current.left, left);
      current.right = Math.max(current.right, right);
    } else {
      current = null;
    }
  }
  // Dentro de cada banda, columnas vacías separan las caras que van lado a lado.
  const boxes = bands.flatMap((b) => {
    const found: { left: number; right: number }[] = [];
    let open: { left: number; right: number } | null = null;
    for (let x = b.left; x <= b.right + 1; x++) {
      let any = false;
      for (let y = b.top; y <= b.bottom && x <= b.right; y += 2) if (ink(x, y)) { any = true; break; }
      if (any) {
        if (!open) found.push((open = { left: x, right: x }));
        open.right = x;
      } else {
        open = null;
      }
    }
    return found.map((c) => ({ ...b, left: c.left, right: c.right }));
  });
  return {
    pixels: { width, height },
    rows: bands.length,
    boxes: boxes.map((b) => ({ width: (b.right - b.left + 1) * mm, height: (b.bottom - b.top + 1) * mm, left: b.left * mm, top: b.top * mm })),
    faces: bands.map((b) => ({
      width: (b.right - b.left + 1) * mm,
      height: (b.bottom - b.top + 1) * mm,
      left: b.left * mm,
      right: (width - 1 - b.right) * mm,
      top: b.top * mm,
      bottom: (height - 1 - b.bottom) * mm,
    })),
  };
}

test.describe('Copia de cédula', () => {
  test('Está en la sección Convertir, como las demás (sin bloque destacado)', async ({ page }) => {
    await page.goto('/');
    const card = page.locator('.tool-section[data-section="convertir"] .tool-card', { hasText: 'Copia de cédula' });
    await expect(card).toBeVisible();
    await expect(card.locator('svg')).toBeVisible();
    // Aparece una sola vez en el inicio.
    await expect(page.locator('.tool-card', { hasText: 'Copia de cédula' })).toHaveCount(1);
    // El buscador la encuentra.
    await page.getByRole('searchbox').fill('cedula');
    await expect(card).toBeVisible();
    await card.click();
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

  test('Foto HEIC: mensaje amable', async ({ page }) => {
    await openTool(page, 'id-copy');
    await choose(page, 0, { name: 'cedula_iphone.heic', mimeType: 'image/heic', buffer: Buffer.from('foto HEIC de prueba') });
    await expect(page.locator('.notice-error')).toHaveText(`"cedula_iphone.heic": ${HEIC_MESSAGE}`);
    await expect(face(page, 0)).not.toHaveClass(/is-ready/);
  });

  test('Hoja: vista previa y PDF Carta con la cédula a tamaño real', async ({ page }) => {
    await openTool(page, 'id-copy');
    const button = page.getByRole('button', { name: 'Descargar PDF' });
    await expect(button).toBeDisabled();
    await expect(page.locator('.id-download-hint')).toContainText('falta la foto del frente y del reverso');
    await loadBothFaces(page);
    await expect(button).toBeEnabled();
    await expect(page.locator('.id-sheet-caption')).toHaveText('Vista previa · hoja Carta · cédula tamaño real (8,56 × 5,4 cm)');
    await expect(page.locator('.id-download-hint')).toContainText('Tamaño real');
    const out = await download(page, () => button.click());
    expect(out.name).toMatch(/^copia-cedula_\d{4}-\d{2}-\d{2}\.pdf$/);
    const doc = await expectCleanPdf(out.bytes);
    expect(doc.getPageCount()).toBe(1);
    const { width, height } = doc.getPage(0).getSize();
    expect([Math.round(width), Math.round(height)]).toEqual([612, 792]);

    const sheet = await measureSheet(doc, 215.9);
    expect(sheet.pixels).toEqual({ width: 2550, height: 3300 }); // 300 DPI
    expect(sheet.faces).toHaveLength(2);
    for (const f of sheet.faces) {
      // Medida real de la cédula: 85,6 × 54 mm (con medio milímetro de tolerancia).
      expect(Math.abs(f.width - 85.6)).toBeLessThan(0.5);
      expect(Math.abs(f.height - 54)).toBeLessThan(0.5);
      // Centrada a lo ancho.
      expect(Math.abs(f.left - f.right)).toBeLessThan(0.5);
    }
    // Centradas a lo alto y con buen espacio entre ellas.
    expect(Math.abs(sheet.faces[0].top - sheet.faces[1].bottom)).toBeLessThan(0.5);
    const gap = sheet.faces[1].top - (sheet.faces[0].top + sheet.faces[0].height);
    expect(gap).toBeGreaterThan(12);
    expect(gap).toBeLessThan(25);
  });

  test('Hoja: Oficio con la cédula al doble', async ({ page }) => {
    await openTool(page, 'id-copy');
    await loadBothFaces(page);
    await page.getByRole('radio', { name: 'Oficio' }).click();
    await page.getByRole('radio', { name: 'El doble' }).click();
    await expect(page.locator('.id-sheet-caption')).toHaveText('Vista previa · hoja Oficio · cédula el doble (17,12 × 10,8 cm)');
    const out = await download(page, () => page.getByRole('button', { name: 'Descargar PDF' }).click());
    const doc = await expectCleanPdf(out.bytes);
    const { width, height } = doc.getPage(0).getSize();
    expect([Math.round(width), Math.round(height)]).toEqual([612, 936]);
    const sheet = await measureSheet(doc, 215.9);
    expect(sheet.faces).toHaveLength(2);
    for (const f of sheet.faces) {
      expect(Math.abs(f.width - 171.2)).toBeLessThan(0.6);
      expect(Math.abs(f.height - 108)).toBeLessThan(0.6);
    }
  });

  test('Marca de agua: activada, con la entidad y la fecha, solo sobre las caras', async ({ page }) => {
    await openTool(page, 'id-copy');
    await loadBothFaces(page);
    const toggle = page.getByLabel('Poner marca de agua (recomendado)');
    await expect(toggle).toBeChecked();
    const now = new Date();
    const today = `${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`;
    const sample = page.locator('.id-watermark-sample');
    await expect(sample).toContainText(`«Copia solo para trámite – ${today}»`);
    await expect(sample).toContainText('Escribe la entidad');
    // Atajo "Banco" y se completa el nombre; fecha cambiada a mano.
    await page.getByRole('button', { name: 'Banco', exact: true }).click();
    await page.keyboard.type('de Prueba');
    await page.getByLabel('Fecha').fill('2026-01-05');
    await expect(sample).toHaveText('Así se verá: «Copia solo para trámite ante Banco de Prueba – 05/01/2026»');

    const withMark = await download(page, () => page.getByRole('button', { name: 'Descargar PDF' }).click());
    await toggle.uncheck();
    await expect(page.locator('.id-watermark .notice-warn')).toBeVisible();
    await expect(page.getByLabel('¿Para qué entidad es la copia?')).toBeHidden();
    const without = await download(page, () => page.getByRole('button', { name: 'Descargar PDF' }).click());

    // La marca de agua está DENTRO de la imagen de la hoja (no es una capa aparte)…
    const marked = await expectCleanPdf(withMark.bytes);
    const plain = await expectCleanPdf(without.bytes);
    const a = await sheetPixels(marked);
    const b = await sheetPixels(plain);
    const { faces } = await measureSheet(plain, 215.9);
    expect(faces).toHaveLength(2);
    const pxPerMm = b.width / 215.9;
    const inFace = (x: number, y: number) => faces.some((f) =>
      x >= f.left * pxPerMm && x <= (215.9 - f.right) * pxPerMm && y >= f.top * pxPerMm && y <= f.top * pxPerMm + f.height * pxPerMm);
    let changedInside = 0;
    let inside = 0;
    let changedOutside = 0;
    for (let y = 0; y < b.height; y += 2) {
      for (let x = 0; x < b.width; x += 2) {
        const i = (y * b.width + x) * 4;
        const diff = Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i + 1] - b.data[i + 1]) + Math.abs(a.data[i + 2] - b.data[i + 2]);
        if (inFace(x, y)) {
          inside++;
          if (diff > 60) changedInside++;
        } else if (diff > 60) {
          changedOutside++;
        }
      }
    }
    // …cubre buena parte de cada cara (mosaico) y no se sale de ellas.
    expect(changedInside / inside).toBeGreaterThan(0.08);
    expect(changedOutside).toBe(0);
    // Sigue siendo una sola página con una sola imagen (ver sheetPixels): no hay texto aparte que borrar.
    expect(marked.getPageCount()).toBe(1);
  });

  test('Varios documentos: hasta 4 en la misma hoja, uno por fila, a tamaño real', async ({ page }) => {
    await openTool(page, 'id-copy');
    await page.getByRole('button', { name: 'Tarjeta de identidad' }).click();
    await expect(page.locator('.id-doc')).toHaveCount(2);
    await expect(page.locator('.id-doc').nth(1).getByLabel('Tipo de documento')).toHaveValue('tarjeta');
    await expect(page.locator('.id-doc').nth(0).locator('.panel-title')).toHaveText('Documento 1');
    // Las 4 caras (las fotos de prueba sirven para los dos documentos).
    for (let i = 0; i < 4; i++) {
      await choose(page, i, `cedula-prueba_${i % 2 === 0 ? 'frente' : 'reverso'}.jpg`);
      await expect(face(page, i)).toHaveClass(/is-ready/, { timeout: 30_000 });
    }
    await expect(page.locator('.id-editor .panel-title')).toHaveText('Ajustar: Reverso del documento 2 (tarjeta)');
    await expect(page.locator('.id-sheet-caption')).toHaveText('Vista previa · hoja Carta · documentos tamaño real (8,56 × 5,4 cm)');

    const two = await download(page, () => page.getByRole('button', { name: 'Descargar PDF' }).click());
    expect(two.name).toMatch(/^copia-documentos_/);
    const sheet = await measureSheet(await expectCleanPdf(two.bytes), 215.9);
    // Dos filas (una por documento), cada una con frente y reverso lado a lado, a tamaño real.
    expect(sheet.rows).toBe(2);
    expect(sheet.boxes).toHaveLength(4);
    for (const box of sheet.boxes) {
      expect(Math.abs(box.width - 85.6)).toBeLessThan(0.5);
      expect(Math.abs(box.height - 54)).toBeLessThan(0.5);
    }

    // Hasta 4 documentos: después, los botones de agregar se desactivan.
    await page.getByRole('button', { name: 'Licencia de conducción' }).click();
    await page.getByRole('button', { name: 'Otra cédula' }).click();
    await expect(page.locator('.id-doc')).toHaveCount(4);
    await expect(page.getByRole('button', { name: 'Otro documento' })).toBeDisabled();
    await expect(page.locator('.id-add .hint')).toContainText('Caben hasta 4 documentos');
    // 4 documentos caben a tamaño real en Carta (no se achican).
    await expect(page.locator('.id-sheet-caption')).toHaveText('Vista previa · hoja Carta · documentos tamaño real (8,56 × 5,4 cm)');
    await expect(page.getByRole('button', { name: 'Descargar PDF' })).toBeDisabled();
    await expect(page.locator('.id-download-hint')).toContainText('faltan 4 fotos');

    // Quitar un documento con fotos pide confirmación.
    page.once('dialog', (dialog) => void dialog.accept());
    await page.locator('.id-doc').nth(1).getByRole('button', { name: 'Quitar documento' }).click();
    await expect(page.locator('.id-doc')).toHaveCount(3);
    await expect(page.getByRole('button', { name: 'Otro documento' })).toBeEnabled();
  });
});

test.describe('Copia de cédula en el celular (con el dedo)', () => {
  // Celular simulado (sin cambiar de navegador: se sigue usando Edge).
  const { defaultBrowserType: _browser, ...phone } = devices['Pixel 7'];
  test.use(phone);

  test('Botones grandes, tocar la hoja abre la cara y la esquina se mueve con el dedo', async ({ page }) => {
    await openTool(page, 'id-copy');
    await loadBothFaces(page);
    // Todos los botones de la herramienta miden al menos 44 px de alto (cómodos para el dedo).
    const small = await page.locator('.tool-body button:visible').evaluateAll((buttons) =>
      buttons.filter((b) => b.getBoundingClientRect().height < 43.5 && !b.classList.contains('scan-handle'))
        .map((b) => `${b.textContent?.trim() || b.getAttribute('aria-label')} (${Math.round(b.getBoundingClientRect().height)} px)`));
    expect(small).toEqual([]);

    // Tocar el frente en la vista previa de la hoja lo abre en el editor, a la vista.
    await page.getByRole('button', { name: 'Listo, ver la hoja' }).tap();
    const canvas = page.locator('.id-sheet-canvas');
    await expect(canvas).toBeInViewport();
    // La pantalla baja con un desplazamiento suave: se espera a que la hoja quede quieta.
    let last = -1;
    await expect.poll(async () => {
      const y = (await canvas.boundingBox())!.y;
      const still = Math.abs(y - last) < 0.5;
      last = y;
      return still;
    }, { intervals: [150] }).toBe(true);
    const box = (await canvas.boundingBox())!;
    // El frente está arriba del centro de la hoja (a tamaño real, entre 30 % y 48 % del alto).
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height * 0.4);
    await expect(page.locator('.id-editor .panel-title')).toHaveText('Ajustar: Frente de la cédula');
    await expect(page.locator('.id-editor .panel-title')).toBeInViewport();

    // Arrastrar una esquina con el dedo (eventos táctiles de puntero).
    const handle = page.locator('.id-editor .scan-handle').nth(2);
    await handle.scrollIntoViewIfNeeded();
    const before = await handle.evaluate((el: HTMLElement) => parseFloat(el.style.left));
    const start = (await handle.boundingBox())!;
    const at = { x: start.x + start.width / 2, y: start.y + start.height / 2 };
    const pointer = (type: string, x: number, y: number) => handle.dispatchEvent(type, {
      pointerId: 7, pointerType: 'touch', isPrimary: true, button: 0, buttons: type === 'pointerup' ? 0 : 1, clientX: x, clientY: y,
    });
    await pointer('pointerdown', at.x, at.y);
    await expect(page.locator('.id-editor .scan-loupe')).toBeVisible(); // la lupa muestra lo que tapa el dedo
    await pointer('pointermove', at.x - 20, at.y - 10);
    await pointer('pointerup', at.x - 20, at.y - 10);
    const after = await handle.evaluate((el: HTMLElement) => parseFloat(el.style.left));
    expect(after).toBeLessThan(before - 1);
    await expect(page.locator('.id-editor .scan-loupe')).toBeHidden();
  });
});
