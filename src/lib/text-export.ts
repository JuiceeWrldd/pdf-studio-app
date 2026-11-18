// Convierte el texto leído de un PDF (pdf-text.ts) en texto plano o Markdown.
// Funciones puras: no tocan la página ni guardan nada.

import type { PageText, TextLine } from './pdf-text';

export interface ExportOptions {
  /** Marcar dónde empieza cada página. */
  pageMarkers: boolean;
}

const BULLET = /^[•◦▪▫●○■□‣⁃∙·\-–—*]\s+/;
const NUMBERED = /^(\d{1,3}|[a-zA-Z])[.)]\s+/;
const EMPTY_PAGE = '(Esta página no tiene texto. Puede ser una imagen o una página escaneada.)';

/** Tamaño de letra más usado (por cantidad de letras): el del texto normal. */
export function bodySize(pages: PageText[]): number {
  const weight = new Map<number, number>();
  for (const page of pages) {
    for (const line of page.lines) {
      const key = Math.round(line.size * 2) / 2;
      weight.set(key, (weight.get(key) ?? 0) + line.text.length);
    }
  }
  let best = 0;
  let bestWeight = -1;
  for (const [size, w] of weight) {
    if (w > bestWeight) {
      best = size;
      bestWeight = w;
    }
  }
  return best || 11;
}

/** Hay un espacio de párrafo entre dos líneas seguidas de la misma página. */
function paragraphBreak(prev: TextLine, next: TextLine): boolean {
  const gap = next.y - prev.y;
  const size = Math.max(prev.size, next.size);
  // Un cambio de tamaño de letra (título y texto) también separa.
  if (Math.abs(prev.size - next.size) > 0.15 * size) return true;
  return gap > 1.75 * size || gap < -0.5 * size;
}

/** Texto plano: las líneas como en la página, con una línea vacía entre párrafos. */
export function toPlainText(pages: PageText[], options: ExportOptions): string {
  const blocks: string[] = [];
  for (const page of pages) {
    const out: string[] = [];
    if (options.pageMarkers) out.push(`--- Página ${page.number} ---`, '');
    if (!page.lines.length) {
      if (options.pageMarkers) out.push(EMPTY_PAGE);
    } else {
      page.lines.forEach((line, i) => {
        if (i > 0 && paragraphBreak(page.lines[i - 1], line)) out.push('');
        out.push(line.text);
      });
    }
    if (out.length) blocks.push(out.join('\n'));
  }
  return blocks.join('\n\n').trim() + '\n';
}

/** Escapa los caracteres que Markdown interpretaría como formato. */
function escapeInline(text: string): string {
  return text.replace(/([\\`*_[\]<>|])/g, '\\$1');
}

function escapeStart(text: string): string {
  return text
    .replace(/^(#{1,6}\s)/, '\\$1')
    .replace(/^>/, '\\>')
    .replace(/^([+-]\s)/, '\\$1')
    .replace(/^(\d+)([.)]\s)/, '$1\\$2')
    .replace(/^(={3,}|-{3,})$/, '\\$1');
}

/** Une las líneas de un párrafo, juntando las palabras cortadas con guion al final de línea. */
function joinLines(lines: string[]): string {
  let text = '';
  for (const line of lines) {
    if (!text) text = line;
    else if (/\p{L}-$/u.test(text) && /^\p{Ll}/u.test(line)) text = text.slice(0, -1) + line;
    else text += ' ' + line;
  }
  return text;
}

/**
 * Markdown: títulos según el tamaño de letra (los tres tamaños más grandes que
 * el texto normal pasan a #, ## y ###), párrafos unidos y listas con viñetas.
 */
export function toMarkdown(pages: PageText[], options: ExportOptions): string {
  const body = bodySize(pages);
  const headingSizes = new Set<number>();
  for (const page of pages) {
    for (const line of page.lines) {
      if (line.size >= body * 1.18 && line.text.length <= 140) headingSizes.add(Math.round(line.size * 2) / 2);
    }
  }
  // Tamaños parecidos (menos de un 8 % de diferencia) van al mismo nivel.
  const levels = new Map<number, number>();
  let levelCount = 0;
  let levelTop = Infinity;
  for (const size of [...headingSizes].sort((a, b) => b - a)) {
    if (size < levelTop * 0.92) {
      levelCount++;
      levelTop = size;
    }
    levels.set(size, Math.min(3, levelCount));
  }
  const level = (line: TextLine): number => {
    if (line.size < body * 1.18 || line.text.length > 140) return 0;
    return levels.get(Math.round(line.size * 2) / 2) ?? 0;
  };

  const blocks: string[] = [];
  pages.forEach((page, pageIndex) => {
    if (options.pageMarkers) {
      if (pageIndex > 0) blocks.push('---');
      blocks.push(`*Página ${page.number}*`);
    }
    if (!page.lines.length) {
      if (options.pageMarkers) blocks.push(`*${EMPTY_PAGE}*`);
      return;
    }

    let paragraph: string[] = [];
    let kind: 'text' | 'bullet' | 'numbered' = 'text';
    let prefix = '';
    /** Posición del comienzo del elemento de lista actual (las líneas que siguen más adentro son parte de él). */
    let itemX = 0;
    let heading: { level: number; size: number; parts: string[] } | undefined;
    const flushParagraph = () => {
      if (!paragraph.length) return;
      const text = escapeInline(joinLines(paragraph));
      blocks.push(kind === 'text' ? escapeStart(text) : `${prefix}${text}`);
      paragraph = [];
      kind = 'text';
    };
    const flushHeading = () => {
      if (!heading) return;
      blocks.push(`${'#'.repeat(heading.level)} ${escapeInline(heading.parts.join(' '))}`);
      heading = undefined;
    };

    page.lines.forEach((line, i) => {
      const prev = i > 0 ? page.lines[i - 1] : undefined;
      const breaks = !prev || paragraphBreak(prev, line);
      const lineLevel = level(line);
      if (lineLevel) {
        flushParagraph();
        // Un título largo que ocupa dos líneas seguidas queda en un solo título.
        if (heading && heading.level === lineLevel && !breaks && Math.abs(heading.size - line.size) < 0.5) {
          heading.parts.push(line.text);
        } else {
          flushHeading();
          heading = { level: lineLevel, size: line.size, parts: [line.text] };
        }
        return;
      }
      flushHeading();
      const bullet = line.text.match(BULLET);
      const numbered = !bullet && line.text.match(NUMBERED);
      const leavesList = kind !== 'text' && line.x < itemX + 0.5 * line.size;
      if (bullet || numbered || breaks || leavesList) flushParagraph();
      if (bullet || numbered) itemX = line.x;
      if (bullet) {
        kind = 'bullet';
        prefix = '- ';
        paragraph.push(line.text.slice(bullet[0].length));
      } else if (numbered) {
        kind = 'numbered';
        const label = numbered[1];
        prefix = /^\d+$/.test(label) ? `${label}. ` : `- ${label}) `;
        paragraph.push(line.text.slice(numbered[0].length));
      } else {
        paragraph.push(line.text);
      }
    });
    flushParagraph();
    flushHeading();
  });
  return blocks.join('\n\n').trim() + '\n';
}

/** Cuenta palabras de un texto. */
export function countWords(text: string): number {
  return text.match(/[\p{L}\p{N}]+/gu)?.length ?? 0;
}
