// Barra de progreso para operaciones largas.

import { h } from './dom';

export interface Progress {
  element: HTMLElement;
  /** fraction entre 0 y 1; label opcional, por ejemplo "Página 3 de 20". */
  set(fraction: number, label?: string): void;
  show(label?: string): void;
  hide(): void;
}

export function createProgress(): Progress {
  const bar = h('div', { class: 'progress-bar' });
  const track = h(
    'div',
    { class: 'progress-track', attrs: { role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100' } },
    bar,
  );
  const text = h('p', { class: 'progress-label' });
  const element = h('div', { class: 'progress' }, track, text);
  element.hidden = true;

  const set = (fraction: number, label?: string) => {
    const pct = Math.round(Math.min(1, Math.max(0, fraction)) * 100);
    bar.style.width = `${pct}%`;
    track.setAttribute('aria-valuenow', String(pct));
    text.textContent = label ? `${label} · ${pct} %` : `${pct} %`;
  };

  return {
    element,
    set,
    show(label) {
      element.hidden = false;
      set(0, label);
    },
    hide() {
      element.hidden = true;
    },
  };
}
