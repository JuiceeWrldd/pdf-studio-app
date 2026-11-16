// Elemento imagen del editor (JPG, PNG, WEBP o HEIC), con giro y recorte.
//
// Las imágenes se guardan una sola vez en memoria (no dentro de cada paso de
// "Deshacer") y se identifican con `imageId`. Al salir de la herramienta se
// borran con clearImages(). Nada se guarda en el navegador ni se envía.
//
// Recorte: mientras se edita, la app conserva la imagen completa para poder
// volver a ajustar el recorte. Al generar el PDF, en cambio, se incrusta SOLO
// la parte recortada (una imagen nueva hecha con esos píxeles): lo que se
// recortó no queda escondido dentro del archivo.

import { degrees, type PDFDocument, type PDFImage } from 'pdf-lib';
import { canvasToBlob, decodeImage, jpegOrientation, loadImageFile, reencodeAsJpeg, type LoadedImage } from '../../lib/images';
import { h } from '../../ui/dom';
import { pdfOrigin, rotatePoint } from '../pdf-geometry';
import type { EditorElement, ElementKind, ElementView, ViewApi } from '../types';

/** Parte visible de la imagen, en fracciones (0 a 1) de la imagen completa. */
export interface Crop {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ImageElement extends EditorElement {
  type: 'image';
  imageId: string;
  /** Tamaño en la página de la parte visible (ya recortada). */
  w: number;
  h: number;
  crop?: Crop;
}

interface StoredImage {
  bytes: Uint8Array<ArrayBuffer>;
  format: 'png' | 'jpg';
  /** Dirección en memoria (blob:) para mostrarla en pantalla. */
  url: string;
  width: number;
  height: number;
}

const store = new Map<string, StoredImage>();
let nextImage = 1;

/** Fotos muy grandes se reducen a este lado máximo: se ven igual y el PDF pesa mucho menos. */
const MAX_SIDE = 2500;
const FULL: Crop = { x: 0, y: 0, w: 1, h: 1 };

/** Deja la imagen derecha (orientación EXIF) y en un formato que el PDF acepta. */
async function prepare(image: LoadedImage): Promise<{ bytes: Uint8Array<ArrayBuffer>; format: 'png' | 'jpg' }> {
  const bytes = new Uint8Array(await image.blob.arrayBuffer());
  const big = Math.max(image.width, image.height) > MAX_SIDE;
  if (!big && image.type === 'image/png') return { bytes, format: 'png' };
  if (!big && image.type === 'image/jpeg' && jpegOrientation(bytes) === 1) return { bytes, format: 'jpg' };

  if (image.type === 'image/png' || image.type === 'image/webp') {
    // Puede tener partes transparentes: se vuelve a guardar como PNG.
    const bitmap = await decodeImage(image.blob);
    try {
      const fit = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * fit));
      canvas.height = Math.max(1, Math.round(bitmap.height * fit));
      canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const png = await canvasToBlob(canvas, 'image/png');
      canvas.width = canvas.height = 0;
      return { bytes: new Uint8Array(await png.arrayBuffer()), format: 'png' };
    } finally {
      bitmap.close();
    }
  }
  // Fotos JPG giradas por EXIF, HEIC ya convertidas o muy grandes.
  return { bytes: await reencodeAsJpeg(image.blob, 0.92, MAX_SIDE), format: 'jpg' };
}

/** Lee una imagen elegida por la usuaria y la guarda en memoria. */
export async function addImageFile(file: File): Promise<{ imageId: string; width: number; height: number }> {
  const loaded = await loadImageFile(file, 40);
  const { bytes, format } = await prepare(loaded);
  const url = URL.createObjectURL(new Blob([bytes], { type: format === 'png' ? 'image/png' : 'image/jpeg' }));
  const imageId = `img${nextImage++}`;
  store.set(imageId, { bytes, format, url, width: loaded.width, height: loaded.height });
  return { imageId, width: loaded.width, height: loaded.height };
}

/**
 * Guarda en memoria una imagen PNG ya preparada por la app (por ejemplo, una
 * firma dibujada o con el fondo quitado).
 */
export function addPngImage(bytes: Uint8Array<ArrayBuffer>, width: number, height: number): string {
  const url = URL.createObjectURL(new Blob([bytes], { type: 'image/png' }));
  const imageId = `img${nextImage++}`;
  store.set(imageId, { bytes, format: 'png', url, width, height });
  return imageId;
}

/** Libera la memoria de todas las imágenes (al salir o empezar de nuevo). */
export function clearImages(): void {
  for (const image of store.values()) URL.revokeObjectURL(image.url);
  store.clear();
  setSession(null);
}

