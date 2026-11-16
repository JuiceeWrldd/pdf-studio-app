// Dibujo a mano alzada, resaltador y corrector blanco.
//
// - Dibujo y resaltador son trazos: una lista de puntos guardados como
//   fracciones de su caja. Así, al agrandar o achicar la caja, el trazo se
//   estira con ella (el grosor no cambia). La misma ruta suavizada (curvas por
//   los puntos medios) se usa en pantalla (SVG) y en el PDF, así se ven igual.
// - El resaltador es transparente y se mezcla en modo "multiplicar": el texto
//   de abajo se sigue viendo oscuro, como con un resaltador de verdad.
// - El corrector blanco es un rectángulo de color (blanco por defecto) sin
//   borde. OJO: solo tapa a la vista; lo de abajo sigue dentro del PDF.

import {
  BlendMode,
  degrees,
  LineCapStyle,
  LineJoinStyle,
  popGraphicsState,
  pushGraphicsState,
  rgb,
  setLineJoin,
} from 'pdf-lib';
import { hexToRgb } from '../../lib/text-marks';
import { localToVisual, pdfOrigin, pdfPoint } from '../pdf-geometry';
import type { EditorElement, ElementKind, ElementView, ExportContext, Point } from '../types';

const SVG = 'http://www.w3.org/2000/svg';

function pdfColor(hex: string) {
  const [r, g, b] = hexToRgb(hex);
  return rgb(r, g, b);
}

// --- Trazos (dibujo y resaltador) ------------------------------------------------

export interface InkElement extends EditorElement {
  type: 'ink' | 'highlight';
  w: number;
  h: number;
  /** Puntos x0, y0, x1, y1… como fracciones de la caja (0 a 1). */
  points: number[];
  color: string;
  /** Grosor del trazo en puntos. */
  thickness: number;
  /** Opacidad del trazo (el resaltador es transparente). */
  opacity: number;
}

/** Opacidad del resaltador. Con "multiplicar", el texto de abajo queda oscuro. */
export const HIGHLIGHT_OPACITY = 0.4;

/**
 * Caja y puntos de un trazo a partir de puntos de la página. La caja deja
 * medio grosor de margen a cada lado, para que el trazo completo quede adentro.
 */
export function inkFromPoints(points: Point[], thickness: number): Pick<InkElement, 'x' | 'y' | 'w' | 'h' | 'points'> {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const pad = thickness / 2;
  const x = Math.min(...xs) - pad;
  const y = Math.min(...ys) - pad;
  const w = Math.max(...xs) + pad - x;
  const h = Math.max(...ys) + pad - y;
  return { x, y, w, h, points: points.flatMap((p) => [(p.x - x) / w, (p.y - y) / h]) };
}

/** Puntos del trazo en la página (ya girados), en coordenadas visuales. */
function pagePoints(ink: InkElement): Point[] {
  const result: Point[] = [];
  for (let i = 0; i + 1 < ink.points.length; i += 2) {
    result.push(localToVisual(ink, ink.points[i] * ink.w, ink.points[i + 1] * ink.h));
  }
  return result;
}

/**
 * Ruta suavizada que pasa por los puntos: curvas cuadráticas que usan cada
 * punto como control y terminan en el punto medio con el siguiente.
 *
 * Para el PDF (`forPdf`): el eje Y se invierte (drawSvgPath de pdf-lib usa
 * origen 0,0 con Y hacia abajo) y cada curva cuadrática se escribe como la
 * cúbica exactamente igual ("C"). No se usa "Q" porque pdf-lib la convierte
 * en el operador `v` del PDF, que es otra curva y deformaba el trazo.
 */
export function smoothPath(points: Point[], forPdf = false): string {
  const f = (p: Point) => `${round(p.x)} ${round(forPdf ? -p.y : p.y)}`;
  if (points.length === 0) return '';
  if (points.length === 1) {
    // Un toque: un punto (el extremo redondeado lo dibuja como círculo).
    const p = points[0];
    return `M ${f(p)} L ${f({ x: p.x + 0.01, y: p.y })}`;
  }
  let d = `M ${f(points[0])}`;
  if (points.length === 2) return `${d} L ${f(points[1])}`;
  let from = points[0];
  for (let i = 1; i < points.length - 1; i++) {
    const control = points[i];
    const to = { x: (points[i].x + points[i + 1].x) / 2, y: (points[i].y + points[i + 1].y) / 2 };
    if (forPdf) {
      // Cúbica equivalente: controles a 2/3 del camino hacia el control cuadrático.
      const c1 = { x: from.x + (2 / 3) * (control.x - from.x), y: from.y + (2 / 3) * (control.y - from.y) };
      const c2 = { x: to.x + (2 / 3) * (control.x - to.x), y: to.y + (2 / 3) * (control.y - to.y) };
      d += ` C ${f(c1)} ${f(c2)} ${f(to)}`;
    } else {
      d += ` Q ${f(control)} ${f(to)}`;
    }
    from = to;
  }
  return `${d} L ${f(points[points.length - 1])}`;
}

