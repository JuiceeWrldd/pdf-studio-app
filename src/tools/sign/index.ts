// Firmar PDF: crea una firma (dibujada o desde una foto) y colócala con el
// editor visual. Se puede mover, cambiar de tamaño (con proporción), girar y
// recortar, poner varias veces y en varias páginas, con un texto opcional
// debajo (nombre, cédula o fecha).
//
// La firma es una imagen (firma escaneada), no una firma digital certificada,
// y no se guarda: al salir de la herramienta se borra de la memoria.

import { formatSize, outputName } from '../../lib/download';
import { friendlyMessage } from '../../lib/errors';
import { openForEdit, savePdf, type LoadedPdf } from '../../lib/pdf';
import { loadFonts } from '../../lib/text-marks';
import { exportElements } from '../../editor/export';
import { addPngImage, clearImages, currentCropSession, imageKind, onCropSession, type ImageElement } from '../../editor/kinds/image';
import { textKind, todayText, type TextElement } from '../../editor/kinds/text';
import { createPageEditor, type PageEditor } from '../../editor/page-editor';
import type { ElementKind } from '../../editor/types';
import { checkbox, slider, textField } from '../../ui/controls';
import { h, icon, notice } from '../../ui/dom';
import { icons } from '../../ui/icons';
import { createPdfLoader } from '../../ui/pdf-loader';
import { createProgress } from '../../ui/progress';
import { rotationControls } from '../../ui/rotation-controls';
import { createTaskRunner, pagesLabel } from '../../ui/task';
import { createSignatureMaker, type Signature } from './signature-maker';
import { resultButtons, deliver } from '../../ui/chain';

const KINDS = [imageKind, textKind] as ElementKind[];
/** Ancho inicial de una firma en la página, en puntos (unos 6 cm). */
const SIGNATURE_WIDTH = 170;
const TEXT_SIZE = 10;

