// Tipos del editor visual de páginas. El editor es un componente reutilizable:
// lo usa "Editar PDF" y lo usarán Firmar, Tapar datos y Recortar.
//
// Un "elemento" es cualquier cosa que se coloca sobre una página (un texto,
// una imagen, un rectángulo…). Cada tipo de elemento se describe con un
// ElementKind, que sabe cómo mostrarse en pantalla y cómo escribirse en el PDF.
//
// Todas las medidas están en coordenadas visuales: puntos PDF desde la esquina
// superior izquierda de la página tal como se ve, con el eje Y hacia abajo.

import type { PDFDocument, PDFPage } from 'pdf-lib';
import type { EmbeddedFonts, FontFamily } from '../lib/text-marks';

export interface EditorElement {
  id: string;
  /** Página donde está el elemento (desde 1). */
  page: number;
  /** Nombre del ElementKind que lo maneja. */
  type: string;
  /** Esquina superior izquierda. */
  x: number;
  y: number;
  /** Ancho y alto, para los elementos que tienen caja (imágenes, formas…). */
  w?: number;
  h?: number;
  /** Giro en grados, en el sentido de las agujas del reloj, alrededor del centro de la caja. */
  rotation?: number;
}

/** Lo que el editor ofrece a la vista de un elemento. */
export interface ViewApi {
  /** Píxeles de pantalla por cada punto PDF, con el zoom actual. */
  readonly scale: number;
  /** Ancho de la página tal como se ve, en puntos. */
  readonly pageWidth: number;
  /** Alto de la página tal como se ve, en puntos. */
  readonly pageHeight: number;
  /** Guarda el estado actual para poder deshacer. Llamar ANTES de cambiar algo. */
  remember(): void;
  /** Descarta el último estado guardado (cuando al final no hubo cambios). */
  forget(): void;
  /** Cambia propiedades del elemento y lo vuelve a dibujar. */
  change(id: string, patch: Record<string, unknown>): void;
  /** Borra el elemento (se puede deshacer). */
  remove(id: string): void;
  /** Borra el elemento sin guardar un paso de deshacer. */
  removeQuietly(id: string): void;
}

/** Vista de un elemento en pantalla. */
export interface ElementView {
  /** Vuelve a dibujar el elemento (cambió algo o cambió el zoom). */
  update(element: EditorElement, scale: number): void;
  /** Para elementos editables (texto): entrar y salir del modo de escritura. */
  startEditing?(): void;
  stopEditing?(): void;
  /** Sale del modo de edición sin aplicar los cambios (tecla Esc). */
  cancelEditing?(): void;
  isEditing?(): boolean;
}

/** Lo que recibe un elemento para escribirse en el PDF final. */
export interface ExportContext {
  doc: PDFDocument;
  page: PDFPage;
  /** Tamaño de la página tal como se ve (ya rotada), en puntos. */
  pageBox: { width: number; height: number };
  fonts(family: FontFamily): Promise<EmbeddedFonts>;
}

export interface ElementKind<T extends EditorElement = EditorElement> {
  type: string;
  /**
   * Cómo se cambia de tamaño:
   * - 'corners': arrastrando las cuatro esquinas (cambia ancho y alto).
   * - 'scale': las cuatro esquinas lo agrandan o achican entero (texto).
   * - 'endpoints': una manija en cada extremo (líneas y flechas).
   * - 'none': no cambia de tamaño.
   */
  handles: 'corners' | 'scale' | 'endpoints' | 'none';
  /** Volver a dibujar la vista también mientras se arrastra (si depende de su posición en la página). */
  updateOnMove?: boolean;
  /** false: no se puede borrar (sin ✕ ni tecla Suprimir), por ejemplo el área de recorte. */
  removable?: boolean;
  /** Se puede girar libremente alrededor de su centro (manija de rotación). */
  rotatable?: boolean;
  /** Con 'endpoints': los dos extremos del elemento, en coordenadas de la página. */
  endpoints?(element: T): [Point, Point];
  /** Con 'endpoints': propiedades nuevas para unos extremos dados. */
  fromEndpoints?(element: T, a: Point, b: Point): Partial<T>;
  /**
   * Manijas en los lados izquierdo y derecho que cambian solo el ancho (por
   * ejemplo, el ancho de un cuadro de texto, sin cambiar el tamaño de letra).
   */
  widthHandles?: boolean;
  /** Con widthHandles: ancho mínimo del elemento, en puntos. */
  minWidth?(element: T): number;
  /** Con 'corners': mantener la proporción entre ancho y alto. */
  keepRatio?: boolean;
  /** Tamaño mínimo de la caja, en puntos. */
  minSize?: number;
  /** Crea la vista dentro de `host` (el recuadro ya posicionado por el editor). */
  createView(element: T, host: HTMLElement, api: ViewApi): ElementView;
  /** Con 'scale': propiedades nuevas al multiplicar el tamaño por `factor`. */
  scaled?(element: T, factor: number): Partial<T>;
  /** Escribe el elemento en el PDF. */
  export(element: T, context: ExportContext): Promise<void>;
  /** Dibuja el elemento en un canvas (para herramientas que convierten la página en imagen). */
  paint?(element: T, ctx: CanvasRenderingContext2D, scale: number): void;
}

/** Punto en coordenadas visuales de una página. */
export interface Point {
  x: number;
  y: number;
}

/** Punto de una página, en coordenadas visuales. */
export interface PagePoint extends Point {
  page: number;
}
