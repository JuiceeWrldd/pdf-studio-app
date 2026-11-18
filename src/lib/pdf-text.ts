// Lectura del texto de un PDF con pdf.js, ordenado en líneas como se ve en la
// página (también en páginas rotadas). Lo usan "PDF a texto" y "Comparar PDF".
// Todo ocurre en memoria; el texto no se guarda en ningún lado.

import type { PDFDocumentProxy } from 'pdfjs-dist';

/** Recuadro en fracciones del ancho y alto de la página tal como se ve. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Word {
  text: string;
  /** Página, numerada desde 1. */
  page: number;
  box: Box;
}

export interface TextLine {
  text: string;
  /** Tamaño de letra en puntos. */
  size: number;
  /** Posición de la línea base y del comienzo, en puntos (página tal como se ve). */
  x: number;
  y: number;
  /** Palabras con su ubicación (solo si se pidieron). */
  words?: Word[];
}

export interface PageText {
  number: number;
  /** Tamaño de la página tal como se ve, en puntos. */
  width: number;
  height: number;
  lines: TextLine[];
  /** Cantidad de letras (sin espacios). 0 = página sin texto, por ejemplo escaneada. */
  chars: number;
}

interface Piece {
  str: string;
  /** Origen de la línea base y dirección del texto en la orientación de lectura. */
  ox: number;
  oy: number;
  dx: number;
  dy: number;
  /** Origen y dirección en el PDF (para ubicar las palabras en la página que se ve). */
  e: number;
  f: number;
  ux: number;
  uy: number;
  /** Ancho y alto de letra en puntos. */
  width: number;
  size: number;
  /** Familia genérica de la fuente ('serif', 'sans-serif', 'monospace'), para medir letras. */
  family: string;
  horizontal: boolean;
}

interface Viewport {
  width: number;
  height: number;
  convertToViewportPoint(x: number, y: number): number[];
}

/** Lee el texto de una página. */
export async function readPageText(
  doc: PDFDocumentProxy,
  pageNumber: number,
  options: { words?: boolean } = {},
): Promise<PageText> {
  const page = await doc.getPage(pageNumber);
  const viewport = page.getViewport({ scale: 1 }) as unknown as Viewport;
  const content = await page.getTextContent();
  const raw: { str: string; e: number; f: number; ux: number; uy: number; width: number; size: number; family: string }[] = [];
  const styles = (content as unknown as { styles?: Record<string, { fontFamily?: string }> }).styles ?? {};
  // Dirección principal del texto (en una página girada con /Rotate o en un
  // escaneo de lado, el texto puede ir hacia arriba o hacia abajo).
  const votes = [0, 0, 0, 0];
  for (const item of content.items) {
    if (!('str' in item) || !item.str || !item.str.trim()) continue;
    const [a, b, c, d, e, f] = item.transform as number[];
    const scaleX = Math.hypot(a, b);
    const size = Math.hypot(c, d) || scaleX;
    if (!size) continue;
    const ux = scaleX ? a / scaleX : 1;
    const uy = scaleX ? b / scaleX : 0;
    const family = styles[(item as { fontName?: string }).fontName ?? '']?.fontFamily ?? 'sans-serif';
    raw.push({ str: item.str, e, f, ux, uy, width: Math.max(0, item.width || 0), size, family });
    const quadrant = ((Math.round(Math.atan2(uy, ux) / (Math.PI / 2)) % 4) + 4) % 4;
    votes[quadrant] += item.str.length;
  }
  const readingTurn = votes.indexOf(Math.max(...votes)) * 90;
  // Las líneas se arman en la orientación en que el texto se lee de izquierda
  // a derecha; las palabras se ubican en la página tal como se ve.
  const reading = page.getViewport({ scale: 1, rotation: readingTurn }) as unknown as Viewport;
  const pieces: Piece[] = raw.map((r) => {
    const [ox, oy] = reading.convertToViewportPoint(r.e, r.f);
    const [px, py] = reading.convertToViewportPoint(r.e + r.ux, r.f + r.uy);
    const dx = px - ox;
    const dy = py - oy;
    return { ...r, ox, oy, dx, dy, horizontal: Math.abs(dx) >= Math.abs(dy) && dx > 0 };
  });
  page.cleanup();

  const lines = groupLines(pieces).map((group) =>
    buildLine(group, pageNumber, viewport, Boolean(options.words)));
  let chars = 0;
  for (const line of lines) chars += line.text.replace(/\s+/g, '').length;
  return { number: pageNumber, width: viewport.width, height: viewport.height, lines, chars };
}

/** Lee varias páginas cediendo el control entre una y otra. */
export async function readDocumentText(
  doc: PDFDocumentProxy,
  pages: number[],
  options: { words?: boolean; onProgress?: (fraction: number) => void } = {},
): Promise<PageText[]> {
  const result: PageText[] = [];
  for (let i = 0; i < pages.length; i++) {
    result.push(await readPageText(doc, pages[i], options));
    options.onProgress?.((i + 1) / pages.length);
    if (i % 4 === 3) await new Promise((resolve) => setTimeout(resolve, 0));
  }
  return result;
}

/**
 * Agrupa los trozos de texto en líneas: misma línea base (con tolerancia) y de
 * izquierda a derecha. El texto vertical o girado queda en líneas propias.
 */
