// Organizar: rotar, reordenar y eliminar páginas de un PDF.

import { PDFDocument, degrees } from 'pdf-lib';
import { formatSize, outputName } from '../../lib/download';
import { openForEdit, savePdf, type LoadedPdf } from '../../lib/pdf';
import { lazyThumbnail } from '../../lib/thumbnails';
import { clear, h, icon, yieldToUi } from '../../ui/dom';
import { icons } from '../../ui/icons';
import { createPdfLoader } from '../../ui/pdf-loader';
import { createProgress } from '../../ui/progress';
import { makeSortable, moveItem } from '../../ui/sortable';
import { createTaskRunner, pagesLabel } from '../../ui/task';
import { resultButtons, deliver } from '../../ui/chain';

interface Item {
  /** Posición de la página en el PDF original (desde 0). */
  source: number;
  /** Giro agregado por la usuaria: 0, 90, 180 o 270 grados (sentido horario). */
  turn: number;
}

const MAX_UNDO = 50;

export function mountOrganize(root: HTMLElement): () => void {
  let pdf: LoadedPdf | undefined;
  let items: Item[] = [];
  let history: Item[][] = [];
  /** Tarjeta de cada página, para actualizar solo lo que cambia. */
  let cards = new Map<Item, HTMLElement>();

  const messages = h('div', { class: 'messages' });
  const progress = createProgress();
  const fileBar = h('p', { class: 'summary' });

  const rotateAllLeft = h('button', { class: 'btn btn-ghost', attrs: { type: 'button' } }, icon(icons.rotateLeft), 'Rotar todas a la izquierda');
  const rotateAllRight = h('button', { class: 'btn btn-ghost', attrs: { type: 'button' } }, icon(icons.rotateRight), 'Rotar todas a la derecha');
  const undoButton = h('button', { class: 'btn btn-ghost', attrs: { type: 'button' } }, icon(icons.undo), 'Deshacer');
  const resetButton = h('button', { class: 'btn btn-ghost', attrs: { type: 'button' } }, icon(icons.reset), 'Restablecer');
  const toolbar = h('div', { class: 'toolbar' }, rotateAllLeft, rotateAllRight, undoButton, resetButton);

  const hint = h('p', { class: 'hint', text: 'Arrastra las páginas para cambiar el orden. Usa los botones de cada página para rotarla o eliminarla.' });
  const grid = h('div', { class: 'page-grid is-numbered' });
  const empty = h('p', { class: 'empty-note', text: 'Eliminaste todas las páginas. Usa "Deshacer" o "Restablecer" para recuperarlas.' });
  const saveButton = h('button', { class: 'btn btn-primary btn-large', attrs: { type: 'button' } },
    icon(icons.download), 'Aplicar cambios y descargar');
  const results = h('div', { class: 'results' },
    fileBar, toolbar, hint, grid, empty, h('div', { class: 'actions' }, saveButton, resultButtons(saveButton)));
  results.hidden = true;

  const loader = createPdfLoader({
    multiple: false,
    title: 'Arrastra aquí el PDF que quieres organizar',
    messages,
    progress,
    onLoaded: ([loaded]) => {
      pdf = loaded;
      loader.element.hidden = true;
      results.hidden = false;
      items = original();
      history = [];
      rebuild();
    },
  });

  root.append(messages, loader.element, results, progress.element);

  const stopSorting = makeSortable(grid, (from, to) => {
    remember();
    moveItem(items, from, to);
    refresh();
  });
  const run = createTaskRunner(messages, progress, () => [saveButton, rotateAllLeft, rotateAllRight, undoButton, resetButton], () => !!pdf?.unlocked);

  function original(): Item[] {
    return Array.from({ length: pdf?.pageCount ?? 0 }, (_, i) => ({ source: i, turn: 0 }));
  }

  /** Guarda el estado actual para poder deshacer. */
  function remember(): void {
    history.push(items.map((item) => ({ ...item })));
    if (history.length > MAX_UNDO) history.shift();
  }

  function thumbnail(item: Item): HTMLElement {
    return lazyThumbnail(pdf!.preview, item.source + 1, { maxSize: 160, extraRotation: item.turn });
  }

  function rotate(item: Item, by: number): void {
    item.turn = (item.turn + by + 360) % 360;
    cards.get(item)?.querySelector('.thumb')?.replaceWith(thumbnail(item));
  }

  function card(item: Item): HTMLElement {
    const pageButton = (label: string, svg: string, action: () => void, extra = '') =>
      h('button', {
        class: `icon-btn icon-btn-small ${extra}`,
        title: label,
        attrs: { type: 'button', 'aria-label': `${label} (página original ${item.source + 1})` },
        on: { click: action },
      }, icon(svg));

    const element = h('figure', { class: 'page-card is-draggable' },
      thumbnail(item),
      h('figcaption', {},
        h('span', { class: 'page-position' }),
        h('span', { class: 'page-origin', text: `original ${item.source + 1}` }),
      ),
      h('div', { class: 'page-tools' },
        pageButton('Rotar a la izquierda', icons.rotateLeft, () => {
          remember();
          rotate(item, -90);
          refresh();
        }, 'is-neutral'),
        pageButton('Rotar a la derecha', icons.rotateRight, () => {
          remember();
          rotate(item, 90);
          refresh();
        }, 'is-neutral'),
        pageButton('Eliminar página', icons.trash, () => {
          remember();
          items.splice(items.indexOf(item), 1);
          cards.get(item)?.remove();
          cards.delete(item);
          refresh();
        }),
      ),
    );
    return element;
  }

  /** Vuelve a dibujar toda la cuadrícula (al cargar, deshacer o restablecer). */
  function rebuild(): void {
    clear(grid);
    cards = new Map();
    for (const item of items) {
      const element = card(item);
      cards.set(item, element);
      grid.append(element);
    }
    refresh();
  }

  function isChanged(): boolean {
    return items.length !== pdf?.pageCount || items.some((item, i) => item.source !== i || item.turn !== 0);
  }

  function refresh(): void {
    if (!pdf) return;
    fileBar.textContent =
      `${pdf.name} · ${formatSize(pdf.size)} · ` +
      (items.length === pdf.pageCount ? pagesLabel(pdf.pageCount) : `quedan ${items.length} de ${pagesLabel(pdf.pageCount)}`);
    undoButton.disabled = history.length === 0;
    resetButton.disabled = !isChanged();
    rotateAllLeft.disabled = rotateAllRight.disabled = items.length === 0;
    saveButton.disabled = items.length === 0;
    empty.hidden = items.length > 0;
    grid.hidden = items.length === 0;
  }

  rotateAllLeft.addEventListener('click', () => {
    remember();
    for (const item of items) rotate(item, -90);
    refresh();
  });
  rotateAllRight.addEventListener('click', () => {
    remember();
    for (const item of items) rotate(item, 90);
    refresh();
  });
  undoButton.addEventListener('click', () => {
    const previous = history.pop();
    if (!previous) return;
    items = previous;
    rebuild();
  });
  resetButton.addEventListener('click', () => {
    remember();
    items = original();
    rebuild();
  });

  saveButton.addEventListener('click', () => {
    if (!pdf) return;
    const current = pdf;
    const plan = items.map((item) => ({ ...item }));
    void run('Aplicando los cambios', async (report) => {
      const source = await openForEdit(current.bytes);
      report(0.1);
      const output = await PDFDocument.create();
      // Una sola copia para todas las páginas: así las fuentes e imágenes
      // compartidas no se duplican en el archivo final.
      const pages = await output.copyPages(source, plan.map((item) => item.source));
      for (let i = 0; i < pages.length; i++) {
        const page = pages[i];
        // El giro se suma a la rotación que ya traía la página.
        if (plan[i].turn) page.setRotation(degrees((page.getRotation().angle + plan[i].turn) % 360));
        output.addPage(page);
        if (i % 25 === 24) {
          report(0.1 + ((i + 1) / pages.length) * 0.75);
          await yieldToUi();
        }
      }
      const bytes = await savePdf(output);
      report(1);
      const name = outputName(current.name, 'organizado', 'pdf');
      deliver(bytes, name);
      return `Listo: se descargó "${name}" con ${pagesLabel(plan.length)} (${formatSize(bytes.length)}).`;
    });
  });

  return () => {
    stopSorting();
    pdf?.destroy();
    pdf = undefined;
  };
}
