// Texto sobre páginas (marca de agua, números de página, texto del editor).
//
// Las posiciones se expresan en "coordenadas visuales": puntos PDF medidos
// desde la esquina superior izquierda de la página TAL COMO SE VE (ya rotada),
// con el eje Y hacia abajo. Así el mismo cálculo sirve para:
//   - la vista previa y los modos que convierten la página en imagen (canvas), y
//   - el PDF final (se dibuja con pdf-lib, convirtiendo a coordenadas del PDF
//     y teniendo en cuenta la rotación de la página).
//
// Las fuentes son archivos TTF incluidos en la app (licencias libres). Todas
// soportan tildes, ñ, ¿ y ¡. Se incrustan en el PDF con @pdf-lib/fontkit.

import courierBoldUrl from '@expo-google-fonts/courier-prime/700Bold/CourierPrime_700Bold.ttf?url';
import courierUrl from '@expo-google-fonts/courier-prime/400Regular/CourierPrime_400Regular.ttf?url';
import serifUrl from '@expo-google-fonts/pt-serif/400Regular/PTSerif_400Regular.ttf?url';
import serifBoldUrl from '@expo-google-fonts/pt-serif/700Bold/PTSerif_700Bold.ttf?url';
import { degrees, PDFDocument, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import { standardFontUrl } from 'app-platform';
import { FriendlyError } from './errors';
import { SUBSET_BY_FAMILY } from './font-subset';

export type FontFamily = 'sans' | 'serif' | 'mono';

/** Fuentes disponibles. `css` es el nombre con el que se registran en la página. */
export const FONT_FAMILIES: { id: FontFamily; label: string; css: string; regular: string; bold: string }[] = [
  // Liberation Sans 2.1.5 (SIL OFL): la misma copia que usa pdf.js (ver scripts/copy-pdfjs-assets.mjs).
  { id: 'sans', label: 'Sencilla', css: 'PDF Studio Sans', regular: standardFontUrl('LiberationSans-Regular.ttf'), bold: standardFontUrl('LiberationSans-Bold.ttf') },
  { id: 'serif', label: 'Clásica', css: 'PDF Studio Serif', regular: serifUrl, bold: serifBoldUrl }, // PT Serif
  { id: 'mono', label: 'Máquina de escribir', css: 'PDF Studio Mono', regular: courierUrl, bold: courierBoldUrl }, // Courier Prime
];

/** Distancia de la línea base al centro vertical de las letras, en proporción al tamaño. */
const CENTER_OFFSET = 0.35;

export interface TextMark {
  text: string;
  /** Punto de anclaje en coordenadas visuales (puntos PDF). */
  x: number;
  y: number;
  /** Cómo se alinea el texto respecto al punto de anclaje. */
  align: 'left' | 'center' | 'right';
  /** Tamaño de letra en puntos. */
  size: number;
  /** Giro en grados, en sentido contrario al reloj tal como se ve. */
  angle: number;
  bold?: boolean;
  /** Fuente; por defecto la sencilla. */
  family?: FontFamily;
}

export interface MarkStyle {
  /** Color en formato #rrggbb. */
  color: string;
  /** Opacidad entre 0 y 1. */
  opacity: number;
}

// --- Fuentes -----------------------------------------------------------------

type FontBytes = Record<FontFamily, { regular: ArrayBuffer; bold: ArrayBuffer }>;

let fontBytes: Promise<FontBytes> | undefined;

// fontkit (para incrustar fuentes TTF con pdf-lib) es grande: se carga solo
// cuando se necesita una fuente, no al abrir la app ni la herramienta.
type Fontkit = Parameters<PDFDocument['registerFontkit']>[0];
let fontkitModule: Promise<Fontkit> | undefined;

function loadFontkit(): Promise<Fontkit> {
  fontkitModule ??= import('@pdf-lib/fontkit').then((module) => module.default);
  fontkitModule.catch(() => (fontkitModule = undefined));
  return fontkitModule;
}

async function fetchFont(url: string): Promise<ArrayBuffer> {
  const response = await fetch(url);
  if (!response.ok) throw new Error('font');
  return response.arrayBuffer();
}

/** Carga las fuentes desde la propia app (una sola vez) y las registra en la página. */
export function loadFonts(): Promise<FontBytes> {
  fontBytes ??= (async () => {
    const result = {} as FontBytes;
    const fontkit = await loadFontkit();
    await Promise.all(
      FONT_FAMILIES.map(async (family) => {
        const [regular, bold] = await Promise.all([fetchFont(family.regular), fetchFont(family.bold)]);
        result[family.id] = { regular, bold };
        // Se entregan copias al navegador para dibujar en pantalla con la misma fuente.
        const faces = [
          new FontFace(family.css, regular.slice(0), { weight: '400' }),
          new FontFace(family.css, bold.slice(0), { weight: '700' }),
        ];
        for (const face of faces) document.fonts.add(await face.load());
      }),
    );
    await buildMeasures(result, fontkit);
    return result;
  })();
  fontBytes.catch(() => (fontBytes = undefined));
  return fontBytes.catch(() => {
    throw new FriendlyError('No se pudieron cargar las fuentes de la app. Recarga la página (tecla F5) e inténtalo de nuevo.');
  });
}

export function cssFamily(family: FontFamily = 'sans'): string {
  const found = FONT_FAMILIES.find((f) => f.id === family) ?? FONT_FAMILIES[0];
  return `"${found.css}", Arial, sans-serif`;
}

export interface EmbeddedFonts {
  regular: PDFFont;
  bold: PDFFont;
}

const embedded = new WeakMap<PDFDocument, Map<string, PDFFont>>();

/**
 * Incrusta una fuente en el documento. Si la fuente lo permite, solo con los
 * caracteres que se usen (ver font-subset.ts). Si se pide dos veces la misma
 * para el mismo documento, se reutiliza.
 */
export async function embedFonts(doc: PDFDocument, needBold = true, family: FontFamily = 'sans'): Promise<EmbeddedFonts> {
  const bytes = (await loadFonts())[family];
  let cache = embedded.get(doc);
  if (!cache) {
    doc.registerFontkit(await loadFontkit());
    cache = new Map();
    embedded.set(doc, cache);
  }
  const get = async (weight: 'regular' | 'bold') => {
    const key = `${family}-${weight}`;
    let font = cache.get(key);
    if (!font) {
      font = await doc.embedFont(bytes[weight], { subset: SUBSET_BY_FAMILY[family] });
      cache.set(key, font);
    }
    return font;
  };
  const regular = await get('regular');
  return { regular, bold: needBold ? await get('bold') : regular };
}

/**
 * Incrusta la fuente Sencilla (Liberation Sans) COMPLETA, con todas sus letras.
 * Se usa en formularios: quien llene el PDF después en otro programa puede
 * escribir cualquier letra, no solo las que ya estaban.
 */
export async function embedFullSans(doc: PDFDocument): Promise<PDFFont> {
  const bytes = (await loadFonts()).sans.regular;
  doc.registerFontkit(await loadFontkit());
  return doc.embedFont(bytes, { subset: false });
}

// --- Medición con la misma fuente del PDF ------------------------------------
//
// Para que el editor corte las líneas exactamente donde quedarán en el PDF, el
// ancho de cada palabra se mide con pdf-lib y la MISMA fuente (mismo archivo y
// misma forma de incrustarla) que se usa al generar el PDF. Esta medición la
// usan tanto la vista del editor como la exportación.

/** Ancho de un texto en puntos, para un tamaño de letra dado. */
export type TextMeasure = (text: string, size: number) => number;

const measures = new Map<string, TextMeasure>();

async function buildMeasures(bytes: FontBytes, fontkit: Fontkit): Promise<void> {
  if (measures.size > 0) return;
  // Documento de trabajo que nunca se guarda: solo sirve para medir.
  const scratch = await PDFDocument.create();
  scratch.registerFontkit(fontkit);
  for (const family of FONT_FAMILIES) {
    for (const weight of ['regular', 'bold'] as const) {
      const font = await scratch.embedFont(bytes[family.id][weight], { subset: SUBSET_BY_FAMILY[family.id] });
      // El ancho es proporcional al tamaño: se guarda el de tamaño 1.
      const cache = new Map<string, number>();
      measures.set(`${family.id}-${weight}`, (text, size) => {
        let unit = cache.get(text);
        if (unit === undefined) {
          unit = font.widthOfTextAtSize(text, 1);
          if (cache.size > 50_000) cache.clear();
          cache.set(text, unit);
        }
        return unit * size;
      });
    }
  }
}

/** Medición de una fuente. Requiere haber esperado antes a loadFonts(). */
export function textMeasure(family: FontFamily, bold: boolean): TextMeasure {
  const measure = measures.get(`${family}-${bold ? 'bold' : 'regular'}`);
  if (!measure) throw new Error('Las fuentes todavía no están cargadas.');
  return measure;
}

// --- Medición aproximada (canvas), para marca de agua --------------------------

let measurer: CanvasRenderingContext2D | undefined;

function canvasFont(size: number, bold?: boolean, family?: FontFamily): string {
  return `${bold ? 700 : 400} ${size}px ${cssFamily(family)}`;
}

function getMeasurer(): CanvasRenderingContext2D {
  measurer ??= document.createElement('canvas').getContext('2d')!;
  return measurer;
}

/** Ancho del texto en puntos. Requiere haber llamado antes a loadFonts(). */
export function measureText(text: string, size: number, bold?: boolean, family?: FontFamily): number {
  const ctx = getMeasurer();
  ctx.font = canvasFont(100, bold, family);
  return (ctx.measureText(text).width * size) / 100;
}

/**
 * Distancia desde el borde superior de un renglón hasta la línea base del
 * texto, en proporción al tamaño de letra, tal como lo acomoda el navegador
 * para un renglón de alto `lineHeight`. Permite que el texto quede en el PDF
 * exactamente donde se ve en pantalla.
 */
export function baselineOffset(family: FontFamily, bold: boolean, lineHeight: number): number {
  const ctx = getMeasurer();
  ctx.font = canvasFont(100, bold, family);
  const metrics = ctx.measureText('Hg');
  const ascent = metrics.fontBoundingBoxAscent / 100;
  const descent = metrics.fontBoundingBoxDescent / 100;
  return (lineHeight - (ascent + descent)) / 2 + ascent;
}

/** Convierte "arriba de la línea base" en la coordenada `y` que usa TextMark. */
export function markYFromBaseline(baselineY: number, size: number): number {
  return baselineY - CENTER_OFFSET * size;
}

// --- Geometría de la página --------------------------------------------------

export interface PageBox {
  /** Tamaño de la página tal como se ve (ya rotada), en puntos. */
  width: number;
  height: number;
}

/** Tamaño visual de una página de pdf-lib. */
export function visualSize(page: PDFPage): PageBox {
  const box = page.getCropBox();
  const turned = normalizeAngle(page.getRotation().angle) % 180 !== 0;
  return turned ? { width: box.height, height: box.width } : { width: box.width, height: box.height };
}

export function normalizeAngle(angle: number): number {
  return ((Math.round(angle / 90) * 90) % 360 + 360) % 360;
}

/** Convierte un punto visual (Y hacia abajo) a coordenadas del PDF. */
export function visualToPdf(page: PDFPage, vx: number, vy: number): { x: number; y: number } {
  const box = page.getCropBox();
  const { width: w, height: h } = box;
  let x: number;
  let y: number;
  switch (normalizeAngle(page.getRotation().angle)) {
    case 90:
      x = vy;
      y = vx;
      break;
    case 180:
      x = w - vx;
      y = vy;
      break;
    case 270:
      x = w - vy;
      y = h - vx;
      break;
    default:
      x = vx;
      y = h - vy;
  }
  return { x: box.x + x, y: box.y + y };
}

/** Lo contrario de visualToPdf: un punto del PDF a coordenadas visuales (Y hacia abajo). */
export function pdfToVisual(page: PDFPage, px: number, py: number): { x: number; y: number } {
  const box = page.getCropBox();
  const { width: w, height: h } = box;
  const x = px - box.x;
  const y = py - box.y;
  switch (normalizeAngle(page.getRotation().angle)) {
    case 90:
      return { x: y, y: x };
    case 180:
      return { x: w - x, y };
    case 270:
      return { x: h - y, y: w - x };
    default:
      return { x, y: h - y };
  }
}

export function hexToRgb(hex: string): [number, number, number] {
  const match = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!match) return [0, 0, 0];
  return [parseInt(match[1], 16) / 255, parseInt(match[2], 16) / 255, parseInt(match[3], 16) / 255];
}

