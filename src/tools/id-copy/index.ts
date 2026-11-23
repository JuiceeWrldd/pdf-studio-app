// Copia de cédula: foto del frente y del reverso (cámara o archivo, también
// HEIC), cada una recortada con 4 esquinas y corrección de perspectiva, en una
// hoja lista para imprimir (Carta, Oficio o A4), a tamaño real o más grande,
// con una marca de agua "Copia solo para trámite ante… – fecha" en mosaico.
// La hoja se genera como una sola imagen dentro del PDF: la marca de agua no
// se puede quitar.
//
// Las fotos solo existen en la memoria del navegador y se borran al salir; la
// cámara se apaga al terminar o al salir de la herramienta.

import { liveCameraSupported } from '../../lib/camera';
import { friendlyMessage } from '../../lib/errors';
import { downloadBytes, formatSize } from '../../lib/download';
import { canvasToBlob, decodableBlob, decodeImage, IMAGE_EXTENSIONS, IMAGE_MIME_TYPES, isHeic } from '../../lib/images';
import { PDFDocument } from 'pdf-lib';
import { savePdf } from '../../lib/pdf';
import {
  loadScanPhoto,
  paintPixels,
  paintThumbnail,
  releasePhoto,
  renderFull,
  renderPreview,
  type ScanPhoto,
} from '../../lib/scan';
import { checkbox, segmented, textField } from '../../ui/controls';
import { h, icon, notice } from '../../ui/dom';
import { icons } from '../../ui/icons';
import { createProgress } from '../../ui/progress';
import { createTaskRunner } from '../../ui/task';
import { createPhotoEditor } from '../scan-enhance/photo-editor';
import { createCameraPanel } from './camera-panel';
import { cardSizeText, drawSheet, layoutSheet, PAPERS, SIZES, watermarkText, type PaperId, type SheetLayout, type SizeId, type Slot } from './sheet';

/** Resolución de la hoja en el PDF: 300 puntos por pulgada, como una fotocopia buena. */
const SHEET_DPI = 300;
/** Ancho máximo de la vista previa de la hoja, en píxeles de pantalla. */
const PREVIEW_WIDTH = 460;
/** Atajos para escribir menos: se tocan y luego se completa el nombre. */
const ENTITY_SHORTCUTS = ['Banco', 'EPS', 'Notaría', 'Empresa', 'Universidad', 'Inmobiliaria'];

/** Tipos de documento: por ahora la cédula, con sus dos caras. */
interface DocumentKind {
  id: string;
  /** "la cédula" */
  name: string;
  faces: string[];
}

const CEDULA: DocumentKind = { id: 'cedula', name: 'la cédula', faces: ['Frente', 'Reverso'] };

interface Face {
  label: string;
  /** "Frente de la cédula" */
  fullLabel: string;
  photo: ScanPhoto | null;
  /** Ya hay una foto en camino (tomada y preparándose). */
  pending: boolean;
  element: HTMLElement;
  preview: HTMLButtonElement;
  state: HTMLElement;
  takeLabel: HTMLElement;
  chooseLabel: HTMLElement;
  adjustButton: HTMLButtonElement;
  removeButton: HTMLButtonElement;
}

/** ¿La cara quedó vertical (más alta que ancha) después de recortarla y girarla? */
function isPortrait(photo: ScanPhoto): boolean {
  return photo.thumbnail.height > photo.thumbnail.width * 1.05;
}

