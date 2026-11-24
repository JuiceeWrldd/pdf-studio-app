// Rellenar formularios: llena los campos de un formulario PDF.
//
// A la izquierda, la lista de campos (texto, casillas, opciones y listas)
// con nombres legibles; a la derecha, la página con lo escrito encima de cada
// campo. Tocar un campo en la página lleva a su casilla en la lista (y marca
// o elige directamente las casillas y opciones). Opción "Aplanar".

import { formatSize, outputName } from '../../lib/download';
import { friendlyMessage } from '../../lib/errors';
import { readForm, writeForm, type FieldValue, type FormField } from '../../lib/forms';
import { openForEdit, savePdf, type LoadedPdf } from '../../lib/pdf';
import { freeCanvas, renderPage, swapCanvas } from '../../lib/thumbnails';
import { embedFullSans } from '../../lib/text-marks';
import { checkbox } from '../../ui/controls';
import { h, icon, notice } from '../../ui/dom';
import { icons } from '../../ui/icons';
import { createPdfLoader } from '../../ui/pdf-loader';
import { createProgress } from '../../ui/progress';
import { createTaskRunner, pagesLabel } from '../../ui/task';
import { resultButtons, deliver } from '../../ui/chain';

/** Ancho máximo de la página en la vista, en píxeles CSS. */
const VIEW_WIDTH = 520;

/** "natural" → "Natural"; "Opcion_2" → "Opcion 2". */
const pretty = (value: string) => {
  const clean = value.replace(/[_-]+/g, ' ').trim();
  return clean ? clean.charAt(0).toUpperCase() + clean.slice(1) : value;
};

const same = (a: FieldValue, b: FieldValue) => JSON.stringify(a) === JSON.stringify(b);

let fieldCount = 0;

