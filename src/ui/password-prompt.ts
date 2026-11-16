// Recuadro para escribir la contraseña de un PDF protegido.
// La contraseña no se guarda en ningún lado: se entrega una sola vez a quien
// la pidió y el campo se vacía de inmediato.

import { h, icon } from './dom';
import { icons } from './icons';

let counter = 0;

/**
 * Muestra el recuadro justo después de `anchor` y espera la respuesta.
 * Devuelve la contraseña, o null si la usuaria decide omitir el archivo.
 */
export function promptPassword(anchor: HTMLElement, fileName: string, wrong: boolean): Promise<string | null> {
  return new Promise((resolve) => {
    const id = `pdf-password-${++counter}`;
    const input = h('input', {
      class: 'text-input',
      attrs: {
        id,
        type: 'password',
        // Evita que el navegador ofrezca guardar o autocompletar la contraseña.
        autocomplete: 'off',
        autocapitalize: 'off',
        autocorrect: 'off',
        spellcheck: 'false',
        'data-lpignore': 'true',
        'data-1p-ignore': 'true',
      },
    });

    const toggle = h('button', {
      class: 'btn btn-ghost',
      attrs: { type: 'button', 'aria-pressed': 'false' },
    });
    const paintToggle = () => {
      const visible = input.type === 'text';
      toggle.replaceChildren(icon(visible ? icons.eyeOff : icons.eye), visible ? 'Ocultar' : 'Mostrar');
      toggle.setAttribute('aria-pressed', String(visible));
      toggle.setAttribute('aria-label', visible ? 'Ocultar la contraseña' : 'Mostrar la contraseña');
    };
    toggle.addEventListener('click', () => {
      input.type = input.type === 'password' ? 'text' : 'password';
      paintToggle();
      input.focus();
    });
    paintToggle();

    const error = h('p', { class: 'field-error', attrs: { role: 'alert' } });
    if (wrong) error.textContent = 'La contraseña no es correcta. Revísala e inténtalo de nuevo.';

    const open = h('button', { class: 'btn btn-primary', text: 'Abrir PDF', attrs: { type: 'button' } });
    const skip = h('button', { class: 'btn btn-ghost', text: 'Omitir este archivo', attrs: { type: 'button' } });

    const panel = h('section', { class: 'panel password-panel', attrs: { 'aria-label': 'Contraseña del PDF' } },
      h('h2', { class: 'panel-title', text: '🔐 Este PDF tiene contraseña' }),
      h('p', { class: 'password-file', text: fileName }),
      h('div', { class: 'field' },
        h('label', { class: 'field-label', text: 'Escribe la contraseña para abrirlo', attrs: { for: id } }),
        h('div', { class: 'password-row' }, input, toggle),
        error,
      ),
      h('div', { class: 'inline-actions' }, open, skip),
      h('p', { class: 'hint', text: 'La contraseña se usa solo aquí, en tu computador, para abrir el archivo. No se guarda ni se envía a ningún lado.' }),
    );

    const finish = (value: string | null) => {
      // Se vacía el campo y se elimina el recuadro: no queda copia en la página.
      input.value = '';
      input.type = 'password';
      panel.remove();
      resolve(value);
    };

    open.addEventListener('click', () => {
      if (input.value === '') {
        error.textContent = 'Escribe la contraseña o elige "Omitir este archivo".';
        input.focus();
        return;
      }
      finish(input.value);
    });
    skip.addEventListener('click', () => finish(null));
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') open.click();
    });

    anchor.after(panel);
    input.focus();
  });
}
