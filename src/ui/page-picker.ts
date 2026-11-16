// Selector de páginas: cuadrícula de miniaturas para marcar con un clic y un
// campo para escribir rangos ("1-3, 5"). Ambos se mantienen sincronizados.

import { friendlyMessage } from '../lib/errors';
import type { LoadedPdf } from '../lib/pdf';
import { pagesToText, parseRanges, rangesToPages } from '../lib/ranges';
import { lazyThumbnail } from '../lib/thumbnails';
import { h } from './dom';

export interface PagePicker {
  element: HTMLElement;
  /** Páginas elegidas, numeradas desde 1 y en orden. */
  readonly pages: number[];
  /** Devuelve un mensaje de error si lo escrito no es válido; si no, null. */
  validate(): string | null;
  setDisabled(disabled: boolean): void;
}

let pickerCount = 0;

export function createPagePicker(
  pdf: LoadedPdf,
  options: { label: string; selectAll?: boolean; onChange?: (pages: number[]) => void },
): PagePicker {
  const id = `page-picker-${++pickerCount}`;
  const all = () => Array.from({ length: pdf.pageCount }, (_, i) => i + 1);
  let selection: number[] = options.selectAll ? all() : [];

  const input = h('input', {
    class: 'text-input',
    attrs: { id, type: 'text', autocomplete: 'off', spellcheck: 'false', placeholder: 'Ejemplo: 1-3, 5, 8-10' },
  });
  const error = h('p', { class: 'field-error', attrs: { role: 'alert' } });
  const selectAll = h('button', { class: 'btn btn-ghost btn-small', text: 'Seleccionar todas', attrs: { type: 'button' } });
  const selectNone = h('button', { class: 'btn btn-ghost btn-small', text: 'Quitar selección', attrs: { type: 'button' } });
  const count = h('span', { class: 'hint' });

  const cards: HTMLButtonElement[] = [];
  const grid = h('div', { class: 'page-grid' });
  for (let n = 1; n <= pdf.pageCount; n++) {
    const card = h('button', {
      class: 'page-card is-selectable',
      attrs: { type: 'button', 'aria-pressed': 'false', 'aria-label': `Página ${n}` },
      on: {
        click: () => {
          selection = selection.includes(n) ? selection.filter((p) => p !== n) : [...selection, n];
          selection.sort((a, b) => a - b);
          update(true);
        },
      },
    },
      lazyThumbnail(pdf.preview, n, { maxSize: 160 }),
      h('span', { class: 'page-number', text: String(n) }),
      h('span', { class: 'check', attrs: { 'aria-hidden': 'true' }, text: '✓' }),
    );
    cards.push(card);
    grid.append(card);
  }

  /** Actualiza miniaturas, contador y (si se pide) el texto del campo. */
  function update(writeText: boolean): void {
    if (writeText) {
      input.value = pagesToText(selection);
      error.textContent = '';
    }
    const chosen = new Set(selection);
    cards.forEach((card, index) => {
      const on = chosen.has(index + 1);
      card.classList.toggle('is-selected', on);
      card.setAttribute('aria-pressed', String(on));
    });
    count.textContent = `${selection.length} de ${pdf.pageCount} ${pdf.pageCount === 1 ? 'página' : 'páginas'}`;
    options.onChange?.(selection);
  }

  input.addEventListener('input', () => {
    error.textContent = '';
    const text = input.value.trim();
    if (text === '') {
      selection = [];
    } else {
      try {
        selection = rangesToPages(parseRanges(text, pdf.pageCount)).sort((a, b) => a - b);
      } catch (problem) {
        // Mientras se escribe (por ejemplo "1-") no se muestran errores a medias.
        if (!/[-–—,;]\s*$/.test(text)) error.textContent = friendlyMessage(problem);
      }
    }
    update(false);
  });
  selectAll.addEventListener('click', () => {
    selection = all();
    update(true);
  });
  selectNone.addEventListener('click', () => {
    selection = [];
    update(true);
  });

  const element = h('div', { class: 'page-picker' },
    h('div', { class: 'field' },
      h('label', { class: 'field-label', text: options.label, attrs: { for: id } }),
      input,
      error,
      h('div', { class: 'inline-actions' }, selectAll, selectNone, count),
    ),
    grid,
  );
  update(true);

  return {
    element,
    get pages() {
      return [...selection];
    },
    validate() {
      const text = input.value.trim();
      if (text === '') return 'Elige al menos una página.';
      try {
        parseRanges(text, pdf.pageCount);
        return null;
      } catch (problem) {
        const message = friendlyMessage(problem);
        error.textContent = message;
        return message;
      }
    },
    setDisabled(disabled: boolean) {
      input.disabled = selectAll.disabled = selectNone.disabled = disabled;
      for (const card of cards) card.disabled = disabled;
    },
  };
}
