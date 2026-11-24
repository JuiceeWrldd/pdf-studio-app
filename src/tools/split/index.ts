// Separar PDF: extraer páginas, dividir por rangos o separar cada página.

import { PDFDocument } from 'pdf-lib';
import { baseName, formatSize, type OutputFile } from '../../lib/download';
import { FriendlyError, friendlyMessage } from '../../lib/errors';
import { openForEdit, savePdf, type LoadedPdf } from '../../lib/pdf';
import { pagesToText, parseRanges, rangesToPages, type PageRange } from '../../lib/ranges';
import { lazyThumbnail } from '../../lib/thumbnails';
import { clear, h, icon, yieldToUi } from '../../ui/dom';
import { icons } from '../../ui/icons';
import { createPdfLoader } from '../../ui/pdf-loader';
import { createProgress } from '../../ui/progress';
import { createTaskRunner, pagesLabel, type Report } from '../../ui/task';
import { resultButtons, deliver, deliverMany } from '../../ui/chain';

type Mode = 'extract' | 'ranges' | 'each';

const MODES: { id: Mode; title: string; description: string; button: string }[] = [
  { id: 'extract', title: 'Extraer páginas', description: 'Las páginas que elijas quedan en un solo PDF.', button: 'Extraer páginas' },
  { id: 'ranges', title: 'Dividir por rangos', description: 'Un PDF por cada rango, en un .zip.', button: 'Dividir PDF' },
  { id: 'each', title: 'Cada página por separado', description: 'Un PDF por cada página, en un .zip.', button: 'Separar todas las páginas' },
];

