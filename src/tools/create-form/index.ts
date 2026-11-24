// Crear formularios: agrega campos rellenables a un PDF con el editor visual.
//
// Campos de texto (una o varias líneas), casillas, opciones (botones
// redondos agrupados) y listas desplegables. Cada campo tiene un nombre; se
// mueve, se cambia de tamaño y se borra. Al descargar se convierten en campos
// reales del PDF que se pueden llenar en cualquier lector (y en "Rellenar
// formularios").

import { formatSize, outputName } from '../../lib/download';
import { updateAppearances } from '../../lib/forms';
import { openForEdit, savePdf, type LoadedPdf } from '../../lib/pdf';
import { embedFullSans } from '../../lib/text-marks';
import { exportElements } from '../../editor/export';
import { FORM_FIELD_KINDS, type FieldType, type FormFieldElement } from '../../editor/kinds/form-field';
import { createPageEditor, type PageEditor } from '../../editor/page-editor';
import type { PagePoint } from '../../editor/types';
import { checkbox, textField } from '../../ui/controls';
import { h, icon, notice } from '../../ui/dom';
import { icons } from '../../ui/icons';
import { createPdfLoader } from '../../ui/pdf-loader';
import { createProgress } from '../../ui/progress';
import { createTaskRunner, pagesLabel } from '../../ui/task';
import { resultButtons, deliver } from '../../ui/chain';

type ToolId = 'select' | FieldType;

const HINTS: Record<ToolId, string> = {
  select: 'Toca un campo para cambiarle el nombre o las opciones. Se mueve arrastrándolo y sus esquinas cambian el tamaño.',
  'field-text': 'Arrastra sobre la página para dibujar el campo de texto (o haz un clic para uno de tamaño normal).',
  'field-check': 'Haz clic donde va la casilla.',
  'field-radio': 'Haz clic donde va cada opción. Las opciones seguidas quedan en el mismo grupo: solo se podrá marcar una.',
  'field-dropdown': 'Arrastra sobre la página para dibujar la lista (o haz un clic para una de tamaño normal).',
};

/** Tamaño de un campo creado con un clic, en puntos. */
const DEFAULT_SIZE: Record<FieldType, { w: number; h: number }> = {
  'field-text': { w: 180, h: 22 },
  'field-check': { w: 14, h: 14 },
  'field-radio': { w: 14, h: 14 },
  'field-dropdown': { w: 160, h: 22 },
};
const PREFIX: Record<FieldType, string> = {
  'field-text': 'texto',
  'field-check': 'casilla',
  'field-radio': 'grupo',
  'field-dropdown': 'lista',
};

const isField = (item: { type: string }): item is FormFieldElement => item.type.startsWith('field-');

