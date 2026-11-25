// PDF a imágenes: guarda las páginas de un PDF como JPG o PNG.

import { baseName, formatSize, type OutputFile } from '../../lib/download';
import { FriendlyError } from '../../lib/errors';
import { canvasToBlob } from '../../lib/images';
import type { LoadedPdf } from '../../lib/pdf';
import { renderPage } from '../../lib/thumbnails';
import { segmented, slider } from '../../ui/controls';
import { h, icon, yieldToUi } from '../../ui/dom';
import { icons } from '../../ui/icons';
import { createPagePicker, type PagePicker } from '../../ui/page-picker';
import { createPdfLoader } from '../../ui/pdf-loader';
import { createProgress } from '../../ui/progress';
import { createTaskRunner, pagesLabel } from '../../ui/task';
import { resultButtons, deliverBlob, deliverMany } from '../../ui/chain';

type Format = 'jpg' | 'png';
type Dpi = '72' | '150' | '300';

/** Límite de píxeles por imagen para no agotar la memoria del navegador. */
const MAX_PIXELS = 60_000_000;
const MAX_SIDE = 16_000;

export function mountPdfToImages(root: HTMLElement): () => void {
  let pdf: LoadedPdf | undefined;
  let picker: PagePicker | undefined;

  const messages = h('div', { class: 'messages' });
  const progress = createProgress();
  const fileBar = h('p', { class: 'summary' });
  const pickerSlot = h('div');

  const quality = slider('Calidad del JPG', {
    min: 50, max: 100, step: 5, value: 85,
    format: (value) => `${value} %`,
  });
  const format = segmented<Format>('Formato', [
    { value: 'jpg', label: 'JPG (pesa menos)' },
    { value: 'png', label: 'PNG (máxima nitidez)' },
  ], 'jpg', () => {
    quality.element.hidden = format.value === 'png';
  });
  const dpi = segmented<Dpi>('Resolución', [
    { value: '72', label: '72 DPI (pantalla)' },
    { value: '150', label: '150 DPI (recomendada)' },
    { value: '300', label: '300 DPI (impresión)' },
  ], '150');

  const options = h('section', { class: 'panel' },
    h('h2', { class: 'panel-title', text: 'Opciones' }),
    h('div', { class: 'options-grid' }, format.element, dpi.element, quality.element),
    h('p', { class: 'hint', text: 'A mayor resolución, las imágenes se ven mejor pero pesan más y tardan más en generarse.' }),
  );

  const mainButton = h('button', { class: 'btn btn-primary btn-large', attrs: { type: 'button' } });
  const results = h('div', { class: 'results' },
    fileBar, options, pickerSlot, h('div', { class: 'actions' }, mainButton, resultButtons(mainButton)));
  results.hidden = true;

  const loader = createPdfLoader({
    multiple: false,
    readOnly: true, // solo lee el PDF: no hace falta "Reparar y continuar"
    title: 'Arrastra aquí el PDF que quieres convertir en imágenes',
    messages,
    progress,
    onLoaded: ([loaded]) => {
      pdf = loaded;
      loader.element.hidden = true;
      results.hidden = false;
      fileBar.textContent = `${pdf.name} · ${pagesLabel(pdf.pageCount)} · ${formatSize(pdf.size)}`;
      picker = createPagePicker(pdf, {
        label: 'Páginas que quieres convertir',
        selectAll: true,
        onChange: updateButton,
      });
      pickerSlot.replaceChildren(picker.element);
      updateButton(picker.pages);
    },
  });

  root.append(messages, loader.element, results, progress.element);
  const run = createTaskRunner(messages, progress, () => [mainButton]);

  function updateButton(pages: number[]): void {
    mainButton.disabled = pages.length === 0;
    mainButton.replaceChildren(
      icon(icons.download),
      pages.length ? `Convertir ${pagesLabel(pages.length)} a imagen` : 'Convertir a imágenes',
    );
  }

  mainButton.addEventListener('click', () => {
    if (!pdf || !picker) return;
    if (picker.validate()) return;
    const current = pdf;
    const pages = picker.pages;
    const type = format.value === 'jpg' ? 'image/jpeg' : 'image/png';
    const jpegQuality = quality.value / 100;
    const scale = Number(dpi.value) / 72;
    const base = baseName(current.name);
    const width = Math.max(2, String(current.pageCount).length);

    void run('Convirtiendo páginas', async (report) => {
      if (pages.length === 0) throw new FriendlyError('Elige al menos una página.');
      const files: OutputFile[] = [];
      let reduced = 0;
      for (let i = 0; i < pages.length; i++) {
        const page = await current.preview.getPage(pages[i]);
        const view = page.getViewport({ scale });
        // Páginas enormes (planos, afiches): se baja la resolución para que quepan en memoria.
        const fit = Math.min(1, Math.sqrt(MAX_PIXELS / (view.width * view.height)), MAX_SIDE / Math.max(view.width, view.height));
        if (fit < 1) reduced++;
        const canvas = await renderPage(current.preview, pages[i], { scale: scale * fit });
        let blob: Blob;
        try {
          blob = await canvasToBlob(canvas, type, jpegQuality);
        } finally {
          canvas.width = canvas.height = 0; // libera el lienzo antes de la página siguiente
        }
        files.push({ name: `${base}_pagina-${String(pages[i]).padStart(width, '0')}.${format.value}`, data: blob });
        report(((i + 1) / pages.length) * 0.9);
        await yieldToUi();
      }

      const note = reduced
        ? ` ${reduced === 1 ? 'Una página muy grande se guardó' : `${reduced} páginas muy grandes se guardaron`} con menor resolución para no agotar la memoria.`
        : '';
      if (files.length === 1) {
        await deliverBlob(files[0].data as Blob, files[0].name);
        report(1);
        return `Listo: se descargó "${files[0].name}" (${formatSize((files[0].data as Blob).size)}).${note}`;
      }
      const zipName = `${base}_imagenes.zip`;
      await deliverMany(files, zipName, (fraction) => report(0.9 + fraction * 0.1));
      return `Listo: se descargó "${zipName}" con ${files.length} imágenes.${note}`;
    });
  });

  return () => {
    pdf?.destroy();
    pdf = undefined;
  };
}