const isFull = (crop: Crop) => crop.x <= 1e-6 && crop.y <= 1e-6 && crop.w >= 1 - 1e-6 && crop.h >= 1 - 1e-6;

// --- Sesión de recorte (la controlan los botones de la herramienta) -------------------

export type CropAspect = 'free' | 'square' | '4:3' | '16:9' | 'original';

export interface CropSession {
  readonly aspect: CropAspect;
  setAspect(aspect: CropAspect): void;
  apply(): void;
  cancel(): void;
}

let session: CropSession | null = null;
const sessionListeners = new Set<(session: CropSession | null) => void>();

function setSession(next: CropSession | null): void {
  session = next;
  for (const listener of sessionListeners) listener(next);
}

/** Avisa cuando empieza o termina un recorte (para mostrar Aplicar / Cancelar). */
export function onCropSession(listener: (session: CropSession | null) => void): () => void {
  sessionListeners.add(listener);
  return () => sessionListeners.delete(listener);
}

// --- Vista ----------------------------------------------------------------------------

const HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as const;
type CropHandle = (typeof HANDLES)[number] | 'move';
/** Lado mínimo del recorte, en puntos. */
const MIN_CROP = 8;

function createView(element: ImageElement, host: HTMLElement, api: ViewApi): ElementView {
  const stored = store.get(element.imageId);
  const clip = h('div', { class: 'ed-image-clip' });
  const img = h('img', { class: 'ed-image', attrs: { alt: '', draggable: 'false' } });
  if (stored) img.src = stored.url;
  clip.append(img);
  host.append(clip);

  let current = element;
  let scale = api.scale;

  /** Muestra solo la parte recortada: la imagen completa, corrida y tapada por la caja. */
  function layoutClip(): void {
    const crop = current.crop ?? FULL;
    const fullW = (current.w / crop.w) * scale;
    const fullH = (current.h / crop.h) * scale;
    img.style.width = `${fullW}px`;
    img.style.height = `${fullH}px`;
    img.style.left = `${-crop.x * fullW}px`;
    img.style.top = `${-crop.y * fullH}px`;
  }

  // --- Modo recorte ---
  let cropping: {
    start: Crop;
    frame: Crop;
    aspect: CropAspect;
    stage: HTMLElement;
    frameNode: HTMLElement;
    controls: HTMLElement;
  } | null = null;

  /** Tamaño en la página de la imagen completa, con el recorte guardado. */
  const fullSize = () => {
    const crop = current.crop ?? FULL;
    return { w: current.w / crop.w, h: current.h / crop.h };
  };

  /** Proporción ancho/alto (en la página) que exige la opción elegida, o null si es libre. */
  function aspectRatio(aspect: CropAspect): number | null {
    switch (aspect) {
      case 'square':
        return 1;
      case '4:3':
        return 4 / 3;
      case '16:9':
        return 16 / 9;
      case 'original':
        return stored ? stored.width / stored.height : null;
      default:
        return null;
    }
  }

  function layoutCrop(): void {
    if (!cropping) return;
    const crop = current.crop ?? FULL;
    const full = fullSize();
    const { stage, frameNode, controls, frame } = cropping;
    // La imagen completa, ubicada para que la parte recortada actual quede donde está la caja.
    for (const node of [stage, controls]) {
      node.style.width = `${full.w * scale}px`;
      node.style.height = `${full.h * scale}px`;
      node.style.left = `${-crop.x * full.w * scale}px`;
      node.style.top = `${-crop.y * full.h * scale}px`;
    }
    for (const node of [frameNode, controls.querySelector<HTMLElement>('.ed-crop-outline')!]) {
      node.style.left = `${frame.x * 100}%`;
      node.style.top = `${frame.y * 100}%`;
      node.style.width = `${frame.w * 100}%`;
      node.style.height = `${frame.h * 100}%`;
    }
    controls.classList.toggle('is-locked', aspectRatio(cropping.aspect) !== null);
  }

  function update(next: EditorElement, nextScale: number): void {
    current = next as ImageElement;
    scale = nextScale;
    layoutClip();
    layoutCrop();
  }

  /** Ajusta el marco a una proporción, centrado donde estaba y dentro de la imagen. */
  function setAspect(aspect: CropAspect): void {
    if (!cropping) return;
    cropping.aspect = aspect;
    const ratio = aspectRatio(aspect);
    if (ratio !== null) {
      const full = fullSize();
      const k = (ratio * full.h) / full.w; // la proporción, en fracciones de la imagen
      const { frame } = cropping;
      const cx = frame.x + frame.w / 2;
      const cy = frame.y + frame.h / 2;
      let w = Math.min(2 * Math.min(cx, 1 - cx), 2 * Math.min(cy, 1 - cy) * k);
      let hgt = w / k;
      // Si quedó muy chico (centro pegado a un borde), se usa el más grande que cabe en la imagen.
      if (w * full.w < MIN_CROP || hgt * full.h < MIN_CROP) {
        w = Math.min(1, k);
        hgt = w / k;
      }
      cropping.frame = {
        w,
        h: hgt,
        x: Math.min(1 - w, Math.max(0, cx - w / 2)),
        y: Math.min(1 - hgt, Math.max(0, cy - hgt / 2)),
      };
    }
    layoutCrop();
  }

  /** Arrastrar el marco o una de sus manijas. */
  function attachCropDrag(node: HTMLElement, handle: CropHandle): void {
    node.addEventListener('pointerdown', (event) => {
      if (!cropping || event.button > 0) return;
      event.preventDefault();
      event.stopPropagation();
      node.setPointerCapture(event.pointerId);
      const begin = { ...cropping.frame };
      const start = { x: event.clientX, y: event.clientY };
      const full = fullSize();
      const min = { w: Math.min(1, MIN_CROP / full.w), h: Math.min(1, MIN_CROP / full.h) };

      const move = (moveEvent: PointerEvent) => {
        if (!cropping) return;
        // El arrastre, en el sistema de la imagen (que puede estar girada).
        const local = rotatePoint(
          { x: (moveEvent.clientX - start.x) / scale, y: (moveEvent.clientY - start.y) / scale },
          { x: 0, y: 0 },
          -(current.rotation ?? 0),
        );
        const dx = local.x / full.w;
        const dy = local.y / full.h;
        let { x, y, w, h: hgt } = begin;

        if (handle === 'move') {
          x = Math.min(1 - w, Math.max(0, begin.x + dx));
          y = Math.min(1 - hgt, Math.max(0, begin.y + dy));
        } else {
          const east = handle.includes('e');
          const west = handle.includes('w');
          const south = handle.includes('s');
          const north = handle.includes('n');
          if (east) w = begin.w + dx;
          if (west) w = begin.w - dx;
          if (south) hgt = begin.h + dy;
          if (north) hgt = begin.h - dy;
          w = Math.max(min.w, w);
          hgt = Math.max(min.h, hgt);
          const ratio = aspectRatio(cropping.aspect);
          if (ratio !== null) {
            const k = (ratio * full.h) / full.w;
            if (w / hgt > k) hgt = w / k;
            else w = hgt * k;
          }
          // Lo que no se arrastra queda fijo; el marco no sale de la imagen.
          const maxW = west ? begin.x + begin.w : 1 - begin.x;
          const maxH = north ? begin.y + begin.h : 1 - begin.y;
          if (ratio !== null) {
            const fit = Math.min(1, maxW / w, maxH / hgt);
            w *= fit;
            hgt *= fit;
          } else {
            w = Math.min(w, maxW);
            hgt = Math.min(hgt, maxH);
          }
          x = west ? begin.x + begin.w - w : begin.x;
          y = north ? begin.y + begin.h - hgt : begin.y;
        }
        cropping.frame = { x, y, w, h: hgt };
        layoutCrop();
      };
      const end = () => {
        node.removeEventListener('pointermove', move);
        node.removeEventListener('pointerup', end);
        node.removeEventListener('pointercancel', end);
      };
      node.addEventListener('pointermove', move);
      node.addEventListener('pointerup', end);
      node.addEventListener('pointercancel', end);
    });
  }

  function leaveCropMode(): void {
    if (!cropping) return;
    cropping.stage.remove();
    cropping.controls.remove();
    cropping = null;
    clip.hidden = false;
    host.classList.remove('is-editing', 'is-cropping');
    setSession(null);
  }

  function startEditing(): void {
    if (cropping || !stored) return;
    api.remember();
    const crop = current.crop ?? FULL;
    const stage = h('div', { class: 'ed-crop-stage' });
    const fullImg = h('img', { class: 'ed-crop-image', attrs: { alt: '', draggable: 'false', src: stored.url } });
    const frameNode = h('div', { class: 'ed-crop-frame' });
    stage.append(fullImg, frameNode);
    const outline = h('div', { class: 'ed-crop-outline' });
    attachCropDrag(outline, 'move');
    for (const name of HANDLES) {
      const handle = h('span', { class: `ed-crop-handle ed-crop-${name}`, attrs: { 'aria-hidden': 'true' } });
      attachCropDrag(handle, name);
      outline.append(handle);
    }
    const controls = h('div', { class: 'ed-crop-controls' }, outline);
    cropping = { start: { ...crop }, frame: { ...crop }, aspect: 'free', stage, frameNode, controls };
    clip.hidden = true;
    host.classList.add('is-editing', 'is-cropping');
    host.append(stage, controls);
    layoutCrop();
    setSession({
      get aspect() {
        return cropping?.aspect ?? 'free';
      },
      setAspect,
      apply: stopEditing,
      cancel: cancelEditing,
    });
  }

  /** Aplica el recorte: la caja pasa a ser la parte elegida, en el mismo lugar donde se veía. */
  function stopEditing(): void {
    if (!cropping) return;
    const { frame, start } = cropping;
    const changed = ['x', 'y', 'w', 'h'].some((key) => Math.abs(frame[key as keyof Crop] - start[key as keyof Crop]) > 1e-6);
    if (!changed) {
      leaveCropMode();
      api.forget();
      return;
    }
    const full = fullSize();
    const old = current;
    const w = frame.w * full.w;
    const hgt = frame.h * full.h;
    // Centro del recorte nuevo, medido desde el centro de la caja actual (sin girar)…
    const offset = {
      x: (frame.x - start.x) * full.w + w / 2 - old.w / 2,
      y: (frame.y - start.y) * full.h + hgt / 2 - old.h / 2,
    };
    // …y llevado a la página con el mismo giro.
    const center = rotatePoint(
      { x: old.x + old.w / 2 + offset.x, y: old.y + old.h / 2 + offset.y },
      { x: old.x + old.w / 2, y: old.y + old.h / 2 },
      old.rotation ?? 0,
    );
    leaveCropMode();
    api.change(old.id, { crop: isFull(frame) ? undefined : { ...frame }, w, h: hgt, x: center.x - w / 2, y: center.y - hgt / 2 });
  }

  function cancelEditing(): void {
    if (!cropping) return;
    leaveCropMode();
    api.forget();
  }

  return { update, startEditing, stopEditing, cancelEditing, isEditing: () => cropping !== null };
}

