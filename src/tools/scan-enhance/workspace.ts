// Mesa de trabajo de fotos de documentos: lista de fotos (reordenables),
// editor de la foto elegida y salida como PDF o como imágenes. La comparten
// "Mejorar fotos de documentos" y "Escanear con cámara".

import { baseName, downloadBlob, downloadZip, formatSize } from '../../lib/download';
import { friendlyMessage } from '../../lib/errors';
import { decodableBlob, type LoadedImage } from '../../lib/images';
import { savePdf } from '../../lib/pdf';
import {
  loadScanPhoto,
  paintPixels,
  paintThumbnail,
  releasePhoto,
  renderFull,
  renderPreview,
  type ScanFilter,
  type ScanPhoto,
} from '../../lib/scan';
import { segmented } from '../../ui/controls';
import { clear, h, icon, notice, yieldToUi } from '../../ui/dom';
import { icons } from '../../ui/icons';
import type { Progress } from '../../ui/progress';
import { makeSortable, moveItem } from '../../ui/sortable';
import { createTaskRunner } from '../../ui/task';
import { buildImagesPdf, createPdfOptions } from '../images-to-pdf/pdf-builder';
import { createPhotoEditor } from './photo-editor';
import { chainButton, deliver, refreshChainButton } from '../../ui/chain';

type Output = 'pdf' | 'images';

export interface ScanWorkspace {
  element: HTMLElement;
  /** Agrega fotos (archivos elegidos o tomados con la cámara). */
  addFiles(files: File[]): Promise<void>;
  readonly count: number;
  /** Libera todas las fotos de la memoria. */
  destroy(): void;
}

export interface ScanWorkspaceOptions {
  messages: HTMLElement;
  progress: Progress;
  /** Filtro con el que llegan las fotos nuevas. */
  defaultFilter: ScanFilter;
  /** Nombre base de los archivos descargados; si falta, se usa el de la primera foto. */
  fileBase?: () => string;
  /** Sufijo cuando se usa el nombre de la primera foto ("mejorada" → contrato_mejorada.pdf). */
  suffix: string;
  /** Cambió la cantidad de fotos. */
  onCountChange?: (count: number) => void;
  /** Botones extra junto al principal (por ejemplo, "Tomar más fotos"). */
  extraActions?: HTMLElement[];
}