const round = (n: number) => Math.round(n * 1000) / 1000;

function createInkView(host: HTMLElement, highlight: boolean): ElementView {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('class', `ed-shape ed-ink${highlight ? ' is-highlight' : ''}`);
  const path = document.createElementNS(SVG, 'path');
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke-linecap', 'round');
  path.setAttribute('stroke-linejoin', 'round');
  svg.append(path);
  host.append(svg);
  return {
    update(next, scale) {
      const ink = next as InkElement;
      svg.setAttribute('width', String(Math.max(1, ink.w * scale)));
      svg.setAttribute('height', String(Math.max(1, ink.h * scale)));
      // Sin girar: el editor gira la caja completa con CSS.
      const local: Point[] = [];
      for (let i = 0; i + 1 < ink.points.length; i += 2) {
        local.push({ x: ink.points[i] * ink.w * scale, y: ink.points[i + 1] * ink.h * scale });
      }
      path.setAttribute('d', smoothPath(local));
      path.setAttribute('stroke', ink.color);
      path.setAttribute('stroke-width', String(ink.thickness * scale));
      path.setAttribute('stroke-opacity', String(ink.opacity));
    },
  };
}

async function exportInk(ink: InkElement, { page }: ExportContext, highlight: boolean): Promise<void> {
  const points = pagePoints(ink).map((p) => pdfPoint(page, p));
  if (points.length === 0) return;
  // Uniones redondeadas, igual que en pantalla (drawSvgPath no tiene esa opción).
  page.pushOperators(pushGraphicsState(), setLineJoin(LineJoinStyle.Round));
  page.drawSvgPath(smoothPath(points, true), {
    x: 0,
    y: 0,
    borderColor: pdfColor(ink.color),
    borderWidth: ink.thickness,
    borderOpacity: ink.opacity,
    borderLineCap: LineCapStyle.Round,
    ...(highlight ? { blendMode: BlendMode.Multiply } : {}),
  });
  page.pushOperators(popGraphicsState());
}

/** Dibujo a mano alzada: al cambiar de tamaño mantiene la proporción (una firma no se deforma). */
export const inkKind: ElementKind<InkElement> = {
  type: 'ink',
  handles: 'corners',
  keepRatio: true,
  rotatable: true,
  minSize: 4,
  createView: (_element, host) => createInkView(host, false),
  export: (ink, context) => exportInk(ink, context, false),
};

/** Resaltador: se puede alargar sin que cambie el alto. */
export const highlightKind: ElementKind<InkElement> = {
  type: 'highlight',
  handles: 'corners',
  rotatable: true,
  minSize: 4,
  createView: (_element, host) => createInkView(host, true),
  export: (ink, context) => exportInk(ink, context, true),
};

// --- Corrector blanco ------------------------------------------------------------------

export interface WhiteoutElement extends EditorElement {
  type: 'whiteout';
  w: number;
  h: number;
  /** Color del corrector (blanco, o el del papel si no es blanco). */
  color: string;
}

export const whiteoutKind: ElementKind<WhiteoutElement> = {
  type: 'whiteout',
  handles: 'corners',
  rotatable: true,
  minSize: 2,
  createView(_element, host) {
    const fillNode = document.createElement('div');
    fillNode.className = 'ed-whiteout';
    host.append(fillNode);
    return {
      update(next) {
        fillNode.style.background = (next as WhiteoutElement).color;
      },
    };
  },
  async export(box, { page }) {
    // pdf-lib gira el rectángulo desde su esquina inferior izquierda (ver pdf-geometry.ts).
    const origin = pdfOrigin(page, box);
    page.drawRectangle({
      x: origin.x,
      y: origin.y,
      width: box.w,
      height: box.h,
      rotate: degrees(origin.rotate),
      color: pdfColor(box.color),
      borderWidth: 0,
    });
  },
};