export function mountCreateForm(root: HTMLElement): () => void {
  let pdf: LoadedPdf | undefined;
  let editor: PageEditor | undefined;
  let tool: ToolId = 'field-text';
  /** Nombres de los campos que el PDF ya trae (no se pueden repetir). */
  let existingNames = new Set<string>();
  /** Grupo de opciones en el que caen los botones redondos nuevos. */
  let currentGroup = '';

  const messages = h('div', { class: 'messages' });
  const progress = createProgress();
  const fileBar = h('p', { class: 'summary' });
  const editorSlot = h('div');
  const hint = h('p', { class: 'editor-hint', attrs: { role: 'status' } });

  const toolButton = (id: ToolId, label: string, svg: string) =>
    h('button', {
      class: 'btn btn-ghost tool-btn',
      attrs: { type: 'button', 'aria-pressed': 'false' },
      on: { click: () => setTool(id) },
    }, icon(svg), label);
  const toolButtons: Record<ToolId, HTMLButtonElement> = {
    select: toolButton('select', 'Seleccionar', icons.pointer),
    'field-text': toolButton('field-text', 'Texto', icons.addText),
    'field-check': toolButton('field-check', 'Casilla', icons.checkSquare),
    'field-radio': toolButton('field-radio', 'Opción', icons.radio),
    'field-dropdown': toolButton('field-dropdown', 'Lista', icons.dropdown),
  };
  const newGroup = h('button', { class: 'btn btn-ghost btn-small', attrs: { type: 'button' } }, icon(icons.plus), 'Nuevo grupo de opciones');
  const undoButton = h('button', { class: 'btn btn-ghost', attrs: { type: 'button' } }, icon(icons.undo), 'Deshacer');
  const deleteButton = h('button', { class: 'btn btn-ghost', attrs: { type: 'button' } }, icon(icons.trash), 'Borrar');
  const toolbar = h('div', { class: 'toolbar editor-toolbar', attrs: { role: 'toolbar', 'aria-label': 'Campos del formulario' } },
    ...Object.values(toolButtons), h('span', { class: 'toolbar-gap' }), undoButton, deleteButton);

  // --- Propiedades del campo seleccionado ---------------------------------------------
  let lastEdit = { key: '', time: 0 };
  const apply = (patch: Partial<FormFieldElement>) => {
    const selected = editor?.selected;
    if (!selected || !isField(selected)) return;
    const key = `${selected.id}:${Object.keys(patch).join()}`;
    const now = performance.now();
    const same = key === lastEdit.key && now - lastEdit.time < 1500;
    lastEdit = { key, time: now };
    editor!.change(selected.id, patch, { undoable: !same });
    if (patch.name && selected.type === 'field-radio') currentGroup = patch.name;
  };
  const nameField = textField('Nombre del campo', { hint: 'Sirve para reconocer el campo. Sin repetir.' }, (value) => apply({ name: value.trim() }));
  const valueField = textField('Valor de esta opción', { hint: 'Lo que queda guardado si se marca esta opción.' }, (value) => apply({ value: value.trim() }));
  const multiline = checkbox('Varias líneas', undefined, (checked) => apply({ multiline: checked }));
  const optionsInput = h('textarea', { class: 'text-input form-textarea', attrs: { id: 'create-form-options', rows: '4' } });
  optionsInput.addEventListener('input', () => apply({ options: optionsInput.value.split('\n').map((line) => line.trim()).filter(Boolean) }));
  const optionsField = h('div', { class: 'field' },
    h('label', { class: 'field-label', text: 'Opciones de la lista (una por línea)', attrs: { for: 'create-form-options' } }),
    optionsInput);
  const empty = h('p', { class: 'hint', text: 'Selecciona un campo para cambiar su nombre y sus opciones.' });
  const properties = h('section', { class: 'panel editor-options' },
    h('div', { class: 'options-grid' }, nameField.element, valueField.element, multiline.element, optionsField, h('div', { class: 'field' }, newGroup), empty));

  const saveButton = h('button', { class: 'btn btn-primary btn-large', attrs: { type: 'button' } }, icon(icons.download), 'Guardar y descargar');
  const results = h('div', { class: 'results' },
    fileBar, toolbar, hint, properties, editorSlot, h('div', { class: 'actions' }, saveButton, resultButtons(saveButton)));
  results.hidden = true;

  /** Siguiente nombre libre con ese prefijo: texto_1, texto_2… */
  function freeName(prefix: string): string {
    const used = new Set([...existingNames, ...(editor?.elements ?? []).filter(isField).map((item) => item.name)]);
    for (let n = 1; ; n++) if (!used.has(`${prefix}_${n}`)) return `${prefix}_${n}`;
  }

  function setTool(next: ToolId): void {
    if (!editor) return;
    tool = next;
    for (const [id, button] of Object.entries(toolButtons)) {
      button.classList.toggle('is-active', id === tool);
      button.setAttribute('aria-pressed', String(id === tool));
    }
    hint.textContent = HINTS[tool];
    editor.cancelPlacement();
    if (tool !== 'select') startField(tool);
    refresh();
  }

  function startField(type: FieldType): void {
    const size = DEFAULT_SIZE[type];
    const fixed = type === 'field-check' || type === 'field-radio';
    const make = (point: PagePoint): FormFieldElement => {
      const base = { type, page: point.page, x: point.x, y: point.y, w: size.w, h: size.h } as Omit<FormFieldElement, 'id' | 'name'>;
      if (type === 'field-radio') {
        if (!currentGroup) currentGroup = freeName(PREFIX[type]);
        const taken = new Set((editor!.elements.filter(isField)).filter((item) => item.type === 'field-radio' && item.name === currentGroup).map((item) => item.value));
        let n = 1;
        while (taken.has(`opcion_${n}`)) n++;
        return { ...base, name: currentGroup, value: `opcion_${n}` } as FormFieldElement;
      }
      if (type === 'field-dropdown') return { ...base, name: freeName(PREFIX[type]), options: ['Opción 1', 'Opción 2', 'Opción 3'] } as FormFieldElement;
      return { ...base, name: freeName(PREFIX[type]), multiline: false } as FormFieldElement;
    };
    if (fixed) {
      // Casillas y opciones: un clic las pone, centradas donde se hizo clic.
      editor!.startPlacement({
        mode: 'click',
        repeat: true,
        onPlace: (point) => {
          const item = make(point);
          editor!.add<FormFieldElement>({ ...item, x: point.x - size.w / 2, y: point.y - size.h / 2 });
        },
      });
      return;
    }
    const boxFrom = (a: PagePoint, b: PagePoint) => ({
      x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.max(8, Math.abs(b.x - a.x)), h: Math.max(8, Math.abs(b.y - a.y)),
    });
    editor!.startPlacement({
      mode: 'drag',
      repeat: true,
      onStart: (point) => editor!.add<FormFieldElement>({ ...make(point), ...boxFrom(point, point) }).id,
      onDrag: (id, start, point) => editor!.change(id, boxFrom(start, point)),
      onEnd: (id, start, _point, moved) => {
        if (!moved) editor!.change(id, { x: start.x, y: start.y - size.h / 2, w: size.w, h: size.h });
      },
    });
  }

  newGroup.addEventListener('click', () => {
    currentGroup = freeName(PREFIX['field-radio']);
    setTool('field-radio');
  });

  function refresh(): void {
    if (!editor) return;
    const selected = editor.selected && isField(editor.selected) ? editor.selected : null;
    const radioTool = tool === 'field-radio' && !selected;
    nameField.element.hidden = !selected;
    valueField.element.hidden = selected?.type !== 'field-radio';
    multiline.element.hidden = selected?.type !== 'field-text';
    optionsField.hidden = selected?.type !== 'field-dropdown';
    newGroup.parentElement!.hidden = !(radioTool || selected?.type === 'field-radio');
    empty.hidden = !!selected || radioTool;
    if (selected) {
      // Nombre del grupo para las opciones; nombre del campo para lo demás.
      nameField.element.querySelector('label')!.textContent = selected.type === 'field-radio' ? 'Nombre del grupo' : 'Nombre del campo';
      if (document.activeElement !== nameField.input) nameField.input.value = selected.name;
      if (document.activeElement !== valueField.input) valueField.input.value = selected.value ?? '';
      multiline.set(!!selected.multiline);
      if (document.activeElement !== optionsInput) optionsInput.value = (selected.options ?? []).join('\n');
    }
    undoButton.disabled = !editor.canUndo;
    deleteButton.disabled = !selected;
    saveButton.disabled = !editor.elements.some(isField);
  }

  /** Revisa nombres y opciones antes de guardar. Devuelve el problema, o null si todo está bien. */
  function problem(fields: FormFieldElement[]): string | null {
    const kindByName = new Map<string, FieldType>();
    const radioValues = new Map<string, Set<string>>();
    for (const field of fields) {
      if (!field.name) return 'Hay un campo sin nombre. Selecciónalo y escríbele uno.';
      if (existingNames.has(field.name)) return `El PDF ya tiene un campo llamado "${field.name}". Usa otro nombre.`;
      const before = kindByName.get(field.name);
      if (before && (before !== 'field-radio' || field.type !== 'field-radio')) return `Hay dos campos llamados "${field.name}". Cada campo necesita un nombre distinto.`;
      kindByName.set(field.name, field.type);
      if (field.type === 'field-radio') {
        if (!field.value) return `Una opción del grupo "${field.name}" no tiene valor.`;
        const values = radioValues.get(field.name) ?? new Set<string>();
        if (values.has(field.value)) return `En el grupo "${field.name}" hay dos opciones con el valor "${field.value}".`;
        values.add(field.value);
        radioValues.set(field.name, values);
      }
      if (field.type === 'field-dropdown' && !(field.options?.length)) return `La lista "${field.name}" no tiene opciones.`;
    }
    return null;
  }

  const loader = createPdfLoader({
    multiple: false,
    title: 'Arrastra aquí el PDF al que quieres agregar campos',
    messages,
    progress,
    onLoaded: ([loaded]) => {
      void (async () => {
        pdf = loaded;
        loader.element.hidden = true;
        try {
          existingNames = new Set((await openForEdit(loaded.bytes)).getForm().getFields().map((field) => field.getName()));
        } catch {
          existingNames = new Set();
        }
        fileBar.textContent = `${pdf.name} · ${pagesLabel(pdf.pageCount)}${existingNames.size ? ` · ya trae ${existingNames.size} ${existingNames.size === 1 ? 'campo' : 'campos'}` : ''}`;
        editor = createPageEditor(loaded, {
          kinds: FORM_FIELD_KINDS,
          onChange: refresh,
          onSelect: () => {
            const selected = editor?.selected;
            if (selected && selected.type === 'field-radio') currentGroup = (selected as FormFieldElement).name;
            refresh();
          },
        });
        editorSlot.replaceChildren(editor.element);
        results.hidden = false;
        setTool('field-text');
        toolbar.scrollIntoView({ block: 'start', behavior: 'smooth' });
      })();
    },
  });

  root.append(messages, loader.element, results, progress.element);
  const run = createTaskRunner(messages, progress, () => [saveButton], () => !!pdf?.unlocked);

  undoButton.addEventListener('click', () => editor?.undo());
  deleteButton.addEventListener('click', () => {
    const selected = editor?.selected;
    if (selected) editor!.remove(selected.id);
  });

  saveButton.addEventListener('click', () => {
    if (!pdf || !editor) return;
    const current = pdf;
    editor.select(null);
    const fields = structuredClone(editor.elements.filter(isField));
    const issue = problem(fields);
    if (issue) {
      messages.replaceChildren(notice('error', issue));
      messages.scrollIntoView({ block: 'center', behavior: 'smooth' });
      return;
    }
    void run('Creando el formulario', async (report) => {
      const doc = await openForEdit(current.bytes);
      await exportElements(doc, fields, FORM_FIELD_KINDS, (fraction) => report(fraction * 0.7));
      await updateAppearances(doc, () => embedFullSans(doc));
      const bytes = await savePdf(doc);
      report(1);
      const name = outputName(current.name, 'formulario', 'pdf');
      deliver(bytes, name);
      const count = new Set(fields.map((field) => field.name)).size;
      return `Listo: se descargó "${name}" con ${count === 1 ? '1 campo' : `${count} campos`} para llenar (${formatSize(bytes.length)}).`;
    });
  });

  return () => {
    editor?.destroy();
    editor = undefined;
    pdf?.destroy();
    pdf = undefined;
  };
}
