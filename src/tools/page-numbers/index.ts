// Numerar páginas: agrega el número de página en la posición elegida.

import { formatSize, outputName } from '../../lib/download';
import { friendlyMessage } from '../../lib/errors';
import { openForEdit, savePdf, type LoadedPdf } from '../../lib/pdf';
import {
  drawMarksOnCanvas,
  drawMarksOnPage,
  embedFonts,
  loadFonts,
  visualSize,
  type MarkStyle,
  type PageBox,
  type TextMark,
} from '../../lib/text-marks';
import { checkbox, segmented, slider, textField } from '../../ui/controls';
import { h, icon, notice, yieldToUi } from '../../ui/dom';
import { icons } from '../../ui/icons';
import { createPagePreview, type PagePreview } from '../../ui/page-preview';
import { createPdfLoader } from '../../ui/pdf-loader';
import { createProgress } from '../../ui/progress';
import { createTaskRunner, pagesLabel } from '../../ui/task';
import { resultButtons, deliver } from '../../ui/chain';

type Position = 'abajo-centro' | 'abajo-derecha' | 'abajo-izquierda' | 'arriba-centro' | 'arriba-derecha' | 'arriba-izquierda';
type Format = 'n' | 'pagina-n' | 'pagina-n-de-total' | 'n-total';

const STYLE: MarkStyle = { color: '#000000', opacity: 1 };

interface Settings {
  position: Position;
  format: Format;
  start: number;
  skipFirst: boolean;
  size: number;
  margin: number;
}

/**
 * Texto del número para una página (desde 1), o null si esa página no lleva.
 * Con "omitir la primera página", la portada no se numera ni se cuenta.
 */
function labelFor(pageNumber: number, pageCount: number, settings: Settings): string | null {
  const skipped = settings.skipFirst ? 1 : 0;
  if (pageNumber <= skipped) return null;
  const number = settings.start + (pageNumber - skipped - 1);
  const total = settings.start + (pageCount - skipped) - 1;
  switch (settings.format) {
    case 'pagina-n':
      return `Página ${number}`;
    case 'pagina-n-de-total':
      return `Página ${number} de ${total}`;
    case 'n-total':
      return `${number}/${total}`;
    default:
      return String(number);
  }
}

function layout(box: PageBox, text: string, settings: Settings): TextMark[] {
  const [vertical, horizontal] = settings.position.split('-');
  const align = horizontal === 'centro' ? 'center' : horizontal === 'derecha' ? 'right' : 'left';
  const x = align === 'center' ? box.width / 2 : align === 'right' ? box.width - settings.margin : settings.margin;
  const y = vertical === 'arriba' ? settings.margin + settings.size / 2 : box.height - settings.margin - settings.size / 2;
  return [{ text, x, y, align, size: settings.size, angle: 0 }];
}

