// Imágenes a PDF: convierte fotos (JPG, PNG, WEBP, HEIC) en un solo PDF.

import { formatSize, outputName } from '../../lib/download';
import { friendlyMessage } from '../../lib/errors';
import { IMAGE_EXTENSIONS, IMAGE_MIME_TYPES, loadImageFile, type LoadedImage } from '../../lib/images';
import { savePdf } from '../../lib/pdf';
import { loadScanPhoto, releasePhoto, renderFull, type ScanPhoto } from '../../lib/scan';
import { clear, h, icon, notice, yieldToUi } from '../../ui/dom';
import { createDropzone } from '../../ui/dropzone';
import { icons } from '../../ui/icons';
import { createProgress } from '../../ui/progress';
import { makeSortable, moveItem } from '../../ui/sortable';
import { createTaskRunner } from '../../ui/task';
import { openEnhanceDialog } from '../scan-enhance/enhance-dialog';
import { buildImagesPdf, createPdfOptions } from './pdf-builder';
import { resultButtons, deliver } from '../../ui/chain';

/** Foto mejorada: el editor con sus ajustes y lo que había antes, para poder volver atrás. */
interface Enhanced {
  photo: ScanPhoto;
  original: Pick<LoadedImage, 'blob' | 'type' | 'width' | 'height' | 'size' | 'thumbnail' | 'bilevel'>;
}

export function mountImagesToPdf(root: HTMLElement): () => void {
  const images: LoadedImage[] = [];
  let loading = false;

  const messages = h('div', { class: 'messages' });
  const progress = createProgress();
  const list = h('div', { class: 'image-grid' });
  const summary = h('p', { class: 'summary' });
  const hint = h('p', { class: 'hint', text: 'Cada imagen ocupa una página. Arrastra las imágenes para cambiar el orden.' });

  const options = createPdfOptions();
  const enhanced = new Map<LoadedImage, Enhanced>();

  const createButton = h('button', { class: 'btn btn-primary btn-large', attrs: { type: 'button' } },
    icon(icons.download), 'Crear PDF');
  const results = h('div', { class: 'results' },
    summary, hint, list, options.element, h('div', { class: 'actions' }, createButton, resultButtons(createButton)));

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
  const run = createTaskRunner(messages, progress, () => [createButton, ...list.querySelectorAll<HTMLButtonElement>('button')]);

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
    const thumb = h('div', { class: 'thumb' }, image.thumbnail);
    const meta = h('span', { class: 'file-meta' });
    const badge = h('span', { class: 'scan-badge', text: 'Mejorada' });
    const paint = () => {
      thumb.replaceChildren(image.thumbnail);
      meta.textContent = `${image.width} × ${image.height} px · ${formatSize(image.size)}`;
      badge.hidden = !enhanced.has(image);
    };
    const element = h('figure', { class: 'image-card is-draggable' },
      thumb,
      h('figcaption', {},
        h('span', { class: 'file-name', text: image.name, title: image.name }),
        meta,
        badge,
      ),
      h('button', {
        class: 'btn btn-ghost btn-small image-enhance',
        attrs: { type: 'button', 'aria-label': `Mejorar la foto ${image.name}` },
        on: { click: () => void enhance(image, paint) },
      }, icon(icons.wand), 'Mejorar foto'),
      h('button', {
        class: 'icon-btn icon-btn-small image-remove',
        title: 'Quitar esta imagen',
        attrs: { type: 'button', 'aria-label': `Quitar ${image.name}` },
        on: {
          click: () => {
            images.splice(images.indexOf(image), 1);
            const entry = enhanced.get(image);
            if (entry) releasePhoto(entry.photo);
            enhanced.delete(image);
            element.remove();
            refresh();
          },
        },
      }, icon(icons.close)),
    );
    paint();
    return element;
  }

  /** Abre "Mejorar foto" y, si se aplica, reemplaza la imagen por el resultado. */
  async function enhance(image: LoadedImage, paint: () => void): Promise<void> {
    if (loading) return;
    let entry = enhanced.get(image);
    let photo = entry?.photo;
    if (!photo) {
      loading = true;
      progress.show('Preparando la foto');
      try {
        photo = await loadScanPhoto({ blob: image.blob, name: image.name, size: image.size }, { filter: 'color', detect: true });
      } catch (error) {
        messages.append(notice('error', friendlyMessage(error, image.name)));
        return;
      } finally {
        progress.hide();
        loading = false;
      }
    }
    const choice = await openEnhanceDialog(photo, !!entry);
    if (choice === 'cancel') {
      if (!entry) releasePhoto(photo);
      return;
    }
    if (choice === 'restore') {
      if (entry) Object.assign(image, entry.original);
      enhanced.delete(image);
      releasePhoto(photo);
      paint();
      refresh();
      return;
    }
    const target = photo;
    await run('Mejorando la foto', async () => {
      const result = await renderFull(target);
      if (!entry) {
        const { blob, type, width, height, size, thumbnail, bilevel } = image;
        entry = { photo: target, original: { blob, type, width, height, size, thumbnail, bilevel } };
        enhanced.set(image, entry);
      }
      // Copia de la miniatura: la del editor cambia mientras se edita.
      const thumbnail = document.createElement('canvas');
      thumbnail.width = target.thumbnail.width;
      thumbnail.height = target.thumbnail.height;
      thumbnail.style.width = target.thumbnail.style.width;
      thumbnail.getContext('2d')!.drawImage(target.thumbnail, 0, 0);
      Object.assign(image, {
        blob: result.blob,
        type: result.type,
        width: result.width,
        height: result.height,
        size: result.blob.size,
        bilevel: result.bilevel,
        thumbnail,
      });
      paint();
      refresh();
      return `Listo: "${image.name}" quedó mejorada. Se usará así en el PDF.`;
    });
  }

  function refresh(): void {
    const has = images.length > 0;
    results.hidden = !has;
    dropzone.setCompact(has);
    const size = images.reduce((sum, image) => sum + image.size, 0);
    summary.textContent = `${images.length} ${images.length === 1 ? 'imagen' : 'imágenes'} · ${formatSize(size)}`;
    hint.hidden = images.length < 2;
  }

  createButton.addEventListener('click', () =>
    void run('Creando el PDF', async (report) => {
      const order = [...images];
      const doc = await buildImagesPdf(order, options.values, (f) => report(f * 0.9));
      const bytes = await savePdf(doc);
      report(1);
      const name = outputName(order[0].name, 'imagenes', 'pdf');
      deliver(bytes, name);
      return `Listo: se descargó "${name}" con ${order.length} ${order.length === 1 ? 'página' : 'páginas'} (${formatSize(bytes.length)}).`;
    }),
  );

  refresh();

  return () => {
    stopSorting();
    for (const entry of enhanced.values()) releasePhoto(entry.photo);
    enhanced.clear();
    images.length = 0;
  };
}