function today(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** ¿Las esquinas son las de la foto completa? (no se encontraron los bordes) */
function isWholePhoto(photo: ScanPhoto): boolean {
  return photo.settings.corners.every((p, i) => Math.abs(p.x - [0, 1, 1, 0][i]) < 1e-6 && Math.abs(p.y - [0, 0, 1, 1][i]) < 1e-6);
}

/** Lado mayor de la vista de cada cara (se ve grande, también en el celular). */
const THUMB = 440;

const ACCEPT = [...IMAGE_EXTENSIONS, ...IMAGE_MIME_TYPES].join(',');

export function mountIdCopy(root: HTMLElement): () => void {
  const messages = h('div', { class: 'messages' });
  const progress = createProgress();
  const liveSupported = liveCameraSupported();
  let closed = false;
  let selected: Face | null = null;

  // --- Entradas de archivo: cámara del sistema y archivos guardados ---
  let inputTarget: Face | null = null;
  const fileInput = h('input', {
    class: 'visually-hidden',
    attrs: { type: 'file', accept: ACCEPT, tabindex: '-1', 'aria-hidden': 'true' },
  });
  const systemCamera = h('input', {
    class: 'visually-hidden',
    attrs: { type: 'file', accept: 'image/*', capture: 'environment', tabindex: '-1', 'aria-hidden': 'true' },
  });
  for (const input of [fileInput, systemCamera]) {
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      input.value = ''; // permite volver a elegir la misma foto
      if (file && inputTarget) void addPhoto(inputTarget, file, true);
    });
  }

  // --- Editor de la foto elegida (4 esquinas, girar, filtro) ---
  const editorTitle = h('h2', { class: 'panel-title' });
  const editor = createPhotoEditor({
    subject: 'el documento',
    detectTarget: 'card',
    thumbnailSize: THUMB,
    onChange: (photo) => {
      const face = faces.find((f) => f.photo === photo);
      if (face) paintFace(face);
    },
  });
  const editorBox = h('div', { class: 'id-editor' }, editorTitle, editor.element);
  editorBox.hidden = true;

  // --- Cámara en vivo ---
  let cameraTarget: Face | null = null;
  /** Primera cara fotografiada en esta apertura de la cámara: se abre en el editor al cerrarla. */
  let cameraFirst: Face | null = null;
  const camera = createCameraPanel({
    messages,
    fallbackLabel: 'Elegir archivo',
    onPhoto: (file) => {
      const face = cameraTarget;
      if (!face) return;
      cameraFirst ??= face;
      void addPhoto(face, file, false);
      // Pasa sola a la cara que falte; si ya están todas, se apaga.
      const next = faces.find((f) => f !== face && !f.photo && !f.pending);
      if (next) {
        cameraTarget = next;
        camera.setTitle(cameraTitle(next));
      } else {
        camera.close();
      }
    },
    onClose: () => {
      cameraTarget = null;
      const first = cameraFirst;
      cameraFirst = null;
      paintAll();
      // Cuando termine de prepararse, la primera foto tomada queda en el editor.
      if (first) void queue.then(() => first.photo && select(first));
    },
  });

  const cameraTitle = (face: Face) => `Foto del ${face.label.toLowerCase()} de ${CEDULA.name}`;

  // --- Las caras del documento ---
  const faces: Face[] = CEDULA.faces.map((label) => createFace(label));
  const summary = h('p', { class: 'id-summary', attrs: { role: 'status' } });

  function createFace(label: string): Face {
    const state = h('span', { class: 'id-face-state' });
    const preview = h('button', {
      class: 'id-face-preview',
      attrs: { type: 'button' },
    });
    const takeLabel = h('span');
    const chooseLabel = h('span');
    const takeButton = h('button', { class: 'btn btn-primary', attrs: { type: 'button' } }, icon(icons.camera), takeLabel);
    const chooseButton = h('button', { class: 'btn btn-secondary', attrs: { type: 'button' } }, icon(icons.image), chooseLabel);
    const adjustButton = h('button', { class: 'btn btn-ghost', attrs: { type: 'button' } }, icon(icons.crop), 'Ajustar esquinas');
    const removeButton = h('button', { class: 'btn btn-ghost', attrs: { type: 'button' } }, icon(icons.trash), 'Quitar');
    const element = h('article', { class: 'id-face', attrs: { 'aria-label': `${label} de ${CEDULA.name}` } },
      h('header', { class: 'id-face-head' }, h('strong', { text: label }), state),
      preview,
      h('div', { class: 'id-face-actions' }, takeButton, chooseButton),
      h('div', { class: 'id-face-actions' }, adjustButton, removeButton),
    );
    const face: Face = {
      label,
      fullLabel: `${label} de ${CEDULA.name}`,
      photo: null,
      pending: false,
      element,
      preview,
      state,
      takeLabel,
      chooseLabel,
      adjustButton,
      removeButton,
    };

    takeButton.addEventListener('click', () => void takePhoto(face));
    chooseButton.addEventListener('click', () => {
      inputTarget = face;
      fileInput.click();
    });
    preview.addEventListener('click', () => {
      if (face.photo) select(face);
      else void takePhoto(face);
    });
    adjustButton.addEventListener('click', () => select(face));
    removeButton.addEventListener('click', () => removePhoto(face));

    // En el computador también se puede soltar la foto sobre la cara.
    element.addEventListener('dragover', (event) => {
      if (!event.dataTransfer?.types.includes('Files')) return;
      event.preventDefault();
      element.classList.add('is-dragover');
    });
    element.addEventListener('dragleave', () => element.classList.remove('is-dragover'));
    element.addEventListener('drop', (event) => {
      event.preventDefault();
      element.classList.remove('is-dragover');
      const file = event.dataTransfer?.files[0];
      if (file) void addPhoto(face, file, true);
    });
    return face;
  }

  function paintFace(face: Face): void {
    const has = !!face.photo;
    face.element.classList.toggle('is-ready', has);
    face.element.classList.toggle('is-selected', face === selected);
    face.state.textContent = has ? 'Lista' : 'Falta la foto';
    face.takeLabel.textContent = has ? 'Tomar otra' : 'Tomar foto';
    face.chooseLabel.textContent = has ? 'Elegir otra' : 'Elegir archivo';
    face.adjustButton.hidden = !has;
    face.removeButton.hidden = !has;
    face.preview.setAttribute('aria-label', has
      ? `${face.fullLabel}: ajustar las esquinas`
      : `${face.fullLabel}: tomar la foto`);
    if (has) {
      face.preview.replaceChildren(face.photo!.thumbnail);
    } else {
      face.preview.replaceChildren(
        h('span', { class: 'id-face-placeholder', attrs: { 'aria-hidden': 'true' } },
          icon(icons.camera),
          h('span', { text: face.label }),
        ),
      );
    }
    schedulePreview();
  }

  function paintAll(): void {
    faces.forEach(paintFace);
    const missing = faces.filter((f) => !f.photo).map((f) => f.label.toLowerCase());
    summary.textContent = missing.length === 0
      ? 'Listo: las dos caras están recortadas. Revisa las esquinas de cada una si hace falta.'
      : missing.length === faces.length
        ? 'Toma o elige la foto del frente y la del reverso.'
        : `Falta la foto del ${missing.join(' y del ')}.`;
  }

  function select(face: Face | null, status = ''): void {
    selected = face?.photo ? face : null;
    editorBox.hidden = !selected;
    if (selected) {
      editorTitle.textContent = `Ajustar: ${selected.fullLabel}`;
      editor.show(selected.photo);
      if (status) editor.say(status);
    } else {
      editor.show(null);
    }
    faces.forEach(paintFace);
  }

  async function takePhoto(face: Face): Promise<void> {
    if (!liveSupported) {
      inputTarget = face;
      systemCamera.click();
      return;
    }
    cameraTarget = face;
    cameraFirst = null;
    select(null);
    await camera.open(cameraTitle(face));
  }

  function removePhoto(face: Face): void {
    if (!face.photo) return;
    releasePhoto(face.photo);
    face.photo = null;
    if (selected === face) select(null);
    paintAll();
  }

  // Las fotos se preparan de una en una, en el orden en que llegan.
  let queue: Promise<void> = Promise.resolve();
  function addPhoto(face: Face, file: File, open: boolean): Promise<void> {
    face.pending = true;
    queue = queue.then(() => addNow(face, file, open)).finally(() => (face.pending = false));
    return queue;
  }

  async function addNow(face: Face, file: File, open: boolean): Promise<void> {
    if (closed) return;
    messages.replaceChildren();
    const accepted = IMAGE_EXTENSIONS.some((ext) => file.name.toLowerCase().endsWith(ext)) || IMAGE_MIME_TYPES.includes(file.type) || file.type.startsWith('image/');
    if (!accepted) {
      messages.append(notice('error', `"${file.name}": formato no soportado. Aquí se aceptan fotos JPG, PNG, WEBP y HEIC.`));
      return;
    }
    progress.show(isHeic(file) ? 'Convirtiendo la foto HEIC' : 'Preparando la foto');
    try {
      const blob = await decodableBlob(file);
      progress.set(0.4, 'Buscando los bordes del documento');
      const photo = await loadScanPhoto(
        { blob, name: file.name, size: file.size },
        { filter: 'original', detect: 'card' },
      );
      if (closed) {
        releasePhoto(photo);
        return;
      }
      const pixels = await renderPreview(photo, photo.settings, 1000);
      const canvas = paintPixels(pixels);
      paintThumbnail(photo, canvas, THUMB);
      canvas.width = canvas.height = 0;
      if (face.photo) releasePhoto(face.photo);
      face.photo = photo;
      paintAll();
      if (open && !camera.isOpen) {
        select(face, isWholePhoto(photo)
          ? 'No se encontraron los bordes del documento. Mueve las 4 esquinas hasta sus bordes.'
          : 'Se encontraron los bordes del documento. Revisa que cada esquina quede en su lugar.');
      } else if (selected === face) {
        select(face);
      }
    } catch (error) {
      messages.append(notice('error', friendlyMessage(error, file.name)));
    } finally {
      progress.hide();
    }
  }

  // --- La hoja ---
  let paper: PaperId = 'carta';
  let size: SizeId = 'real';
  const paperControl = segmented<PaperId>('Tamaño de la hoja',
    (Object.keys(PAPERS) as PaperId[]).map((value) => ({ value, label: PAPERS[value].label })),
    paper, (value) => { paper = value; schedulePreview(); });
  const sizeControl = segmented<SizeId>('Tamaño de la cédula',
    (Object.keys(SIZES) as SizeId[]).map((value) => ({ value, label: SIZES[value].label })),
    size, (value) => { size = value; schedulePreview(); });
  const sizeHint = h('p', { class: 'hint' });

  // --- Marca de agua ---
  const watermarkToggle = checkbox('Poner marca de agua (recomendado)',
    'Así nadie puede usar esta copia para otro trámite. Queda dentro de la imagen: no se puede borrar.',
    () => schedulePreview());
  watermarkToggle.set(true);
  const entity = textField('¿Para qué entidad es la copia?', { placeholder: 'Por ejemplo: Banco de Bogotá' }, () => schedulePreview());
  entity.input.maxLength = 60;
  entity.input.setAttribute('autocapitalize', 'words');
  entity.input.setAttribute('enterkeyhint', 'done');
  entity.input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') entity.input.blur(); // en el celular, cierra el teclado
  });
  const shortcuts = h('div', { class: 'id-shortcuts', attrs: { role: 'group', 'aria-label': 'Entidades frecuentes' } },
    ...ENTITY_SHORTCUTS.map((name) => h('button', {
      class: 'chip',
      text: name,
      attrs: { type: 'button' },
      on: {
        click: () => {
          // Se pone la palabra y el cursor queda al final para completar el nombre.
          entity.input.value = `${name} `;
          entity.input.focus();
          entity.input.setSelectionRange(entity.input.value.length, entity.input.value.length);
          schedulePreview();
        },
      },
    })),
  );
  const dateId = 'id-copy-date';
  const dateInput = h('input', { class: 'text-input is-short', attrs: { id: dateId, type: 'date', required: '' } });
  dateInput.value = today();
  dateInput.addEventListener('input', () => schedulePreview());
  const sample = h('p', { class: 'id-watermark-sample' });
  const offWarning = notice('warn', 'Sin marca de agua, la copia podría usarse para cualquier trámite. Ponla salvo que te pidan la copia sin marcas.');
  const watermarkFields = h('div', { class: 'id-watermark-fields' },
    h('div', { class: 'field' }, entity.element, shortcuts),
    h('div', { class: 'field' },
      h('label', { class: 'field-label', text: 'Fecha', attrs: { for: dateId } }),
      dateInput,
    ),
    sample,
  );
  const watermarkBox = h('div', { class: 'id-watermark' },
    h('h3', { class: 'id-subtitle', text: 'Marca de agua' }),
    watermarkToggle.element,
    watermarkFields,
    offWarning,
  );

  /** Texto de la marca de agua, o null si está desactivada. */
  function currentWatermark(): string | null {
    return watermarkToggle.checked ? watermarkText(entity.value, dateInput.value) : null;
  }
  const sheetCanvas = h('canvas', { class: 'id-sheet-canvas', attrs: { role: 'img' } });
  const sheetCaption = h('figcaption', { class: 'id-sheet-caption' });
  const downloadButton = h('button', { class: 'btn btn-primary btn-large', attrs: { type: 'button' } },
    icon(icons.download), 'Descargar PDF');
  const downloadHint = h('p', { class: 'hint id-download-hint' });
  const sheetPanel = h('section', { class: 'panel id-sheet' },
    h('h2', { class: 'panel-title', text: 'La hoja' }),
    h('div', { class: 'options-grid' }, paperControl.element, sizeControl.element),
    sizeHint,
    watermarkBox,
    h('figure', { class: 'id-sheet-preview' }, h('div', { class: 'id-sheet-paper' }, sheetCanvas), sheetCaption),
    h('div', { class: 'actions' }, downloadButton),
    downloadHint,
  );
  const run = createTaskRunner(messages, progress, () => [downloadButton]);

  /** Ubicación de las caras con las opciones actuales. */
  function currentLayout(): SheetLayout {
    return layoutSheet(paper, [{ portrait: faces.map((f) => !!f.photo && isPortrait(f.photo)) }], SIZES[size].scale);
  }

  const faceOf = (slot: Slot) => faces[slot.face];
  const missingText = (slot: Slot) => `Falta el ${faceOf(slot).label.toLowerCase()}`;

  let previewTimer = 0;
  function schedulePreview(): void {
    window.clearTimeout(previewTimer);
    previewTimer = window.setTimeout(paintPreview, 60);
  }

  /** Vista previa: la misma hoja, con las miniaturas de cada cara. */
  function paintPreview(): void {
    if (closed) return;
    const layout = currentLayout();
    const page = PAPERS[paper];
    const density = Math.min(window.devicePixelRatio || 1, 2);
    const cssWidth = PREVIEW_WIDTH;
    const pxPerMm = (cssWidth * density) / page.width;
    sheetCanvas.width = Math.round(page.width * pxPerMm);
    sheetCanvas.height = Math.round(page.height * pxPerMm);
    sheetCanvas.style.aspectRatio = `${page.width} / ${page.height}`;
    const mark = currentWatermark();
    drawSheet(sheetCanvas.getContext('2d')!, pxPerMm, layout, (slot) => faceOf(slot).photo?.thumbnail ?? null, missingText, mark);
    watermarkFields.hidden = !mark;
    offWarning.hidden = !!mark;
    sample.textContent = mark ? `Así se verá: «${mark}»` : '';
    sample.classList.toggle('is-incomplete', !!mark && !entity.value.trim());
    if (mark && !entity.value.trim()) sample.textContent += ' · Escribe la entidad para que se sepa a quién va dirigida.';

    const sizeLabel = layout.reduced
      ? `achicada a ${cardSizeText(layout.scale)} para que quepa`
      : `${SIZES[size].label.toLowerCase()} (${cardSizeText(layout.scale)})`;
    sheetCaption.textContent = `Vista previa · hoja ${page.label} · cédula ${sizeLabel}`;
    sheetCanvas.setAttribute('aria-label', `Vista previa de la hoja ${page.label} con el frente arriba y el reverso abajo`);
    sizeHint.textContent = size === 'real'
      ? 'Tamaño real: la copia mide lo mismo que la cédula (8,56 × 5,4 cm), como piden en la mayoría de trámites.'
      : 'Más grande: se lee mejor, pero algunos trámites piden la copia a tamaño real.';

    const missing = faces.filter((f) => !f.photo);
    downloadButton.disabled = missing.length > 0;
    downloadHint.textContent = missing.length > 0
      ? `Para descargar, falta la foto del ${missing.map((f) => f.label.toLowerCase()).join(' y del ')}.`
      : 'Al imprimir, elige "Tamaño real" o "100 %" (no "Ajustar a la página") para que la cédula salga de su medida.';
  }

  downloadButton.addEventListener('click', () =>
    void run('Preparando la hoja', async (report) => {
      const layout = currentLayout();
      const page = PAPERS[layout.paper];
      // Cada cara se procesa a buena resolución (la vista previa usa copias chicas).
      const images = new Map<Face, ImageBitmap>();
      try {
        for (let i = 0; i < faces.length; i++) {
          const result = await renderFull(faces[i].photo!);
          images.set(faces[i], await decodeImage(result.blob));
          report(((i + 1) / faces.length) * 0.6);
        }
        // La hoja completa es una sola imagen de 300 DPI.
        const pxPerMm = SHEET_DPI / 25.4;
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(page.width * pxPerMm);
        canvas.height = Math.round(page.height * pxPerMm);
        let jpeg: Blob;
        try {
          drawSheet(canvas.getContext('2d')!, pxPerMm, layout, (slot) => images.get(faceOf(slot)) ?? null, missingText, currentWatermark());
          jpeg = await canvasToBlob(canvas, 'image/jpeg', 0.92);
        } finally {
          canvas.width = canvas.height = 0;
        }
        report(0.8);
        const doc = await PDFDocument.create();
        const image = await doc.embedJpg(new Uint8Array(await jpeg.arrayBuffer()));
        const points = (mm: number) => (mm * 72) / 25.4;
        const pdfPage = doc.addPage([points(page.width), points(page.height)]);
        pdfPage.drawImage(image, { x: 0, y: 0, width: points(page.width), height: points(page.height) });
        const bytes = await savePdf(doc);
        report(1);
        const name = `copia-cedula_${today()}.pdf`;
        downloadBytes(bytes, name);
        return `Listo: se descargó "${name}" (${formatSize(bytes.length)}), hoja ${page.label}. Imprímela a "Tamaño real" o "100 %".`;
      } finally {
        for (const bitmap of images.values()) bitmap.close();
      }
    }),
  );

  root.append(
    messages,
    h('section', { class: 'panel id-capture' },
      h('h2', { class: 'panel-title', text: 'Fotos de la cédula' }),
      h('p', { class: 'hint', text: 'Toma una foto de cada cara con la cámara, o elige fotos que ya tengas (JPG, PNG o HEIC del iPhone). Los bordes se buscan solos y puedes ajustar las 4 esquinas.' }),
      h('div', { class: 'id-faces' }, ...faces.map((f) => f.element)),
      summary,
    ),
    camera.element,
    editorBox,
    sheetPanel,
    progress.element,
    fileInput,
    systemCamera,
    h('p', { class: 'hint', text: 'Las fotos solo existen en la memoria del navegador mientras usas esta herramienta: no se guardan ni se envían a ningún lado.' }),
  );
  paintAll();

  return () => {
    closed = true;
    window.clearTimeout(previewTimer);
    sheetCanvas.width = sheetCanvas.height = 0;
    camera.destroy();
    editor.show(null);
    for (const face of faces) {
      if (face.photo) releasePhoto(face.photo);
      face.photo = null;
    }
  };
}
