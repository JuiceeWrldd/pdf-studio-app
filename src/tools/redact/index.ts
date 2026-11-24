// Tapar datos: oculta DE VERDAD la información sensible.
//
// La persona dibuja recuadros negros (o blancos) con el editor visual. Al
// aplicar, cada página que tenga recuadros se convierte en una imagen
// (200 DPI) con los recuadros ya pintados encima: el texto, las imágenes y
// los campos que había debajo dejan de existir en el archivo. Las páginas sin
// recuadros se copian tal cual (su texto sigue siendo seleccionable).
//
// Además, el PDF nuevo no lleva marcadores, adjuntos ni metadatos del
// original (solo las páginas).

import { PDFDocument } from 'pdf-lib';
import { formatSize, outputName } from '../../lib/download';
import { openForEdit, savePdf, type LoadedPdf } from '../../lib/pdf';
import { rasterizePage } from '../../lib/rasterize';
import { redactKind, type RedactBoxElement } from '../../editor/kinds/redact';
import { createPageEditor, type PageEditor } from '../../editor/page-editor';
import type { ElementKind, PagePoint } from '../../editor/types';
import { segmented } from '../../ui/controls';
import { h, icon, notice, yieldToUi } from '../../ui/dom';
import { icons } from '../../ui/icons';
import { createPdfLoader } from '../../ui/pdf-loader';
import { createProgress } from '../../ui/progress';
import { createTaskRunner, pagesLabel } from '../../ui/task';
import { resultButtons, deliver } from '../../ui/chain';

const KINDS = [redactKind] as ElementKind[];
/** Resolución de las páginas censuradas: se leen bien incluso las letras pequeñas. */
const DPI = 200;
const QUALITY = 0.9;

export const REDACT_WARNING = 'Las páginas censuradas se convierten en imagen; su texto dejará de ser seleccionable.';

type ToolId = 'select' | 'box';

const HINTS: Record<ToolId, string> = {
  select: 'Arrastra un recuadro para moverlo o usa sus esquinas para cambiarle el tamaño. Para borrarlo: la ✕ roja o la tecla Suprimir.',
  box: 'Presiona y arrastra sobre lo que quieres tapar. Puedes dibujar varios recuadros seguidos, también en otras páginas.',
};

