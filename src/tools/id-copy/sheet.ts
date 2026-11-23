// La hoja de "Copia de cédula": tamaños de papel, ubicación de cada cara y
// dibujo. La misma función dibuja la vista previa y el PDF final (en otra
// resolución), así lo que se ve es lo que se descarga.
//
// Todas las medidas están en milímetros.

export type PaperId = 'carta' | 'oficio' | 'a4';
export type SizeId = 'real' | 'grande' | 'doble';

export const PAPERS: Record<PaperId, { label: string; width: number; height: number }> = {
  carta: { label: 'Carta', width: 215.9, height: 279.4 }, // 8,5 × 11 pulgadas
  oficio: { label: 'Oficio', width: 215.9, height: 330.2 }, // 8,5 × 13 pulgadas
  a4: { label: 'A4', width: 210, height: 297 },
};

export const SIZES: Record<SizeId, { label: string; scale: number }> = {
  real: { label: 'Tamaño real', scale: 1 },
  grande: { label: 'Más grande', scale: 1.5 },
  doble: { label: 'El doble', scale: 2 },
};

/** Tarjeta de identificación (norma ISO/IEC 7810 ID-1, la de las cédulas). */
export const CARD = { width: 85.6, height: 54, radius: 3.18 };

/** Margen mínimo del papel (las impresoras no imprimen en el borde). */
const MARGIN = 12;

export interface Slot {
  /** Esquina superior izquierda y tamaño, en mm. */
  x: number;
  y: number;
  width: number;
  height: number;
  /** Documento y cara a la que corresponde. */
  doc: number;
  face: number;
}

export interface SheetLayout {
  paper: PaperId;
  slots: Slot[];
  /** Escala aplicada (1 = tamaño real). */
  scale: number;
  /** Se pidió más grande, pero no cabía y se achicó. */
  reduced: boolean;
}

/** Máximo de documentos en una hoja (4 caben a tamaño real en Carta). */
export const MAX_DOCUMENTS = 4;

/**
 * Ubica las caras, centradas en la hoja y con buen espacio entre ellas:
 * - un documento: el frente arriba y el reverso abajo;
 * - varios: cada documento en una fila, el frente a la izquierda y el reverso
 *   a la derecha (así caben hasta 4 a tamaño real en una hoja Carta).
 * `portrait` indica qué caras son verticales (foto más alta que ancha).
 * Si no cabe con la escala pedida, se achica y se avisa con `reduced`.
 */
export function layoutSheet(paper: PaperId, docs: { portrait: boolean[] }[], wanted: number): SheetLayout {
  const page = PAPERS[paper];
  const single = docs.length === 1;

  const measure = (scale: number) => {
    const cardH = CARD.height * scale;
    const gapFace = single ? Math.max(12, cardH * 0.3) : 12;
    const gapRow = Math.max(12, cardH * 0.22);
    const blocks = docs.map((doc) => {
      const faces = doc.portrait.map((portrait) =>
        portrait ? { w: CARD.height * scale, h: CARD.width * scale } : { w: CARD.width * scale, h: CARD.height * scale });
      const gaps = gapFace * (faces.length - 1);
      return single
        ? { faces, w: Math.max(...faces.map((f) => f.w)), h: faces.reduce((sum, f) => sum + f.h, 0) + gaps }
        : { faces, w: faces.reduce((sum, f) => sum + f.w, 0) + gaps, h: Math.max(...faces.map((f) => f.h)) };
    });
    const width = Math.max(...blocks.map((b) => b.w));
    const height = blocks.reduce((sum, b) => sum + b.h, 0) + gapRow * (blocks.length - 1);
    return { blocks, width, height, gapFace, gapRow };
  };

  let scale = wanted;
  let m = measure(scale);
  while ((m.width > page.width - 2 * MARGIN || m.height > page.height - 2 * MARGIN) && scale > 0.3) {
    scale = Math.max(0.3, scale - 0.05);
    m = measure(scale);
  }

  const slots: Slot[] = [];
  let y = (page.height - m.height) / 2;
  m.blocks.forEach((block, doc) => {
    let x = (page.width - block.w) / 2;
    let faceY = y;
    block.faces.forEach((face, f) => {
      if (single) {
        slots.push({ x: (page.width - face.w) / 2, y: faceY, width: face.w, height: face.h, doc, face: f });
        faceY += face.h + m.gapFace;
      } else {
        slots.push({ x, y: y + (block.h - face.h) / 2, width: face.w, height: face.h, doc, face: f });
        x += face.w + m.gapFace;
      }
    });
    y += block.h + m.gapRow;
  });
  return { paper, slots, scale, reduced: scale < wanted - 1e-6 };
}

