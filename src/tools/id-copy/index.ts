// Copia de cédula: foto del frente y del reverso (cámara o archivo, también
// HEIC), cada una recortada con 4 esquinas y corrección de perspectiva, para
// armar una hoja lista para imprimir.
//
// Las fotos solo existen en la memoria del navegador y se borran al salir; la
// cámara se apaga al terminar o al salir de la herramienta.

import { liveCameraSupported } from '../../lib/camera';
import { friendlyMessage } from '../../lib/errors';
import { decodableBlob, IMAGE_EXTENSIONS, IMAGE_MIME_TYPES, isHeic } from '../../lib/images';
import {
  loadScanPhoto,
  paintPixels,
  paintThumbnail,
  releasePhoto,
  renderPreview,
  type ScanPhoto,
} from '../../lib/scan';
import { h, icon, notice } from '../../ui/dom';
import { icons } from '../../ui/icons';
import { createProgress } from '../../ui/progress';
import { createPhotoEditor } from '../scan-enhance/photo-editor';
import { createCameraPanel } from './camera-panel';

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
    progress.element,
    fileInput,
    systemCamera,
    h('p', { class: 'hint', text: 'Las fotos solo existen en la memoria del navegador mientras usas esta herramienta: no se guardan ni se envían a ningún lado.' }),
  );
  paintAll();

  return () => {
    closed = true;
    camera.destroy();
    editor.show(null);
    for (const face of faces) {
      if (face.photo) releasePhoto(face.photo);
      face.photo = null;
    }
  };
}
