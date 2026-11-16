// Imágenes a PDF: convierte fotos (JPG, PNG, WEBP, HEIC) en un solo PDF.

import { PDFDocument, type PDFImage } from 'pdf-lib';
import { downloadBytes, formatSize, outputName } from '../../lib/download';
import { friendlyMessage } from '../../lib/errors';
import {
  IMAGE_EXTENSIONS,
  IMAGE_MIME_TYPES,
  jpegOrientation,
  loadImageFile,
  reencodeAsJpeg,
  type LoadedImage,
} from '../../lib/images';
import { savePdf } from '../../lib/pdf';
import { segmented } from '../../ui/controls';
import { clear, h, icon, notice, yieldToUi } from '../../ui/dom';
import { createDropzone } from '../../ui/dropzone';
import { icons } from '../../ui/icons';
import { createProgress } from '../../ui/progress';
import { makeSortable, moveItem } from '../../ui/sortable';
import { createTaskRunner } from '../../ui/task';

type PageSize = 'carta' | 'a4' | 'oficio' | 'imagen';
type Orientation = 'auto' | 'vertical' | 'horizontal';
type Margin = 'ninguno' | 'pequeno' | 'grande';
type Quality = 'alta' | 'media' | 'baja';

/** Tamaños en puntos PDF (72 puntos = 1 pulgada), en vertical. */
const PAGE_SIZES: Record<Exclude<PageSize, 'imagen'>, [number, number]> = {
  carta: [612, 792], // 8,5 × 11 pulgadas
  a4: [595.28, 841.89], // 210 × 297 mm
  oficio: [612, 936], // 8,5 × 13 pulgadas
};
const MARGINS: Record<Margin, number> = { ninguno: 0, pequeno: 18, grande: 54 };
/** Calidad media y baja: se reduce el tamaño y se recomprime como JPEG. */
const QUALITY: Record<Exclude<Quality, 'alta'>, { maxSide: number; jpeg: number }> = {
  media: { maxSide: 2000, jpeg: 0.75 },
  baja: { maxSide: 1200, jpeg: 0.5 },
};
/** Con "ajustar a la imagen", la página mide lo que la imagen a 150 DPI. */
const FIT_DPI = 150;

