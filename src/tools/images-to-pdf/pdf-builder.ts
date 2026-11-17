// Opciones de página y armado del PDF a partir de imágenes. Lo usan
// "Imágenes a PDF", "Mejorar fotos de documentos" y "Escanear con cámara".

import { PDFDocument, PDFImage, PngEmbedder, type PDFRef } from 'pdf-lib';
import { decodeImage, jpegOrientation, reencodeAsJpeg, type LoadedImage } from '../../lib/images';
import { segmented, type Segmented } from '../../ui/controls';
import { h, yieldToUi } from '../../ui/dom';

export type PageSize = 'carta' | 'a4' | 'oficio' | 'imagen';
export type Orientation = 'auto' | 'vertical' | 'horizontal';
export type Margin = 'ninguno' | 'pequeno' | 'grande';
export type Quality = 'alta' | 'media' | 'baja';

/** Tamaños en puntos PDF (72 puntos = 1 pulgada), en vertical. */
const PAGE_SIZES: Record<Exclude<PageSize, 'imagen'>, [number, number]> = {
  carta: [612, 792], // 8,5 × 11 pulgadas
  a4: [595.28, 841.89], // 210 × 297 mm
  oficio: [612, 936], // 8,5 × 13 pulgadas
};
const MARGINS: Record<Margin, number> = { ninguno: 0, pequeno: 18, grande: 54 };
/** Calidad media y baja: se reduce el tamaño y se recomprime como JPEG. */
const QUALITY: Record<Exclude<Quality, 'alta'>, { maxSide: number; jpeg: number }> = {
  media: { maxSide: 2000, jpeg: 0.75 },
  baja: { maxSide: 1200, jpeg: 0.5 },
};
/** Con "ajustar a la imagen", la página mide lo que la imagen a 150 DPI. */
const FIT_DPI = 150;

export interface PdfOptionValues {
  pageSize: PageSize;
  orientation: Orientation;
  margin: Margin;
  quality: Quality;
}

export interface PdfOptions {
  element: HTMLElement;
  readonly values: PdfOptionValues;
}

/** Panel de opciones del PDF (tamaño, orientación, márgenes y calidad). */
export function createPdfOptions(initial: Partial<PdfOptionValues> = {}, hintText?: string): PdfOptions {
  const pageSize: Segmented<PageSize> = segmented<PageSize>('Tamaño de página', [
    { value: 'carta', label: 'Carta' },
    { value: 'a4', label: 'A4' },
    { value: 'oficio', label: 'Oficio' },
    { value: 'imagen', label: 'Ajustar a la imagen' },
  ], initial.pageSize ?? 'carta', () => orientation.setDisabled(pageSize.value === 'imagen'));
  const orientation = segmented<Orientation>('Orientación', [
    { value: 'auto', label: 'Automática' },
    { value: 'vertical', label: 'Vertical' },
    { value: 'horizontal', label: 'Horizontal' },
  ], initial.orientation ?? 'auto');
  const margin = segmented<Margin>('Márgenes', [
    { value: 'ninguno', label: 'Sin margen' },
    { value: 'pequeno', label: 'Pequeño' },
    { value: 'grande', label: 'Grande' },
  ], initial.margin ?? 'pequeno');
  const quality = segmented<Quality>('Calidad de las imágenes', [
    { value: 'alta', label: 'Alta (original)' },
    { value: 'media', label: 'Media' },
    { value: 'baja', label: 'Baja (pesa menos)' },
  ], initial.quality ?? 'alta');
  orientation.setDisabled(pageSize.value === 'imagen');

  const element = h('section', { class: 'panel' },
    h('h2', { class: 'panel-title', text: 'Opciones del PDF' }),
    h('div', { class: 'options-grid' }, pageSize.element, orientation.element, margin.element, quality.element),
    h('p', {
      class: 'hint',
      text: hintText ?? 'En orientación automática, las fotos horizontales quedan en página horizontal. Calidad media o baja reduce el tamaño de las fotos para que el PDF pese menos.',
    }),
  );
  return {
    element,
    get values() {
      return { pageSize: pageSize.value, orientation: orientation.value, margin: margin.value, quality: quality.value };
    },
  };
}

