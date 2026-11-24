// Copia de cédula: foto del frente y del reverso (cámara o archivo, también
// HEIC), cada una recortada con 4 esquinas y corrección de perspectiva, en una
// hoja lista para imprimir (Carta, Oficio o A4), a tamaño real o más grande,
// con una marca de agua "Copia solo para trámite ante… – fecha" en mosaico.
// En la misma hoja caben hasta 4 documentos (otra cédula, tarjeta de
// identidad, licencia de conducción…). La hoja se genera como una sola imagen
// dentro del PDF: la marca de agua no se puede quitar.
//
// Las fotos solo existen en la memoria del navegador y se borran al salir; la
// cámara se apaga al terminar o al salir de la herramienta.

import { PDFDocument } from 'pdf-lib';
import { liveCameraSupported } from '../../lib/camera';
import { formatSize } from '../../lib/download';
import { friendlyMessage } from '../../lib/errors';
import { canvasToBlob, decodableBlob, decodeImage, IMAGE_EXTENSIONS, IMAGE_MIME_TYPES, isHeic } from '../../lib/images';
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
import {
  cardSizeText,
  drawSheet,
  layoutSheet,
  MAX_DOCUMENTS,
  PAPERS,
  SIZES,
  watermarkText,
  type PaperId,
  type SheetLayout,
  type SizeId,
  type Slot,
} from './sheet';
import { resultButtons, deliver } from '../../ui/chain';

/** Resolución de la hoja en el PDF: 300 puntos por pulgada, como una fotocopia buena. */
const SHEET_DPI = 300;
/** Ancho máximo de la vista previa de la hoja, en píxeles de pantalla. */
const PREVIEW_WIDTH = 460;
/** Atajos para escribir menos: se tocan y luego se completa el nombre. */
const ENTITY_SHORTCUTS = ['Banco', 'EPS', 'Notaría', 'Empresa', 'Universidad', 'Inmobiliaria'];
/** Lado mayor de la vista de cada cara (se ve grande, también en el celular). */
const THUMB = 440;
const ACCEPT = [...IMAGE_EXTENSIONS, ...IMAGE_MIME_TYPES].join(',');

/** Tipos de documento. Todos tienen el tamaño de una tarjeta (85,6 × 54 mm) y dos caras. */
type KindId = 'cedula' | 'tarjeta' | 'licencia' | 'otro';
const KINDS: Record<KindId, { label: string; /** "la cédula" */ name: string; /** para la vista previa */ short: string; /** para agregarlo */ add: string }> = {
  cedula: { label: 'Cédula', name: 'la cédula', short: 'cédula', add: 'Otra cédula' },
  tarjeta: { label: 'Tarjeta de identidad', name: 'la tarjeta de identidad', short: 'tarjeta', add: 'Tarjeta de identidad' },
  licencia: { label: 'Licencia de conducción', name: 'la licencia', short: 'licencia', add: 'Licencia de conducción' },
  otro: { label: 'Otro documento tipo tarjeta', name: 'el documento', short: 'documento', add: 'Otro documento' },
};
const FACE_LABELS = ['Frente', 'Reverso'];

interface Face {
  doc: Doc;
  label: string;
  photo: ScanPhoto | null;
  /** Ya hay una foto en camino (tomada y preparándose). */
  pending: boolean;
  element: HTMLElement;
  title: HTMLElement;
  preview: HTMLButtonElement;
  state: HTMLElement;
  takeLabel: HTMLElement;
  chooseLabel: HTMLElement;
  adjustButton: HTMLButtonElement;
  removeButton: HTMLButtonElement;
}