// --- Exportación ------------------------------------------------------------------------

/** Una nueva imagen hecha solo con los píxeles de la parte recortada. */
async function croppedImage(stored: StoredImage, crop: Crop): Promise<{ bytes: Uint8Array<ArrayBuffer>; format: 'png' | 'jpg' }> {
  const bitmap = await decodeImage(new Blob([stored.bytes]));
  try {
    const sx = Math.round(crop.x * bitmap.width);
    const sy = Math.round(crop.y * bitmap.height);
    const sw = Math.max(1, Math.min(bitmap.width - sx, Math.round(crop.w * bitmap.width)));
    const sh = Math.max(1, Math.min(bitmap.height - sy, Math.round(crop.h * bitmap.height)));
    const canvas = document.createElement('canvas');
    canvas.width = sw;
    canvas.height = sh;
    canvas.getContext('2d')!.drawImage(bitmap, sx, sy, sw, sh, 0, 0, sw, sh);
    const type = stored.format === 'png' ? 'image/png' : 'image/jpeg';
    const blob = await canvasToBlob(canvas, type, stored.format === 'png' ? undefined : 0.92);
    canvas.width = canvas.height = 0;
    return { bytes: new Uint8Array(await blob.arrayBuffer()), format: stored.format };
  } finally {
    bitmap.close();
  }
}

