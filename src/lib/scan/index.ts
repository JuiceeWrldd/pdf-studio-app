// Fotos de documentos: carga, vista previa y proceso final.
// El trabajo pesado corre en un worker de la app (scan.worker.ts). Las fotos
// solo existen en memoria y se liberan al quitarlas o al salir.

import { createScanWorker } from 'app-platform';
import { canvasToBlob, decodeImage } from '../images';
import { FriendlyError } from '../errors';
import { createHandler, type ScanRequest, type ScanResponse } from './engine';
import { fullQuad, type Pixels, type Quad, type ScanFilter, type ScanSettings } from './ops';

export { fullQuad, isConvex, type Point, type Quad, type ScanFilter, type ScanSettings } from './ops';

/** Lado mayor de la copia reducida que se usa para la vista previa. */
const PREVIEW_SOURCE = 1200;
/** Lado mayor de la foto que se procesa al guardar (las de celular se reducen a esto). */
const FULL_SOURCE = 4000;
/** Lado mayor del documento final (unos 250 DPI en una hoja carta). */
export const OUTPUT_MAX_SIDE = 3000;

// --- Worker ---------------------------------------------------------------

let worker: Worker | undefined;
let workerBroken = false;
let local: ((request: ScanRequest) => ScanResponse) | undefined;
let nextId = 1;
const waiting = new Map<number, (response: ScanResponse) => void>();
/**
 * Fotos registradas (copias reducidas), para volver a enviarlas si el worker se
 * cerró por estar sin uso o si hubo que pasar al modo sin worker.
 */
const registered = new Map<string, Pixels>();

/** Tiempo sin usarse tras el cual se cierra el worker para liberar memoria. */
const IDLE_MS = 60_000;
let idleTimer: ReturnType<typeof setTimeout> | undefined;

function scheduleIdleClose(): void {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    if (waiting.size > 0) return;
    worker?.terminate();
    worker = undefined;
  }, IDLE_MS);
}

/** Copia de los píxeles, para que la página conserve la suya. */
function copyPixels(pixels: Pixels): Pixels {
  return { ...pixels, data: new Uint8ClampedArray(pixels.data) };
}

function getWorker(): Worker | undefined {
  if (workerBroken) return undefined;
  if (worker) return worker;
  let created: Worker;
  try {
    created = createScanWorker();
  } catch {
    workerBroken = true;
    return undefined;
  }
  worker = created;
  created.onmessage = (event: MessageEvent<{ id: number; response: ScanResponse }>) => {
    const resolve = waiting.get(event.data.id);
    waiting.delete(event.data.id);
    if (waiting.size === 0) scheduleIdleClose();
    resolve?.(event.data.response);
  };
  // A propósito no se registra el detalle del error (regla de privacidad).
  created.onerror = (event) => {
    event.preventDefault();
    clearTimeout(idleTimer);
    workerBroken = true;
    worker?.terminate();
    worker = undefined;
    for (const [id, resolve] of waiting) {
      waiting.delete(id);
      resolve({ kind: 'error' });
    }
  };
  // Si se había cerrado por estar sin uso, recibe de nuevo las fotos abiertas.
  // Los mensajes llegan en orden, así que esto ocurre antes de cualquier pedido.
  for (const [key, pixels] of registered) {
    const kind: ScanRequest['kind'] = 'source';
    created.postMessage({ id: 0, request: { kind, key, pixels: copyPixels(pixels) } });
  }
  return created;
}

function runLocally(request: ScanRequest): ScanResponse {
  if (!local) {
    local = createHandler();
    for (const [key, pixels] of registered) local({ kind: 'source', key, pixels });
  }
  try {
    return local(request);
  } catch {
    return { kind: 'error' };
  }
}

async function send(request: ScanRequest, transfer: Transferable[] = []): Promise<ScanResponse> {
  clearTimeout(idleTimer);
  const target = getWorker();
  if (target) {
    const response = await new Promise<ScanResponse>((resolve) => {
      const id = nextId++;
      waiting.set(id, resolve);
      try {
        target.postMessage({ id, request }, transfer);
      } catch {
        waiting.delete(id);
        resolve({ kind: 'error' });
      }
    });
    if (response.kind !== 'error' || !workerBroken) return response;
  }
  // Sin worker: se hace en la página (más lento, pero funciona).
  await new Promise((resolve) => setTimeout(resolve, 0));
  return runLocally(request);
}

// --- Píxeles y lienzos ----------------------------------------------------

function canvasOf(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

/** Píxeles de una imagen ya decodificada, reducida para que su lado mayor no pase de `maxSide`. */
function bitmapPixels(bitmap: ImageBitmap, maxSide: number): Pixels {
  const fit = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * fit));
  const height = Math.max(1, Math.round(bitmap.height * fit));
  const canvas = canvasOf(width, height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#ffffff'; // PNG transparentes: fondo de papel
  ctx.fillRect(0, 0, width, height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, width, height);
  const data = ctx.getImageData(0, 0, width, height).data;
  canvas.width = canvas.height = 0;
  return { data, width, height };
}

/** Dibuja los píxeles en un lienzo (que se crea si no se da uno). */
export function paintPixels(pixels: Pixels, canvas = document.createElement('canvas')): HTMLCanvasElement {
  canvas.width = pixels.width;
  canvas.height = pixels.height;
  const image = new ImageData(new Uint8ClampedArray(pixels.data.buffer as ArrayBuffer, pixels.data.byteOffset, pixels.data.length), pixels.width, pixels.height);
  canvas.getContext('2d')!.putImageData(image, 0, 0);
  return canvas;
}

// --- Fotos -----------------------------------------------------------------

