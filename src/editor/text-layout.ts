// Cálculo de líneas de un cuadro de texto (ajuste de línea y alineación).
//
// Este mismo cálculo lo usan la vista del editor y la exportación al PDF, con
// la misma medición (la fuente de pdf-lib que se incrusta). Por eso los saltos
// de línea quedan en los mismos lugares en pantalla y en el archivo.
//
// Reglas (parecidas a un procesador de texto):
// - Un Enter escrito por la usuaria siempre empieza una línea nueva.
// - Las líneas se cortan en los espacios. Los espacios del final de una línea
//   no ocupan lugar (no corren el texto alineado a la derecha o al centro).
// - Una palabra que no cabe en lo que queda de la línea pasa a la siguiente.
//   Si ni siquiera cabe en una línea vacía, se parte letra por letra.
// - Justificado: el espacio sobrante se reparte entre las palabras. La última
//   línea de cada párrafo queda alineada a la izquierda.

import type { TextMeasure } from '../lib/text-marks';

export type TextAlign = 'left' | 'center' | 'right' | 'justify';

export interface LayoutSegment {
  text: string;
  /** Distancia desde el borde izquierdo del cuadro, en puntos. */
  x: number;
}

export interface LayoutLine {
  /** Un solo trozo, o una palabra por trozo cuando el texto va justificado. */
  segments: LayoutSegment[];
  /** Texto completo de la línea (para comparar y para pruebas). */
  text: string;
}

export interface TextLayout {
  /** Ancho del cuadro, en puntos. */
  width: number;
  lines: LayoutLine[];
}

export interface LayoutOptions {
  text: string;
  size: number;
  align: TextAlign;
  /** Ancho del cuadro; null = cuadro tan ancho como su línea más larga (sin ajuste). */
  maxWidth: number | null;
  measure: TextMeasure;
}

/** Tolerancia para errores de redondeo al comparar anchos. */
const EPSILON = 0.001;

interface Token {
  text: string;
  space: boolean;
}

interface RawLine {
  tokens: Token[];
  /** Última línea de un párrafo (después viene un Enter o el final). */
  last: boolean;
}

function tokenize(paragraph: string): Token[] {
  const tokens: Token[] = [];
  for (const match of paragraph.matchAll(/( +)|([^ ]+)/g)) {
    tokens.push({ text: match[0], space: match[1] !== undefined });
  }
  return tokens;
}

/** Quita los espacios del final de la línea (no ocupan lugar). */
function trimEnd(tokens: Token[]): Token[] {
  let end = tokens.length;
  while (end > 0 && tokens[end - 1].space) end--;
  return tokens.slice(0, end);
}

/** Cuántas letras del comienzo de `word` caben en `room` (al menos una si `atLeastOne`). */
function fittingPrefix(word: string[], room: number, size: number, measure: TextMeasure, atLeastOne: boolean): number {
  let low = 0;
  let high = word.length;
  // Búsqueda binaria: el ancho crece con cada letra agregada.
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (measure(word.slice(0, mid).join(''), size) <= room + EPSILON) low = mid;
    else high = mid - 1;
  }
  return atLeastOne ? Math.max(1, low) : low;
}

