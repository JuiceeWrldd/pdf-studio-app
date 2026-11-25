// Comparar PDF: dos PDF lado a lado, con desplazamiento sincronizado y las
// diferencias de texto resaltadas (quitado en el original, agregado en el
// nuevo), más un resumen y una lista de cambios. Todo ocurre en memoria.

import { compareWords, type Change } from '../../lib/compare';
import { formatSize } from '../../lib/download';
import { FriendlyError } from '../../lib/errors';
import type { LoadedPdf } from '../../lib/pdf';
import { readDocumentText, type Box, type PageText, type Word } from '../../lib/pdf-text';
import { renderPage } from '../../lib/thumbnails';
import { checkbox } from '../../ui/controls';
import { clear, h, icon, notice } from '../../ui/dom';
import { icons } from '../../ui/icons';
import { createPdfLoader } from '../../ui/pdf-loader';
import { createProgress } from '../../ui/progress';
import { createTaskRunner, pagesLabel } from '../../ui/task';

type SideId = 'a' | 'b';

/** Cambios que se muestran en la lista (el resto se recorre con los botones). */
const LIST_LIMIT = 300;

interface Slot {
  pdf?: LoadedPdf;
  element: HTMLElement;
  info: HTMLElement;
}

interface Column {
  element: HTMLElement;
  scroller: HTMLElement;
  pages: HTMLElement[];
  /** Resaltados de cada cambio, para marcar el actual. */
  marks: Map<number, HTMLElement[]>;
  destroy(): void;
}