/** Imagen de una cara (ya recortada) o null si todavía falta. */
export type FaceImage = (CanvasImageSource & { width: number; height: number }) | null;

function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Color de la marca de agua: azul oscuro semitransparente (se lee y deja ver el documento). */
const WATERMARK_COLOR = 'rgba(24, 45, 110, 0.42)';
/** Giro de la marca de agua, en grados (sube hacia la derecha). */
const WATERMARK_ANGLE = -18;

/**
 * Marca de agua en mosaico sobre una cara: filas inclinadas del mismo texto,
 * que cubren toda la cara. Se dibuja dentro del recorte de la cara.
 */
function drawWatermark(ctx: CanvasRenderingContext2D, slot: Slot, text: string, scale: number): void {
  const size = 2.9 * scale; // alto de letra en mm (unos 8 puntos a tamaño real)
  ctx.save();
  ctx.translate(slot.x + slot.width / 2, slot.y + slot.height / 2);
  ctx.rotate((WATERMARK_ANGLE * Math.PI) / 180);
  ctx.font = `700 ${size}px Arial, "Liberation Sans", "Helvetica Neue", sans-serif`;
  ctx.fillStyle = WATERMARK_COLOR;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  const step = ctx.measureText(text).width + size * 2.5; // texto + espacio
  const lineGap = size * 2.6;
  const reach = Math.hypot(slot.width, slot.height) / 2 + step;
  let row = 0;
  for (let y = -reach; y <= reach; y += lineGap, row++) {
    // Cada fila corrida media palabra, como un ladrillo.
    const shift = (row % 2) * (step / 2);
    for (let x = -reach - shift; x <= reach; x += step) ctx.fillText(text, x, y);
  }
  ctx.restore();
}

/**
 * Dibuja la hoja en un lienzo de `pxPerMm` píxeles por milímetro.
 * `image(slot)` da la imagen de cada cara; `missing(slot)` el texto para una
 * que falta (solo en la vista previa). `watermark`: texto de la marca de agua
 * sobre cada cara, o null para no ponerla.
 */
export function drawSheet(
  ctx: CanvasRenderingContext2D,
  pxPerMm: number,
  layout: SheetLayout,
  image: (slot: Slot) => FaceImage,
  missing: (slot: Slot) => string,
  watermark: string | null = null,
): void {
  const page = PAPERS[layout.paper];
  ctx.save();
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, page.width * pxPerMm, page.height * pxPerMm);
  ctx.scale(pxPerMm, pxPerMm);
  const radius = CARD.radius * layout.scale;
  for (const slot of layout.slots) {
    const source = image(slot);
    if (source) {
      // La cara se ajusta a la medida exacta del documento y se le redondean
      // las esquinas como a la tarjeta real (así no se ve la mesa en ellas).
      ctx.save();
      roundedRect(ctx, slot.x, slot.y, slot.width, slot.height, radius);
      ctx.clip();
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(source, slot.x, slot.y, slot.width, slot.height);
      // La marca de agua queda en la misma imagen que la cédula: no se puede quitar.
      if (watermark) drawWatermark(ctx, slot, watermark, layout.scale);
      ctx.restore();
      // Línea fina alrededor, para recortarla con tijeras si hace falta.
      roundedRect(ctx, slot.x, slot.y, slot.width, slot.height, radius);
      ctx.strokeStyle = '#b8bec6';
      ctx.lineWidth = 0.25;
      ctx.stroke();
    } else {
      roundedRect(ctx, slot.x, slot.y, slot.width, slot.height, radius);
      ctx.fillStyle = '#f1f3f6';
      ctx.fill();
      ctx.setLineDash([2, 1.5]);
      ctx.strokeStyle = '#9aa3ae';
      ctx.lineWidth = 0.4;
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#6b7480';
      ctx.font = `600 ${Math.max(3, 4.2 * layout.scale)}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(missing(slot), slot.x + slot.width / 2, slot.y + slot.height / 2);
    }
  }
  ctx.restore();
}

/** "8,56 × 5,4 cm" */
export function cardSizeText(scale: number): string {
  const cm = (mm: number) => (Math.round(mm * scale * 10) / 100).toLocaleString('es-CO', { maximumFractionDigits: 2 });
  return `${cm(CARD.width)} × ${cm(CARD.height)} cm`;
}

/** "23/11/2026" a partir de "2026-11-23" (el valor de un campo de fecha). */
export function formatDate(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : '';
}

/** Texto de la marca de agua: "Copia solo para trámite ante Banco X – 23/11/2026". */
export function watermarkText(entity: string, isoDate: string): string {
  const who = entity.trim().replace(/\s+/g, ' ');
  const date = formatDate(isoDate);
  return `Copia solo para trámite${who ? ` ante ${who}` : ''}${date ? ` – ${date}` : ''}`;
}