export function mountImagesToPdf(root: HTMLElement): () => void {
  const images: LoadedImage[] = [];
  let loading = false;

  const messages = h('div', { class: 'messages' });
  const progress = createProgress();
  const list = h('div', { class: 'image-grid' });
  const summary = h('p', { class: 'summary' });
  const hint = h('p', { class: 'hint', text: 'Cada imagen ocupa una página. Arrastra las imágenes para cambiar el orden.' });

  const pageSize = segmented<PageSize>('Tamaño de página', [
    { value: 'carta', label: 'Carta' },
    { value: 'a4', label: 'A4' },
    { value: 'oficio', label: 'Oficio' },
    { value: 'imagen', label: 'Ajustar a la imagen' },
  ], 'carta', () => orientation.setDisabled(pageSize.value === 'imagen'));
  const orientation = segmented<Orientation>('Orientación', [
    { value: 'auto', label: 'Automática' },
    { value: 'vertical', label: 'Vertical' },
    { value: 'horizontal', label: 'Horizontal' },
  ], 'auto');
  const margin = segmented<Margin>('Márgenes', [
    { value: 'ninguno', label: 'Sin margen' },
    { value: 'pequeno', label: 'Pequeño' },
    { value: 'grande', label: 'Grande' },
  ], 'pequeno');
  const quality = segmented<Quality>('Calidad de las imágenes', [
    { value: 'alta', label: 'Alta (original)' },
    { value: 'media', label: 'Media' },
    { value: 'baja', label: 'Baja (pesa menos)' },
  ], 'alta');

  const options = h('section', { class: 'panel' },
    h('h2', { class: 'panel-title', text: 'Opciones' }),
    h('div', { class: 'options-grid' }, pageSize.element, orientation.element, margin.element, quality.element),
    h('p', { class: 'hint', text: 'En orientación automática, las fotos horizontales quedan en página horizontal. Calidad media o baja reduce el tamaño de las fotos para que el PDF pese menos.' }),
  );

  const createButton = h('button', { class: 'btn btn-primary btn-large', attrs: { type: 'button' } },
    icon(icons.download), 'Crear PDF');
  const results = h('div', { class: 'results' },
    summary, hint, list, options, h('div', { class: 'actions' }, createButton));

  const dropzone = createDropzone({
    extensions: IMAGE_EXTENSIONS,
    mimeTypes: IMAGE_MIME_TYPES,
    multiple: true,
    title: 'Arrastra aquí tus fotos o imágenes',
    onFiles: (files) => void addFiles(files),
    onRejected: (files) => {
      for (const file of files) {
        messages.append(notice('error', `"${file.name}": formato no soportado. Aquí se aceptan imágenes JPG, PNG, WEBP y HEIC.`));
      }
    },
  });

  root.append(messages, dropzone.element, results, progress.element);

  const stopSorting = makeSortable(list, (from, to) => moveItem(images, from, to));
  const run = createTaskRunner(messages, progress, () => [createButton]);

  async function addFiles(files: File[]): Promise<void> {
    if (loading) return;
    loading = true;
    clear(messages);
    progress.show('Leyendo imágenes');
    for (let i = 0; i < files.length; i++) {
      try {
        const image = await loadImageFile(files[i]);
        images.push(image);
        list.append(card(image));
      } catch (error) {
        messages.append(notice('error', friendlyMessage(error, files[i].name)));
      }
      progress.set((i + 1) / files.length, 'Leyendo imágenes');
      await yieldToUi();
    }
    progress.hide();
    loading = false;
    refresh();
  }

  function card(image: LoadedImage): HTMLElement {
    const element = h('figure', { class: 'image-card is-draggable' },
      h('div', { class: 'thumb' }, image.thumbnail),
      h('figcaption', {},
        h('span', { class: 'file-name', text: image.name, title: image.name }),
        h('span', { class: 'file-meta', text: `${image.width} × ${image.height} px · ${formatSize(image.size)}` }),
      ),
      h('button', {
        class: 'icon-btn icon-btn-small image-remove',
        title: 'Quitar esta imagen',
        attrs: { type: 'button', 'aria-label': `Quitar ${image.name}` },
        on: {
          click: () => {
            images.splice(images.indexOf(image), 1);
            element.remove();
            refresh();
          },
        },
      }, icon(icons.close)),
    );
    return element;
  }

  function refresh(): void {
    const has = images.length > 0;
    results.hidden = !has;
    dropzone.setCompact(has);
    const size = images.reduce((sum, image) => sum + image.size, 0);
    summary.textContent = `${images.length} ${images.length === 1 ? 'imagen' : 'imágenes'} · ${formatSize(size)}`;
    hint.hidden = images.length < 2;
  }

  /** Prepara la imagen según la calidad elegida y la incrusta en el PDF. */
  async function embed(doc: PDFDocument, image: LoadedImage, level: Quality): Promise<PDFImage> {
    if (level !== 'alta') {
      const { maxSide, jpeg } = QUALITY[level];
      return doc.embedJpg(await reencodeAsJpeg(image.blob, jpeg, maxSide));
    }
    // Calidad alta: si se puede, se incrustan los datos originales sin tocar.
    const bytes = new Uint8Array(await image.blob.arrayBuffer());
    try {
      if (image.type === 'image/png') return await doc.embedPng(bytes);
      if (image.type === 'image/jpeg' && jpegOrientation(bytes) === 1) return await doc.embedJpg(bytes);
    } catch {
      /* formato poco común: se convierte abajo */
    }
    // Fotos giradas por EXIF, WEBP u otros: se enderezan y se guardan como JPEG de alta calidad.
    return doc.embedJpg(await reencodeAsJpeg(image.blob, 0.92));
  }

  createButton.addEventListener('click', () =>
    void run('Creando el PDF', async (report) => {
      const order = [...images];
      const size = pageSize.value;
      const edge = MARGINS[margin.value];
      const doc = await PDFDocument.create();

      for (let i = 0; i < order.length; i++) {
        const image = order[i];
        const embedded = await embed(doc, image, quality.value);
        // Las medidas "como se ve" mandan (la foto puede venir girada por EXIF).
        const landscape = image.width > image.height;

        let pageWidth: number;
        let pageHeight: number;
        if (size === 'imagen') {
          pageWidth = (image.width * 72) / FIT_DPI + edge * 2;
          pageHeight = (image.height * 72) / FIT_DPI + edge * 2;
        } else {
          const [short, long] = PAGE_SIZES[size];
          const horizontal = orientation.value === 'horizontal' || (orientation.value === 'auto' && landscape);
          [pageWidth, pageHeight] = horizontal ? [long, short] : [short, long];
        }

        const page = doc.addPage([pageWidth, pageHeight]);
        const boxWidth = pageWidth - edge * 2;
        const boxHeight = pageHeight - edge * 2;
        const scale = Math.min(boxWidth / image.width, boxHeight / image.height);
        const drawWidth = image.width * scale;
        const drawHeight = image.height * scale;
        page.drawImage(embedded, {
          x: (pageWidth - drawWidth) / 2,
          y: (pageHeight - drawHeight) / 2,
          width: drawWidth,
          height: drawHeight,
        });
        report(((i + 1) / order.length) * 0.9);
        await yieldToUi();
      }

      const bytes = await savePdf(doc);
      report(1);
      const name = outputName(order[0].name, 'imagenes', 'pdf');
      downloadBytes(bytes, name);
      return `Listo: se descargó "${name}" con ${order.length} ${order.length === 1 ? 'página' : 'páginas'} (${formatSize(bytes.length)}).`;
    }),
  );

  refresh();

  return () => {
    stopSorting();
    images.length = 0;
  };
}
