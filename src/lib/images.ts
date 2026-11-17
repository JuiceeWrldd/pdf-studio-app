// Utilidades para leer y preparar imágenes (todo en memoria, sin red).

import { FriendlyError } from './errors';

export const IMAGE_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp', '.heic', '.heif'];
export const IMAGE_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];

export function isHeic(file: File): boolean {
  return /\.(heic|heif)$/i.test(file.name) || /image\/hei[cf]/i.test(file.type);
}

// Las fotos HEIC de iPhone no las entiende el navegador: se convierten a JPG
// con la librería heic-to, incluida en la app. Se usa su versión "csp", hecha
// para funcionar con una política de seguridad estricta (sin eval).
type HeicModule = typeof import('heic-to/csp');
let heicConverter: Promise<HeicModule> | undefined;

function loadHeicConverter(): Promise<HeicModule> {
  heicConverter ??= import('heic-to/csp');
  heicConverter.catch(() => (heicConverter = undefined));
  return heicConverter;
}

/** Carga el conversor HEIC en memoria al abrir la app (ver main.ts). */
export function preloadHeicConverter(): void {
  void loadHeicConverter().catch(() => {});
}

async function heicToJpeg(file: File): Promise<Blob> {
  try {
    const { heicTo } = await loadHeicConverter();
    return await heicTo({ blob: file, type: 'image/jpeg', quality: 0.92 });
  } catch {
    throw new FriendlyError(
      'No se pudo convertir esta foto HEIC. Ábrela en el celular y guárdala o compártela como JPG, y vuelve a intentarlo.',
    );
  }
}

/** Imagen lista para usar: datos originales más sus medidas ya enderezadas. */
export interface LoadedImage {
  name: string;
  size: number;
  /** Datos de la imagen (si era HEIC, ya convertida a JPG). */
  blob: Blob;
  /** 'image/jpeg', 'image/png' o 'image/webp'. */
  type: string;
  /** Medidas en píxeles tal como se ve la foto (respetando la orientación EXIF). */
  width: number;
  height: number;
  /** Miniatura ya dibujada. */
  thumbnail: HTMLCanvasElement;
  /** Imagen de solo blanco y negro (escaneo): en el PDF se guarda con 1 bit por píxel. */
  bilevel?: boolean;
}

/** Decodifica una imagen respetando la orientación EXIF de las fotos de celular. */
export async function decodeImage(blob: Blob): Promise<ImageBitmap> {
  return createImageBitmap(blob, { imageOrientation: 'from-image' });
}

function sniffType(bytes: Uint8Array, fallback: string): string {
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return 'image/jpeg';
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png';
  if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[8] === 0x57 && bytes[9] === 0x45) return 'image/webp';
  return fallback;
}

/** Datos que el navegador puede leer: las fotos HEIC se convierten a JPG. */
export async function decodableBlob(file: File): Promise<Blob> {
  if (file.size === 0) throw new FriendlyError('El archivo está vacío.');
  return isHeic(file) ? heicToJpeg(file) : file;
}

export async function loadImageFile(file: File, thumbnailSize = 160): Promise<LoadedImage> {
  const blob = await decodableBlob(file);
  const head = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
  const type = sniffType(head, blob.type);

  let bitmap: ImageBitmap;
  try {
    bitmap = await decodeImage(blob);
  } catch {
    throw new FriendlyError('No se pudo leer esta imagen. Parece estar dañada o no es un formato compatible (JPG, PNG, WEBP o HEIC).');
  }
  const { width, height } = bitmap;
  const fit = Math.min(1, thumbnailSize / Math.max(width, height));
  const density = Math.min(window.devicePixelRatio || 1, 2);
  const thumbnail = document.createElement('canvas');
  thumbnail.width = Math.max(1, Math.round(width * fit * density));
  thumbnail.height = Math.max(1, Math.round(height * fit * density));
  thumbnail.style.width = `${Math.round(width * fit)}px`;
  const ctx = thumbnail.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, thumbnail.width, thumbnail.height);
  ctx.drawImage(bitmap, 0, 0, thumbnail.width, thumbnail.height);
  bitmap.close(); // se libera la imagen completa; solo queda la miniatura

  return { name: file.name, size: file.size, blob, type, width, height, thumbnail };
}

/**
 * Lee la orientación EXIF de un JPEG (1 = normal). Sirve para saber si los
 * datos originales se pueden incrustar tal cual o hay que enderezarlos.
 */
export function jpegOrientation(bytes: Uint8Array): number {
  try {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (view.getUint16(0) !== 0xffd8) return 1;
    let offset = 2;
    while (offset + 4 <= view.byteLength) {
      const marker = view.getUint16(offset);
      if ((marker & 0xff00) !== 0xff00 || marker === 0xffda) break;
      const size = view.getUint16(offset + 2);
      if (marker === 0xffe1 && view.getUint32(offset + 4) === 0x45786966) {
        const tiff = offset + 10;
        const little = view.getUint16(tiff) === 0x4949;
        const ifd = tiff + view.getUint32(tiff + 4, little);
        const count = view.getUint16(ifd, little);
        for (let i = 0; i < count; i++) {
          const entry = ifd + 2 + i * 12;
          if (view.getUint16(entry, little) === 0x0112) return view.getUint16(entry + 8, little);
        }
        return 1;
      }
      offset += 2 + size;
    }
  } catch {
    /* EXIF dañado: se trata como orientación normal */
  }
  return 1;
}

export function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new FriendlyError('No se pudo generar la imagen. Puede ser demasiado grande para la memoria disponible.'))),
      type,
      quality,
    );
  });
}

/**
 * Vuelve a codificar una imagen como JPEG, ya enderezada, sobre fondo blanco.
 * `maxSide` limita el lado más largo (para reducir peso).
 */
export async function reencodeAsJpeg(blob: Blob, quality: number, maxSide = Infinity): Promise<Uint8Array<ArrayBuffer>> {
  const bitmap = await decodeImage(blob);
  try {
    const fit = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * fit));
    canvas.height = Math.max(1, Math.round(bitmap.height * fit));
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const out = await canvasToBlob(canvas, 'image/jpeg', quality);
    canvas.width = canvas.height = 0; // libera la memoria del lienzo
    return new Uint8Array(await out.arrayBuffer());
  } finally {
    bitmap.close();
  }
}
