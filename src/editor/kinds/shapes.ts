// Formas del editor: rectángulo y círculo (caja con cuatro esquinas), línea y
// flecha (una manija en cada extremo). La misma geometría se usa para dibujar
// en pantalla (SVG) y en el PDF, así se ven igual.

import { degrees, LineCapStyle, rgb } from 'pdf-lib';
import { hexToRgb } from '../../lib/text-marks';
import { boxCenter, pdfAngle, pdfOrigin, pdfPoint, pdfPolygonPath } from '../pdf-geometry';
import type { EditorElement, ElementKind, ElementView, Point } from '../types';

const SVG = 'http://www.w3.org/2000/svg';

function svgNode<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  return node;
}

function pdfColor(hex: string) {
  const [r, g, b] = hexToRgb(hex);
  return rgb(r, g, b);
}

// --- Rectángulo y círculo --------------------------------------------------------

export interface BoxShapeElement extends EditorElement {
  type: 'shape';
  shape: 'rect' | 'ellipse';
  w: number;
  h: number;
  /** Color del borde (y del relleno), #rrggbb. */
  color: string;
  /** Grosor del borde en puntos. */
  thickness: number;
  fill: boolean;
}

function createBoxView(host: HTMLElement): ElementView {
  const svg = svgNode('svg', { class: 'ed-shape' });
  host.append(svg);
  return {
    update(next, scale) {
      const shape = next as BoxShapeElement;
      const w = shape.w * scale;
      const h = shape.h * scale;
      svg.setAttribute('width', String(w));
      svg.setAttribute('height', String(h));
      const style = {
        fill: shape.fill ? shape.color : 'none',
        stroke: shape.color,
        'stroke-width': shape.thickness * scale,
      };
      // El borde va centrado sobre el contorno, igual que en el PDF.
      const node =
        shape.shape === 'rect'
          ? svgNode('rect', { x: 0, y: 0, width: w, height: h, ...style })
          : svgNode('ellipse', { cx: w / 2, cy: h / 2, rx: w / 2, ry: h / 2, ...style });
      svg.replaceChildren(node);
    },
  };
}

export const boxShapeKind: ElementKind<BoxShapeElement> = {
  type: 'shape',
  handles: 'corners',
  rotatable: true,
  minSize: 4,
  createView: (_element, host) => createBoxView(host),
  async export(shape, { page }) {
    const color = pdfColor(shape.color);
    const fill = shape.fill ? { color } : {};
    if (shape.shape === 'rect') {
      // pdf-lib gira el rectángulo desde su esquina inferior izquierda: se le da esa esquina ya girada.
      const origin = pdfOrigin(page, shape);
      page.drawRectangle({
        x: origin.x,
        y: origin.y,
        width: shape.w,
        height: shape.h,
        rotate: degrees(origin.rotate),
        borderColor: color,
        borderWidth: shape.thickness,
        ...fill,
      });
    } else {
      // La elipse sí gira desde su centro.
      const center = pdfPoint(page, boxCenter(shape));
      page.drawEllipse({
        x: center.x,
        y: center.y,
        xScale: shape.w / 2,
        yScale: shape.h / 2,
        rotate: degrees(pdfAngle(page, shape.rotation)),
        borderColor: color,
        borderWidth: shape.thickness,
        ...fill,
      });
    }
  },
};

// --- Línea y flecha ------------------------------------------------------------------

export interface LineElement extends EditorElement {
  type: 'line';
  arrow: boolean;
  /** Caja que contiene la línea; flipX/flipY dicen hacia dónde va. */
  w: number;
  h: number;
  /** El primer extremo está a la derecha (true) o a la izquierda de la caja. */
  flipX: boolean;
  /** El primer extremo está abajo (true) o arriba de la caja. */
  flipY: boolean;
  color: string;
  thickness: number;
}

export function lineEndpoints(line: LineElement): [Point, Point] {
  const a = { x: line.x + (line.flipX ? line.w : 0), y: line.y + (line.flipY ? line.h : 0) };
  const b = { x: line.x + (line.flipX ? 0 : line.w), y: line.y + (line.flipY ? 0 : line.h) };
  return [a, b];
}

export function lineFromEndpoints(a: Point, b: Point): Pick<LineElement, 'x' | 'y' | 'w' | 'h' | 'flipX' | 'flipY'> {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    w: Math.abs(b.x - a.x),
    h: Math.abs(b.y - a.y),
    flipX: a.x > b.x,
    flipY: a.y > b.y,
  };
}

/**
 * Geometría de la flecha: la línea termina en la base de la punta, y la punta
 * es un triángulo cuyo tamaño crece con el grosor.
 */
export function arrowGeometry(a: Point, b: Point, thickness: number): { end: Point; head: Point[] } | null {
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  if (length < 0.01) return null;
  const ux = (b.x - a.x) / length;
  const uy = (b.y - a.y) / length;
  const size = Math.min(length, Math.max(8, thickness * 3 + 6));
  const half = size * 0.45;
  const base = { x: b.x - ux * size, y: b.y - uy * size };
  return {
    end: base,
    head: [b, { x: base.x - uy * half, y: base.y + ux * half }, { x: base.x + uy * half, y: base.y - ux * half }],
  };
}

function createLineView(host: HTMLElement): ElementView {
  const svg = svgNode('svg', { class: 'ed-shape ed-line-svg' });
  host.append(svg);
  return {
    update(next, scale) {
      const line = next as LineElement;
      const [a, b] = lineEndpoints(line);
      const local = (p: Point) => ({ x: (p.x - line.x) * scale, y: (p.y - line.y) * scale });
      const la = local(a);
      const geometry = line.arrow ? arrowGeometry(a, b, line.thickness) : null;
      const lb = local(geometry ? geometry.end : b);
      const width = line.thickness * scale;
      const nodes: SVGElement[] = [
        // Franja invisible y ancha para poder tocar la línea fácilmente.
        svgNode('line', { class: 'ed-hit', x1: la.x, y1: la.y, x2: local(b).x, y2: local(b).y, 'stroke-width': Math.max(18, width + 12) }),
        svgNode('line', { x1: la.x, y1: la.y, x2: lb.x, y2: lb.y, stroke: line.color, 'stroke-width': width, 'stroke-linecap': 'round' }),
      ];
      if (geometry) {
        nodes.push(svgNode('polygon', { points: geometry.head.map((p) => `${local(p).x},${local(p).y}`).join(' '), fill: line.color }));
      }
      svg.setAttribute('width', String(Math.max(1, line.w * scale)));
      svg.setAttribute('height', String(Math.max(1, line.h * scale)));
      svg.replaceChildren(...nodes);
    },
  };
}

export const lineKind: ElementKind<LineElement> = {
  type: 'line',
  handles: 'endpoints',
  createView: (_element, host) => createLineView(host),
  endpoints: lineEndpoints,
  fromEndpoints: (_line, a, b) => lineFromEndpoints(a, b),
  async export(line, { page }) {
    const color = pdfColor(line.color);
    const [a, b] = lineEndpoints(line);
    const geometry = line.arrow ? arrowGeometry(a, b, line.thickness) : null;
    page.drawLine({
      start: pdfPoint(page, a),
      end: pdfPoint(page, geometry ? geometry.end : b),
      thickness: line.thickness,
      color,
      lineCap: LineCapStyle.Round,
    });
    if (geometry) {
      page.drawSvgPath(pdfPolygonPath(geometry.head.map((p) => pdfPoint(page, p))), { x: 0, y: 0, color, borderWidth: 0 });
    }
  },
};
