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
  page.cleanup();
  return canvas;
}

// --- Miniaturas "perezosas": solo se dibujan cuando entran en pantalla -------
// Así un PDF de 300 páginas no bloquea la interfaz ni llena la memoria.

type Job = () => Promise<void>;
const queue: Job[] = [];
let running = false;

async function runQueue(): Promise<void> {
  if (running) return;
  running = true;
  while (queue.length) {
    const job = queue.shift()!;
    try {
      await job();
    } catch {
      /* cada miniatura maneja su propio error */
    }
    // Ceder el control entre páginas para mantener la interfaz fluida.
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  running = false;
}

const pending = new WeakMap<Element, Job>();
const observer = new IntersectionObserver(
  (entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const job = pending.get(entry.target);
      if (!job) continue;
      pending.delete(entry.target);
      observer.unobserve(entry.target);
      queue.push(job);
    }
    void runQueue();
  },
  { rootMargin: '300px' },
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
  const box = h('div', { class: 'thumb is-loading' });
  const size = options.maxSize ?? 200;
  box.style.minHeight = `${Math.round(size * 0.75)}px`;
  pending.set(box, async () => {
    if (!box.isConnected) return;
    try {
      const canvas = await renderPage(doc, pageNumber, options);
      box.style.minHeight = '';
      box.classList.remove('is-loading');
      box.replaceChildren(canvas);
    } catch {
      box.classList.remove('is-loading');
      box.classList.add('is-error');
      box.textContent = 'Sin vista previa';
    }
  });
  observer.observe(box);
  return box;
}