export function mountPageNumbers(root: HTMLElement): () => void {
  let pdf: LoadedPdf | undefined;
  let preview: PagePreview | undefined;

  const messages = h('div', { class: 'messages' });
  const progress = createProgress();
  const fileBar = h('p', { class: 'summary' });
  const previewSlot = h('div');
  const refresh = () => preview?.refresh();

  const position = segmented<Position>('Posición', [
    { value: 'arriba-izquierda', label: 'Arriba izquierda' },
    { value: 'arriba-centro', label: 'Arriba centro' },
    { value: 'arriba-derecha', label: 'Arriba derecha' },
    { value: 'abajo-izquierda', label: 'Abajo izquierda' },
    { value: 'abajo-centro', label: 'Abajo centro' },
    { value: 'abajo-derecha', label: 'Abajo derecha' },
  ], 'abajo-centro', refresh);
  position.element.classList.add('position-grid');
  const format = segmented<Format>('Formato', [
    { value: 'n', label: '1' },
    { value: 'pagina-n', label: 'Página 1' },
    { value: 'pagina-n-de-total', label: 'Página 1 de N' },
    { value: 'n-total', label: '1/N' },
  ], 'n', refresh);
  const start = textField('Número inicial', {
    type: 'number', value: '1', min: 0, max: 99999,
    hint: 'Por ejemplo, 3 si este documento continúa otro de dos páginas.',
  }, refresh);
  const skipFirst = checkbox(
    'Omitir la primera página (portada)',
    'La portada queda sin número y la numeración empieza en la segunda página.',
    () => {
      // Se muestra la primera página que sí lleva número.
      if (preview && skipFirst.checked && preview.pageNumber === 1 && pdf && pdf.pageCount > 1) preview.show(2);
      else refresh();
    },
  );
  const size = slider('Tamaño de letra', { min: 7, max: 28, step: 1, value: 11, format: (v) => `${v} pt` }, refresh);
  const margin = slider('Distancia al borde', {
    min: 10, max: 90, step: 2, value: 28,
    format: (v) => `${((v / 72) * 2.54).toFixed(1).replace('.', ',')} cm`,
  }, refresh);

  const options = h('section', { class: 'panel' },
    h('h2', { class: 'panel-title', text: 'Opciones' }),
    position.element,
    format.element,
    h('div', { class: 'options-grid' }, start.element, skipFirst.element),
    h('div', { class: 'options-grid' }, size.element, margin.element),
  );

  const mainButton = h('button', { class: 'btn btn-primary btn-large', attrs: { type: 'button' } },
    icon(icons.download), 'Numerar páginas');
  const results = h('div', { class: 'results' },
    fileBar,
    h('div', { class: 'split-layout' }, options, previewSlot),
    h('div', { class: 'actions' }, mainButton, resultButtons(mainButton)),
  );
  results.hidden = true;

  /** Lee el número inicial; devuelve null si no es un entero válido. */
  function startNumber(): number | null {
    const value = Number(start.value);
    return start.value.trim() !== '' && Number.isInteger(value) && value >= 0 && value <= 99999 ? value : null;
  }

  function settings(): Settings {
    return {
      position: position.value,
      format: format.value,
      start: startNumber() ?? 1,
      skipFirst: skipFirst.checked,
      size: size.value,
      margin: margin.value,
    };
  }

  const loader = createPdfLoader({
    multiple: false,
    title: 'Arrastra aquí el PDF que quieres numerar',
    messages,
    progress,
    onLoaded: ([loaded]) => {
      pdf = loaded;
      const pageCount = loaded.pageCount;
      loader.element.hidden = true;
      results.hidden = false;
      fileBar.textContent = `${pdf.name} · ${pagesLabel(pageCount)} · ${formatSize(pdf.size)}`;
      preview = createPagePreview(pdf, {
        title: 'Vista previa',
        maxSize: 560,
        draw: (ctx, info) => {
          const current = settings();
          const label = labelFor(info.pageNumber, pageCount, current);
          if (label) drawMarksOnCanvas(ctx, info.scale, layout(info, label, current), STYLE);
        },
      });
      previewSlot.replaceChildren(preview.element);
      void loadFonts().then(refresh).catch((error) => messages.append(notice('error', friendlyMessage(error))));
    },
  });

  root.append(messages, loader.element, results, progress.element);
  const run = createTaskRunner(messages, progress, () => [mainButton], () => !!pdf?.unlocked);

  mainButton.addEventListener('click', () => {
    if (!pdf) return;
    const current = pdf;
    if (startNumber() === null) {
      start.setError('Escribe un número entero, por ejemplo 1.');
      start.input.focus();
      return;
    }
    const chosen = settings();

    void run('Numerando las páginas', async (report) => {
      const doc = await openForEdit(current.bytes);
      const fonts = await embedFonts(doc, false);
      const pages = doc.getPages();
      let numbered = 0;
      for (let i = 0; i < pages.length; i++) {
        const label = labelFor(i + 1, pages.length, chosen);
        if (label) {
          // visualSize tiene en cuenta la rotación: el número queda donde se ve.
          drawMarksOnPage(pages[i], fonts, layout(visualSize(pages[i]), label, chosen), STYLE);
          numbered++;
        }
        if (i % 20 === 19) {
          report(((i + 1) / pages.length) * 0.9);
          await yieldToUi();
        }
      }
      const bytes = await savePdf(doc);
      report(1);
      const name = outputName(current.name, 'numerado', 'pdf');
      deliver(bytes, name);
      return `Listo: se descargó "${name}" con ${pagesLabel(numbered)} ${numbered === 1 ? 'numerada' : 'numeradas'} (${formatSize(bytes.length)}).`;
    });
  });

  return () => {
    pdf?.destroy();
    pdf = undefined;
  };
}