export function mountSplit(root: HTMLElement): () => void {
  let pdf: LoadedPdf | undefined;
  let mode: Mode = 'extract';
  /** Páginas elegidas en el modo "extraer" (numeradas desde 1, en orden). */
  let selection: number[] = [];
  const cards: HTMLElement[] = [];

  const messages = h('div', { class: 'messages' });
  const progress = createProgress();
  const fileBar = h('p', { class: 'summary' });

  // --- Opciones ---
  const modeButtons = MODES.map((m) =>
    h('button', {
      class: 'choice',
      attrs: { type: 'button', 'aria-pressed': 'false' },
      on: { click: () => setMode(m.id) },
    },
      h('span', { class: 'choice-title', text: m.title }),
      h('span', { class: 'choice-desc', text: m.description }),
    ),
  );
  const rangeLabel = h('label', { class: 'field-label', attrs: { for: 'split-ranges' } });
  const rangeInput = h('input', {
    class: 'text-input',
    attrs: { id: 'split-ranges', type: 'text', inputmode: 'text', autocomplete: 'off', spellcheck: 'false' },
  });
  const rangeError = h('p', { class: 'field-error', attrs: { role: 'alert' } });
  const rangeHelp = h('p', { class: 'hint' });
  const selectAll = h('button', { class: 'btn btn-ghost btn-small', text: 'Seleccionar todas', attrs: { type: 'button' } });
  const selectNone = h('button', { class: 'btn btn-ghost btn-small', text: 'Quitar selección', attrs: { type: 'button' } });
  const selectButtons = h('div', { class: 'inline-actions' }, selectAll, selectNone);
  const rangeField = h('div', { class: 'field' }, rangeLabel, rangeInput, rangeError, rangeHelp, selectButtons);
  const options = h('section', { class: 'panel' },
    h('h2', { class: 'panel-title', text: '¿Cómo quieres separarlo?' }),
    h('div', { class: 'choices' }, ...modeButtons),
    rangeField,
  );

  const grid = h('div', { class: 'page-grid' });
  const mainButton = h('button', { class: 'btn btn-primary btn-large', attrs: { type: 'button' } });
  const results = h('div', { class: 'results' },
    fileBar, options, grid, h('div', { class: 'actions' }, mainButton, resultButtons(mainButton)));
  results.hidden = true;

  const loader = createPdfLoader({
    multiple: false,
    title: 'Arrastra aquí el PDF que quieres separar',
    messages,
    progress,
    onLoaded: ([loaded]) => {
      pdf = loaded;
      loader.element.hidden = true;
      results.hidden = false;
      fileBar.textContent = `${pdf.name} · ${pagesLabel(pdf.pageCount)} · ${formatSize(pdf.size)}`;
      buildGrid();
      setMode('extract');
    },
  });

  root.append(messages, loader.element, results, progress.element);
  const run = createTaskRunner(messages, progress, () => [mainButton, ...modeButtons, selectAll, selectNone], () => !!pdf?.unlocked);

  function buildGrid(): void {
    if (!pdf) return;
    clear(grid);
    cards.length = 0;
    for (let n = 1; n <= pdf.pageCount; n++) {
      const card = h('button', {
        class: 'page-card is-selectable',
        attrs: { type: 'button', 'aria-pressed': 'false', 'aria-label': `Página ${n}` },
        on: { click: () => toggle(n) },
      },
        lazyThumbnail(pdf.preview, n, { maxSize: 160 }),
        h('span', { class: 'page-number', text: String(n) }),
        h('span', { class: 'check', attrs: { 'aria-hidden': 'true' }, text: '✓' }),
      );
      cards.push(card);
      grid.append(card);
    }
  }

  function toggle(page: number): void {
    if (mode !== 'extract') return;
    selection = selection.includes(page) ? selection.filter((p) => p !== page) : [...selection, page];
    selection.sort((a, b) => a - b);
    rangeInput.value = pagesToText(selection);
    rangeError.textContent = '';
    paintSelection();
  }

  function paintSelection(): void {
    const chosen = new Set(mode === 'extract' ? selection : []);
    cards.forEach((card, index) => {
      const on = chosen.has(index + 1);
      card.classList.toggle('is-selected', on);
      card.setAttribute('aria-pressed', String(on));
    });
    updateButton();
  }

  function updateButton(): void {
    const info = MODES.find((m) => m.id === mode)!;
    let label = info.button;
    if (mode === 'extract') {
      label = selection.length ? `Extraer ${pagesLabel(selection.length)}` : info.button;
      mainButton.disabled = selection.length === 0 && rangeInput.value.trim() === '';
    } else {
      mainButton.disabled = mode === 'ranges' && rangeInput.value.trim() === '';
    }
    mainButton.replaceChildren(icon(icons.download), label);
  }

  function setMode(next: Mode): void {
    mode = next;
    modeButtons.forEach((button, index) => {
      const on = MODES[index].id === mode;
      button.classList.toggle('is-selected', on);
      button.setAttribute('aria-pressed', String(on));
    });
    rangeError.textContent = '';
    rangeField.hidden = mode === 'each';
    selectButtons.hidden = mode !== 'extract';
    grid.classList.toggle('is-readonly', mode !== 'extract');
    if (mode === 'extract') {
      rangeLabel.textContent = 'Páginas que quieres extraer';
      rangeInput.placeholder = 'Ejemplo: 1-3, 5, 8-10';
      rangeInput.value = pagesToText(selection);
      rangeHelp.textContent = 'Haz clic en las páginas de abajo o escribe los números aquí.';
    } else if (mode === 'ranges') {
      rangeLabel.textContent = 'Rangos (se crea un PDF por cada uno)';
      rangeInput.placeholder = 'Ejemplo: 1-3, 4-6, 7';
      rangeInput.value = '';
      rangeHelp.textContent = 'Separa los rangos con comas. "1-3, 4-6, 7" crea tres archivos PDF.';
    }
    paintSelection();
  }

  // Al escribir, se valida en vivo y (en modo extraer) se marcan las miniaturas.
  rangeInput.addEventListener('input', () => {
    if (!pdf) return;
    rangeError.textContent = '';
    const text = rangeInput.value.trim();
    if (mode === 'extract') {
      if (text === '') {
        selection = [];
      } else {
        try {
          selection = rangesToPages(parseRanges(text, pdf.pageCount));
        } catch (error) {
          // Mientras se escribe (por ejemplo "1-") no se molesta con errores a medias.
          if (!/[-–—,;]\s*$/.test(text)) rangeError.textContent = friendlyMessage(error);
        }
      }
      paintSelection();
    } else {
      if (text !== '' && !/[-–—,;]\s*$/.test(text)) {
        try {
          parseRanges(text, pdf.pageCount);
        } catch (error) {
          rangeError.textContent = friendlyMessage(error);
        }
      }
      updateButton();
    }
  });
  rangeInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !mainButton.disabled) mainButton.click();
  });

  selectAll.addEventListener('click', () => {
    if (!pdf) return;
    selection = Array.from({ length: pdf.pageCount }, (_, i) => i + 1);
    rangeInput.value = pagesToText(selection);
    rangeError.textContent = '';
    paintSelection();
  });
  selectNone.addEventListener('click', () => {
    selection = [];
    rangeInput.value = '';
    rangeError.textContent = '';
    paintSelection();
  });

  /** Crea un PDF nuevo con las páginas indicadas (numeradas desde 1). */
  async function extract(source: PDFDocument, pages: number[]): Promise<Uint8Array<ArrayBuffer>> {
    const output = await PDFDocument.create();
    const copied = await output.copyPages(source, pages.map((p) => p - 1));
    for (const page of copied) output.addPage(page);
    return savePdf(output);
  }

  async function buildMany(source: PDFDocument, groups: PageRange[], base: string, report: Report): Promise<OutputFile[]> {
    const width = Math.max(2, String(source.getPageCount()).length);
    const pad = (n: number) => String(n).padStart(width, '0');
    const files: OutputFile[] = [];
    for (let i = 0; i < groups.length; i++) {
      const { start, end } = groups[i];
      const pages = Array.from({ length: end - start + 1 }, (_, k) => start + k);
      const name = start === end ? `${base}_pagina-${pad(start)}.pdf` : `${base}_paginas-${pad(start)}-${pad(end)}.pdf`;
      files.push({ name, data: await extract(source, pages) });
      report(((i + 1) / groups.length) * 0.85);
      await yieldToUi();
    }
    return files;
  }

  mainButton.addEventListener('click', () => {
    if (!pdf) return;
    const current = pdf;
    const base = baseName(current.name);

    // Primero se validan los rangos, para mostrar el error junto al campo.
    let ranges: PageRange[] = [];
    rangeError.textContent = '';
    if (mode !== 'each') {
      try {
        ranges = parseRanges(rangeInput.value, current.pageCount);
      } catch (error) {
        rangeError.textContent = friendlyMessage(error);
        rangeInput.focus();
        return;
      }
    }

    void run(mode === 'extract' ? 'Extrayendo páginas' : 'Separando el PDF', async (report) => {
      const source = await openForEdit(current.bytes);
      report(0.05);

      if (mode === 'extract') {
        const pages = rangesToPages(ranges);
        if (pages.length === 0) throw new FriendlyError('Elige al menos una página.');
        const bytes = await extract(source, pages);
        report(1);
        const name = `${base}_extraido.pdf`;
        deliver(bytes, name);
        return `Listo: se descargó "${name}" con ${pagesLabel(pages.length)} (${formatSize(bytes.length)}).`;
      }

      const groups =
        mode === 'ranges'
          ? ranges
          : Array.from({ length: current.pageCount }, (_, i) => ({ start: i + 1, end: i + 1 }));
      const files = await buildMany(source, groups, base, report);

      if (files.length === 1) {
        deliver(files[0].data as Uint8Array<ArrayBuffer>, files[0].name);
        report(1);
        return `Listo: se descargó "${files[0].name}".`;
      }
      const zipName = mode === 'ranges' ? `${base}_dividido.zip` : `${base}_paginas-separadas.zip`;
      await deliverMany(files, zipName, (f) => report(0.85 + f * 0.15));
      return `Listo: se descargó "${zipName}" con ${files.length} archivos PDF.`;
    });
  });

  return () => {
    pdf?.destroy();
    pdf = undefined;
  };
}
