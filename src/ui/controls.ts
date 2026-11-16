// Controles sencillos para las opciones de cada herramienta.

import { h } from './dom';

export interface Option<T extends string> {
  value: T;
  label: string;
}

export interface Segmented<T extends string> {
  element: HTMLElement;
  readonly value: T;
  set(value: T): void;
  setDisabled(disabled: boolean): void;
}

/** Grupo de botones donde solo uno queda elegido (como botones de radio grandes). */
export function segmented<T extends string>(
  label: string,
  options: Option<T>[],
  initial: T,
  onChange?: (value: T) => void,
): Segmented<T> {
  let current = initial;
  const buttons = options.map((option) =>
    h('button', {
      class: 'segment',
      text: option.label,
      attrs: { type: 'button', role: 'radio' },
      on: {
        click: () => {
          if (current === option.value) return;
          current = option.value;
          paint();
          onChange?.(current);
        },
      },
    }),
  );
  const paint = () =>
    buttons.forEach((button, i) => {
      const on = options[i].value === current;
      button.classList.toggle('is-selected', on);
      button.setAttribute('aria-checked', String(on));
    });
  paint();

  const element = h('div', { class: 'field' },
    h('span', { class: 'field-label', text: label }),
    h('div', { class: 'segmented', attrs: { role: 'radiogroup', 'aria-label': label } }, ...buttons),
  );
  return {
    element,
    get value() {
      return current;
    },
    set(value: T) {
      current = value;
      paint();
    },
    setDisabled(disabled: boolean) {
      for (const button of buttons) button.disabled = disabled;
    },
  };
}

export interface Slider {
  element: HTMLElement;
  readonly value: number;
  /** Cambia el valor sin avisar a onChange. */
  set(value: number): void;
}

let sliderCount = 0;

/** Control deslizante con el valor visible al lado. */
export function slider(
  label: string,
  options: { min: number; max: number; step: number; value: number; format: (value: number) => string },
  onChange?: (value: number) => void,
): Slider {
  const id = `slider-${++sliderCount}`;
  const input = h('input', {
    class: 'slider',
    attrs: {
      id,
      type: 'range',
      min: String(options.min),
      max: String(options.max),
      step: String(options.step),
      value: String(options.value),
    },
  });
  const output = h('span', { class: 'slider-value', text: options.format(options.value) });
  input.addEventListener('input', () => {
    output.textContent = options.format(Number(input.value));
    onChange?.(Number(input.value));
  });
  const element = h('div', { class: 'field' },
    h('label', { class: 'field-label', text: label, attrs: { for: id } }),
    h('div', { class: 'slider-row' }, input, output),
  );
  return {
    element,
    get value() {
      return Number(input.value);
    },
    set(value: number) {
      const clamped = Math.min(options.max, Math.max(options.min, value));
      input.value = String(clamped);
      output.textContent = options.format(Number(input.value));
    },
  };
}

export interface Checkbox {
  element: HTMLElement;
  readonly checked: boolean;
  /** Marca o desmarca sin avisar a onChange. */
  set(checked: boolean): void;
}

let checkboxCount = 0;

/** Casilla de verificación con una explicación opcional debajo. */
export function checkbox(label: string, hint?: string, onChange?: (checked: boolean) => void): Checkbox {
  const id = `checkbox-${++checkboxCount}`;
  const input = h('input', { class: 'checkbox', attrs: { id, type: 'checkbox' } });
  input.addEventListener('change', () => onChange?.(input.checked));
  const element = h('div', { class: 'field' },
    h('label', { class: 'checkbox-row', attrs: { for: id } }, input, h('span', { class: 'field-label', text: label })),
    hint ? h('p', { class: 'hint', text: hint }) : null,
  );
  return {
    element,
    get checked() {
      return input.checked;
    },
    set(checked: boolean) {
      input.checked = checked;
    },
  };
}

export interface TextField {
  element: HTMLElement;
  input: HTMLInputElement;
  readonly value: string;
  setError(message: string): void;
}

let textFieldCount = 0;

/** Campo de texto (o de número) con etiqueta, ayuda y espacio para un error. */
export function textField(
  label: string,
  options: { placeholder?: string; value?: string; hint?: string; type?: 'text' | 'number'; min?: number; max?: number } = {},
  onChange?: (value: string) => void,
): TextField {
  const id = `text-field-${++textFieldCount}`;
  const attrs: Record<string, string> = { id, type: options.type ?? 'text', autocomplete: 'off' };
  if (options.placeholder) attrs.placeholder = options.placeholder;
  if (options.min !== undefined) attrs.min = String(options.min);
  if (options.max !== undefined) attrs.max = String(options.max);
  if (options.type === 'number') attrs.inputmode = 'numeric';
  const input = h('input', { class: `text-input${options.type === 'number' ? ' is-short' : ''}`, attrs });
  if (options.value !== undefined) input.value = options.value;
  const error = h('p', { class: 'field-error', attrs: { role: 'alert' } });
  input.addEventListener('input', () => {
    error.textContent = '';
    onChange?.(input.value);
  });
  const element = h('div', { class: 'field' },
    h('label', { class: 'field-label', text: label, attrs: { for: id } }),
    input,
    error,
    options.hint ? h('p', { class: 'hint', text: options.hint }) : null,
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
  };
}

export interface ColorPicker {
  element: HTMLElement;
  /** Color elegido, en formato #rrggbb. */
  readonly value: string;
  /** Cambia el color sin avisar a onChange. */
  set(value: string): void;
}

/** Colores sugeridos más un selector para elegir cualquier otro. */
export function colorPicker(
  label: string,
  presets: { value: string; label: string }[],
  initial: string,
  onChange?: (value: string) => void,
): ColorPicker {
  let current = initial;
  const custom = h('input', {
    class: 'color-input',
    title: 'Elegir otro color',
    attrs: { type: 'color', value: initial, 'aria-label': 'Elegir otro color' },
  });
  const buttons = presets.map((preset) => {
    const dot = h('span', { class: 'swatch-dot' });
    dot.style.background = preset.value;
    return h('button', {
      class: 'segment swatch',
      attrs: { type: 'button', role: 'radio' },
      on: { click: () => choose(preset.value) },
    }, dot, preset.label);
  });
  const paint = () =>
    buttons.forEach((button, i) => {
      const on = presets[i].value.toLowerCase() === current.toLowerCase();
      button.classList.toggle('is-selected', on);
      button.setAttribute('aria-checked', String(on));
    });
  function choose(value: string): void {
    current = value;
    custom.value = value;
    paint();
    onChange?.(current);
  }
  custom.addEventListener('input', () => {
    current = custom.value;
    paint();
    onChange?.(current);
  });
  paint();
  const element = h('div', { class: 'field' },
    h('span', { class: 'field-label', text: label }),
    h('div', { class: 'segmented', attrs: { role: 'radiogroup', 'aria-label': label } }, ...buttons, custom),
  );
  return {
    element,
    get value() {
      return current;
    },
    set(value: string) {
      current = value;
      custom.value = value;
      paint();
    },
  };
}
