// Recortar PDF: deja visible solo una parte de las páginas.
//
// La persona ajusta un recuadro sobre la página (lo de afuera se ve
// oscurecido) y elige a qué páginas aplicarlo. Al descargar se cambia el área
// visible de esas páginas (CropBox). Funciona con páginas rotadas: el
// recuadro está en coordenadas de la página tal como se ve y se convierte al
// sistema del PDF con visualToPdf.
//
// OJO (y se avisa en pantalla): lo que queda afuera se oculta, pero sigue
// dentro del archivo. Para eliminar información de verdad está "Tapar datos".

import type { PDFPage } from 'pdf-lib';
import { formatSize, outputName } from '../../lib/download';
import { FriendlyError } from '../../lib/errors';
import { openForEdit, savePdf, type LoadedPdf } from '../../lib/pdf';
import { parseRanges, rangesToPages } from '../../lib/ranges';
import { visualSize, visualToPdf } from '../../lib/text-marks';
import { cropAreaKind, type CropAreaElement } from '../../editor/kinds/crop-area';
import { createPageEditor, type PageEditor } from '../../editor/page-editor';
import type { ElementKind } from '../../editor/types';
import { segmented, textField } from '../../ui/controls';
import { h, icon, notice } from '../../ui/dom';
import { icons } from '../../ui/icons';
import { createPdfLoader } from '../../ui/pdf-loader';
import { createProgress } from '../../ui/progress';
import { createTaskRunner, pagesLabel } from '../../ui/task';
import { resultButtons, deliver } from '../../ui/chain';

const KINDS = [cropAreaKind] as ElementKind[];
/** Margen inicial del recuadro, en proporción a la página. */
const START_MARGIN = 0.06;
const MM_PER_POINT = 25.4 / 72;

export const CROP_WARNING =
  'Recortar cambia solo el área visible: lo que queda afuera se oculta, pero sigue dentro del archivo y se puede recuperar. ' +
  'Para eliminar información de verdad usa "Tapar datos".';

