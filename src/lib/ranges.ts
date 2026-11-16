// Interpreta rangos de páginas escritos por la usuaria, por ejemplo "1-3, 5, 8-10".

import { FriendlyError } from './errors';

/** Rango de páginas, numeradas desde 1, con ambos extremos incluidos. */
export interface PageRange {
  start: number;
  end: number;
}

const EXAMPLE = 'Por ejemplo: 1-3, 5, 8-10.';

/** Convierte el texto en rangos. Lanza un FriendlyError claro si algo no es válido. */
export function parseRanges(text: string, pageCount: number): PageRange[] {
  const tokens = text
    .split(/[,;\n]+/)
    .map((t) => t.trim())
    .filter(Boolean);
  if (tokens.length === 0) {
    throw new FriendlyError(`Escribe al menos una página o un rango. ${EXAMPLE}`);
  }

  const exists = (n: number) => {
    if (n < 1 || n > pageCount) {
      throw new FriendlyError(
        `La página ${n} no existe: este PDF tiene ${pageCount} ${pageCount === 1 ? 'página' : 'páginas'}.`,
      );
    }
  };

  return tokens.map((token) => {
    const match = /^(\d+)(?:\s*[-–—]\s*(\d+))?$/.exec(token);
    if (!match) {
      throw new FriendlyError(`"${token}" no es un rango válido. Usa números, comas y guiones. ${EXAMPLE}`);
    }
    const start = Number(match[1]);
    const end = match[2] === undefined ? start : Number(match[2]);
    exists(start);
    exists(end);
    if (start > end) {
      throw new FriendlyError(
        `El rango "${token}" está al revés: el primer número debe ser menor que el segundo (${end}-${start}).`,
      );
    }
    return { start, end };
  });
}

/** Lista de páginas de los rangos, en el orden escrito y sin repetir. */
export function rangesToPages(ranges: PageRange[]): number[] {
  const seen = new Set<number>();
  const pages: number[] = [];
  for (const { start, end } of ranges) {
    for (let n = start; n <= end; n++) {
      if (!seen.has(n)) {
        seen.add(n);
        pages.push(n);
      }
    }
  }
  return pages;
}

/** Convierte páginas ordenadas en texto compacto: [1,2,3,5] → "1-3, 5". */
export function pagesToText(pages: number[]): string {
  const sorted = [...pages].sort((a, b) => a - b);
  const parts: string[] = [];
  for (let i = 0; i < sorted.length; i++) {
    const start = sorted[i];
    while (i + 1 < sorted.length && sorted[i + 1] === sorted[i] + 1) i++;
    parts.push(start === sorted[i] ? `${start}` : `${start}-${sorted[i]}`);
  }
  return parts.join(', ');
}
