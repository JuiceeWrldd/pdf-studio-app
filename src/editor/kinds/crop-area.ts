// Área de "Recortar PDF": el recuadro con la parte de la página que se
// conserva. Lo de afuera se ve oscurecido (cuatro franjas que llegan justo
// hasta el borde de la página). No se escribe en el PDF: la herramienta usa su
// posición para cambiar el área visible (CropBox).

import type { EditorElement, ElementKind } from '../types';

export interface CropAreaElement extends EditorElement {
  type: 'crop-area';
  w: number;
  h: number;
}

export const cropAreaKind: ElementKind<CropAreaElement> = {
  type: 'crop-area',
  handles: 'corners',
  minSize: 18,
  removable: false,
  updateOnMove: true,
  createView(_element, host, api) {
    const shade = () => Object.assign(document.createElement('div'), { className: 'ed-crop-area-shade' });
    const [top, bottom, left, right] = [shade(), shade(), shade(), shade()];
    // Líneas guía en tercios, como en una cámara.
    const grid = Object.assign(document.createElement('div'), { className: 'ed-crop-area-grid' });
    host.append(top, bottom, left, right, grid);
    const place = (node: HTMLElement, x: number, y: number, w: number, h: number) => {
      Object.assign(node.style, { left: `${x}px`, top: `${y}px`, width: `${Math.max(0, w)}px`, height: `${Math.max(0, h)}px` });
    };
    return {
      update(next, scale) {
        const area = next as CropAreaElement;
        // Medidas en píxeles, relativas a la esquina del recuadro.
        const x = area.x * scale;
        const y = area.y * scale;
        const w = area.w * scale;
        const h = area.h * scale;
        const pageW = api.pageWidth * scale;
        const pageH = api.pageHeight * scale;
        place(top, -x, -y, pageW, y);
        place(bottom, -x, h, pageW, pageH - y - h);
        place(left, -x, 0, x, h);
        place(right, w, 0, pageW - x - w, h);
      },
    };
  },
  async export() {
    throw new Error('El área de recorte no se dibuja en el PDF: cambia el área visible de la página.');
  },
};
