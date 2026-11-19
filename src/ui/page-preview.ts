// Vista previa de una página con algo dibujado encima (marca de agua, número…).
// La página se dibuja una vez con pdf.js y se guarda; al cambiar una opción
// solo se vuelve a pintar la capa de encima, por eso responde al instante.

import type { LoadedPdf } from '../lib/pdf';
import { freeCanvas, renderPage } from '../lib/thumbnails';
import { h, icon } from './dom';
import { icons } from './icons';

export interface PreviewInfo {
  /** Página que se está mostrando (desde 1). */
  pageNumber: number;
  /** Tamaño visual de la página en puntos PDF. */
  width: number;
  height: number;
  /** Píxeles del canvas por cada punto PDF. */
  scale: number;
}

export interface PagePreview {
  element: HTMLElement;
  /** Vuelve a pintar la capa de encima (después de cambiar una opción). */
  refresh(): void;
  /** Muestra otra página. */
  show(pageNumber: number): void;
  readonly pageNumber: number;
}

export function createPagePreview(
  pdf: LoadedPdf,
  options: {
    title: string;
    /** Lado más largo de la vista previa, en píxeles CSS. */
    maxSize?: number;
    /** Dibuja sobre la página; el canvas ya contiene la página original. */
    draw: (ctx: CanvasRenderingContext2D, info: PreviewInfo) => void;
  },
): PagePreview {
  const maxSize = options.maxSize ?? 480;
  let current = 1;
  let base: { canvas: HTMLCanvasElement; info: PreviewInfo } | undefined;
  let token = 0;

  const canvas = h('canvas', { class: 'preview-canvas', attrs: { role: 'img', 'aria-label': options.title } });
  const label = h('span', { class: 'preview-page' });
  const previous = h('button', {
    class: 'icon-btn icon-btn-small is-neutral',
    title: 'Página anterior',
    attrs: { type: 'button', 'aria-label': 'Ver la página anterior' },
    on: { click: () => show(current - 1) },
  }, icon(icons.back));
  const next = h('button', {
    class: 'icon-btn icon-btn-small is-neutral',
    title: 'Página siguiente',
    attrs: { type: 'button', 'aria-label': 'Ver la página siguiente' },
    on: { click: () => show(current + 1) },
  }, icon(icons.forward));
  const pager = h('div', { class: 'preview-pager' }, previous, label, next);
  pager.hidden = pdf.pageCount < 2;

  const element = h('section', { class: 'panel preview-panel' },
    h('h2', { class: 'panel-title', text: options.title }),
    h('div', { class: 'preview-stage' }, canvas),
    pager,
  );

  function paint(): void {
    if (!base) return;
    canvas.width = base.canvas.width;
    canvas.height = base.canvas.height;
    canvas.style.width = base.canvas.style.width;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(base.canvas, 0, 0);
    options.draw(ctx, base.info);
  }

  function show(pageNumber: number): void {
    current = Math.min(pdf.pageCount, Math.max(1, pageNumber));
    label.textContent = `Página ${current} de ${pdf.pageCount}`;
    previous.disabled = current <= 1;
    next.disabled = current >= pdf.pageCount;
    const mine = ++token;
    void (async () => {
      try {
        const rendered = await renderPage(pdf.preview, current, { maxSize });
        if (mine !== token) return freeCanvas(rendered); // ya se pidió otra página
        const page = await pdf.preview.getPage(current);
        const view = page.getViewport({ scale: 1 });
        if (mine !== token) return freeCanvas(rendered);
        if (base) freeCanvas(base.canvas);
        base = {
          canvas: rendered,
          info: { pageNumber: current, width: view.width, height: view.height, scale: rendered.width / view.width },
        };
        paint();
      } catch {
        /* sin vista previa: la herramienta sigue funcionando */
      }
    })();
  }

  show(1);

  return {
    element,
    refresh: paint,
    show,
    get pageNumber() {
      return current;
    },
  };
}