function wrapParagraph(paragraph: string, options: LayoutOptions): RawLine[] {
  const { size, measure } = options;
  const tokens = tokenize(paragraph);
  if (options.maxWidth === null) return [{ tokens, last: true }];
  const maxWidth = options.maxWidth;

  const lines: RawLine[] = [];
  let current: Token[] = [];
  let width = 0;
  let hasWord = false;
  let pendingSpaces: Token[] = [];

  const flush = () => {
    lines.push({ tokens: trimEnd(current), last: false });
    current = [];
    width = 0;
    hasWord = false;
    pendingSpaces = [];
  };

  for (const token of tokens) {
    if (token.space) {
      if (!hasWord && lines.length === 0) {
        // Espacios al comienzo del párrafo: se respetan (sangría escrita a mano).
        current.push(token);
        width += measure(token.text, size);
      } else {
        pendingSpaces.push(token);
      }
      continue;
    }

    let rest = Array.from(token.text);
    while (rest.length > 0) {
      const word = rest.join('');
      const wordWidth = measure(word, size);
      if (hasWord) {
        const spaceWidth = pendingSpaces.reduce((sum, space) => sum + measure(space.text, size), 0);
        if (width + spaceWidth + wordWidth <= maxWidth + EPSILON) {
          current.push(...pendingSpaces, { text: word, space: false });
          width += spaceWidth + wordWidth;
          pendingSpaces = [];
          rest = [];
        } else {
          // No cabe en lo que queda: pasa a la línea siguiente.
          flush();
        }
        continue;
      }
      // Línea sin palabras todavía.
      if (width + wordWidth <= maxWidth + EPSILON) {
        current.push({ text: word, space: false });
        width += wordWidth;
        hasWord = true;
        pendingSpaces = [];
        rest = [];
        continue;
      }
      // La palabra no cabe ni en una línea vacía: se parte letra por letra.
      const fit = fittingPrefix(rest, maxWidth - width, size, measure, current.length === 0);
      if (fit === 0) {
        // Ni una letra cabe después de la sangría: la sangría queda sola en su línea.
        flush();
        continue;
      }
      current.push({ text: rest.slice(0, fit).join(''), space: false });
      rest = rest.slice(fit);
      flush();
    }
  }
  lines.push({ tokens: trimEnd(current), last: true });
  return lines;
}

/** Calcula las líneas y la posición de cada trozo de texto dentro del cuadro. */
export function layoutText(options: LayoutOptions): TextLayout {
  const { size, measure, align } = options;
  const raw = options.text.split('\n').flatMap((paragraph) => wrapParagraph(paragraph, options));
  const widthOf = (tokens: Token[]) => tokens.reduce((sum, token) => sum + measure(token.text, size), 0);
  const natural = raw.map((line) => widthOf(line.tokens));
  const boxWidth = options.maxWidth ?? Math.max(0, ...natural);

  const lines = raw.map((line, index): LayoutLine => {
    const text = line.tokens.map((token) => token.text).join('');
    const lineWidth = natural[index];
    const words = line.tokens.filter((token) => !token.space);
    const gaps = line.tokens.filter((token, i) => token.space && i > 0 && line.tokens.slice(0, i).some((t) => !t.space)).length;

    if (align === 'justify' && !line.last && words.length > 1 && gaps > 0 && options.maxWidth !== null) {
      // Una palabra por trozo; el espacio sobrante se reparte entre los huecos.
      const extra = (boxWidth - lineWidth) / gaps;
      const segments: LayoutSegment[] = [];
      let x = 0;
      let seenWord = false;
      for (const token of line.tokens) {
        if (token.space) {
          x += measure(token.text, size) + (seenWord ? extra : 0);
        } else {
          segments.push({ text: token.text, x });
          x += measure(token.text, size);
          seenWord = true;
        }
      }
      return { segments, text };
    }

    const effectiveAlign = align === 'justify' ? 'left' : align;
    const offset =
      effectiveAlign === 'center' ? (boxWidth - lineWidth) / 2 : effectiveAlign === 'right' ? boxWidth - lineWidth : 0;
    return { segments: text === '' ? [] : [{ text, x: Math.max(0, offset) }], text };
  });

  return { width: boxWidth, lines };
}

/** Ancho mínimo de un cuadro: el de la letra más ancha del texto (siempre cabe al menos una). */
export function minimumWidth(text: string, size: number, measure: TextMeasure): number {
  const letters = new Set(Array.from(text).filter((char) => char !== '\n' && char !== ' '));
  if (letters.size === 0) letters.add('M');
  let widest = 0;
  for (const letter of letters) widest = Math.max(widest, measure(letter, size));
  return widest;
}