export function mountSign(root: HTMLElement): () => void {
  let pdf: LoadedPdf | undefined;
  let editor: PageEditor | undefined;
  const signatures: Signature[] = [];
  /** Cada firma se guarda una sola vez en el editor; así entra una sola vez al PDF aunque se ponga en muchas páginas. */
  const imageIds = new Map<Signature, string>();

  const messages = h('div', { class: 'messages' });
  const progress = createProgress();
  const fileBar = h('p', { class: 'summary' });
  const editorSlot = h('div');

  // --- Firmas creadas -----------------------------------------------------------------
  const gallery = h('div', { class: 'signature-gallery' });
  const galleryPanel = h('section', { class: 'panel' },
    h('h2', { class: 'panel-title', text: 'Tus firmas' }),
    h('p', { class: 'hint', text: 'Toca una firma para ponerla en la página que estás viendo. Puedes ponerla varias veces y en varias páginas.' }),
    gallery,
  );
  galleryPanel.hidden = true;

  const below = textField('Texto debajo de la firma (opcional)', { placeholder: 'Por ejemplo: tu nombre y cédula' });
  const withDate = checkbox('Agregar la fecha de hoy debajo');
  const placeOptions = h('div', { class: 'options-grid' }, below.element, withDate.element);
  galleryPanel.append(placeOptions);

  const maker = createSignatureMaker((signature) => {
    signatures.push(signature);
    renderGallery();
    placeSignature(signature);
  });

  function renderGallery(): void {
    gallery.replaceChildren(...signatures.map((signature, index) =>
      h('button', {
        class: 'signature-card',
        title: 'Poner esta firma en la página',
        attrs: { type: 'button', 'aria-label': `Poner la firma ${index + 1} en la página` },
        on: { click: () => placeSignature(signature) },
      }, h('img', { attrs: { src: signature.url, alt: '' } })),
    ));
    galleryPanel.hidden = signatures.length === 0;
  }

  /** Pone la firma en el centro de la página que se ve, con el texto opcional debajo. */
  function placeSignature(signature: Signature): void {
    if (!editor) return;
    const page = editor.pageSize;
    const w = Math.min(SIGNATURE_WIDTH, page.width * 0.4);
    const hgt = (w * signature.height) / signature.width;
    let imageId = imageIds.get(signature);
    if (!imageId) {
      imageId = addPngImage(signature.bytes.slice(), signature.width, signature.height);
      imageIds.set(signature, imageId);
    }
    const x = (page.width - w) / 2;
    const y = (page.height - hgt) / 2;
    const placed = editor.add<ImageElement>({ type: 'image', imageId, page: editor.page, x, y, w, h: hgt });
    const lines = [below.value.trim(), withDate.checked ? todayText() : ''].filter(Boolean);
    if (lines.length) {
      editor.add<TextElement>({
        type: 'text', page: editor.page, text: lines.join('\n'),
        size: TEXT_SIZE, color: '#000000', bold: false, family: 'sans', align: 'center',
        x, y: y + hgt + 2, w,
      });
      editor.select(placed.id);
    }
    editorSlot.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }

  // --- Opciones del elemento seleccionado -------------------------------------------------
  const rotation = rotationControls((angle) => {
    const selected = editor?.selected;
    if (selected) editor!.change(selected.id, { rotation: angle || undefined }, { undoable: true });
  });
  let lastSize = { id: '', time: 0 };
  const textSize = slider('Tamaño de letra', { min: 6, max: 36, step: 1, value: TEXT_SIZE, format: (v) => `${v} pt` }, (value) => {
    const selected = editor?.selected;
    if (selected?.type !== 'text') return;
    const now = performance.now();
    const same = lastSize.id === selected.id && now - lastSize.time < 1000;
    lastSize = { id: selected.id, time: now };
    editor!.change(selected.id, { size: value }, { undoable: !same });
  });
  const cropButton = h('button', { class: 'btn btn-ghost btn-small', attrs: { type: 'button' } }, icon(icons.crop), 'Recortar');
  const applyCrop = h('button', { class: 'btn btn-primary btn-small', text: 'Aplicar recorte', attrs: { type: 'button' } });
  const cancelCrop = h('button', { class: 'btn btn-ghost btn-small', text: 'Cancelar', attrs: { type: 'button' } });
  const undoButton = h('button', { class: 'btn btn-ghost', attrs: { type: 'button' } }, icon(icons.undo), 'Deshacer');
  const deleteButton = h('button', { class: 'btn btn-ghost', attrs: { type: 'button' } }, icon(icons.trash), 'Borrar');
  const selectionBar = h('div', { class: 'toolbar editor-toolbar sign-selection' },
    rotation.element, textSize.element,
    h('div', { class: 'inline-actions' }, cropButton, applyCrop, cancelCrop),
    h('span', { class: 'toolbar-gap' }), undoButton, deleteButton);
  const selectionHint = h('p', { class: 'editor-hint', text: '' });

  cropButton.addEventListener('click', () => {
    const selected = editor?.selected;
    if (selected?.type === 'image') editor!.edit(selected.id);
  });
  applyCrop.addEventListener('click', () => currentCropSession()?.apply());
  cancelCrop.addEventListener('click', () => currentCropSession()?.cancel());
  const stopCropWatch = onCropSession(() => refresh());
  undoButton.addEventListener('click', () => editor?.undo());
  deleteButton.addEventListener('click', () => {
    const selected = editor?.selected;
    if (selected) editor!.remove(selected.id);
  });

  function refresh(): void {
    if (!editor) return;
    const selected = editor.selected;
    const cropping = currentCropSession() !== null;
    rotation.element.hidden = !selected || cropping;
    textSize.element.hidden = selected?.type !== 'text';
    cropButton.hidden = selected?.type !== 'image' || cropping;
    applyCrop.hidden = cancelCrop.hidden = !cropping;
    undoButton.disabled = !editor.canUndo;
    deleteButton.disabled = !selected;
    saveButton.disabled = !editor.elements.some((item) => item.type === 'image');
    selectionHint.textContent = cropping
      ? 'Ajusta el marco y presiona "Aplicar recorte" (o Esc para cancelar).'
      : selected?.type === 'image'
        ? 'Arrastra la firma para moverla; sus esquinas cambian el tamaño y el círculo de arriba la gira. Doble clic: recortar.'
        : selected?.type === 'text'
          ? 'Doble clic para cambiar el texto. Las esquinas cambian el tamaño de la letra.'
          : 'Toca una firma o un texto de la página para moverlo, girarlo o borrarlo.';
  }

  const saveButton = h('button', { class: 'btn btn-primary btn-large', attrs: { type: 'button' } },
    icon(icons.download), 'Guardar y descargar');
  const results = h('div', { class: 'results' },
    fileBar,
    notice('info', 'Es una firma escaneada (una imagen), no una firma digital certificada. Tu firma no se guarda: al salir de esta herramienta se borra.'),
    maker.element,
    galleryPanel,
    selectionBar,
    selectionHint,
    editorSlot,
    h('div', { class: 'actions' }, saveButton, resultButtons(saveButton)));
  results.hidden = true;

  const loader = createPdfLoader({
    multiple: false,
    title: 'Arrastra aquí el PDF que quieres firmar',
    messages,
    progress,
    onLoaded: ([loaded]) => {
      pdf = loaded;
      loader.element.hidden = true;
      fileBar.textContent = `${pdf.name} · ${pagesLabel(pdf.pageCount)} · ${formatSize(pdf.size)}`;
      // Las fuentes deben estar listas para que el texto se vea igual que en el PDF.
      void loadFonts()
        .then(() => {
          editor = createPageEditor(loaded, {
            kinds: KINDS,
            onChange: refresh,
            onSelect: (selected) => {
              rotation.set(selected?.rotation ?? 0);
              if (selected?.type === 'text') textSize.set((selected as TextElement).size);
              refresh();
            },
          });
          editorSlot.replaceChildren(editor.element);
          results.hidden = false;
          refresh();
        })
        .catch((error) => messages.append(notice('error', friendlyMessage(error))));
    },
  });

  root.append(messages, loader.element, results, progress.element);
  const run = createTaskRunner(messages, progress, () => [saveButton], () => !!pdf?.unlocked);

  saveButton.addEventListener('click', () => {
    if (!pdf || !editor) return;
    const current = pdf;
    currentCropSession()?.apply();
    editor.select(null);
    const elements = structuredClone(editor.elements) as typeof editor.elements;
    const count = elements.filter((item) => item.type === 'image').length;
    if (count === 0) return;
    void run('Firmando el PDF', async (report) => {
      const doc = await openForEdit(current.bytes);
      report(0.2);
      await exportElements(doc, elements, KINDS, (fraction) => report(0.2 + fraction * 0.6));
      const bytes = await savePdf(doc);
      report(1);
      const name = outputName(current.name, 'firmado', 'pdf');
      deliver(bytes, name);
      return `Listo: se descargó "${name}" con ${count === 1 ? '1 firma' : `${count} firmas`} (${formatSize(bytes.length)}).`;
    });
  });

  return () => {
    editor?.destroy();
    editor = undefined;
    stopCropWatch();
    clearImages();
    maker.reset();
    // Las firmas solo vivían en memoria: se borran.
    for (const signature of signatures) URL.revokeObjectURL(signature.url);
    signatures.length = 0;
    imageIds.clear();
    pdf?.destroy();
    pdf = undefined;
  };
}