/** Cada imagen (con su recorte) se incrusta una sola vez por PDF. */
const embedded = new WeakMap<PDFDocument, Map<string, PDFImage>>();

export const imageKind: ElementKind<ImageElement> = {
  type: 'image',
  handles: 'corners',
  keepRatio: true,
  rotatable: true,
  minSize: 8,
  createView,
  async export(element, context) {
    const stored = store.get(element.imageId);
    if (!stored) return;
    let cache = embedded.get(context.doc);
    if (!cache) {
      cache = new Map();
      embedded.set(context.doc, cache);
    }
    const crop = element.crop && !isFull(element.crop) ? element.crop : null;
    const key = crop ? `${element.imageId}|${crop.x}|${crop.y}|${crop.w}|${crop.h}` : element.imageId;
    let image = cache.get(key);
    if (!image) {
      // Con recorte, al PDF va SOLO la parte visible (privacidad).
      const source = crop ? await croppedImage(stored, crop) : stored;
      image = source.format === 'png' ? await context.doc.embedPng(source.bytes) : await context.doc.embedJpg(source.bytes);
      cache.set(key, image);
    }
    const origin = pdfOrigin(context.page, element);
    context.page.drawImage(image, {
      x: origin.x,
      y: origin.y,
      width: element.w,
      height: element.h,
      rotate: degrees(origin.rotate),
    });
  },
};

/** El recorte en curso, si hay uno. */
export function currentCropSession(): CropSession | null {
  return session;
}
