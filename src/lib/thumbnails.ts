// Dibuja páginas de un PDF en un <canvas> (miniaturas y vistas previas).

import type { PDFDocumentProxy } from 'pdfjs-dist';
import { h } from '../ui/dom';

export interface RenderOptions {
  /** Lado más largo en píxeles CSS (para miniaturas). */
  maxSize?: number;
  /** Escala exacta (1 = 72 DPI). Si se indica, se ignora maxSize. */
  scale?: number;
  /** Rotación adicional en grados (múltiplos de 90), sumada a la de la página. */
  extraRotation?: number;
  /** Color de fondo; por defecto blanco. */
  background?: string;
}

/** Dibuja una página (numerada desde 1) y devuelve el canvas. */
export async function renderPage(
  doc: PDFDocumentProxy,
  pageNumber: number,
  options: RenderOptions = {},
): Promise<HTMLCanvasElement> {
  const page = await doc.getPage(pageNumber);
  const rotation = (((page.rotate + (options.extraRotation ?? 0)) % 360) + 360) % 360;
  const base = page.getViewport({ scale: 1, rotation });

  let scale = options.scale;
  let cssWidth: number | undefined;
  if (scale === undefined) {
    const maxSize = options.maxSize ?? 200;
    const fit = Math.min(maxSize / base.width, maxSize / base.height);
    cssWidth = Math.round(base.width * fit);
    // Más nitidez en pantallas de alta densidad, con un tope para no gastar memoria.
    scale = fit * Math.min(window.devicePixelRatio || 1, 2);
  }

  const viewport = page.getViewport({ scale, rotation });
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));
  if (cssWidth) canvas.style.width = `${cssWidth}px`;

  const context = canvas.getContext('2d');
  try {
    if (!context) throw new Error('No se pudo crear el lienzo para dibujar la página.');
    await page.render({
      canvas,
      canvasContext: context,
      viewport,
      background: options.background ?? '#ffffff',
      // Con 'print', pdf.js no depende de que la pestaña esté visible para
      // dibujar. Así una conversión larga no se detiene si la usuaria cambia de
      // pestaña mientras espera.
      intent: 'print',
    }).promise;
  } catch (error) {
    canvas.width = canvas.height = 0; // libera la memoria del lienzo
    throw error;
  } finally {
    // Libera lo que pdf.js guardó para dibujar esta página (imágenes, fuentes).
    page.cleanup();
  }
  return canvas;
}

/** Libera la memoria de un lienzo que ya no se va a usar. */
export function freeCanvas(canvas: HTMLCanvasElement | null | undefined): void {
  if (!canvas) return;
  canvas.remove();
  canvas.width = canvas.height = 0;
}

/** Pone un lienzo nuevo en `slot` y libera los que había antes. */
export function swapCanvas(slot: Element, canvas: HTMLCanvasElement): void {
  const old = [...slot.querySelectorAll('canvas')];
  slot.replaceChildren(canvas);
  old.forEach(freeCanvas);
}

// --- Miniaturas "perezosas": solo existen mientras están cerca de la pantalla --
// Se dibujan al acercarse a la parte visible y se borran (liberando la memoria
// del lienzo) cuando quedan lejos; si se vuelve a ellas, se dibujan de nuevo.
// Así un PDF de 300 páginas no bloquea la interfaz ni llena la memoria.

/** Recuadros cuya miniatura está pendiente, dibujada o en proceso. */
interface Slot {
  draw: () => Promise<HTMLCanvasElement>;
  canvas?: HTMLCanvasElement;
  /** Cerca de la pantalla (se quiere ver). */
  near: boolean;
  queued: boolean;
}

const slots = new Map<Element, Slot>();
const queue: Element[] = [];
let running = false;

async function runQueue(): Promise<void> {
  if (running) return;
  running = true;
  while (queue.length) {
    const box = queue.shift()!;
    const slot = slots.get(box);
    if (!slot) continue;
    slot.queued = false;
    // Si se alejó mientras esperaba su turno (desplazamiento rápido), no se dibuja.
    if (!slot.near || slot.canvas || !box.isConnected) continue;
    try {
      const canvas = await slot.draw();
      if (!slot.near || !box.isConnected) {
        canvas.width = canvas.height = 0;
      } else {
        slot.canvas = canvas;
        box.classList.remove('is-loading');
        box.replaceChildren(canvas);
        (box as HTMLElement).style.minHeight = '';
        (box as HTMLElement).style.minWidth = '';
      }
    } catch {
      box.classList.remove('is-loading');
      box.classList.add('is-error');
      box.textContent = 'Sin vista previa';
      forget(box);
    }
    // Ceder el control entre páginas para mantener la interfaz fluida.
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  running = false;
}

function release(box: HTMLElement, slot: Slot): void {
  const canvas = slot.canvas;
  if (!canvas) return;
  // Se conserva el tamaño del recuadro para que la lista no salte.
  box.style.minHeight = `${box.offsetHeight}px`;
  box.style.minWidth = `${box.offsetWidth}px`;
  slot.canvas = undefined;
  canvas.remove();
  canvas.width = canvas.height = 0;
  box.classList.add('is-loading');
}

function forget(box: Element): void {
  slots.delete(box);
  nearObserver.unobserve(box);
  farObserver.unobserve(box);
}

/**
 * Deja de seguir los recuadros que ya no están en la página (archivo quitado,
 * otra herramienta…): así no retienen el documento ni sus lienzos.
 */
function sweep(): void {
  for (const [box, slot] of slots) {
    if (box.isConnected) continue;
    release(box as HTMLElement, slot);
    forget(box);
  }
}
window.addEventListener('hashchange', () => setTimeout(sweep, 0));

// Cerca: se dibuja. Lejos (más de unas pantallas): se libera.
const nearObserver = new IntersectionObserver(
  (entries) => {
    for (const entry of entries) {
      const slot = slots.get(entry.target);
      if (!slot) continue;
      slot.near = entry.isIntersecting;
      if (slot.near && !slot.canvas && !slot.queued) {
        slot.queued = true;
        queue.push(entry.target);
      }
    }
    void runQueue();
  },
  { rootMargin: '300px' },
);
const farObserver = new IntersectionObserver(
  (entries) => {
    for (const entry of entries) {
      const slot = slots.get(entry.target);
      if (!slot || entry.isIntersecting) continue;
      release(entry.target as HTMLElement, slot);
      if (!entry.target.isConnected) forget(entry.target);
    }
  },
  { rootMargin: '1500px' },
);

/**
 * Devuelve un recuadro que se llenará con la miniatura de la página cuando sea
 * visible. Se puede volver a dibujar (por ejemplo al rotar) llamando de nuevo.
 */
export function lazyThumbnail(
  doc: PDFDocumentProxy,
  pageNumber: number,
  options: RenderOptions = {},
): HTMLDivElement {
  sweep();
  const box = h('div', { class: 'thumb is-loading' });
  const size = options.maxSize ?? 200;
  box.style.minHeight = `${Math.round(size * 0.75)}px`;
  slots.set(box, { draw: () => renderPage(doc, pageNumber, options), near: false, queued: false });
  nearObserver.observe(box);
  farObserver.observe(box);
  return box;
}
