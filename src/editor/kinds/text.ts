// Elemento de texto del editor: un cuadro de texto sobre la página.
//
// - Sin ancho fijo (`w` vacío), el cuadro mide lo que su línea más larga.
// - Al arrastrar una manija lateral, el cuadro toma un ancho fijo (`w`) y el
//   texto se acomoda solo en varias líneas, sin cambiar el tamaño de letra.
// - Las esquinas agrandan o achican todo (la letra y, si lo hay, el ancho).
//
// Los cortes de línea se calculan con text-layout.ts y la medición de la misma
// fuente que se incrusta en el PDF. La vista dibuja cada línea en la posición
// calculada, y la exportación usa exactamente el mismo cálculo.

import {
  baselineOffset,
  cssFamily,
  drawMarksOnPage,
  markYFromBaseline,
  textMeasure,
  type FontFamily,
  type TextMark,
} from '../../lib/text-marks';
import { h } from '../../ui/dom';
import { localToVisual } from '../pdf-geometry';
import { layoutText, minimumWidth, type TextAlign, type TextLayout } from '../text-layout';
import type { EditorElement, ElementKind, ElementView, ViewApi } from '../types';

export interface TextElement extends EditorElement {
  type: 'text';
  text: string;
  /** Tamaño de letra en puntos. */
  size: number;
  /** Color en formato #rrggbb. */
  color: string;
  bold: boolean;
  family: FontFamily;
  align: TextAlign;
  /** Ancho fijo del cuadro en puntos. Sin valor: tan ancho como la línea más larga. */
  w?: number;
}

/** Alto de renglón, en proporción al tamaño de letra. Igual en pantalla y en el PDF. */
export const LINE_HEIGHT = 1.2;
export const MIN_TEXT_SIZE = 4;
export const MAX_TEXT_SIZE = 200;
/** Ancho mínimo (2 pulgadas) que toma un cuadro al pasar solo a varias líneas. */
const AUTO_WRAP_MIN = 144;

/**
 * Ancho con el que se cortan las líneas. Un cuadro sin ancho fijo cuya línea
 * más larga no cabe en la página se ajusta al ancho de la página, para que el
 * texto nunca se salga.
 */
function wrapWidth(element: TextElement, pageWidth: number): number | null {
  if (element.w !== undefined) return element.w;
  const measure = textMeasure(element.family, element.bold);
  const natural = layoutText({ text: element.text, size: element.size, align: 'left', maxWidth: null, measure }).width;
  return natural > pageWidth ? pageWidth : null;
}

/** El cálculo de líneas que comparten la vista y la exportación. */
export function layoutOf(element: TextElement, pageWidth: number): TextLayout {
  return layoutText({
    text: element.text,
    size: element.size,
    align: element.align,
    maxWidth: wrapWidth(element, pageWidth),
    measure: textMeasure(element.family, element.bold),
  });
}

const CSS_ALIGN: Record<TextAlign, string> = { left: 'left', center: 'center', right: 'right', justify: 'justify' };

