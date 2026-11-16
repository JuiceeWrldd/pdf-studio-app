// Creador de firmas para "Firmar PDF": dibujarla con el mouse o el dedo, o
// subir una foto de la firma en papel y quitarle el fondo blanco.
//
// El resultado es una imagen PNG con fondo transparente, recortada justo al
// borde de la firma. Solo vive en memoria: no se guarda en ningún lado.

import { canvasToBlob, decodeImage, IMAGE_EXTENSIONS, IMAGE_MIME_TYPES, loadImageFile } from '../../lib/images';
import { friendlyMessage } from '../../lib/errors';
import { segmented, slider } from '../../ui/controls';
import { h, icon, notice } from '../../ui/dom';
import { icons } from '../../ui/icons';

export interface Signature {
  bytes: Uint8Array<ArrayBuffer>;
  /** Medidas en píxeles de la imagen recortada. */
  width: number;
  height: number;
  /** Dirección en memoria (blob:) para la miniatura. */
  url: string;
}

export interface SignatureMaker {
  element: HTMLElement;
  /** Borra lo dibujado y la foto cargada. */
  reset(): void;
}

type Ink = 'original' | '#000000' | '#1d3a8a';

/** Resolución interna del área de dibujo (se ve más chica, pero la firma queda nítida). */
const PAD = { width: 1500, height: 480 };
/** Lado máximo con que se procesa la foto de una firma. */
const PHOTO_MAX = 1800;
/** Transición suave entre tinta y fondo al quitar el fondo (en niveles de brillo). */
const SOFT = 28;

/** Recorta los bordes transparentes. Devuelve null si no hay nada dibujado. */
async function trimToPng(source: HTMLCanvasElement): Promise<Omit<Signature, 'url'> | null> {
  const ctx = source.getContext('2d')!;
  const { width, height } = source;
  const data = ctx.getImageData(0, 0, width, height).data;
  let minX = width, minY = height, maxX = -1, maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] > 16) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) return null;
  const pad = 4;
  minX = Math.max(0, minX - pad);
  minY = Math.max(0, minY - pad);
  maxX = Math.min(width - 1, maxX + pad);
  maxY = Math.min(height - 1, maxY + pad);
  const out = document.createElement('canvas');
  out.width = maxX - minX + 1;
  out.height = maxY - minY + 1;
  out.getContext('2d')!.drawImage(source, minX, minY, out.width, out.height, 0, 0, out.width, out.height);
  const blob = await canvasToBlob(out, 'image/png');
  const result = { bytes: new Uint8Array(await blob.arrayBuffer()), width: out.width, height: out.height };
  out.width = out.height = 0;
  return result;
}

