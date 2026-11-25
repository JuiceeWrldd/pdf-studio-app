// PDF a texto: extrae el texto de un PDF como .txt o Markdown (.md), con vista
// previa y botón para copiar. Todo ocurre en memoria.

import { baseName, downloadBlob, formatSize } from '../../lib/download';
import { friendlyMessage } from '../../lib/errors';
import type { LoadedPdf } from '../../lib/pdf';
import { readDocumentText, type PageText } from '../../lib/pdf-text';
import { countWords, toMarkdown, toPlainText } from '../../lib/text-export';
import { checkbox, segmented } from '../../ui/controls';
import { clear, h, icon, notice } from '../../ui/dom';
import { icons } from '../../ui/icons';
import { createPagePicker, type PagePicker } from '../../ui/page-picker';
import { createPdfLoader } from '../../ui/pdf-loader';
import { createProgress } from '../../ui/progress';
import { pagesLabel } from '../../ui/task';
import { shareResultButton } from '../../ui/chain';

type Format = 'txt' | 'md';

/** Lista corta de páginas para los avisos: "2, 5 y 7" o "2, 5, 7 y 9 más". */
function pageList(pages: number[]): string {
  const shown = pages.slice(0, 8).map(String);
  if (pages.length > 8) return `${shown.join(', ')} y ${pages.length - 8} más`;
  if (shown.length === 1) return shown[0];
  return `${shown.slice(0, -1).join(', ')} y ${shown[shown.length - 1]}`;
}