function shorten(text: string, max = 90): string {
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

function pageList(pages: number[]): string {
  const shown = pages.slice(0, 8).map(String);
  if (pages.length > 8) return `${shown.join(', ')} y ${pages.length - 8} más`;
  if (shown.length === 1) return shown[0];
  return `${shown.slice(0, -1).join(', ')} y ${shown[shown.length - 1]}`;
}

/** Une los recuadros de palabras seguidas que están en la misma línea. */
function lineBoxes(words: Word[]): { page: number; box: Box }[] {
  const out: { page: number; box: Box }[] = [];
  for (const word of words) {
    const last = out[out.length - 1];
    const b = word.box;
    if (last && last.page === word.page) {
      const a = last.box;
      const sameLine = Math.abs(a.y + a.h / 2 - (b.y + b.h / 2)) < Math.min(a.h, b.h) * 0.5;
      if (sameLine && b.x >= a.x - 0.01 && b.x - (a.x + a.w) < 0.08) {
        const x = Math.min(a.x, b.x);
        const y = Math.min(a.y, b.y);
        last.box = { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
        continue;
      }
    }
    out.push({ page: word.page, box: { ...b } });
  }
  return out;
}

export function mountCompare(root: HTMLElement): () => void {
  const messages = h('div', { class: 'messages' });
  const progress = createProgress();
  const slots: Record<SideId, Slot> = {
    a: makeSlot('a', '1. Documento original', 'La versión anterior o la que quieres revisar.'),
    b: makeSlot('b', '2. Documento nuevo', 'La versión más reciente, para ver qué cambió.'),
  };

  const compareButton = h('button', { class: 'btn btn-primary btn-large', attrs: { type: 'button' } },
    icon(icons.compare), 'Comparar');
  compareButton.disabled = true;
  const setup = h('div', { class: 'results' },
    h('div', { class: 'cmp-slots' }, slots.a.element, slots.b.element),
    h('p', { class: 'hint cmp-note', text: 'Se compara el texto, palabra por palabra. Los cambios en imágenes, colores, firmas o formato no se detectan.' }),
    h('div', { class: 'actions' }, compareButton),
  );
  const resultArea = h('div', { class: 'results' });
  resultArea.hidden = true;

  root.append(messages, setup, resultArea, progress.element);
  const run = createTaskRunner(messages, progress, () => [compareButton]);
  let columns: Column[] = [];
  let destroyed = false;

  function makeSlot(side: SideId, title: string, hint: string): Slot {
    const info = h('div', { class: 'cmp-file' });
    info.hidden = true;
    const slot: Slot = { element: h('section', { class: 'panel cmp-slot' }), info };
    const loader = createPdfLoader({
      multiple: false,
      readOnly: true, // solo lee el PDF: no hace falta "Reparar y continuar"
      title: side === 'a' ? 'Arrastra aquí el PDF original' : 'Arrastra aquí el PDF nuevo',
      messages,
      progress,
      onLoaded: ([pdf]) => {
        slot.pdf?.destroy();
        slot.pdf = pdf;
        loader.element.hidden = true;
        const change = h('button', { class: 'btn btn-ghost btn-small', attrs: { type: 'button' } }, 'Cambiar archivo');
        change.addEventListener('click', () => {
          slot.pdf?.destroy();
          slot.pdf = undefined;
          info.hidden = true;
          loader.element.hidden = false;
          updateButton();
        });
        info.replaceChildren(
          icon(icons.check, 'icon cmp-file-icon'),
          h('div', { class: 'cmp-file-text' },
            h('strong', { text: pdf.name }),
            h('span', { class: 'hint', text: `${pagesLabel(pdf.pageCount)} · ${formatSize(pdf.size)}` }),
          ),
          change,
        );
        info.hidden = false;
        updateButton();
      },
    });
    slot.element.append(
      h('h2', { class: 'panel-title', text: title }),
      h('p', { class: 'hint', text: hint }),
      loader.element,
      info,
    );
    return slot;
  }

  function updateButton(): void {
    compareButton.disabled = !(slots.a.pdf && slots.b.pdf);
  }

  compareButton.addEventListener('click', () => {
    const a = slots.a.pdf;
    const b = slots.b.pdf;
    if (!a || !b) return;
    void run('Comparando', async (report) => {
      const textA = await readDocumentText(a.preview, range(a.pageCount), {
        words: true, onProgress: (f) => report(f * 0.45),
      });
      const textB = await readDocumentText(b.preview, range(b.pageCount), {
        words: true, onProgress: (f) => report(0.45 + f * 0.45),
      });
      const wordsA = textA.flatMap((page) => page.lines.flatMap((line) => line.words ?? []));
      const wordsB = textB.flatMap((page) => page.lines.flatMap((line) => line.words ?? []));
      const result = await compareWords(wordsA.map((w) => w.text), wordsB.map((w) => w.text));
      report(1);
      if (destroyed) throw new FriendlyError('Se salió de la herramienta.');
      showResults(a, b, textA, textB, wordsA, wordsB, result.changes, result.timedOut);
      return '';
    });
  });

  function range(count: number): number[] {
    return Array.from({ length: count }, (_, i) => i + 1);
  }

  function showResults(
    a: LoadedPdf, b: LoadedPdf,
    textA: PageText[], textB: PageText[],
    wordsA: Word[], wordsB: Word[],
    allChanges: Change[], timedOut: boolean,
  ): void {
    setup.hidden = true;
    resultArea.hidden = false;
    clear(resultArea);
    for (const column of columns) column.destroy();
    columns = [];

    // --- Avisos -------------------------------------------------------------
    const notes = h('div', { class: 'messages' });
    const scannedA = wordsA.length === 0;
    const scannedB = wordsB.length === 0;
    // Si un documento no tiene texto, no tiene sentido marcar todo el otro como cambio.
    const changes = scannedA || scannedB ? [] : allChanges;
    for (const [pdf, scanned, text] of [[a, scannedA, textA], [b, scannedB, textB]] as const) {
      if (scanned) {
        notes.append(notice('warn', `"${pdf.name}" no tiene texto que se pueda leer: parece un documento escaneado (sus páginas son imágenes). Sus palabras no se pueden comparar; puedes mirar los dos documentos lado a lado. Para comparar documentos escaneados haría falta reconocimiento de texto (OCR), que no está disponible en esta versión.`));
      } else {
        const empty = text.filter((page) => page.chars === 0).map((page) => page.number);
        if (empty.length) {
          notes.append(notice('info', `En "${pdf.name}", ${empty.length === 1 ? 'la página' : 'las páginas'} ${pageList(empty)} no ${empty.length === 1 ? 'tiene' : 'tienen'} texto (pueden ser imágenes o estar escaneadas); ahí no se buscan diferencias.`));
        }
      }
    }
    if (timedOut && changes.length) {
      notes.append(notice('info', 'Los documentos son muy distintos entre sí: una parte se marcó completa como quitada y agregada en lugar de palabra por palabra.'));
    }

    // --- Resumen ------------------------------------------------------------
    let removed = 0;
    let added = 0;
    for (const change of changes) {
      removed += change.aEnd - change.aStart;
      added += change.bEnd - change.bStart;
    }
    const comparable = !scannedA && !scannedB;
    const summaryText = !comparable
      ? 'No se pudieron comparar las palabras.'
      : changes.length === 0
        ? 'El texto de los dos documentos es igual.'
        : `${changes.length === 1 ? 'Se encontró 1 cambio' : `Se encontraron ${changes.length.toLocaleString('es')} cambios`}: ${removed.toLocaleString('es')} ${removed === 1 ? 'palabra quitada' : 'palabras quitadas'} y ${added.toLocaleString('es')} ${added === 1 ? 'agregada' : 'agregadas'}.`;

    const counter = h('span', { class: 'cmp-counter', attrs: { 'aria-live': 'polite' } });
    const prev = h('button', { class: 'btn btn-secondary btn-small', attrs: { type: 'button' } }, icon(icons.back), 'Anterior');
    const next = h('button', { class: 'btn btn-secondary btn-small', attrs: { type: 'button' } }, 'Siguiente', icon(icons.forward));
    const sync = checkbox('Desplazamiento sincronizado', undefined);
    sync.set(true);
    const nav = h('div', { class: 'cmp-nav' }, prev, counter, next);
    nav.hidden = changes.length === 0;

    const summary = h('section', { class: 'panel cmp-summary' },
      h('p', { class: 'summary', text: summaryText }),
      comparable && changes.length
        ? h('div', { class: 'cmp-legend' },
          h('span', { class: 'cmp-legend-item' }, h('span', { class: 'cmp-swatch is-del' }), 'Quitado (solo está en el original)'),
          h('span', { class: 'cmp-legend-item' }, h('span', { class: 'cmp-swatch is-ins' }), 'Agregado (solo está en el nuevo)'),
        )
        : null,
      h('div', { class: 'cmp-controls' }, nav, sync.element),
    );
    if (comparable && changes.length === 0) {
      notes.append(notice('ok', 'No hay diferencias en el texto. Recuerda que los cambios en imágenes, firmas, colores o formato no se detectan.'));
    }

    // --- Columnas -----------------------------------------------------------
    const colA = createColumn(a, textA, 'Original');
    const colB = createColumn(b, textB, 'Nuevo');
    columns = [colA, colB];

    const anchorA: (Word | undefined)[] = [];
    const anchorB: (Word | undefined)[] = [];
    changes.forEach((change, index) => {
      const delWords = wordsA.slice(change.aStart, change.aEnd);
      const insWords = wordsB.slice(change.bStart, change.bEnd);
      addMarks(colA, index, delWords, 'is-del');
      addMarks(colB, index, insWords, 'is-ins');
      // Si en un lado no hay palabras, se usa la palabra justo antes del cambio.
      anchorA.push(delWords[0] ?? wordsA[change.aStart - 1] ?? wordsA[change.aStart]);
      anchorB.push(insWords[0] ?? wordsB[change.bStart - 1] ?? wordsB[change.bStart]);
    });

    const view = h('div', { class: 'cmp-view' }, colA.element, colB.element);

    // --- Lista de cambios -----------------------------------------------------
    let list: HTMLElement | null = null;
    if (changes.length) {
      const items = changes.slice(0, LIST_LIMIT).map((change, index) => {
        const del = wordsA.slice(change.aStart, change.aEnd).map((w) => w.text).join(' ');
        const ins = wordsB.slice(change.bStart, change.bEnd).map((w) => w.text).join(' ');
        const pa = anchorA[index]?.page;
        const pb = anchorB[index]?.page;
        const where = pa && pb && pa !== pb ? `Pág. ${pa} → ${pb}` : `Pág. ${pa ?? pb ?? '?'}`;
        return h('li', {},
          h('button', { class: 'cmp-item', attrs: { type: 'button' }, on: { click: () => goTo(index) } },
            h('span', { class: 'cmp-item-page', text: where }),
            del ? h('span', { class: 'cmp-del-text', text: shorten(del) }) : null,
            del && ins ? h('span', { class: 'cmp-arrow', text: '→', attrs: { 'aria-hidden': 'true' } }) : null,
            ins ? h('span', { class: 'cmp-ins-text', text: shorten(ins) }) : null,
          ),
        );
      });
      list = h('details', { class: 'panel details-panel' },
        h('summary', { class: 'panel-title', text: `Lista de cambios (${changes.length.toLocaleString('es')})` }),
        h('ol', { class: 'cmp-list' }, ...items),
        changes.length > LIST_LIMIT
          ? h('p', { class: 'hint', text: `Se muestran los primeros ${LIST_LIMIT}. Usa "Siguiente" para recorrer el resto.` })
          : null,
      );
    }

    resultArea.append(notes, summary, view, list ?? '');

    // --- Navegación entre cambios ------------------------------------------
    let current = -1;
    function goTo(index: number): void {
      if (!changes.length) return;
      for (const column of columns) column.marks.get(current)?.forEach((m) => m.classList.remove('is-current'));
      current = (index + changes.length) % changes.length;
      for (const column of columns) column.marks.get(current)?.forEach((m) => m.classList.add('is-current'));
      counter.textContent = `Cambio ${(current + 1).toLocaleString('es')} de ${changes.length.toLocaleString('es')}`;
      pauseSync();
      scrollToWord(colA, anchorA[current]);
      scrollToWord(colB, anchorB[current]);
      view.scrollIntoView({ block: 'nearest' });
    }
    prev.addEventListener('click', () => goTo(current - 1));
    next.addEventListener('click', () => goTo(current + 1));
    counter.textContent = `${changes.length.toLocaleString('es')} ${changes.length === 1 ? 'cambio' : 'cambios'}`;

    // --- Desplazamiento sincronizado ---------------------------------------
    let lock: Column | undefined;
    let release = 0;
    let suppressedUntil = 0;
    function pauseSync(): void {
      // Al saltar a un cambio cada columna se mueve por su cuenta.
      suppressedUntil = performance.now() + 300;
    }
    for (const [from, to] of [[colA, colB], [colB, colA]] as const) {
      from.scroller.addEventListener('scroll', () => {
        if (!sync.checked || performance.now() < suppressedUntil) return;
        // La columna que sigue a la otra no debe arrastrar de vuelta a la primera.
        if (lock && lock !== from) return;
        lock = from;
        window.clearTimeout(release);
        release = window.setTimeout(() => (lock = undefined), 150);
        followScroll(from, to);
      }, { passive: true });
    }
  }

  /** Lleva `to` a la misma página (y la misma altura dentro de ella) que `from`. */
  function followScroll(from: Column, to: Column): void {
    const top = from.scroller.scrollTop;
    let index = 0;
    for (let i = 0; i < from.pages.length; i++) {
      if (from.pages[i].offsetTop <= top + 1) index = i;
      else break;
    }
    const page = from.pages[index];
    const fraction = page ? Math.min(1, Math.max(0, (top - page.offsetTop) / Math.max(1, page.offsetHeight))) : 0;
    const target = to.pages[Math.min(index, to.pages.length - 1)];
    if (!target) return;
    if (index >= to.pages.length) {
      to.scroller.scrollTop = to.scroller.scrollHeight;
      return;
    }
    to.scroller.scrollTop = target.offsetTop + fraction * target.offsetHeight;
  }

  function scrollToWord(column: Column, word: Word | undefined): void {
    if (!word) return;
    const page = column.pages[word.page - 1];
    if (!page) return;
    const y = page.offsetTop + word.box.y * page.offsetHeight;
    column.scroller.scrollTop = Math.max(0, y - column.scroller.clientHeight / 3);
  }

  function addMarks(column: Column, index: number, words: Word[], kind: string): void {
    if (!words.length) return;
    const list: HTMLElement[] = [];
    for (const { page, box } of lineBoxes(words)) {
      const holder = column.pages[page - 1]?.querySelector('.cmp-overlay');
      if (!holder) continue;
      const mark = h('span', { class: `cmp-mark ${kind}` });
      mark.style.left = `${box.x * 100}%`;
      mark.style.top = `${box.y * 100}%`;
      mark.style.width = `${box.w * 100}%`;
      mark.style.height = `${box.h * 100}%`;
      holder.append(mark);
      list.push(mark);
    }
    column.marks.set(index, list);
  }

  function createColumn(pdf: LoadedPdf, text: PageText[], label: string): Column {
    const inner = h('div', { class: 'cmp-pages' });
    const scroller = h('div', { class: 'cmp-scroll', attrs: { tabindex: '0', 'aria-label': `Páginas del documento ${label.toLowerCase()}` } }, inner);
    const pages: HTMLElement[] = [];
    const rendered = new Map<HTMLElement, HTMLCanvasElement>();
    let queue = Promise.resolve();
    let alive = true;

    const draw = (pageEl: HTMLElement, number: number) => {
      queue = queue.then(async () => {
        if (!alive || rendered.has(pageEl) || !pageEl.dataset.visible) return;
        const info = text[number - 1];
        const width = Math.max(200, scroller.clientWidth - 24);
        const scale = (width / info.width) * Math.min(window.devicePixelRatio || 1, 2);
        try {
          const canvas = await renderPage(pdf.preview, number, { scale });
          if (!alive || !pageEl.dataset.visible) {
            canvas.width = canvas.height = 0;
            return;
          }
          canvas.className = 'cmp-canvas';
          pageEl.prepend(canvas);
          rendered.set(pageEl, canvas);
        } catch {
          pageEl.classList.add('is-error');
        }
      });
    };

    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        const el = entry.target as HTMLElement;
        if (entry.isIntersecting) {
          el.dataset.visible = '1';
          draw(el, Number(el.dataset.page));
        } else {
          delete el.dataset.visible;
          // Las páginas lejanas se borran para no llenar la memoria.
          const canvas = rendered.get(el);
          if (canvas) {
            canvas.remove();
            canvas.width = canvas.height = 0;
            rendered.delete(el);
          }
        }
      }
    }, { root: scroller, rootMargin: '800px 0px' });

    for (const page of text) {
      const pageEl = h('div', { class: 'cmp-page', attrs: { 'data-page': String(page.number) } },
        h('div', { class: 'cmp-overlay' }),
      );
      pageEl.style.aspectRatio = `${page.width} / ${page.height}`;
      const wrap = h('div', { class: 'cmp-page-wrap' },
        pageEl,
        h('span', { class: 'cmp-page-label', text: `Página ${page.number}` }),
      );
      inner.append(wrap);
      pages.push(pageEl);
      observer.observe(pageEl);
    }

    const element = h('section', { class: 'cmp-column' },
      h('div', { class: 'cmp-column-head' },
        h('span', { class: 'cmp-tag', text: label }),
        h('strong', { class: 'cmp-name', text: pdf.name }),
      ),
      scroller,
    );
    return {
      element,
      scroller,
      pages,
      marks: new Map(),
      destroy() {
        alive = false;
        observer.disconnect();
        for (const canvas of rendered.values()) canvas.width = canvas.height = 0;
        rendered.clear();
      },
    };
  }

  return () => {
    destroyed = true;
    for (const column of columns) column.destroy();
    columns = [];
    slots.a.pdf?.destroy();
    slots.b.pdf?.destroy();
    slots.a.pdf = slots.b.pdf = undefined;
  };
}
