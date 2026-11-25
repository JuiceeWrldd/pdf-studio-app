// Recuadro "Reparar y continuar": aparece cuando un PDF se puede ver pero la
// herramienta no lo puede modificar porque su estructura interna está dañada.

import { h } from './dom';

/**
 * Muestra el recuadro justo después de `anchor` y espera la respuesta.
 * Devuelve true si la usuaria elige reparar, false si omite el archivo.
 */
export function promptRepair(anchor: HTMLElement, fileName: string): Promise<boolean> {
  return new Promise((resolve) => {
    const repair = h('button', { class: 'btn btn-primary', text: 'Reparar y continuar', attrs: { type: 'button' } });
    const skip = h('button', { class: 'btn btn-ghost', text: 'Omitir este archivo', attrs: { type: 'button' } });
    const panel = h('section', { class: 'panel repair-panel', attrs: { 'aria-label': 'PDF con daños' } },
      h('h2', { class: 'panel-title', text: '🛠️ Este PDF tiene daños' }),
      h('p', { class: 'password-file', text: fileName }),
      h('p', { text: 'Se puede ver, pero su estructura interna está dañada y esta herramienta no puede modificarlo así. Se puede reparar y seguir aquí mismo.' }),
      h('div', { class: 'inline-actions' }, repair, skip),
      h('p', { class: 'hint', text: 'La reparación se hace en tu dispositivo, sobre una copia en memoria: tu archivo original no cambia y nada se envía a internet.' }),
    );
    const finish = (value: boolean) => {
      panel.remove();
      resolve(value);
    };
    repair.addEventListener('click', () => finish(true));
    skip.addEventListener('click', () => finish(false));
    anchor.after(panel);
    repair.focus();
  });
}