interface Doc {
  kind: KindId;
  faces: Face[];
  element: HTMLElement;
  heading: HTMLElement;
  kindSelect: HTMLSelectElement;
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

/** Desplaza la página hasta un elemento (suave, salvo que se prefiera menos movimiento). */
function scrollToElement(element: HTMLElement): void {
  const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  element.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start' });
}

export function mountIdCopy(root: HTMLElement): () => void {
  const messages = h('div', { class: 'messages' });
  const progress = createProgress();
  const liveSupported = liveCameraSupported();
  const docs: Doc[] = [];
  let closed = false;
  let selected: Face | null = null;

  const allFaces = () => docs.flatMap((doc) => doc.faces);
  const several = () => docs.length > 1;
  const docNumber = (doc: Doc) => docs.indexOf(doc) + 1;
  /** "Frente de la cédula" o, con varios documentos, "Frente del documento 2 (cédula)". */
  const fullLabel = (face: Face) => several()
    ? `${face.label} del documento ${docNumber(face.doc)} (${KINDS[face.doc.kind].short})`
    : `${face.label} de ${KINDS[face.doc.kind].name}`;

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
      const face = allFaces().find((f) => f.photo === photo);
      if (face) paintFace(face);
    },
  });
  // En el celular el editor y la hoja quedan lejos: un botón lleva a la hoja.
  const doneButton = h('button', { class: 'btn btn-secondary', attrs: { type: 'button' } }, icon(icons.check), 'Listo, ver la hoja');
  const editorBox = h('div', { class: 'id-editor' }, editorTitle, editor.element, h('div', { class: 'actions' }, doneButton));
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
      // Pasa sola a la otra cara del mismo documento; si ya están las dos, se apaga.
      const next = face.doc.faces.find((f) => f !== face && !f.photo && !f.pending);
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
      if (first) void queue.then(() => first.photo && docs.includes(first.doc) && select(first));
    },
  });
  const cameraTitle = (face: Face) => `Foto del ${fullLabel(face).charAt(0).toLowerCase()}${fullLabel(face).slice(1)}`;

  // --- Documentos y sus caras ---
  const docList = h('div', { class: 'id-docs' });
  const summary = h('p', { class: 'id-summary', attrs: { role: 'status' } });
  const addButtons = (Object.keys(KINDS) as KindId[]).map((kind) =>
    h('button', {
      class: 'chip chip-add',
      attrs: { type: 'button' },
      on: { click: () => addDocument(kind, true) },
    }, icon(icons.plus), KINDS[kind].add));
  const addNote = h('p', { class: 'hint' });
  const addBox = h('div', { class: 'id-add' },
    h('h3', { class: 'id-subtitle', text: 'Agregar otro documento a la misma hoja' }),
    h('div', { class: 'id-shortcuts', attrs: { role: 'group', 'aria-label': 'Agregar otro documento' } }, ...addButtons),
    addNote,
  );

  function createFace(doc: Doc, label: string): Face {
    const title = h('strong', { text: label });
    const state = h('span', { class: 'id-face-state' });
    const preview = h('button', { class: 'id-face-preview', attrs: { type: 'button' } });
    const takeLabel = h('span');
    const chooseLabel = h('span');
    const takeButton = h('button', { class: 'btn btn-primary', attrs: { type: 'button' } }, icon(icons.camera), takeLabel);
    const chooseButton = h('button', { class: 'btn btn-secondary', attrs: { type: 'button' } }, icon(icons.image), chooseLabel);
    const adjustButton = h('button', { class: 'btn btn-ghost', attrs: { type: 'button' } }, icon(icons.crop), 'Ajustar esquinas');
    const removeButton = h('button', { class: 'btn btn-ghost', attrs: { type: 'button' } }, icon(icons.trash), 'Quitar');
    const element = h('article', { class: 'id-face' },
      h('header', { class: 'id-face-head' }, title, state),
      preview,
      h('div', { class: 'id-face-actions' }, takeButton, chooseButton),
      h('div', { class: 'id-face-actions' }, adjustButton, removeButton),
    );
    const face: Face = { doc, label, photo: null, pending: false, element, title, preview, state, takeLabel, chooseLabel, adjustButton, removeButton };

    takeButton.addEventListener('click', () => void takePhoto(face));
    chooseButton.addEventListener('click', () => {
      inputTarget = face;
      fileInput.click();
    });
    preview.addEventListener('click', () => {
      if (face.photo) select(face, '', true);
      else void takePhoto(face);
    });
    adjustButton.addEventListener('click', () => select(face, '', true));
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

  function addDocument(kind: KindId, scroll: boolean): void {
    if (docs.length >= MAX_DOCUMENTS) return;
    const heading = h('h2', { class: 'panel-title' });
    const kindSelect = h('select', { class: 'text-input id-kind', attrs: { 'aria-label': 'Tipo de documento' } },
      ...(Object.keys(KINDS) as KindId[]).map((id) => h('option', { text: KINDS[id].label, attrs: { value: id } })));
    kindSelect.value = kind;
    const removeButton = h('button', { class: 'btn btn-ghost', attrs: { type: 'button' } }, icon(icons.trash), 'Quitar documento');
    const element = h('section', { class: 'panel id-doc' },
      h('div', { class: 'id-doc-head' }, heading, kindSelect, removeButton),
      h('p', { class: 'hint id-doc-hint', text: 'Toma una foto de cada cara con la cámara, o elige fotos que ya tengas (JPG, PNG o HEIC del iPhone). Los bordes se buscan solos y puedes ajustar las 4 esquinas.' }),
    );
    const doc: Doc = { kind, faces: [], element, heading, kindSelect, removeButton };
    doc.faces = FACE_LABELS.map((label) => createFace(doc, label));
    element.append(h('div', { class: 'id-faces' }, ...doc.faces.map((f) => f.element)));
    kindSelect.addEventListener('change', () => {
      doc.kind = kindSelect.value as KindId;
      paintAll();
      if (selected?.doc === doc) select(selected);
    });
    removeButton.addEventListener('click', () => removeDocument(doc));
    docs.push(doc);
    docList.append(element);
    paintAll();
    if (scroll) scrollToElement(element);
  }

  function removeDocument(doc: Doc): void {
    if (docs.length <= 1) return;
    if (doc.faces.some((f) => f.photo) && !window.confirm(`¿Quitar el documento ${docNumber(doc)} y sus fotos de la hoja?`)) return;
    for (const face of doc.faces) {
      if (face.photo) releasePhoto(face.photo);
      face.photo = null;
    }
    if (selected?.doc === doc) select(null);
    docs.splice(docs.indexOf(doc), 1);
    doc.element.remove();
    paintAll();
  }

  function paintFace(face: Face): void {
    const has = !!face.photo;
    face.element.classList.toggle('is-ready', has);
    face.element.classList.toggle('is-selected', face === selected);
    face.element.setAttribute('aria-label', fullLabel(face));
    face.state.textContent = has ? 'Lista' : 'Falta la foto';
    face.takeLabel.textContent = has ? 'Tomar otra' : 'Tomar foto';
    face.chooseLabel.textContent = has ? 'Elegir otra' : 'Elegir archivo';
    face.adjustButton.hidden = !has;
    face.removeButton.hidden = !has;
    face.preview.setAttribute('aria-label', has ? `${fullLabel(face)}: ajustar las esquinas` : `${fullLabel(face)}: tomar la foto`);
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
    for (const doc of docs) {
      const kind = KINDS[doc.kind];
      doc.heading.textContent = several() ? `Documento ${docNumber(doc)}` : `Fotos de ${kind.name}`;
      doc.kindSelect.value = doc.kind;
      doc.removeButton.hidden = !several();
      // La explicación de cómo tomar las fotos basta en el primer documento.
      (doc.element.querySelector('.id-doc-hint') as HTMLElement).hidden = docNumber(doc) > 1;
      doc.element.setAttribute('aria-label', several() ? `Documento ${docNumber(doc)}: ${kind.label}` : kind.label);
      doc.faces.forEach(paintFace);
    }
    const missing = allFaces().filter((f) => !f.photo);
    if (missing.length === 0) {
      summary.textContent = several()
        ? `Listo: las caras de los ${docs.length} documentos están recortadas. Revisa las esquinas si hace falta.`
        : 'Listo: las dos caras están recortadas. Revisa las esquinas de cada una si hace falta.';
    } else if (!several()) {
      summary.textContent = missing.length === 2
        ? 'Toma o elige la foto del frente y la del reverso.'
        : `Falta la foto del ${missing[0].label.toLowerCase()}.`;
    } else {
      summary.textContent = `Faltan ${missing.length} ${missing.length === 1 ? 'foto' : 'fotos'}: ${missing.map((f) => fullLabel(f).charAt(0).toLowerCase() + fullLabel(f).slice(1)).join(', ')}.`;
    }
    const full = docs.length >= MAX_DOCUMENTS;
    addButtons.forEach((button) => (button.disabled = full));
    addNote.textContent = full
      ? `Caben hasta ${MAX_DOCUMENTS} documentos en una hoja. Para más, descarga esta hoja y empieza otra.`
      : 'Por ejemplo, la cédula de otra persona, una tarjeta de identidad o la licencia de conducción. Cada documento va en una fila: el frente a la izquierda y el reverso a la derecha.';
    if (selected && !docs.includes(selected.doc)) select(null);
  }

  /** Abre una cara en el editor. `scroll`: llevar la pantalla al editor (al tocarla con el dedo). */
  function select(face: Face | null, status = '', scroll = false): void {
    selected = face?.photo ? face : null;
    editorBox.hidden = !selected;
    if (selected) {
      editorTitle.textContent = `Ajustar: ${fullLabel(selected)}`;
      editor.show(selected.photo);
      if (status) editor.say(status);
      if (scroll) scrollToElement(editorBox);
    } else {
      editor.show(null);
    }
    allFaces().forEach(paintFace);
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
    if (closed || !docs.includes(face.doc)) return;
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
      // Se salió de la herramienta o se quitó el documento mientras tanto.
      if (closed || !docs.includes(face.doc)) {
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
  const sizeControl = segmented<SizeId>('Tamaño de la copia',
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
  const sheetFigure = h('figure', { class: 'id-sheet-preview' }, h('div', { class: 'id-sheet-paper' }, sheetCanvas), sheetCaption);
  const sheetTip = h('p', { class: 'hint id-sheet-tip', text: 'Toca una cara en la hoja para ajustar sus esquinas.' });
  const downloadButton = h('button', { class: 'btn btn-primary btn-large', attrs: { type: 'button' } },
    icon(icons.download), 'Descargar PDF');
  const downloadHint = h('p', { class: 'hint id-download-hint' });
  const sheetPanel = h('section', { class: 'panel id-sheet' },
    h('h2', { class: 'panel-title', text: 'La hoja' }),
    h('div', { class: 'options-grid' }, paperControl.element, sizeControl.element),
    sizeHint,
    watermarkBox,
    sheetFigure,
    sheetTip,
    h('div', { class: 'actions' }, downloadButton, resultButtons(downloadButton)),
    downloadHint,
  );
  const run = createTaskRunner(messages, progress, () => [downloadButton]);

  /** Ubicación de las caras con las opciones actuales. */
  function currentLayout(): SheetLayout {
    return layoutSheet(paper, docs.map((doc) => ({ portrait: doc.faces.map((f) => !!f.photo && isPortrait(f.photo)) })), SIZES[size].scale);
  }

  const faceOf = (slot: Slot) => docs[slot.doc].faces[slot.face];
  const missingText = (slot: Slot) => `Falta el ${faceOf(slot).label.toLowerCase()}${several() ? ` (${slot.doc + 1})` : ''}`;

  // Tocar una cara en la vista previa la abre en el editor (o pide su foto).
  sheetCanvas.addEventListener('click', (event) => {
    const rect = sheetCanvas.getBoundingClientRect();
    const page = PAPERS[paper];
    const x = ((event.clientX - rect.left) / rect.width) * page.width;
    const y = ((event.clientY - rect.top) / rect.height) * page.height;
    const slot = currentLayout().slots.find((s) => x >= s.x && x <= s.x + s.width && y >= s.y && y <= s.y + s.height);
    if (!slot) return;
    const face = faceOf(slot);
    if (face.photo) select(face, '', true);
    else void takePhoto(face);
  });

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
    const pxPerMm = (PREVIEW_WIDTH * density) / page.width;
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

    const what = several() ? 'documentos' : KINDS[docs[0].kind].short;
    const sizeLabel = layout.reduced
      ? `achicada a ${cardSizeText(layout.scale)} para que quepa`
      : `${SIZES[size].label.toLowerCase()} (${cardSizeText(layout.scale)})`;
    sheetCaption.textContent = `Vista previa · hoja ${page.label} · ${what} ${sizeLabel}`;
    sheetCanvas.setAttribute('aria-label', several()
      ? `Vista previa de la hoja ${page.label} con ${docs.length} documentos, uno por fila`
      : `Vista previa de la hoja ${page.label} con el frente arriba y el reverso abajo`);
    sizeHint.textContent = layout.reduced
      ? 'Con este papel no cabe todo a ese tamaño: se achicó. Elige Oficio, un tamaño menor o menos documentos.'
      : size === 'real'
        ? 'Tamaño real: la copia mide lo mismo que el documento (8,56 × 5,4 cm), como piden en la mayoría de trámites.'
        : 'Más grande: se lee mejor, pero algunos trámites piden la copia a tamaño real.';
    sizeHint.classList.toggle('is-warning', layout.reduced);

    const missing = allFaces().filter((f) => !f.photo);
    downloadButton.disabled = missing.length > 0;
    downloadHint.textContent = missing.length > 0
      ? several()
        ? `Para descargar, ${missing.length === 1 ? 'falta 1 foto' : `faltan ${missing.length} fotos`} (marcadas en la hoja).`
        : `Para descargar, falta la foto del ${missing.map((f) => f.label.toLowerCase()).join(' y del ')}.`
      : 'Al imprimir, elige "Tamaño real" o "100 %" (no "Ajustar a la página") para que la copia salga de su medida.';
  }

  downloadButton.addEventListener('click', () =>
    void run('Preparando la hoja', async (report) => {
      const layout = currentLayout();
      const page = PAPERS[layout.paper];
      const faces = allFaces();
      const withMark = currentWatermark();
      const name = `copia-${several() ? 'documentos' : docs[0].kind === 'cedula' ? 'cedula' : docs[0].kind}_${today()}.pdf`;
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
          drawSheet(canvas.getContext('2d')!, pxPerMm, layout, (slot) => images.get(faceOf(slot)) ?? null, missingText, withMark);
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
        deliver(bytes, name);
        return `Listo: se descargó "${name}" (${formatSize(bytes.length)}), hoja ${page.label}. Imprímela a "Tamaño real" o "100 %".`;
      } finally {
        for (const bitmap of images.values()) bitmap.close();
      }
    }),
  );

  // Lleva directo a la vista previa de la hoja (en el celular, las opciones quedan arriba).
  doneButton.addEventListener('click', () => scrollToElement(sheetFigure));

  root.append(
    messages,
    docList,
    h('section', { class: 'panel id-capture' }, summary, addBox),
    camera.element,
    editorBox,
    sheetPanel,
    progress.element,
    fileInput,
    systemCamera,
    h('p', { class: 'hint', text: 'Las fotos solo existen en la memoria del navegador mientras usas esta herramienta: no se guardan ni se envían a ningún lado.' }),
  );
  addDocument('cedula', false);

  return () => {
    closed = true;
    window.clearTimeout(previewTimer);
    sheetCanvas.width = sheetCanvas.height = 0;
    camera.destroy();
    editor.show(null);
    for (const face of allFaces()) {
      if (face.photo) releasePhoto(face.photo);
      face.photo = null;
    }
    docs.length = 0;
  };
}