type Target = 'current' | 'all' | 'range';

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Parte del recuadro que cae dentro de una página de ese tamaño (null si no cae nada). */
function fitRect(rect: Rect, page: { width: number; height: number }): Rect | null {
  const x1 = Math.max(0, rect.x);
  const y1 = Math.max(0, rect.y);
  const x2 = Math.min(page.width, rect.x + rect.w);
  const y2 = Math.min(page.height, rect.y + rect.h);
  if (x2 - x1 < 1 || y2 - y1 < 1) return null;
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

/** Cambia el área visible de una página de pdf-lib al recuadro (en coordenadas visuales). */
export function applyCrop(page: PDFPage, rect: Rect): void {
  const a = visualToPdf(page, rect.x, rect.y);
  const b = visualToPdf(page, rect.x + rect.w, rect.y + rect.h);
  page.setCropBox(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
}

export function mountCrop(root: HTMLElement): () => void {
  let pdf: LoadedPdf | undefined;
  let editor: PageEditor | undefined;
  let target: Target = 'current';

  const messages = h('div', { class: 'messages' });
  const progress = createProgress();
  const fileBar = h('p', { class: 'summary' });
  const editorSlot = h('div');
  const size = h('p', { class: 'hint crop-size', attrs: { role: 'status' } });

  const targetChoice = segmented<Target>('Aplicar el recorte a', [
    { value: 'current', label: 'Esta página' },
    { value: 'all', label: 'Todas las páginas' },
    { value: 'range', label: 'Algunas páginas' },
  ], 'current', (value) => {
    target = value;
    range.element.hidden = value !== 'range';
    refresh();
  });
  const range = textField('Páginas', { placeholder: 'Por ejemplo: 1-3, 5', hint: 'Escribe números de página separados por comas, o rangos con guion.' });
  range.element.hidden = true;
  const resetButton = h('button', { class: 'btn btn-ghost btn-small', attrs: { type: 'button' } }, icon(icons.reset), 'Toda la página');
  const marginButton = h('button', { class: 'btn btn-ghost btn-small', attrs: { type: 'button' } }, icon(icons.crop), 'Márgenes iguales');

  const options = h('section', { class: 'panel' },
    h('h2', { class: 'panel-title', text: 'Área que se conserva' }),
    h('p', { class: 'hint', text: 'Mueve el recuadro o arrastra sus esquinas. Lo oscurecido es lo que se va a ocultar.' }),
    h('div', { class: 'inline-actions' }, resetButton, marginButton),
    size,
    targetChoice.element,
    range.element,
  );

  const saveButton = h('button', { class: 'btn btn-primary btn-large', attrs: { type: 'button' } },
    icon(icons.download), 'Recortar y descargar');
  const results = h('div', { class: 'results' },
    fileBar,
    notice('warn', CROP_WARNING),
    options,
    editorSlot,
    h('div', { class: 'actions' }, saveButton, resultButtons(saveButton)));
  results.hidden = true;

  const area = () => (editor?.elements.find((item) => item.type === 'crop-area') as CropAreaElement | undefined);

  function refresh(): void {
    const current = area();
    if (!current || !editor) return;
    const mm = (pt: number) => Math.round(pt * MM_PER_POINT);
    size.textContent = `Área en la página ${current.page}: ${mm(current.w)} × ${mm(current.h)} mm (la página mide ${mm(editor.pageSize.width)} × ${mm(editor.pageSize.height)} mm).`;
  }

  /** Recuadro con márgenes iguales en una página de ese tamaño. */
  const withMargins = (page: { width: number; height: number }, margin = START_MARGIN): Rect => {
    const m = Math.min(page.width, page.height) * margin;
    return { x: m, y: m, w: page.width - 2 * m, h: page.height - 2 * m };
  };

  async function pageSize(pageNumber: number): Promise<{ width: number; height: number }> {
    const view = (await pdf!.preview.getPage(pageNumber)).getViewport({ scale: 1 });
    return { width: view.width, height: view.height };
  }

  /** Al cambiar de página, el recuadro la acompaña (recortado al tamaño de la página nueva). */
  async function follow(pageNumber: number): Promise<void> {
    const current = area();
    if (!current || !editor || current.page === pageNumber) return;
    const box = await pageSize(pageNumber);
    const rect = fitRect(current, box) ?? withMargins(box);
    editor.change(current.id, { page: pageNumber, ...rect });
    refresh();
  }

  resetButton.addEventListener('click', async () => {
    const current = area();
    if (!current || !editor) return;
    const box = await pageSize(current.page);
    editor.change(current.id, { x: 0, y: 0, w: box.width, h: box.height }, { undoable: true });
  });
  marginButton.addEventListener('click', async () => {
    const current = area();
    if (!current || !editor) return;
    // Márgenes iguales al más pequeño de los cuatro actuales, centrado.
    const box = await pageSize(current.page);
    const m = Math.max(0, Math.min(current.x, current.y, box.width - current.x - current.w, box.height - current.y - current.h));
    editor.change(current.id, { x: m, y: m, w: box.width - 2 * m, h: box.height - 2 * m }, { undoable: true });
  });

  const loader = createPdfLoader({
    multiple: false,
    title: 'Arrastra aquí el PDF que quieres recortar',
    messages,
    progress,
    onLoaded: ([loaded]) => {
      pdf = loaded;
      loader.element.hidden = true;
      fileBar.textContent = `${pdf.name} · ${pagesLabel(pdf.pageCount)} · ${formatSize(pdf.size)}`;
      editor = createPageEditor(loaded, {
        kinds: KINDS,
        onChange: () => {
          // Con Ctrl+Z el recuadro puede volver a otra página: se trae a la que se ve.
          const current = area();
          if (current && editor && current.page !== editor.page) void follow(editor.page);
          refresh();
        },
        onPageChange: (pageNumber) => void follow(pageNumber),
      });
      editorSlot.replaceChildren(editor.element);
      results.hidden = false;
      void pageSize(1).then((box) => {
        editor!.add<CropAreaElement>({ type: 'crop-area', page: 1, ...withMargins(box) })
        refresh();
      });
    },
  });

  root.append(messages, loader.element, results, progress.element);
  const run = createTaskRunner(messages, progress, () => [saveButton], () => !!pdf?.unlocked);

  saveButton.addEventListener('click', () => {
    const current = area();
    if (!pdf || !editor || !current) return;
    const source = pdf;
    const rect: Rect = { x: current.x, y: current.y, w: current.w, h: current.h };
    let pages: number[];
    try {
      pages =
        target === 'current' ? [current.page]
        : target === 'all' ? Array.from({ length: source.pageCount }, (_, i) => i + 1)
        : rangesToPages(parseRanges(range.value, source.pageCount));
    } catch (error) {
      if (error instanceof FriendlyError) range.setError(error.message);
      return;
    }

    void run('Recortando el PDF', async (report) => {
      const doc = await openForEdit(source.bytes);
      const all = doc.getPages();
      const skipped: number[] = [];
      pages.forEach((n, i) => {
        const page = all[n - 1];
        // En páginas de otro tamaño se usa la parte del recuadro que cae dentro.
        const fitted = fitRect(rect, visualSize(page));
        if (fitted) applyCrop(page, fitted);
        else skipped.push(n);
        report(((i + 1) / pages.length) * 0.8);
      });
      const bytes = await savePdf(doc);
      report(1);
      const name = outputName(source.name, 'recortado', 'pdf');
      deliver(bytes, name);
      const done = pages.length - skipped.length;
      let message = `Listo: se descargó "${name}" con ${pagesLabel(done)} ${done === 1 ? 'recortada' : 'recortadas'} (${formatSize(bytes.length)}).`;
      if (skipped.length) message += ` Las páginas ${skipped.join(', ')} quedaron igual: el recuadro cae fuera de ellas.`;
      return message;
    });
  });

  return () => {
    editor?.destroy();
    editor = undefined;
    pdf?.destroy();
    pdf = undefined;
  };
}
