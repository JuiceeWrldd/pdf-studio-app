// Unir PDF: junta varios archivos en uno solo, en el orden elegido.

import { PDFDocument } from 'pdf-lib';
import { formatSize, outputName } from '../../lib/download';
import { FriendlyError, friendlyMessage } from '../../lib/errors';
import { openForEdit, savePdf, type LoadedPdf } from '../../lib/pdf';
import { lazyThumbnail } from '../../lib/thumbnails';
import { h, icon, yieldToUi } from '../../ui/dom';
import { icons } from '../../ui/icons';
import { createPdfLoader } from '../../ui/pdf-loader';
import { createProgress } from '../../ui/progress';
import { makeSortable, moveItem } from '../../ui/sortable';
import { createTaskRunner, pagesLabel } from '../../ui/task';
import { resultButtons, deliver } from '../../ui/chain';

export function mountMerge(root: HTMLElement): () => void {
  /** Archivos en el orden en que se unirán. */
  const pdfs: LoadedPdf[] = [];

  const messages = h('div', { class: 'messages' });
  const progress = createProgress();
  const list = h('div', { class: 'file-list' });
  const summary = h('p', { class: 'summary' });
  const hint = h('p', { class: 'hint', text: 'Arrastra las tarjetas para cambiar el orden. El PDF final seguirá este orden.' });
  const mergeButton = h('button', { class: 'btn btn-primary btn-large', attrs: { type: 'button' } },
    icon(icons.merge), 'Unir PDF');
  const results = h('div', { class: 'results' },
    summary, hint, list, h('div', { class: 'actions' }, mergeButton, resultButtons(mergeButton)));

  const loader = createPdfLoader({
    multiple: true,
    title: 'Arrastra aquí los PDF que quieres unir',
    messages,
    progress,
    onLoaded: (loaded) => {
      for (const pdf of loaded) {
        pdfs.push(pdf);
        list.append(card(pdf));
      }
      refresh();
    },
  });

  root.append(messages, loader.element, results, progress.element);

  const stopSorting = makeSortable(list, (from, to) => moveItem(pdfs, from, to));
  const run = createTaskRunner(messages, progress, () => [mergeButton], () => pdfs.some((pdf) => !!pdf.unlocked));

  function card(pdf: LoadedPdf): HTMLElement {
    const element = h('div', { class: 'file-card is-draggable' },
      lazyThumbnail(pdf.preview, 1, { maxSize: 120 }),
      h('div', { class: 'file-info' },
        h('p', { class: 'file-name', text: pdf.name, title: pdf.name }),
        h('p', { class: 'file-meta', text: `${pagesLabel(pdf.pageCount)} · ${formatSize(pdf.size)}` }),
      ),
      h('button', {
        class: 'icon-btn',
        title: 'Quitar este archivo',
        attrs: { type: 'button', 'aria-label': `Quitar ${pdf.name}` },
        on: {
          click: () => {
            pdfs.splice(pdfs.indexOf(pdf), 1);
            pdf.destroy();
            element.remove();
            refresh();
          },
        },
      }, icon(icons.close)),
    );
    return element;
  }

  function refresh(): void {
    const has = pdfs.length > 0;
    results.hidden = !has;
    loader.setCompact(has);
    const pages = pdfs.reduce((sum, pdf) => sum + pdf.pageCount, 0);
    const size = pdfs.reduce((sum, pdf) => sum + pdf.size, 0);
    summary.textContent =
      pdfs.length === 1
        ? 'Agrega al menos un PDF más para poder unirlos.'
        : `${pdfs.length} archivos · ${pagesLabel(pages)} en total · ${formatSize(size)}`;
    hint.hidden = pdfs.length < 2;
    mergeButton.disabled = pdfs.length < 2;
  }

  mergeButton.addEventListener('click', () =>
    void run('Uniendo los PDF', async (report) => {
      const order = [...pdfs];
      const output = await PDFDocument.create();
      for (let i = 0; i < order.length; i++) {
        let source: PDFDocument;
        try {
          source = await openForEdit(order[i].bytes);
        } catch (error) {
          throw new FriendlyError(friendlyMessage(error, order[i].name));
        }
        const pages = await output.copyPages(source, source.getPageIndices());
        for (const page of pages) output.addPage(page);
        report(((i + 1) / order.length) * 0.9);
        await yieldToUi();
      }
      const bytes = await savePdf(output);
      report(1);
      const name = outputName(order[0].name, 'unido', 'pdf');
      deliver(bytes, name);
      return `Listo: se descargó "${name}" con ${pagesLabel(output.getPageCount())} (${formatSize(bytes.length)}).`;
    }),
  );

  refresh();

  return () => {
    stopSorting();
    for (const pdf of pdfs) pdf.destroy();
    pdfs.length = 0;
  };
}