export function createScanWorkspace(options: ScanWorkspaceOptions): ScanWorkspace {
  const { messages, progress } = options;
  const photos: ScanPhoto[] = [];
  const cards = new Map<ScanPhoto, HTMLElement>();
  let selected: ScanPhoto | null = null;

  const summary = h('p', { class: 'summary' });
  const strip = h('div', { class: 'image-grid scan-strip' });
  const stripHint = h('p', { class: 'hint', text: 'Toca una foto para revisarla. Arrastra las fotos para cambiar el orden de las páginas.' });

  const editor = createPhotoEditor({
    onChange: (photo) => {
      const card = cards.get(photo);
      card?.querySelector('.thumb')?.replaceChildren(photo.thumbnail);
    },
    onFilterAll: (filter) => {
      for (const photo of photos) {
        if (photo.settings.filter === filter) continue;
        photo.settings.filter = filter;
        if (photo !== selected) void refreshThumbnail(photo);
      }
    },
  });

  const output = segmented<Output>('Guardar como', [
    { value: 'pdf', label: 'Un PDF' },
    { value: 'images', label: 'Imágenes (JPG o PNG)' },
  ], 'pdf', () => paintOutput());
  const pdfOptions = createPdfOptions(
    { pageSize: 'carta', margin: 'ninguno', orientation: 'auto', quality: 'alta' },
    'Cada foto ocupa una página. "Sin margen" hace que el documento llene la hoja, como un escaneo.',
  );
  const imagesHint = h('p', {
    class: 'hint',
    text: 'Las fotos en blanco y negro se guardan como PNG (más nítidas); las demás como JPG. Si son varias, se descargan juntas en un .zip.',
  });
  const saveButton = h('button', { class: 'btn btn-primary btn-large', attrs: { type: 'button' } }, icon(icons.download));
  const saveLabel = h('span');
  saveButton.append(saveLabel);
  // "Usar en otra herramienta" solo cuando se guarda como PDF (las imágenes sueltas, más adelante).
  const chainSave = chainButton(saveButton, () => output.value === 'pdf');

  const outputPanel = h('section', { class: 'panel' },
    h('h2', { class: 'panel-title', text: 'Guardar' }),
    output.element,
    imagesHint,
  );

  const element = h('div', { class: 'results scan-workspace' },
    summary,
    stripHint,
    strip,
    editor.element,
    outputPanel,
    pdfOptions.element,
    h('div', { class: 'actions' }, ...(options.extraActions ?? []), saveButton, chainSave),
  );

  const stopSorting = makeSortable(strip, (from, to) => {
    moveItem(photos, from, to);
    renumber();
  });
  const run = createTaskRunner(messages, progress, () => [saveButton]);

  function paintOutput(): void {
    const pdf = output.value === 'pdf';
    pdfOptions.element.hidden = !pdf;
    imagesHint.hidden = pdf;
    saveLabel.textContent = pdf ? 'Crear PDF' : photos.length === 1 ? 'Descargar imagen' : 'Descargar imágenes';
    refreshChainButton(chainSave);
  }

  function card(photo: ScanPhoto): HTMLElement {
    const number = h('span', { class: 'file-name' });
    const element = h('figure', {
      class: 'image-card is-draggable scan-card',
      attrs: { tabindex: '0', role: 'button' },
      on: {
        click: () => select(photo),
        keydown: (event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            select(photo);
          }
        },
      },
    },
      h('div', { class: 'thumb' }, photo.thumbnail),
      h('figcaption', {}, number, h('span', { class: 'file-meta', text: photo.name, title: photo.name })),
      h('button', {
        class: 'icon-btn icon-btn-small image-remove',
        title: 'Quitar esta foto',
        attrs: { type: 'button', 'aria-label': `Quitar ${photo.name}` },
        on: {
          click: (event) => {
            event.stopPropagation();
            remove(photo);
          },
        },
      }, icon(icons.close)),
    );
    return element;
  }

  function renumber(): void {
    photos.forEach((photo, i) => {
      const card = cards.get(photo)!;
      card.querySelector('.file-name')!.textContent = `Página ${i + 1}`;
      card.setAttribute('aria-label', `Página ${i + 1}: ${photo.name}. Revisar esta foto.`);
    });
  }

  function select(photo: ScanPhoto | null): void {
    selected = photo;
    for (const [p, c] of cards) {
      c.classList.toggle('is-selected', p === photo);
      c.setAttribute('aria-pressed', String(p === photo));
    }
    editor.show(photo);
  }

  function remove(photo: ScanPhoto): void {
    const index = photos.indexOf(photo);
    if (index < 0) return;
    photos.splice(index, 1);
    cards.get(photo)?.remove();
    cards.delete(photo);
    releasePhoto(photo);
    if (selected === photo) select(photos[Math.min(index, photos.length - 1)] ?? null);
    refresh();
  }

  /** Miniatura del resultado de una foto que no está en el editor. */
  async function refreshThumbnail(photo: ScanPhoto): Promise<void> {
    try {
      const pixels = await renderPreview(photo, photo.settings, 320);
      if (!cards.has(photo)) return;
      const canvas = paintPixels(pixels);
      paintThumbnail(photo, canvas);
      canvas.width = canvas.height = 0;
      cards.get(photo)?.querySelector('.thumb')?.replaceChildren(photo.thumbnail);
    } catch {
      /* la miniatura no es esencial */
    }
  }

  let ready = false;
  function refresh(): void {
    const count = photos.length;
    element.hidden = count === 0;
    const size = photos.reduce((sum, p) => sum + p.size, 0);
    summary.textContent = `${count} ${count === 1 ? 'foto' : 'fotos'} · ${formatSize(size)}`;
    stripHint.hidden = count < 2;
    editor.setMultiple(count > 1);
    renumber();
    paintOutput();
    if (ready) options.onCountChange?.(count);
  }

  // Las fotos se procesan en orden; si llegan más mientras tanto (por ejemplo,
  // al tomar fotos seguidas con la cámara), esperan su turno.
  let queue: Promise<void> = Promise.resolve();
  function addFiles(files: File[]): Promise<void> {
    queue = queue.then(() => addNow(files));
    return queue;
  }

  async function addNow(files: File[]): Promise<void> {
    clear(messages);
    progress.show('Preparando las fotos');
    let first: ScanPhoto | null = null;
    for (let i = 0; i < files.length; i++) {
      try {
        const blob = await decodableBlob(files[i]);
        const photo = await loadScanPhoto(
          { blob, name: files[i].name, size: files[i].size },
          { filter: options.defaultFilter, detect: true },
        );
        photos.push(photo);
        const element = card(photo);
        cards.set(photo, element);
        strip.append(element);
        first ??= photo;
        await refreshThumbnail(photo);
      } catch (error) {
        messages.append(notice('error', friendlyMessage(error, files[i].name)));
      }
      progress.set((i + 1) / files.length, 'Preparando las fotos');
      await yieldToUi();
    }
    progress.hide();
    refresh();
    // La primera foto nueva queda abierta en el editor.
    if (first) select(first);
  }

  saveButton.addEventListener('click', () =>
    void run(output.value === 'pdf' ? 'Creando el PDF' : 'Preparando las imágenes', async (report) => {
      const order = [...photos];
      const base = options.fileBase?.() ?? `${baseName(order[0].name)}_${options.suffix}`;
      const rendered: LoadedImage[] = [];
      const pdf = output.value === 'pdf';
      for (let i = 0; i < order.length; i++) {
        const photo = order[i];
        const r = await renderFull(photo);
        rendered.push({
          name: photo.name,
          size: r.blob.size,
          blob: r.blob,
          type: r.type,
          width: r.width,
          height: r.height,
          thumbnail: photo.thumbnail,
          bilevel: r.bilevel,
        });
        report(((i + 1) / order.length) * (pdf ? 0.7 : 0.85));
        await yieldToUi();
      }

      if (pdf) {
        const doc = await buildImagesPdf(rendered, pdfOptions.values, (f) => report(0.7 + f * 0.25));
        const bytes = await savePdf(doc);
        report(1);
        const name = `${base}.pdf`;
        deliver(bytes, name);
        return `Listo: se descargó "${name}" con ${order.length} ${order.length === 1 ? 'página' : 'páginas'} (${formatSize(bytes.length)}).`;
      }

      const ext = (image: LoadedImage) => (image.type === 'image/png' ? 'png' : 'jpg');
      if (rendered.length === 1) {
        const name = `${base}.${ext(rendered[0])}`;
        downloadBlob(rendered[0].blob, name);
        report(1);
        return `Listo: se descargó "${name}" (${formatSize(rendered[0].blob.size)}).`;
      }
      const zipName = `${base}.zip`;
      await downloadZip(
        rendered.map((image, i) => ({ name: `${base}_${i + 1}.${ext(image)}`, data: image.blob })),
        zipName,
        (f) => report(0.85 + f * 0.15),
      );
      return `Listo: se descargó "${zipName}" con ${rendered.length} imágenes.`;
    }),
  );

  refresh();
  ready = true;

  return {
    element,
    addFiles,
    get count() {
      return photos.length;
    },
    destroy() {
      stopSorting();
      for (const photo of photos) releasePhoto(photo);
      photos.length = 0;
      cards.clear();
      editor.show(null);
    },
  };
}
