// Marca de agua: escribe un texto sobre las páginas de un PDF.

import { PDFDocument } from 'pdf-lib';
import { formatSize, outputName } from '../../lib/download';
import { friendlyMessage } from '../../lib/errors';
import { canvasToBlob } from '../../lib/images';
import { openForEdit, savePdf, type LoadedPdf } from '../../lib/pdf';
import { parseRanges, rangesToPages } from '../../lib/ranges';
import {
  drawMarksOnCanvas,
  drawMarksOnPage,
  embedFonts,
  loadFonts,
  measureText,
  visualSize,
  type MarkStyle,
  type PageBox,
  type TextMark,
} from '../../lib/text-marks';
import { renderPage } from '../../lib/thumbnails';
import { checkbox, colorPicker, segmented, slider, textField } from '../../ui/controls';
import { h, icon, notice, yieldToUi } from '../../ui/dom';
import { icons } from '../../ui/icons';
import { createPagePreview, type PagePreview } from '../../ui/page-preview';
import { createPdfLoader } from '../../ui/pdf-loader';
import { createProgress } from '../../ui/progress';
import { createTaskRunner, pagesLabel } from '../../ui/task';
import { resultButtons, deliver } from '../../ui/chain';

type Position = 'centro' | 'mosaico' | 'arriba' | 'abajo';
type Rotation = '0' | '45' | 'otro';
type Scope = 'todas' | 'rango';

/** Resolución y calidad al convertir páginas en imagen (modo no removible). */
const RASTER_DPI = 150;
const RASTER_JPEG_QUALITY = 0.85;
const MAX_PIXELS = 40_000_000;
/** Margen para las posiciones "arriba" y "abajo", en puntos. */
const EDGE = 28;

interface Settings {
  text: string;
  size: number;
  angle: number;
  position: Position;
}

/** Calcula dónde va cada texto en una página del tamaño indicado. */
function layout(box: PageBox, settings: Settings): TextMark[] {
  const { text, position } = settings;
  if (!text) return [];
  const width = measureText(text, settings.size, true);
  const mark = (x: number, y: number, size: number, angle: number): TextMark =>
    ({ text, x, y, size, angle, align: 'center', bold: true });

  if (position === 'arriba' || position === 'abajo') {
    // Si el texto no cabe a lo ancho, se reduce la letra para que quepa.
    const size = settings.size * Math.min(1, (box.width - EDGE * 2) / width);
    const y = position === 'arriba' ? EDGE + size / 2 : box.height - EDGE - size / 2;
    return [mark(box.width / 2, y, size, 0)];
  }

  const radians = (settings.angle * Math.PI) / 180;
  const cos = Math.abs(Math.cos(radians));
  const sin = Math.abs(Math.sin(radians));

  if (position === 'centro') {
    // Largo disponible atravesando la página con ese ángulo.
    const room = Math.min(cos > 0.01 ? box.width / cos : Infinity, sin > 0.01 ? box.height / sin : Infinity) * 0.9;
    const size = settings.size * Math.min(1, room / width);
    return [mark(box.width / 2, box.height / 2, size, settings.angle)];
  }

  // Mosaico: una rejilla girada que cubre toda la página.
  let stepX = width + settings.size * 1.5;
  let stepY = settings.size * 3.2;
  const reach = Math.hypot(box.width, box.height) / 2 + width;
  // Con letra muy pequeña habría miles de repeticiones: se separan un poco más.
  const estimate = ((reach * 2) / stepX) * ((reach * 2) / stepY);
  if (estimate > 900) {
    const grow = Math.sqrt(estimate / 900);
    stepX *= grow;
    stepY *= grow;
  }
  const marks: TextMark[] = [];
  const rows = Math.ceil(reach / stepY);
  const columns = Math.ceil(reach / stepX) + 1;
  for (let row = -rows; row <= rows; row++) {
    const shift = row % 2 === 0 ? 0 : stepX / 2; // filas alternadas, como ladrillos
    for (let column = -columns; column <= columns; column++) {
      const u = column * stepX + shift;
      const v = row * stepY;
      const x = box.width / 2 + u * Math.cos(radians) + v * Math.sin(radians);
      const y = box.height / 2 - u * Math.sin(radians) + v * Math.cos(radians);
      const slack = width / 2 + settings.size;
      if (x < -slack || x > box.width + slack || y < -slack || y > box.height + slack) continue;
      marks.push(mark(x, y, settings.size, settings.angle));
    }
  }
  return marks;
}

