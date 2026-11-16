// Controles de giro para el elemento seleccionado: un campo con el ángulo
// exacto y botones para girar 90° a la izquierda o a la derecha.
// Los usan Editar PDF y las herramientas que se basen en el editor (Firmar…).

import { normalizeDegrees } from '../editor/pdf-geometry';
import { h, icon } from './dom';
import { icons } from './icons';

export interface RotationControls {
  element: HTMLElement;
  /** Muestra el ángulo del elemento seleccionado. */
  set(angle: number): void;
}

let count = 0;

/** `onRotate` recibe el ángulo nuevo, ya llevado a (-180°, 180°]. */
export function rotationControls(onRotate: (angle: number) => void): RotationControls {
  const id = `rotation-${++count}`;
  let current = 0;
  /**
   * Solo se aplica un ángulo que la persona escribió. Sin esto, al salir del
   * campo el navegador avisa un "cambio" y el número se aplicaba al elemento
   * que estuviera seleccionado en ese momento (que podía ser otro).
   */
  let typed = false;
  const input = h('input', {
    class: 'text-input is-angle',
    attrs: { id, type: 'number', min: '-180', max: '180', step: '1', inputmode: 'numeric', value: '0' },
  });
  const commit = () => {
    if (!typed) return;
    typed = false;
    const value = Number(input.value.replace(',', '.'));
    if (!Number.isFinite(value)) {
      input.value = String(current);
      return;
    }
    current = normalizeDegrees(Math.round(value * 10) / 10);
    input.value = String(current);
    onRotate(current);
  };
  input.addEventListener('input', () => {
    typed = true;
  });
  input.addEventListener('change', commit);
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      commit();
    }
  });
  const turn = (by: number) => {
    current = normalizeDegrees(current + by);
    input.value = String(current);
    onRotate(current);
  };
  const left = h('button', {
    class: 'icon-btn icon-btn-small is-neutral',
    title: 'Girar 90° a la izquierda',
    attrs: { type: 'button', 'aria-label': 'Girar 90° a la izquierda' },
    on: { click: () => turn(-90) },
  }, icon(icons.rotateLeft));
  const right = h('button', {
    class: 'icon-btn icon-btn-small is-neutral',
    title: 'Girar 90° a la derecha',
    attrs: { type: 'button', 'aria-label': 'Girar 90° a la derecha' },
    on: { click: () => turn(90) },
  }, icon(icons.rotateRight));

  const element = h('div', { class: 'field' },
    h('label', { class: 'field-label', text: 'Giro', attrs: { for: id } }),
    h('div', { class: 'rotation-row' }, left, input, h('span', { class: 'rotation-unit', text: '°' }), right),
  );
  return {
    element,
    set(angle: number) {
      // Al cambiar la selección, lo que se estaba escribiendo se descarta.
      current = normalizeDegrees(angle);
      typed = false;
      input.value = String(Math.round(current * 10) / 10);
    },
  };
}