/**
 * Imagen de solo blanco y negro guardada con 1 bit por píxel y compresión
 * sin pérdida: queda nítida y pesa muy poco (como un escáner de oficina).
 */
async function embedBilevel(doc: PDFDocument, blob: Blob): Promise<PDFImage> {
  const bitmap = await decodeImage(blob);
  const { width, height } = bitmap;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  const data = ctx.getImageData(0, 0, width, height).data;
  canvas.width = canvas.height = 0;

  const rowBytes = Math.ceil(width / 8);
  const bits = new Uint8Array(rowBytes * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      // En DeviceGray de 1 bit, 1 = blanco.
      if (data[(y * width + x) * 4] >= 128) bits[y * rowBytes + (x >> 3)] |= 0x80 >> (x & 7);
    }
  }
  const stream = doc.context.flateStream(bits, {
    Type: 'XObject',
    Subtype: 'Image',
    Width: width,
    Height: height,
    ColorSpace: 'DeviceGray',
    BitsPerComponent: 1,
  });
  const ref = doc.context.register(stream);
  // Ya quedó guardada en el documento: el "embedder" no tiene nada más que
  // hacer. pdf-lib exige que sea de su tipo PNG, así que se crea uno con ese
  // tipo y solo las medidas.
  const embedder = Object.assign(Object.create(PngEmbedder.prototype) as PngEmbedder, {
    width,
    height,
    embedIntoContext: async (): Promise<PDFRef> => ref,
  });
  return PDFImage.of(ref, doc, embedder);
}

/** Prepara la imagen según la calidad elegida y la incrusta en el PDF. */
async function embed(doc: PDFDocument, image: LoadedImage, level: Quality): Promise<PDFImage> {
  if (image.bilevel) return embedBilevel(doc, image.blob);
  if (level !== 'alta') {
    const { maxSide, jpeg } = QUALITY[level];
    return doc.embedJpg(await reencodeAsJpeg(image.blob, jpeg, maxSide));
  }
  // Calidad alta: si se puede, se incrustan los datos originales sin tocar.
  const bytes = new Uint8Array(await image.blob.arrayBuffer());
  try {
    if (image.type === 'image/png') return await doc.embedPng(bytes);
    if (image.type === 'image/jpeg' && jpegOrientation(bytes) === 1) return await doc.embedJpg(bytes);
  } catch {
    /* formato poco común: se convierte abajo */
  }
  // Fotos giradas por EXIF, WEBP u otros: se enderezan y se guardan como JPEG de alta calidad.
  return doc.embedJpg(await reencodeAsJpeg(image.blob, 0.92));
}

/** Arma el PDF: una imagen por página, centrada y sin deformarla. */
export async function buildImagesPdf(
  images: LoadedImage[],
  options: PdfOptionValues,
  report: (fraction: number) => void,
): Promise<PDFDocument> {
  const edge = MARGINS[options.margin];
  const doc = await PDFDocument.create();

  for (let i = 0; i < images.length; i++) {
    const image = images[i];
    const embedded = await embed(doc, image, options.quality);
    // Las medidas "como se ve" mandan (la foto puede venir girada por EXIF).
    const landscape = image.width > image.height;

    let pageWidth: number;
    let pageHeight: number;
    if (options.pageSize === 'imagen') {
      pageWidth = (image.width * 72) / FIT_DPI + edge * 2;
      pageHeight = (image.height * 72) / FIT_DPI + edge * 2;
    } else {
      const [short, long] = PAGE_SIZES[options.pageSize];
      const horizontal = options.orientation === 'horizontal' || (options.orientation === 'auto' && landscape);
      [pageWidth, pageHeight] = horizontal ? [long, short] : [short, long];
    }

    const page = doc.addPage([pageWidth, pageHeight]);
    const boxWidth = pageWidth - edge * 2;
    const boxHeight = pageHeight - edge * 2;
    const scale = Math.min(boxWidth / image.width, boxHeight / image.height);
    const drawWidth = image.width * scale;
    const drawHeight = image.height * scale;
    page.drawImage(embedded, {
      x: (pageWidth - drawWidth) / 2,
      y: (pageHeight - drawHeight) / 2,
      width: drawWidth,
      height: drawHeight,
    });
    report((i + 1) / images.length);
    await yieldToUi();
  }
  return doc;
}

