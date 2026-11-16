// Geometría compartida entre la vista del editor y la exportación al PDF.
//
// En el editor, cada elemento es una caja (x, y, w, h) en coordenadas visuales
// (puntos desde la esquina superior izquierda de la página tal como se ve, con
// el eje Y hacia abajo) que puede estar girada `rotation` grados en el sentido
// de las agujas del reloj alrededor de su centro.
//
// pdf-lib, en cambio, gira imágenes y rectángulos desde su esquina inferior
// izquierda (y las elipses desde su centro), con el ángulo en sentido contrario
// a las agujas del reloj y en el sistema del PDF, que además puede tener la
// página rotada. Estas funciones hacen esa conversión en un solo lugar.

import type { PDFPage } from 'pdf-lib';
import { normalizeAngle, visualToPdf } from '../lib/text-marks';
import type { Point } from './types';

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
  rotation?: number;
}

/** Lleva un ángulo a (-180, 180]. */
export function normalizeDegrees(angle: number): number {
  let a = angle % 360;
  if (a <= -180) a += 360;
  if (a > 180) a -= 360;
  return Object.is(a, -0) ? 0 : a;
}

/** Gira el punto `p` alrededor de `center`, `degrees` en sentido horario (con Y hacia abajo). */
export function rotatePoint(p: Point, center: Point, degrees: number): Point {
  if (!degrees) return { ...p };
  const t = (degrees * Math.PI) / 180;
  const dx = p.x - center.x;
  const dy = p.y - center.y;
  return { x: center.x + dx * Math.cos(t) - dy * Math.sin(t), y: center.y + dx * Math.sin(t) + dy * Math.cos(t) };
}

export function boxCenter(box: Box): Point {
  return { x: box.x + box.w / 2, y: box.y + box.h / 2 };
}

/** Punto de la caja (medido desde su esquina superior izquierda, sin girar) en la página, ya girado. */
export function localToVisual(box: Box, lx: number, ly: number): Point {
  return rotatePoint({ x: box.x + lx, y: box.y + ly }, boxCenter(box), box.rotation ?? 0);
}

/** Giro de la página en grados (0, 90, 180 o 270). */
export function pageTurn(page: PDFPage): number {
  return normalizeAngle(page.getRotation().angle);
}

/**
 * Ángulo para pdf-lib (antihorario, en el sistema del PDF) de algo que en
 * pantalla está girado `rotation` grados en sentido horario.
 */
export function pdfAngle(page: PDFPage, rotation = 0): number {
  return pageTurn(page) - rotation;
}

/**
 * Origen y ángulo para dibujar con pdf-lib algo que gira desde su esquina
 * inferior izquierda (imágenes y rectángulos): esa esquina, ya girada y
 * convertida al PDF, compensa que pdf-lib no gire desde el centro.
 */
export function pdfOrigin(page: PDFPage, box: Box): { x: number; y: number; rotate: number } {
  const corner = localToVisual(box, 0, box.h);
  const origin = visualToPdf(page, corner.x, corner.y);
  return { x: origin.x, y: origin.y, rotate: pdfAngle(page, box.rotation) };
}

export function pdfPoint(page: PDFPage, point: Point): Point {
  return visualToPdf(page, point.x, point.y);
}

/** Ruta SVG (para drawSvgPath con origen 0,0) que une puntos ya convertidos al PDF. */
export function pdfPolygonPath(points: Point[]): string {
  return points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${-p.y}`).join(' ') + ' Z';
}

/** Tamaño de la caja que ocupa un rectángulo w × h girado. */
export function rotatedExtent(w: number, h: number, rotation = 0): { w: number; h: number } {
  const t = (rotation * Math.PI) / 180;
  const c = Math.abs(Math.cos(t));
  const s = Math.abs(Math.sin(t));
  return { w: w * c + h * s, h: w * s + h * c };
}
