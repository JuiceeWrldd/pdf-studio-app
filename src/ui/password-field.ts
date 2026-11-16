// Campo para escribir una contraseña, con botón de mostrar/ocultar.
// El valor nunca se guarda: vive solo en el campo hasta que se usa o se borra.

import { h, icon } from './dom';
import { icons } from './icons';

export interface PasswordField {
  element: HTMLElement;
  input: HTMLInputElement;
  readonly value: string;
  setError(message: string): void;
  /** Vacía el campo y lo vuelve a ocultar. */
  clear(): void;
}

let count = 0;

export function passwordField(label: string, hint?: string, onChange?: () => void): PasswordField {
  const id = `password-field-${++count}`;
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
  const toggle = h('button', { class: 'btn btn-ghost', attrs: { type: 'button' } });
  const paint = () => {
    const visible = input.type === 'text';
    toggle.replaceChildren(icon(visible ? icons.eyeOff : icons.eye), visible ? 'Ocultar' : 'Mostrar');
    toggle.setAttribute('aria-pressed', String(visible));
    toggle.setAttribute('aria-label', `${visible ? 'Ocultar' : 'Mostrar'}: ${label}`);
  };
  toggle.addEventListener('click', () => {
    input.type = input.type === 'password' ? 'text' : 'password';
    paint();
    input.focus();
  });
  paint();

  const error = h('p', { class: 'field-error', attrs: { role: 'alert' } });
  input.addEventListener('input', () => {
    error.textContent = '';
    onChange?.();
  });

  const element = h('div', { class: 'field' },
    h('label', { class: 'field-label', text: label, attrs: { for: id } }),
    h('div', { class: 'password-row' }, input, toggle),
    error,
    hint ? h('p', { class: 'hint', text: hint }) : null,
  );

  return {
    element,
    input,
    get value() {
      return input.value;
    },
    setError(message: string) {
      error.textContent = message;
    },
    clear() {
      input.value = '';
      input.type = 'password';
      error.textContent = '';
      paint();
    },
  };
}