export interface ScanPhoto {
  key: string;
  name: string;
  /** Datos que el navegador sabe leer (HEIC ya convertida a JPG). Nunca se modifican. */
  source: Blob;
  size: number;
  /** Medidas de la foto tal como se ve (respetando la orientación EXIF). */
  width: number;
  height: number;
  /** Copia reducida de la foto, para mostrarla con las esquinas encima. */
  preview: HTMLCanvasElement;
  settings: ScanSettings;
  /** Miniatura del resultado. */
  thumbnail: HTMLCanvasElement;
}

let photoCount = 0;

export function defaultSettings(filter: ScanFilter): ScanSettings {
  return { corners: fullQuad(), quarter: 0, angle: 0, filter };
}

export function cloneSettings(settings: ScanSettings): ScanSettings {
  return { ...settings, corners: settings.corners.map((p) => ({ ...p })) as Quad };
}

/**
 * Prepara una foto: la lee, guarda una copia reducida para la vista previa y,
 * si se pide, busca sola los bordes de la hoja.
 */
export async function loadScanPhoto(
  file: { blob: Blob; name: string; size: number },
  /** `detect`: buscar los bordes de una hoja (true) o de una tarjeta ('card'). */
  options: { filter: ScanFilter; detect: boolean | 'card' },
): Promise<ScanPhoto> {
  const source = file.blob;
  let bitmap: ImageBitmap;
  try {
    bitmap = await decodeImage(source);
  } catch {
    throw new FriendlyError('No se pudo leer esta imagen. Parece estar dañada o no es un formato compatible (JPG, PNG, WEBP o HEIC).');
  }
  const { width, height } = bitmap;
  let pixels: Pixels;
  try {
    pixels = bitmapPixels(bitmap, PREVIEW_SOURCE);
  } finally {
    bitmap.close();
  }
  const preview = paintPixels(pixels);
  const key = `foto-${++photoCount}`;
  registered.set(key, pixels);
  // Se envía una copia: la página conserva la suya (ver `registered`). Si el
  // worker no está abierto, la recibe al crearse con el próximo pedido.
  if (worker) await send({ kind: 'source', key, pixels: copyPixels(pixels) });
  else if (workerBroken && local) local({ kind: 'source', key, pixels });

  const settings = defaultSettings(options.filter);
  if (options.detect) {
    const found = await detectCorners(key, options.detect === 'card' ? 'card' : 'sheet');
    if (found) settings.corners = found;
  }
  return { key, name: file.name, source, size: file.size, width, height, preview, settings, thumbnail: canvasOf(1, 1) };
}

export async function detectCorners(key: string, target: 'sheet' | 'card' = 'sheet'): Promise<Quad | null> {
  const response = await send({ kind: 'detect', key, target });
  return response.kind === 'corners' ? response.corners : null;
}

/** Vista previa del resultado (más chica, para que sea rápida). */
export async function renderPreview(photo: ScanPhoto, settings: ScanSettings, maxSide: number): Promise<Pixels> {
  const response = await send({ kind: 'preview', key: photo.key, settings: cloneSettings(settings), maxSide });
  if (response.kind !== 'pixels') throw new FriendlyError('No se pudo procesar la foto. Intenta de nuevo.');
  return response.pixels;
}

export interface ScanResult {
  blob: Blob;
  type: 'image/jpeg' | 'image/png';
  width: number;
  height: number;
  bilevel: boolean;
}

/**
 * Proceso final a buena resolución. El blanco y negro se guarda como PNG
 * (bordes nítidos); lo demás como JPEG de alta calidad.
 */
export async function renderFull(photo: ScanPhoto): Promise<ScanResult> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await decodeImage(photo.source);
  } catch {
    throw new FriendlyError(`No se pudo leer "${photo.name}".`);
  }
  let pixels: Pixels;
  try {
    pixels = bitmapPixels(bitmap, FULL_SOURCE);
  } finally {
    bitmap.close();
  }
  const response = await send(
    { kind: 'render', pixels, settings: cloneSettings(photo.settings), maxSide: OUTPUT_MAX_SIDE },
    [pixels.data.buffer as ArrayBuffer],
  );
  if (response.kind !== 'pixels') {
    throw new FriendlyError('No se pudo procesar la foto. Puede ser demasiado grande para la memoria disponible.');
  }
  const result = response.pixels;
  const canvas = paintPixels(result);
  const bilevel = photo.settings.filter === 'bw';
  const type = bilevel ? 'image/png' : 'image/jpeg';
  try {
    const blob = await canvasToBlob(canvas, type, bilevel ? undefined : 0.9);
    return { blob, type, width: result.width, height: result.height, bilevel };
  } finally {
    canvas.width = canvas.height = 0;
  }
}

/** Libera la memoria de una foto. */
export function releasePhoto(photo: ScanPhoto): void {
  registered.delete(photo.key);
  if (worker) void send({ kind: 'drop', key: photo.key });
  else if (local) local({ kind: 'drop', key: photo.key });
  photo.preview.width = photo.preview.height = 0;
  photo.thumbnail.width = photo.thumbnail.height = 0;
}

/** Miniatura del resultado a partir de la vista previa. */
export function paintThumbnail(photo: ScanPhoto, result: HTMLCanvasElement, size = 160): void {
  const fit = Math.min(1, size / Math.max(result.width, result.height));
  const density = Math.min(window.devicePixelRatio || 1, 2);
  const thumb = photo.thumbnail;
  thumb.width = Math.max(1, Math.round(result.width * fit * density));
  thumb.height = Math.max(1, Math.round(result.height * fit * density));
  thumb.style.width = `${Math.round(result.width * fit)}px`;
  const ctx = thumb.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(result, 0, 0, thumb.width, thumb.height);
}