export function mountFillForm(root: HTMLElement): () => void {
  let pdf: LoadedPdf | undefined;
  let fields: FormField[] = [];
  const values = new Map<string, FieldValue>();
  const inputs = new Map<string, HTMLElement>();
  let currentPage = 1;
  let focused = '';
  let renderToken = 0;

  const messages = h('div', { class: 'messages' });
  const progress = createProgress();
  const fileBar = h('p', { class: 'summary' });
  const notes = h('div', { class: 'messages' });

  const list = h('div', { class: 'form-fields' });
  const listPanel = h('section', { class: 'panel' }, h('h2', { class: 'panel-title', text: 'Campos del formulario' }), list);

  // --- Página con los valores encima ---------------------------------------------------
  const canvasSlot = h('div', { class: 'form-page-canvas' });
  const overlay = h('div', { class: 'form-page-overlay' });
  const pageNode = h('div', { class: 'form-page' }, canvasSlot, overlay);
  const pageLabel = h('span', { class: 'preview-page' });
  const previous = h('button', { class: 'icon-btn icon-btn-small is-neutral', title: 'Página anterior', attrs: { type: 'button', 'aria-label': 'Página anterior' } }, icon(icons.back));
  const next = h('button', { class: 'icon-btn icon-btn-small is-neutral', title: 'Página siguiente', attrs: { type: 'button', 'aria-label': 'Página siguiente' } }, icon(icons.forward));
  previous.addEventListener('click', () => void showPage(currentPage - 1));
  next.addEventListener('click', () => void showPage(currentPage + 1));
  const stage = h('div', { class: 'preview-stage' }, pageNode);
  const viewPanel = h('section', { class: 'panel preview-panel' },
    h('h2', { class: 'panel-title', text: 'Así queda' }),
    stage,
    h('div', { class: 'preview-pager' }, previous, pageLabel, next),
  );

  const flatten = checkbox('Aplanar el formulario', 'Los campos pasan a ser parte fija de la página: se ve igual en cualquier programa, pero ya no se podrá cambiar lo escrito.');
  const saveButton = h('button', { class: 'btn btn-primary btn-large', attrs: { type: 'button' } }, icon(icons.download), 'Guardar y descargar');
  const results = h('div', { class: 'results' },
    fileBar, notes,
    h('div', { class: 'split-layout form-layout' }, listPanel, viewPanel),
    h('section', { class: 'panel' }, flatten.element),
    h('div', { class: 'actions' }, saveButton, resultButtons(saveButton)));
  results.hidden = true;

  // --- Vista de la página ------------------------------------------------------------
  let scale = 1;

  async function showPage(pageNumber: number): Promise<void> {
    if (!pdf) return;
    currentPage = Math.min(pdf.pageCount, Math.max(1, pageNumber));
    const token = ++renderToken;
    pageLabel.textContent = `Página ${currentPage} de ${pdf.pageCount}`;
    previous.disabled = currentPage <= 1;
    next.disabled = currentPage >= pdf.pageCount;
    const view = (await pdf.preview.getPage(currentPage)).getViewport({ scale: 1 });
    if (token !== renderToken) return;
    // Tan ancha como quepa (en el celular, el ancho de la pantalla), sin pasar de VIEW_WIDTH.
    // La página se encoge un instante para medir el ancho libre (si no, ella
    // misma mantendría ancho su contenedor).
    pageNode.style.width = '0px';
    const available = stage.clientWidth > 0 ? stage.clientWidth - 24 : VIEW_WIDTH;
    scale = Math.min(VIEW_WIDTH, available, view.width * 1.2) / view.width;
    pageNode.style.width = `${view.width * scale}px`;
    pageNode.style.height = `${view.height * scale}px`;
    paintOverlay();
    const density = Math.min(window.devicePixelRatio || 1, 2);
    const canvas = await renderPage(pdf.preview, currentPage, { scale: scale * density });
    if (token !== renderToken) return freeCanvas(canvas);
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    swapCanvas(canvasSlot, canvas);
  }

  // Si cambia el ancho disponible (por ejemplo, al girar el celular), la página
  // se vuelve a ajustar. Se espera a que el cambio termine para no redibujar de más.
  let lastWidth = 0;
  let resizeTimer = 0;
  const resizeObserver = new ResizeObserver(() => {
    const width = results.clientWidth;
    if (!pdf || !width || Math.abs(width - lastWidth) < 8) return;
    const first = lastWidth === 0;
    lastWidth = width;
    if (first) return;
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => void showPage(currentPage), 150);
  });
  resizeObserver.observe(results);

  /** Texto que se muestra sobre un campo en la página. */
  function shownValue(field: FormField, option?: string): string {
    const value = values.get(field.name) ?? field.value;
    if (field.kind === 'checkbox') return value ? '✓' : '';
    if (field.kind === 'radio') return value === option ? '●' : '';
    if (Array.isArray(value)) return value.join(', ');
    return String(value);
  }

  function paintOverlay(): void {
    const boxes: HTMLElement[] = [];
    for (const field of fields) {
      for (const widget of field.widgets) {
        if (widget.page !== currentPage) continue;
        const box = h('button', {
          class: `form-box is-${field.kind}${field.readOnly ? ' is-readonly' : ''}${field.name === focused ? ' is-focused' : ''}`,
          title: field.label + (widget.option ? `: ${pretty(widget.option)}` : ''),
          attrs: { type: 'button', tabindex: '-1', 'aria-hidden': 'true' },
          on: { click: () => tapField(field, widget.option) },
        }, h('span', { class: 'form-box-value', text: shownValue(field, widget.option) }));
        Object.assign(box.style, {
          left: `${widget.x * scale}px`,
          top: `${widget.y * scale}px`,
          width: `${widget.w * scale}px`,
          height: `${widget.h * scale}px`,
          fontSize: `${Math.max(8, Math.min(widget.h * scale * 0.62, 16))}px`,
        });
        boxes.push(box);
      }
    }
    overlay.replaceChildren(...boxes);
  }

  /** Tocar un campo en la página: las casillas y opciones se marcan; lo demás lleva a su casilla de la lista. */
  function tapField(field: FormField, option?: string): void {
    if (field.readOnly) return;
    const control = inputs.get(field.name);
    if (field.kind === 'checkbox') {
      setValue(field, !(values.get(field.name) ?? field.value));
    } else if (field.kind === 'radio' && option) {
      setValue(field, option);
    }
    control?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    control?.querySelector<HTMLElement>('input, textarea, select')?.focus({ preventScroll: true });
  }

  function setValue(field: FormField, value: FieldValue, fromControl = false): void {
    values.set(field.name, value);
    if (!fromControl) syncControl(field);
    paintOverlay();
  }

  /** Pone en la lista el valor actual (cuando cambió desde la página). */
  function syncControl(field: FormField): void {
    const control = inputs.get(field.name);
    const value = values.get(field.name) ?? field.value;
    if (!control) return;
    if (field.kind === 'checkbox') control.querySelector<HTMLInputElement>('input')!.checked = Boolean(value);
    if (field.kind === 'radio') {
      control.querySelectorAll<HTMLInputElement>('input').forEach((input) => (input.checked = input.value === value));
    }
  }

  function focusField(field: FormField): void {
    focused = field.name;
    const page = field.widgets[0].page;
    if (page !== currentPage) void showPage(page);
    else paintOverlay();
  }

  // --- Lista de campos ---------------------------------------------------------------
  function buildControl(field: FormField): HTMLElement {
    const id = `form-field-${++fieldCount}`;
    const value = field.value;
    const disabled = field.readOnly;
    // Nombre del campo, con "(obligatorio)" o "(solo lectura)" si corresponde.
    const parts = () => [
      field.label,
      field.required ? h('span', { class: 'form-required', text: ' (obligatorio)' }) : '',
      disabled ? h('span', { class: 'form-readonly', text: ' (solo lectura)' }) : '',
    ];
    const label = h('label', { class: 'field-label', attrs: { for: id } }, ...parts());
    const groupLabel = () => h('span', { class: 'field-label', attrs: { id: `${id}-label` } }, ...parts());
    let control: HTMLElement;

    if (field.kind === 'text') {
      const attrs: Record<string, string> = { id, autocomplete: 'off' };
      if (field.maxLength !== undefined) attrs.maxlength = String(field.maxLength);
      const input = field.multiline
        ? h('textarea', { class: 'text-input form-textarea', attrs: { ...attrs, rows: '3' } })
        : h('input', { class: 'text-input', attrs: { ...attrs, type: 'text' } });
      input.value = String(value);
      input.disabled = disabled;
      input.addEventListener('input', () => setValue(field, input.value, true));
      control = h('div', { class: 'field' }, label, input,
        field.maxLength !== undefined ? h('p', { class: 'hint', text: `Máximo ${field.maxLength} caracteres.` }) : null);
    } else if (field.kind === 'checkbox') {
      const input = h('input', { class: 'checkbox', attrs: { id, type: 'checkbox' } });
      input.checked = Boolean(value);
      input.disabled = disabled;
      input.addEventListener('change', () => setValue(field, input.checked, true));
      control = h('div', { class: 'field' }, h('label', { class: 'checkbox-row', attrs: { for: id } }, input, h('span', { class: 'field-label' }, ...parts())));
    } else if (field.kind === 'radio') {
      const group = h('div', { class: 'form-options', attrs: { role: 'radiogroup', 'aria-labelledby': `${id}-label` } },
        ...field.options.map((option) => {
          const input = h('input', { class: 'checkbox', attrs: { type: 'radio', name: id, value: option } });
          input.checked = value === option;
          input.disabled = disabled;
          input.addEventListener('change', () => input.checked && setValue(field, option, true));
          return h('label', { class: 'checkbox-row' }, input, h('span', { text: pretty(option) }));
        }));
      const clearButton = h('button', { class: 'btn btn-ghost btn-small', text: 'Quitar selección', attrs: { type: 'button' } });
      clearButton.hidden = disabled;
      clearButton.addEventListener('click', () => setValue(field, ''));
      control = h('div', { class: 'field' }, groupLabel(), group, clearButton);
    } else if (field.kind === 'dropdown' && field.editable) {
      // Lista en la que también se puede escribir otra cosa.
      const listId = `${id}-options`;
      const input = h('input', { class: 'text-input', attrs: { id, type: 'text', list: listId, autocomplete: 'off' } });
      input.value = String(value);
      input.disabled = disabled;
      input.addEventListener('input', () => setValue(field, input.value, true));
      const datalist = h('datalist', { attrs: { id: listId } }, ...field.options.map((option) => h('option', { attrs: { value: option } })));
      control = h('div', { class: 'field' }, label, input, datalist);
    } else if (field.kind === 'list' && field.multiselect) {
      const current = new Set(Array.isArray(value) ? value : []);
      const group = h('div', { class: 'form-options', attrs: { role: 'group', 'aria-labelledby': `${id}-label` } },
        ...field.options.map((option) => {
          const input = h('input', { class: 'checkbox', attrs: { type: 'checkbox', value: option } });
          input.checked = current.has(option);
          input.disabled = disabled;
          input.addEventListener('change', () => {
            const chosen = Array.from(group.querySelectorAll<HTMLInputElement>('input:checked')).map((item) => item.value);
            setValue(field, field.options.filter((item) => chosen.includes(item)), true);
          });
          return h('label', { class: 'checkbox-row' }, input, h('span', { text: option }));
        }));
      control = h('div', { class: 'field' }, groupLabel(), group);
    } else {
      const select = h('select', { class: 'text-input', attrs: { id } },
        h('option', { text: '(sin elegir)', attrs: { value: '' } }),
        ...field.options.map((option) => h('option', { text: option, attrs: { value: option } })));
      select.value = Array.isArray(value) ? (value[0] ?? '') : String(value);
      select.disabled = disabled;
      select.addEventListener('change', () => setValue(field, field.kind === 'list' ? (select.value ? [select.value] : []) : select.value, true));
      control = h('div', { class: 'field' }, label, select);
    }
    control.classList.add('form-field');
    control.addEventListener('focusin', () => focusField(field));
    return control;
  }

  function buildList(): void {
    inputs.clear();
    let page = 0;
    const items: HTMLElement[] = [];
    for (const field of fields) {
      const fieldPage = field.widgets[0].page;
      if (fieldPage !== page) {
        page = fieldPage;
        if (pdf!.pageCount > 1) items.push(h('h3', { class: 'form-page-title', text: `Página ${page}` }));
      }
      const control = buildControl(field);
      inputs.set(field.name, control);
      items.push(control);
    }
    list.replaceChildren(...items);
  }

  const loader = createPdfLoader({
    multiple: false,
    title: 'Arrastra aquí el PDF con el formulario',
    messages,
    progress,
    onLoaded: ([loaded]) => {
      void (async () => {
        try {
          const doc = await openForEdit(loaded.bytes);
          const read = readForm(doc);
          if (read.fields.length === 0) {
            loaded.destroy();
            messages.replaceChildren(
              notice('info', read.hasXfa
                ? 'Este formulario usa un formato antiguo de Adobe (XFA) que la app no puede llenar. Ábrelo en Adobe Acrobat Reader, o usa "Editar PDF" para escribir encima.'
                : 'Este PDF no tiene campos para llenar. Usa la herramienta "Editar PDF" para escribir encima.'),
              h('a', { class: 'btn btn-secondary', attrs: { href: '#/edit' } }, icon(icons.addText), 'Ir a Editar PDF'),
            );
            return;
          }
          pdf = loaded;
          fields = read.fields;
          values.clear();
          loader.element.hidden = true;
          fileBar.textContent = `${pdf.name} · ${pagesLabel(pdf.pageCount)} · ${fields.length} ${fields.length === 1 ? 'campo' : 'campos'}`;
          const info: HTMLElement[] = [];
          if (read.skipped) info.push(notice('info', `${read.skipped === 1 ? 'Hay 1 elemento' : `Hay ${read.skipped} elementos`} del formulario que no se pueden llenar aquí (botones o firmas digitales); quedan igual.`));
          if (read.hasXfa) info.push(notice('warn', 'Este PDF trae además un formulario en formato XFA (antiguo de Adobe). Al guardar se quita, para que todos los programas muestren lo que llenaste aquí.'));
          notes.replaceChildren(...info);
          buildList();
          results.hidden = false;
          await showPage(fields[0].widgets[0].page);
        } catch (error) {
          loaded.destroy();
          messages.replaceChildren(notice('error', friendlyMessage(error, loaded.name)));
        }
      })();
    },
  });

  root.append(messages, loader.element, results, progress.element);
  const run = createTaskRunner(messages, progress, () => [saveButton], () => !!pdf?.unlocked);

  saveButton.addEventListener('click', () => {
    if (!pdf) return;
    const current = pdf;
    // Solo se escriben los campos que cambiaron: los demás quedan exactamente como venían.
    const changed = new Map([...values].filter(([name, value]) => !same(value, fields.find((field) => field.name === name)!.value)));
    const flat = flatten.checked;
    void run('Guardando el formulario', async (report) => {
      const doc = await openForEdit(current.bytes);
      report(0.3);
      await writeForm(doc, changed, () => embedFullSans(doc), flat);
      const bytes = await savePdf(doc);
      report(1);
      const name = outputName(current.name, 'rellenado', 'pdf');
      deliver(bytes, name);
      const count = changed.size;
      return `Listo: se descargó "${name}" con ${count === 1 ? '1 campo llenado' : `${count} campos llenados`}${flat ? ' y el formulario aplanado' : ''} (${formatSize(bytes.length)}).`;
    });
  });

  return () => {
    renderToken++;
    canvasSlot.querySelectorAll('canvas').forEach(freeCanvas);
    resizeObserver.disconnect();
    window.clearTimeout(resizeTimer);
    fields = [];
    values.clear();
    inputs.clear();
    pdf?.destroy();
    pdf = undefined;
  };
}