function groupLines(pieces: Piece[]): Piece[][] {
  const flat = pieces.filter((p) => p.horizontal);
  const others = pieces.filter((p) => !p.horizontal);
  flat.sort((p, q) => p.oy - q.oy || p.ox - q.ox);
  const lines: Piece[][] = [];
  let current: Piece[] = [];
  let baseline = 0;
  let size = 0;
  for (const piece of flat) {
    if (current.length && Math.abs(piece.oy - baseline) <= 0.45 * Math.min(size, piece.size)) {
      current.push(piece);
      size = Math.max(size, piece.size);
    } else {
      if (current.length) lines.push(current);
      current = [piece];
      baseline = piece.oy;
      size = piece.size;
    }
  }
  if (current.length) lines.push(current);
  for (const line of lines) line.sort((p, q) => p.ox - q.ox);
  for (const piece of others) lines.push([piece]);
  // Orden de lectura: de arriba abajo.
  lines.sort((p, q) => p[0].oy - q[0].oy || p[0].ox - q[0].ox);
  return lines;
}

/** Recuadro (en fracciones de la página que se ve) de las letras [from, to) de un trozo. */
function pieceBox(piece: Piece, from: number, to: number, viewport: Viewport): Box {
  const s0 = piece.width * advance(piece, from);
  const s1 = piece.width * advance(piece, to);
  // En el PDF el eje Y va hacia arriba: la perpendicular "hacia arriba de la letra" es (-uy, ux).
  const nx = -piece.uy;
  const ny = piece.ux;
  const xs: number[] = [];
  const ys: number[] = [];
  for (const s of [s0, s1]) {
    for (const t of [-0.25, 0.9]) {
      const [x, y] = viewport.convertToViewportPoint(
        piece.e + piece.ux * s + nx * t * piece.size,
        piece.f + piece.uy * s + ny * t * piece.size,
      );
      xs.push(x);
      ys.push(y);
    }
  }
  const x0 = Math.min(...xs);
  const y0 = Math.min(...ys);
  return {
    x: x0 / viewport.width,
    y: y0 / viewport.height,
    w: (Math.max(...xs) - x0) / viewport.width,
    h: (Math.max(...ys) - y0) / viewport.height,
  };
}

let measurer: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null | undefined;

/**
 * Fracción del ancho del trozo que ocupan sus primeras `index` letras. pdf.js
 * no da el ancho de cada letra: se mide con una fuente parecida del sistema
 * (si no se puede, se supone que todas las letras miden lo mismo).
 */
function advance(piece: Piece, index: number): number {
  const length = piece.str.length;
  if (!length || index <= 0) return 0;
  if (index >= length) return 1;
  if (measurer === undefined) {
    try {
      measurer = typeof OffscreenCanvas !== 'undefined'
        ? new OffscreenCanvas(1, 1).getContext('2d')
        : document.createElement('canvas').getContext('2d');
    } catch {
      measurer = null;
    }
  }
  if (measurer) {
    const family = /^(serif|sans-serif|monospace)$/.test(piece.family) ? piece.family : 'sans-serif';
    measurer.font = `100px ${family}`;
    const total = measurer.measureText(piece.str).width;
    if (total > 0) return measurer.measureText(piece.str.slice(0, index)).width / total;
  }
  return index / length;
}

function union(a: Box, b: Box): Box {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}

function buildLine(group: Piece[], pageNumber: number, viewport: Viewport, withWords: boolean): TextLine {
  // Se arma el texto de la línea recordando de qué trozo viene cada letra.
  let text = '';
  const owner: number[] = [];
  const offset: number[] = [];
  let lastEnd = -Infinity;
  for (let i = 0; i < group.length; i++) {
    const piece = group[i];
    if (i > 0) {
      const gap = piece.ox - lastEnd;
      const needsSpace = gap > 0.18 * piece.size && !/\s$/.test(text) && !/^\s/.test(piece.str);
      // Trozos que se montan casi enteros encima del anterior: texto duplicado
      // para simular negrita. Se omiten.
      if (gap < -0.6 * piece.width && group[i - 1].str === piece.str) continue;
      if (needsSpace) {
        text += ' ';
        owner.push(-1);
        offset.push(0);
      }
    }
    for (let k = 0; k < piece.str.length; k++) {
      owner.push(i);
      offset.push(k);
    }
    text += piece.str;
    lastEnd = Math.max(lastEnd, piece.ox + piece.dx * piece.width);
  }

  const first = group[0];
  const line: TextLine = {
    text: text.replace(/\s+/g, ' ').trim(),
    size: Math.max(...group.map((p) => p.size)),
    x: first.ox,
    y: first.oy,
  };

  if (withWords) {
    const words: Word[] = [];
    for (const match of text.matchAll(/\S+/g)) {
      const start = match.index ?? 0;
      const end = start + match[0].length;
      let box: Box | undefined;
      let k = start;
      while (k < end) {
        const piece = owner[k];
        let stop = k;
        while (stop < end && owner[stop] === piece) stop++;
        if (piece >= 0) {
          const part = pieceBox(group[piece], offset[k], offset[stop - 1] + 1, viewport);
          box = box ? union(box, part) : part;
        }
        k = stop;
      }
      if (box) words.push({ text: match[0], page: pageNumber, box });
    }
    line.words = words;
  }
  return line;
}