export function mountWatermark(root: HTMLElement): () => void {
  let pdf: LoadedPdf | undefined;
  let preview: PagePreview | undefined;

  const messages = h('div', { class: 'messages' });
  const progress = createProgress();
  const fileBar = h('p', { class: 'summary' });
  const previewSlot = h('div');
  const refresh = () => {
    updateVisibility();
    preview?.refresh();
  };

  const text = textField('Texto de la marca de agua', {
    placeholder: 'Copia solo para trámite ante ___ – fecha ___',
    hint: 'Escribe para qué entidad y en qué fecha entregas la copia. Así no sirve para otro trámite.',
  }, refresh);
  const position = segmented<Position>('Posición', [
    { value: 'centro', label: 'Centro' },
    { value: 'mosaico', label: 'Mosaico (ideal para cédulas)' },
    { value: 'arriba', label: 'Arriba' },
    { value: 'abajo', label: 'Abajo' },
  ], 'centro', refresh);
  const rotation = segmented<Rotation>('Rotación', [
    { value: '45', label: '45° (diagonal)' },
    { value: '0', label: '0° (horizontal)' },
    { value: 'otro', label: 'Personalizada' },
  ], '45', refresh);
  const customAngle = slider('Ángulo', { min: -90, max: 90, step: 5, value: 30, format: (v) => `${v}°` }, refresh);
  const size = slider('Tamaño de letra', { min: 10, max: 150, step: 2, value: 48, format: (v) => `${v} pt` }, refresh);
  const opacity = slider('Opacidad', { min: 10, max: 100, step: 5, value: 30, format: (v) => `${v} %` }, refresh);
  const color = colorPicker('Color', [
    { value: '#6b7280', label: 'Gris' },
    { value: '#000000', label: 'Negro' },
    { value: '#c81e1e', label: 'Rojo' },
    { value: '#1d4ed8', label: 'Azul' },
  ], '#6b7280', refresh);
  const scope = segmented<Scope>('Páginas', [
    { value: 'todas', label: 'Todas' },
    { value: 'rango', label: 'Solo algunas' },
  ], 'todas', refresh);
  const range = textField('¿Cuáles páginas?', { placeholder: 'Ejemplo: 1-3, 5' }, refresh);
  const permanent = checkbox(
    'Hacer la marca de agua no removible',
    'Cada página marcada se convierte en imagen, así la marca no se puede borrar con un editor de PDF. A cambio, el texto de esas páginas dejará de ser seleccionable y el archivo puede pesar más.',
  );

  const options = h('section', { class: 'panel' },
    h('h2', { class: 'panel-title', text: 'Opciones' }),
    text.element,
    position.element,
    rotation.element,
    customAngle.element,
    h('div', { class: 'options-grid' }, size.element, opacity.element),
    color.element,
    scope.element,
    range.element,
    permanent.element,
  );

  const mainButton = h('button', { class: 'btn btn-primary btn-large', attrs: { type: 'button' } },
    icon(icons.download), 'Aplicar marca de agua');
  const results = h('div', { class: 'results' },
    fileBar,
    h('div', { class: 'split-layout' }, options, previewSlot),
    h('div', { class: 'actions' }, mainButton, resultButtons(mainButton)),
  );
  results.hidden = true;

  function settings(): Settings {
    const angle = rotation.value === 'otro' ? customAngle.value : Number(rotation.value);
    return { text: text.value.trim(), size: size.value, angle, position: position.value };
  }
  const style = (): MarkStyle => ({ color: color.value, opacity: opacity.value / 100 });

  /** Páginas a marcar (desde 1). Devuelve null si el rango escrito no es válido. */
  function targetPages(showError: boolean): number[] | null {
    if (!pdf) return null;
    if (scope.value === 'todas') return Array.from({ length: pdf.pageCount }, (_, i) => i + 1);
    try {
      return rangesToPages(parseRanges(range.value, pdf.pageCount)).sort((a, b) => a - b);
    } catch (error) {
      if (showError) range.setError(friendlyMessage(error));
      return null;
    }
  }

  function updateVisibility(): void {
    const fixed = position.value === 'arriba' || position.value === 'abajo';
    rotation.element.hidden = fixed;
    customAngle.element.hidden = fixed || rotation.value !== 'otro';
    range.element.hidden = scope.value !== 'rango';
    mainButton.disabled = text.value.trim() === '';
  }

  const loader = createPdfLoader({
    multiple: false,
    title: 'Arrastra aquí el PDF al que quieres ponerle marca de agua',
    messages,
    progress,
    onLoaded: ([loaded]) => {
      pdf = loaded;
      loader.element.hidden = true;
      results.hidden = false;
      fileBar.textContent = `${pdf.name} · ${pagesLabel(pdf.pageCount)} · ${formatSize(pdf.size)}`;
      preview = createPagePreview(pdf, {
        title: 'Vista previa',
        draw: (ctx, info) => {
          const current = settings();
          const pages = targetPages(false);
          // Mientras no hay texto se muestra el ejemplo, para ver cómo quedará.
          const shown = { ...current, text: current.text || 'Copia solo para trámite' };
          if (pages && !pages.includes(info.pageNumber)) return;
          drawMarksOnCanvas(ctx, info.scale, layout(info, shown), style());
        },
      });
      previewSlot.replaceChildren(preview.element);
      // La vista previa usa la misma fuente que el PDF final.
      void loadFonts().then(refresh).catch((error) => messages.append(notice('error', friendlyMessage(error))));
      updateVisibility();
    },
  });

  root.append(messages, loader.element, results, progress.element);
  const run = createTaskRunner(messages, progress, () => [mainButton], () => !!pdf?.unlocked);

  mainButton.addEventListener('click', () => {
    if (!pdf) return;
    const current = pdf;
    const chosen = settings();
    if (!chosen.text) {
      text.setError('Escribe el texto de la marca de agua.');
      text.input.focus();
      return;
    }
    const pages = targetPages(true);
    if (!pages) {
      range.input.focus();
      return;
    }
    const look = style();
    const raster = permanent.checked;

    void run('Aplicando la marca de agua', async (report) => {
      await loadFonts();
      const source = await openForEdit(current.bytes);
      const name = outputName(current.name, 'marca-agua', 'pdf');
      let bytes: Uint8Array<ArrayBuffer>;

      if (!raster) {
        // Texto real sobre cada página: liviano y el contenido sigue seleccionable.
        const fonts = await embedFonts(source);
        const all = source.getPages();
        for (let i = 0; i < pages.length; i++) {
          const page = all[pages[i] - 1];
          drawMarksOnPage(page, fonts, layout(visualSize(page), chosen), look);
          if (i % 10 === 9) {
            report(((i + 1) / pages.length) * 0.9);
            await yieldToUi();
          }
        }
        bytes = await savePdf(source);
      } else {
        // No removible: las páginas marcadas se reconstruyen como imagen. Las
        // demás se copian tal cual. El contenido original de las páginas
        // marcadas no se copia al archivo nuevo.
        const output = await PDFDocument.create();
        const marked = new Set(pages);
        const untouched = source.getPageIndices().filter((index) => !marked.has(index + 1));
        const copies = await output.copyPages(source, untouched);
        const copyOf = new Map(untouched.map((index, i) => [index, copies[i]]));

        for (let index = 0; index < current.pageCount; index++) {
          const copy = copyOf.get(index);
          if (copy) {
            output.addPage(copy);
            continue;
          }
          const view = (await current.preview.getPage(index + 1)).getViewport({ scale: 1 });
          const box = { width: view.width, height: view.height };
          const wanted = RASTER_DPI / 72;
          const scale = wanted * Math.min(1, Math.sqrt(MAX_PIXELS / (box.width * box.height * wanted * wanted)));
          const canvas = await renderPage(current.preview, index + 1, { scale });
          let jpeg: Blob;
          try {
            drawMarksOnCanvas(canvas.getContext('2d')!, canvas.width / box.width, layout(box, chosen), look);
            jpeg = await canvasToBlob(canvas, 'image/jpeg', RASTER_JPEG_QUALITY);
          } finally {
            canvas.width = canvas.height = 0; // libera el lienzo antes de la página siguiente
          }
          const image = await output.embedJpg(new Uint8Array(await jpeg.arrayBuffer()));
          const page = output.addPage([box.width, box.height]);
          page.drawImage(image, { x: 0, y: 0, width: box.width, height: box.height });
          report(((index + 1) / current.pageCount) * 0.9);
          await yieldToUi();
        }
        bytes = await savePdf(output);
      }

      report(1);
      deliver(bytes, name);
      const how = raster ? ' La marca no se puede quitar: esas páginas ahora son imágenes.' : '';
      return `Listo: se descargó "${name}" con marca de agua en ${pagesLabel(pages.length)} (${formatSize(bytes.length)}).${how}`;
    });
  });

  return () => {
    pdf?.destroy();
    pdf = undefined;
  };
}