export function mountPdfToText(root: HTMLElement): () => void {
  let pdf: LoadedPdf | undefined;
  let picker: PagePicker | undefined;
  let pages: PageText[] = [];
  let output = '';
  let destroyed = false;

  const messages = h('div', { class: 'messages' });
  const textNotes = h('div', { class: 'messages' });
  const progress = createProgress();
  const fileBar = h('p', { class: 'summary' });

  const format = segmented<Format>('Formato', [
    { value: 'txt', label: 'Texto (.txt)' },
    { value: 'md', label: 'Markdown (.md)' },
  ], 'txt', () => refresh());
  const markers = checkbox('Marcar dónde empieza cada página', undefined, () => refresh());
  markers.set(true);

  const pickerSlot = h('div');
  const pagesBox = h('details', { class: 'panel details-panel' },
    h('summary', { class: 'panel-title', text: 'Elegir páginas (por defecto, todas)' }),
    pickerSlot,
  );

  const formatHint = h('p', { class: 'hint' });
  const options = h('section', { class: 'panel' },
    h('h2', { class: 'panel-title', text: 'Opciones' }),
    h('div', { class: 'options-grid' }, format.element, markers.element),
    formatHint,
  );

  const stats = h('span', { class: 'hint' });
  const preview = h('textarea', {
    class: 'text-preview',
    attrs: { readonly: '', spellcheck: 'false', 'aria-label': 'Vista previa del texto', rows: '18' },
  });
  const copyButton = h('button', { class: 'btn btn-secondary', attrs: { type: 'button' } }, icon(icons.copy), 'Copiar texto');
  const downloadButton = h('button', { class: 'btn btn-primary btn-large', attrs: { type: 'button' } });
  const copyNote = h('div', { class: 'messages', attrs: { 'aria-live': 'polite' } });
  const previewPanel = h('section', { class: 'panel' },
    h('div', { class: 'panel-head' }, h('h2', { class: 'panel-title', text: 'Vista previa' }), stats),
    preview,
    copyNote,
  );

  const results = h('div', { class: 'results' },
    fileBar, textNotes, options, pagesBox, previewPanel,
    h('div', { class: 'actions' }, copyButton, downloadButton, shareResultButton(() => {
      if (!pdf || !output) return undefined;
      const name = `${baseName(pdf.name)}_texto.${format.value === 'md' ? 'md' : 'txt'}`;
      // Como texto simple: así lo aceptan más apps al compartir (también el .md).
      return { name, bytes: new TextEncoder().encode(output) as Uint8Array<ArrayBuffer>, type: 'text/plain' };
    }, downloadButton)),
  );
  results.hidden = true;

  const loader = createPdfLoader({
    multiple: false,
    readOnly: true, // solo lee el PDF: no hace falta "Reparar y continuar"
    title: 'Arrastra aquí el PDF del que quieres sacar el texto',
    messages,
    progress,
    onLoaded: ([loaded]) => void start(loaded),
  });

  root.append(messages, loader.element, results, progress.element);

  async function start(loaded: LoadedPdf): Promise<void> {
    pdf = loaded;
    loader.element.hidden = true;
    fileBar.textContent = `${loaded.name} · ${pagesLabel(loaded.pageCount)} · ${formatSize(loaded.size)}`;
    const label = 'Leyendo el texto';
    progress.show(label);
    try {
      const all = Array.from({ length: loaded.pageCount }, (_, i) => i + 1);
      pages = await readDocumentText(loaded.preview, all, { onProgress: (f) => progress.set(f, label) });
    } catch (error) {
      progress.hide();
      if (!destroyed) messages.append(notice('error', friendlyMessage(error, loaded.name)));
      return;
    }
    progress.hide();
    if (destroyed) return;
    picker = createPagePicker(loaded, { label: 'Páginas', selectAll: true, onChange: () => refresh() });
    pickerSlot.replaceChildren(picker.element);
    results.hidden = false;
    refresh();
  }

  function refresh(): void {
    if (!pdf || !picker) return;
    const chosen = new Set(picker.pages);
    const selected = pages.filter((page) => chosen.has(page.number));
    const md = format.value === 'md';
    formatHint.textContent = md
      ? 'Markdown marca los títulos (según el tamaño de la letra), los párrafos y las listas. Sirve para notas, documentación o programas como Obsidian o Notion.'
      : 'Texto sencillo, con las líneas como están en el PDF. Se abre con el Bloc de notas o cualquier editor.';

    clear(textNotes);
    const empty = selected.filter((page) => page.chars === 0).map((page) => page.number);
    if (selected.length && empty.length === selected.length) {
      textNotes.append(notice('warn', selected.length === 1
        ? 'Esta página no tiene texto que se pueda copiar: parece una imagen o un documento escaneado. Para sacar el texto de una imagen haría falta reconocimiento de texto (OCR), que no está disponible en esta versión.'
        : 'Estas páginas no tienen texto que se pueda copiar: parece un documento escaneado (las páginas son imágenes). Para sacar el texto haría falta reconocimiento de texto (OCR), que no está disponible en esta versión.'));
    } else if (empty.length) {
      textNotes.append(notice('info', `${empty.length === 1 ? 'La página' : 'Las páginas'} ${pageList(empty)} no ${empty.length === 1 ? 'tiene' : 'tienen'} texto (pueden ser imágenes o estar escaneadas). Para leerlas haría falta reconocimiento de texto (OCR).`));
    }

    output = selected.length
      ? (md ? toMarkdown(selected, { pageMarkers: markers.checked }) : toPlainText(selected, { pageMarkers: markers.checked }))
      : '';
    preview.value = output;
    preview.scrollTop = 0;
    // Solo las palabras del documento (sin las marcas de página).
    const words = selected.reduce((sum, page) => sum + page.lines.reduce((n, line) => n + countWords(line.text), 0), 0);
    stats.textContent = selected.length
      ? `${pagesLabel(selected.length)} · ${words.toLocaleString('es')} ${words === 1 ? 'palabra' : 'palabras'}`
      : 'Ninguna página elegida';
    clear(copyNote);

    const hasText = selected.some((page) => page.chars > 0);
    copyButton.disabled = !hasText;
    downloadButton.disabled = !hasText;
    downloadButton.replaceChildren(icon(icons.download), md ? 'Descargar .md' : 'Descargar .txt');
  }

  copyButton.addEventListener('click', () => void copy());
  async function copy(): Promise<void> {
    clear(copyNote);
    let ok = false;
    try {
      // El portapapeles es del propio computador: el texto no sale a internet.
      await navigator.clipboard.writeText(output);
      ok = true;
    } catch {
      preview.focus();
      preview.select();
      try {
        ok = document.execCommand('copy');
      } catch {
        ok = false;
      }
    }
    copyNote.append(ok
      ? notice('ok', 'Texto copiado. Ya puedes pegarlo donde quieras (Ctrl + V).')
      : notice('info', 'No se pudo copiar automáticamente. El texto quedó seleccionado: cópialo con Ctrl + C.'));
  }

  downloadButton.addEventListener('click', () => {
    if (!pdf || !output) return;
    const md = format.value === 'md';
    const name = `${baseName(pdf.name)}_texto.${md ? 'md' : 'txt'}`;
    const blob = new Blob([output], { type: md ? 'text/markdown;charset=utf-8' : 'text/plain;charset=utf-8' });
    downloadBlob(blob, name);
    clear(messages);
    messages.append(notice('ok', `Listo: se descargó "${name}" (${formatSize(blob.size)}).`));
  });

  return () => {
    destroyed = true;
    pdf?.destroy();
    pdf = undefined;
    pages = [];
    output = '';
    preview.value = '';
  };
}