export function createSignatureMaker(onCreate: (signature: Signature) => void): SignatureMaker {
  const messages = h('div', { class: 'messages' });

  // --- Dibujar ---------------------------------------------------------------------
  type Stroke = { x: number; y: number }[];
  let strokes: Stroke[] = [];
  const pad = h('canvas', { class: 'signature-pad', attrs: { width: String(PAD.width), height: String(PAD.height), 'aria-label': 'Área para dibujar la firma' } });
  const padCtx = pad.getContext('2d')!;
  const drawColor = segmented<'#000000' | '#1d3a8a'>('Color', [
    { value: '#000000', label: 'Negro' },
    { value: '#1d3a8a', label: 'Azul' },
  ], '#000000', () => redraw());
  const drawThickness = slider('Grosor', { min: 1, max: 6, step: 0.5, value: 2.5, format: (v) => String(v).replace('.', ',') }, () => redraw());

  function drawStroke(stroke: Stroke): void {
    padCtx.beginPath();
    padCtx.moveTo(stroke[0].x, stroke[0].y);
    if (stroke.length === 1) padCtx.lineTo(stroke[0].x + 0.1, stroke[0].y);
    // Curvas por los puntos medios: el trazo sale suave aunque el mouse dé saltos.
    for (let i = 1; i < stroke.length - 1; i++) {
      const mid = { x: (stroke[i].x + stroke[i + 1].x) / 2, y: (stroke[i].y + stroke[i + 1].y) / 2 };
      padCtx.quadraticCurveTo(stroke[i].x, stroke[i].y, mid.x, mid.y);
    }
    if (stroke.length > 1) padCtx.lineTo(stroke[stroke.length - 1].x, stroke[stroke.length - 1].y);
    padCtx.stroke();
  }

  function redraw(): void {
    padCtx.clearRect(0, 0, PAD.width, PAD.height);
    padCtx.strokeStyle = drawColor.value;
    padCtx.lineWidth = drawThickness.value * 4;
    padCtx.lineCap = 'round';
    padCtx.lineJoin = 'round';
    strokes.forEach(drawStroke);
    undoStroke.disabled = clearPad.disabled = useDrawing.disabled = strokes.length === 0;
  }

  pad.addEventListener('pointerdown', (event) => {
    if (event.button > 0) return;
    event.preventDefault();
    try {
      pad.setPointerCapture(event.pointerId);
    } catch {
      /* si el navegador no permite capturar el puntero, el trazo igual funciona dentro del recuadro */
    }
    const rect = pad.getBoundingClientRect();
    const at = (e: PointerEvent) => ({ x: ((e.clientX - rect.left) / rect.width) * PAD.width, y: ((e.clientY - rect.top) / rect.height) * PAD.height });
    const stroke: Stroke = [at(event)];
    strokes.push(stroke);
    redraw();
    const move = (moveEvent: PointerEvent) => {
      const samples = moveEvent.getCoalescedEvents?.() ?? [];
      for (const sample of samples.length ? samples : [moveEvent]) {
        const point = at(sample);
        const last = stroke[stroke.length - 1];
        if (Math.hypot(point.x - last.x, point.y - last.y) >= 3) stroke.push(point);
      }
      redraw();
    };
    const end = () => {
      pad.removeEventListener('pointermove', move);
      pad.removeEventListener('pointerup', end);
      pad.removeEventListener('pointercancel', end);
    };
    pad.addEventListener('pointermove', move);
    pad.addEventListener('pointerup', end);
    pad.addEventListener('pointercancel', end);
  });

  const undoStroke = h('button', { class: 'btn btn-ghost btn-small', attrs: { type: 'button' } }, icon(icons.undo), 'Deshacer trazo');
  const clearPad = h('button', { class: 'btn btn-ghost btn-small', attrs: { type: 'button' } }, icon(icons.trash), 'Borrar todo');
  const useDrawing = h('button', { class: 'btn btn-primary', attrs: { type: 'button' } }, icon(icons.sign), 'Usar esta firma');
  undoStroke.addEventListener('click', () => {
    strokes.pop();
    redraw();
  });
  clearPad.addEventListener('click', () => {
    strokes = [];
    redraw();
  });
  useDrawing.addEventListener('click', () => void finish(pad, () => {
    strokes = [];
    redraw();
  }));

  const drawPanel = h('div', { class: 'signature-tab' },
    h('div', { class: 'signature-pad-wrap' }, pad, h('span', { class: 'signature-line', attrs: { 'aria-hidden': 'true' } })),
    h('div', { class: 'options-grid' }, drawColor.element, drawThickness.element),
    h('div', { class: 'inline-actions' }, useDrawing, undoStroke, clearPad),
  );

  // --- Subir una foto ------------------------------------------------------------------
  let photo: ImageData | null = null;
  const preview = h('canvas', { class: 'signature-preview' });
  const previewCtx = preview.getContext('2d', { willReadFrequently: true })!;
  const photoInput = h('input', {
    class: 'visually-hidden',
    attrs: { type: 'file', accept: [...IMAGE_EXTENSIONS, ...IMAGE_MIME_TYPES].join(','), tabindex: '-1', 'aria-hidden': 'true' },
  });
  const choosePhoto = h('button', { class: 'btn btn-secondary', attrs: { type: 'button' } }, icon(icons.upload), 'Elegir foto de la firma');
  const threshold = slider('Quitar fondo', { min: 120, max: 245, step: 1, value: 200, format: (v) => `${Math.round(((v - 120) / 125) * 100)} %` }, () => processPhoto());
  const ink = segmented<Ink>('Color de la tinta', [
    { value: 'original', label: 'Como en la foto' },
    { value: '#000000', label: 'Negro' },
    { value: '#1d3a8a', label: 'Azul' },
  ], 'original', () => processPhoto());
  const usePhoto = h('button', { class: 'btn btn-primary', attrs: { type: 'button' } }, icon(icons.sign), 'Usar esta firma');
  const photoOptions = h('div', { class: 'signature-photo-options' },
    h('div', { class: 'signature-preview-wrap' }, preview),
    h('p', { class: 'hint', text: 'Lo que se ve a cuadros es transparente. Sube "Quitar fondo" si quedan manchas del papel; bájalo si se borran partes de la firma.' }),
    h('div', { class: 'options-grid' }, threshold.element, ink.element),
    h('div', { class: 'inline-actions' }, usePhoto),
  );
  photoOptions.hidden = true;

  choosePhoto.addEventListener('click', () => photoInput.click());
  photoInput.addEventListener('change', async () => {
    const file = photoInput.files?.[0];
    photoInput.value = '';
    if (!file) return;
    messages.replaceChildren();
    try {
      const loaded = await loadImageFile(file, 40);
      const bitmap = await decodeImage(loaded.blob);
      const fit = Math.min(1, PHOTO_MAX / Math.max(bitmap.width, bitmap.height));
      preview.width = Math.max(1, Math.round(bitmap.width * fit));
      preview.height = Math.max(1, Math.round(bitmap.height * fit));
      previewCtx.drawImage(bitmap, 0, 0, preview.width, preview.height);
      bitmap.close();
      photo = previewCtx.getImageData(0, 0, preview.width, preview.height);
      photoOptions.hidden = false;
      processPhoto();
    } catch (error) {
      messages.replaceChildren(notice('error', friendlyMessage(error, file.name)));
    }
  });

  /** Quita el fondo: lo claro se vuelve transparente, con un borde suave. */
  function processPhoto(): void {
    if (!photo) return;
    const out = new ImageData(photo.width, photo.height);
    const src = photo.data;
    const dst = out.data;
    const limit = threshold.value;
    const color = ink.value === 'original' ? null : [parseInt(ink.value.slice(1, 3), 16), parseInt(ink.value.slice(3, 5), 16), parseInt(ink.value.slice(5, 7), 16)];
    for (let i = 0; i < src.length; i += 4) {
      const light = 0.299 * src[i] + 0.587 * src[i + 1] + 0.114 * src[i + 2];
      const alpha = Math.max(0, Math.min(1, (limit - light) / SOFT));
      dst[i] = color ? color[0] : src[i];
      dst[i + 1] = color ? color[1] : src[i + 1];
      dst[i + 2] = color ? color[2] : src[i + 2];
      dst[i + 3] = Math.round(alpha * 255 * (src[i + 3] / 255));
    }
    previewCtx.putImageData(out, 0, 0);
  }

  usePhoto.addEventListener('click', () => void finish(preview, () => {}));

  const photoPanel = h('div', { class: 'signature-tab' },
    h('p', { class: 'hint', text: 'Firma en una hoja blanca con tinta oscura y tómale una foto con buena luz, sin sombras.' }),
    h('div', { class: 'inline-actions' }, choosePhoto),
    photoInput,
    photoOptions,
  );
  photoPanel.hidden = true;

  async function finish(source: HTMLCanvasElement, after: () => void): Promise<void> {
    messages.replaceChildren();
    const result = await trimToPng(source);
    if (!result) {
      messages.replaceChildren(notice('error', source === pad
        ? 'Primero dibuja tu firma en el recuadro.'
        : 'No quedó nada de la firma: baja "Quitar fondo" o prueba con otra foto.'));
      return;
    }
    const url = URL.createObjectURL(new Blob([result.bytes], { type: 'image/png' }));
    onCreate({ ...result, url });
    after();
  }

  const mode = segmented<'draw' | 'photo'>('¿Cómo quieres crear la firma?', [
    { value: 'draw', label: 'Dibujarla' },
    { value: 'photo', label: 'Subir una foto' },
  ], 'draw', (value) => {
    drawPanel.hidden = value !== 'draw';
    photoPanel.hidden = value !== 'photo';
  });

  const element = h('section', { class: 'panel signature-maker' },
    h('h2', { class: 'panel-title', text: 'Crea tu firma' }),
    mode.element,
    drawPanel,
    photoPanel,
    messages,
  );
  redraw();

  return {
    element,
    reset() {
      strokes = [];
      redraw();
      photo = null;
      preview.width = preview.height = 0;
      photoOptions.hidden = true;
    },
  };
}
