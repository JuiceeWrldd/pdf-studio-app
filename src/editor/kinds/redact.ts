// Rectángulo de "Tapar datos": un recuadro negro (o blanco) sobre lo que se
// quiere eliminar.
//
// A diferencia del corrector de "Editar PDF", este recuadro no se escribe
// encima del PDF: la herramienta convierte en imagen cada página que tenga
// recuadros, con los recuadros ya pintados (ver tools/redact). Por eso este
// tipo solo sabe dibujarse en pantalla y en un canvas (`paint`).

import type { EditorElement, ElementKind } from '../types';

export interface RedactBoxElement extends EditorElement {
  type: 'redact';
  w: number;
  h: number;
  /** Color del recuadro, #rrggbb (negro o blanco). */
  color: string;
}

export const redactKind: ElementKind<RedactBoxElement> = {
  type: 'redact',
  handles: 'corners',
  minSize: 2,
  createView(_element, host) {
    const fill = document.createElement('div');
    fill.className = 'ed-redact';
    host.append(fill);
    return {
      update(next) {
        const box = next as RedactBoxElement;
        fill.style.background = box.color;
        fill.classList.toggle('is-light', box.color.toLowerCase() === '#ffffff');
      },
    };
  },
  async export() {
    // No se usa: la página completa se convierte en imagen con paint().
    throw new Error('Los recuadros de "Tapar datos" se pintan sobre la imagen de la página.');
  },
  paint(box, ctx, scale) {
    // Se agranda medio píxel por lado para que el borde no deje asomar nada
    // por el suavizado del canvas.
    ctx.fillStyle = box.color;
    ctx.fillRect(
      Math.floor(box.x * scale) - 0.5,
      Math.floor(box.y * scale) - 0.5,
      Math.ceil(box.w * scale) + 1.5,
      Math.ceil(box.h * scale) + 1.5,
    );
  },
};