export function mountRedact(root: HTMLElement): () => void {
  let pdf: LoadedPdf | undefined;
  let editor: PageEditor | undefined;
  let tool: ToolId = 'box';

  const messages = h('div', { class: 'messages' });
  const progress = createProgress();
  const fileBar = h('p', { class: 'summary' });
  const count = h('p', { class: 'hint' });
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
    box: toolButton('box', 'Tapar', icons.redact),
  };
  const undoButton = h('button', { class: 'btn btn-ghost', attrs: { type: 'button' } }, icon(icons.undo), 'Deshacer');
  const deleteButton = h('button', { class: 'btn btn-ghost', attrs: { type: 'button' } }, icon(icons.trash), 'Borrar');
  const toolbar = h('div', { class: 'toolbar editor-toolbar', attrs: { role: 'toolbar', 'aria-label': 'Herramientas para tapar datos' } },
    toolButtons.select, toolButtons.box, h('span', { class: 'toolbar-gap' }), undoButton, deleteButton);

  const color = segmented<'#000000' | '#ffffff'>('Color del recuadro', [
    { value: '#000000', label: 'Negro' },
    { value: '#ffffff', label: 'Blanco' },
  ], '#000000', (value) => {
    const selected = editor?.selected;
    if (selected?.type === 'redact') editor!.change(selected.id, { color: value }, { undoable: true });
  });
  const options = h('section', { class: 'panel editor-options' },
    h('div', { class: 'options-grid' }, color.element, count),
  );

  const saveButton = h('button', { class: 'btn btn-primary btn-large', attrs: { type: 'button' } },
    icon(icons.download), 'Tapar y descargar');
  const results = h('div', { class: 'results' },
    fileBar,
    notice('warn', REDACT_WARNING),
    toolbar, hint, options, editorSlot,
    h('div', { class: 'actions' }, saveButton, resultButtons(saveButton)));
  results.hidden = true;

  function boxes(): RedactBoxElement[] {
    return (editor?.elements ?? []).filter((item): item is RedactBoxElement => item.type === 'redact');
  }

  function setTool(next: ToolId): void {
    if (!editor) return;
    tool = next;
    for (const [id, button] of Object.entries(toolButtons)) {
      const on = id === tool;
      button.classList.toggle('is-active', on);
      button.setAttribute('aria-pressed', String(on));
    }
    hint.textContent = HINTS[tool];
    editor.cancelPlacement();
    if (tool === 'box') {
      const boxFrom = (a: PagePoint, b: PagePoint) => ({
        x: Math.min(a.x, b.x),
        y: Math.min(a.y, b.y),
        w: Math.max(1, Math.abs(b.x - a.x)),
        h: Math.max(1, Math.abs(b.y - a.y)),
      });
      editor.startPlacement({
        mode: 'drag',
        repeat: true,
        onStart: (point) => editor!.add<RedactBoxElement>({ type: 'redact', page: point.page, color: color.value, ...boxFrom(point, point) }).id,
        onDrag: (id, start, point) => editor!.change(id, boxFrom(start, point)),
        onEnd: (id, start, _point, moved) => {
          // Un solo clic: un recuadro del tamaño de una línea de texto.
          if (!moved) editor!.change(id, { x: start.x, y: start.y - 7, w: 120, h: 16 });
          editor!.select(null);
        },
      });
    }
    refresh();
  }

  function refresh(): void {
    if (!editor) return;
    const all = boxes();
    const pages = new Set(all.map((box) => box.page));
    count.textContent = all.length === 0
      ? 'Todavía no hay recuadros.'
      : `${all.length} ${all.length === 1 ? 'recuadro' : 'recuadros'} en ${pagesLabel(pages.size)}: ${pages.size === 1 ? 'esa página se convertirá' : 'esas páginas se convertirán'} en imagen.`;
    undoButton.disabled = !editor.canUndo;
    deleteButton.disabled = !editor.selected;
    saveButton.disabled = all.length === 0;
  }

  const loader = createPdfLoader({
    multiple: false,
    title: 'Arrastra aquí el PDF con los datos que quieres tapar',
    messages,
    progress,
    onLoaded: ([loaded]) => {
      pdf = loaded;
      loader.element.hidden = true;
      fileBar.textContent = `${pdf.name} · ${pagesLabel(pdf.pageCount)} · ${formatSize(pdf.size)}`;
      editor = createPageEditor(loaded, {
        kinds: KINDS,
        onChange: refresh,
        onSelect: (selected) => {
          if (selected?.type === 'redact') color.set((selected as RedactBoxElement).color as '#000000' | '#ffffff');
          refresh();
        },
      });
      editorSlot.replaceChildren(editor.element);
      results.hidden = false;
      setTool('box');
      toolbar.scrollIntoView({ block: 'start', behavior: 'smooth' });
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
    const all = structuredClone(boxes());
    if (all.length === 0) return;
    const byPage = new Map<number, RedactBoxElement[]>();
    for (const box of all) byPage.set(box.page, [...(byPage.get(box.page) ?? []), box]);

    void run('Tapando los datos', async (report) => {
      const source = await openForEdit(current.bytes);
      const output = await PDFDocument.create();
      // Las páginas sin recuadros se copian tal cual, en una sola pasada.
      const untouched = Array.from({ length: current.pageCount }, (_, i) => i).filter((i) => !byPage.has(i + 1));
      const copies = new Map<number, Awaited<ReturnType<typeof output.copyPages>>[number]>();
      (await output.copyPages(source, untouched)).forEach((page, k) => copies.set(untouched[k], page));
      report(0.1);

      let done = 0;
      for (let i = 0; i < current.pageCount; i++) {
        const pageBoxes = byPage.get(i + 1);
        if (!pageBoxes) {
          output.addPage(copies.get(i)!);
          continue;
        }
        // La página completa pasa a ser una imagen con los recuadros pintados.
        const raster = await rasterizePage(current.preview, i + 1, {
          dpi: DPI,
          quality: QUALITY,
          draw: (ctx, scale) => pageBoxes.forEach((box) => redactKind.paint!(box, ctx, scale)),
        });
        const image = await output.embedJpg(raster.jpeg);
        output.addPage([raster.width, raster.height]).drawImage(image, { x: 0, y: 0, width: raster.width, height: raster.height });
        done++;
        report(0.1 + (done / byPage.size) * 0.85);
        await yieldToUi();
      }
      const bytes = await savePdf(output);
      report(1);
      const name = outputName(current.name, 'datos-tapados', 'pdf');
      deliver(bytes, name);
      return `Listo: se descargó "${name}" (${formatSize(bytes.length)}). ${byPage.size === 1 ? 'La página censurada ahora es' : `Las ${byPage.size} páginas censuradas ahora son`} imagen: lo tapado ya no está en el archivo.`;
    });
  });

  return () => {
    editor?.destroy();
    editor = undefined;
    pdf?.destroy();
    pdf = undefined;
  };
}