// --- Dibujo ------------------------------------------------------------------

/** Dibuja las marcas en una página con pdf-lib (texto real, seleccionable). */
export function drawMarksOnPage(page: PDFPage, fonts: EmbeddedFonts, marks: TextMark[], style: MarkStyle): void {
  const [r, g, b] = hexToRgb(style.color);
  const pageTurn = normalizeAngle(page.getRotation().angle);
  for (const mark of marks) {
    const font = mark.bold ? fonts.bold : fonts.regular;
    const width = font.widthOfTextAtSize(mark.text, mark.size);
    // La página se muestra girada; para que el texto se vea con el ángulo
    // pedido hay que sumarle ese giro.
    const theta = ((mark.angle + pageTurn) * Math.PI) / 180;
    const along = mark.align === 'center' ? -width / 2 : mark.align === 'right' ? -width : 0;
    const down = -CENTER_OFFSET * mark.size;
    const anchor = visualToPdf(page, mark.x, mark.y);
    page.drawText(mark.text, {
      x: anchor.x + along * Math.cos(theta) - down * Math.sin(theta),
      y: anchor.y + along * Math.sin(theta) + down * Math.cos(theta),
      size: mark.size,
      font,
      color: rgb(r, g, b),
      opacity: style.opacity,
      rotate: degrees(mark.angle + pageTurn),
    });
  }
}

/**
 * Dibuja las mismas marcas en un canvas. `scale` son los píxeles del canvas
 * por cada punto PDF.
 */
export function drawMarksOnCanvas(
  ctx: CanvasRenderingContext2D,
  scale: number,
  marks: TextMark[],
  style: MarkStyle,
): void {
  ctx.save();
  ctx.globalAlpha = style.opacity;
  ctx.fillStyle = style.color;
  ctx.textBaseline = 'alphabetic';
  for (const mark of marks) {
    ctx.save();
    ctx.translate(mark.x * scale, mark.y * scale);
    ctx.rotate((-mark.angle * Math.PI) / 180);
    ctx.font = canvasFont(mark.size * scale, mark.bold, mark.family);
    ctx.textAlign = mark.align;
    ctx.fillText(mark.text, 0, CENTER_OFFSET * mark.size * scale);
    ctx.restore();
  }
  ctx.restore();
}