function createView(element: TextElement, host: HTMLElement, api: ViewApi): ElementView {
  const node = h('div', { class: 'ed-text', attrs: { spellcheck: 'false' } });
  host.append(node);
  let current = element;
  let scale = api.scale;
  let editing = false;
  let textBefore = '';

  const read = () => node.innerText.replace(/\r/g, '').replace(/\n$/, '');

  /** Dibuja las líneas exactamente donde las calculó text-layout.ts. */
  function renderLines(): void {
    const layout = layoutOf(current, api.pageWidth);
    const lineHeight = LINE_HEIGHT * current.size * scale;
    node.style.width = `${layout.width * scale}px`;
    node.style.height = `${layout.lines.length * lineHeight}px`;
    node.replaceChildren(
      ...layout.lines.map((line) => {
        const row = h('div', { class: 'ed-line' });
        row.style.height = `${lineHeight}px`;
        for (const segment of line.segments) {
          const span = h('span', { class: 'ed-seg', text: segment.text });
          span.style.left = `${segment.x * scale}px`;
          row.append(span);
        }
        return row;
      }),
    );
  }

  /**
   * Mientras se escribe, el navegador acomoda el texto (para poder mover el
   * cursor). Al terminar, se vuelve a dibujar con el cálculo propio.
   */
  function styleForEditing(): void {
    const width = wrapWidth(current, api.pageWidth);
    node.style.height = '';
    node.style.width = width === null ? '' : `${width * scale}px`;
    node.classList.toggle('is-wrapping', width !== null);
    node.style.textAlign = CSS_ALIGN[current.align];
  }

  function update(next: EditorElement, nextScale: number): void {
    current = next as TextElement;
    scale = nextScale;
    // Un cuadro sin ancho fijo que llega al borde derecho de la página pasa a
    // tener ancho fijo hasta ese borde: desde ahí el texto sigue en varias
    // líneas, sin moverse de donde se hizo clic. (Si queda muy poco espacio,
    // usa al menos 2 pulgadas y el editor lo corre a la izquierda.)
    if (current.w === undefined && current.text !== '') {
      const measure = textMeasure(current.family, current.bold);
      const natural = layoutText({ text: current.text, size: current.size, align: 'left', maxWidth: null, measure }).width;
      const room = api.pageWidth - current.x;
      if (natural > room + 0.01) {
        const w = Math.min(api.pageWidth, Math.max(room, AUTO_WRAP_MIN));
        if (natural > w + 0.01) {
          api.change(current.id, { w });
          return; // change() vuelve a llamar a update() con el ancho nuevo
        }
      }
    }
    node.style.fontFamily = cssFamily(current.family);
    node.style.fontSize = `${current.size * scale}px`;
    node.style.fontWeight = current.bold ? '700' : '400';
    node.style.color = current.color;
    // Mientras se escribe no se toca el contenido, para no mover el cursor.
    if (editing) styleForEditing();
    else renderLines();
  }

  function startEditing(): void {
    if (editing) return;
    editing = true;
    textBefore = current.text;
    // Un texto recién creado (vacío) ya guardó su paso de deshacer al agregarse.
    if (textBefore !== '') api.remember();
    host.classList.add('is-editing');
    node.textContent = current.text;
    styleForEditing();
    try {
      node.contentEditable = 'plaintext-only';
    } catch {
      node.contentEditable = 'true';
    }
    node.focus({ preventScroll: true });
    // Cursor al final del texto.
    const range = document.createRange();
    range.selectNodeContents(node);
    range.collapse(false);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
  }

  function stopEditing(): void {
    if (!editing) return;
    editing = false;
    host.classList.remove('is-editing');
    node.contentEditable = 'false';
    node.classList.remove('is-wrapping');
    node.style.textAlign = '';
    window.getSelection()?.removeAllRanges();
    const text = read();
    const id = current.id;
    if (text.trim() === '') {
      // Quedó vacío: el texto desaparece. Si era nuevo, no deja rastro en "Deshacer".
      if (textBefore === '') api.forget();
      api.removeQuietly(id);
    } else if (text === textBefore) {
      api.forget();
      renderLines();
    } else {
      api.change(id, { text });
    }
  }

  node.addEventListener('input', () => api.change(current.id, { text: read() }));
  node.addEventListener('blur', stopEditing);
  node.addEventListener('paste', (event) => {
    // Solo texto simple, sin formato copiado de otros programas.
    if (node.contentEditable === 'plaintext-only') return;
    event.preventDefault();
    const text = event.clipboardData?.getData('text/plain') ?? '';
    document.execCommand('insertText', false, text);
  });

  return { update, startEditing, stopEditing, isEditing: () => editing };
}

export const textKind: ElementKind<TextElement> = {
  type: 'text',
  handles: 'scale',
  rotatable: true,
  widthHandles: true,
  createView,
  minWidth(element) {
    // Siempre debe caber al menos una letra por línea.
    return minimumWidth(element.text, element.size, textMeasure(element.family, element.bold)) + 0.5;
  },
  scaled(element, factor) {
    const rounded = Math.round(element.size * factor * 2) / 2;
    const size = Math.min(MAX_TEXT_SIZE, Math.max(MIN_TEXT_SIZE, rounded));
    // Con ancho fijo, el ancho crece en la misma proporción: las líneas no cambian.
    return element.w === undefined ? { size } : { size, w: (element.w * size) / element.size };
  },
  async export(element, context) {
    const fonts = await context.fonts(element.family);
    const layout = layoutOf(element, context.pageBox.width);
    const first = baselineOffset(element.family, element.bold, LINE_HEIGHT);
    // La caja del texto (la misma que se ve en pantalla) gira alrededor de su centro.
    const box = {
      x: element.x,
      y: element.y,
      w: layout.width,
      h: layout.lines.length * LINE_HEIGHT * element.size,
      rotation: element.rotation ?? 0,
    };
    const marks: TextMark[] = [];
    layout.lines.forEach((line, index) => {
      const baseline = (index * LINE_HEIGHT + first) * element.size;
      for (const segment of line.segments) {
        if (segment.text.trim() === '') continue;
        const anchor = localToVisual(box, segment.x, markYFromBaseline(baseline, element.size));
        marks.push({
          text: segment.text,
          x: anchor.x,
          y: anchor.y,
          align: 'left',
          size: element.size,
          // TextMark mide el ángulo en sentido antihorario.
          angle: -box.rotation,
          bold: element.bold,
          family: element.family,
        });
      }
    });
    drawMarksOnPage(context.page, fonts, marks, { color: element.color, opacity: 1 });
  },
};

/** Fecha de hoy en formato dd/mm/aaaa. */
export function todayText(): string {
  const now = new Date();
  const two = (value: number) => String(value).padStart(2, '0');
  return `${two(now.getDate())}/${two(now.getMonth() + 1)}/${now.getFullYear()}`;
}
