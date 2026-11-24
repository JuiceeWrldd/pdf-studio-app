// Editar PDF: editor visual para agregar cosas sobre las páginas.
// Texto, fecha de hoy, imágenes, formas (rectángulo, círculo, línea y
// flecha), dibujo a mano alzada, resaltador y corrector blanco.

import { formatSize, outputName } from '../../lib/download';
import { friendlyMessage } from '../../lib/errors';
import { openForEdit, savePdf, type LoadedPdf } from '../../lib/pdf';
import { FONT_FAMILIES, loadFonts, type FontFamily } from '../../lib/text-marks';
import { exportElements } from '../../editor/export';
import { textKind, todayText, type TextElement } from '../../editor/kinds/text';
import { addImageFile, clearImages, currentCropSession, imageKind, onCropSession, type CropAspect, type ImageElement } from '../../editor/kinds/image';
import { rotationControls } from '../../ui/rotation-controls';
import { highlightKind, HIGHLIGHT_OPACITY, inkFromPoints, inkKind, whiteoutKind, type InkElement, type WhiteoutElement } from '../../editor/kinds/ink';
import { boxShapeKind, lineFromEndpoints, lineKind, type BoxShapeElement, type LineElement } from '../../editor/kinds/shapes';
import { IMAGE_EXTENSIONS, IMAGE_MIME_TYPES } from '../../lib/images';
import { createPageEditor, type PageEditor } from '../../editor/page-editor';
import type { TextAlign } from '../../editor/text-layout';
import type { ElementKind, PagePoint } from '../../editor/types';
import { checkbox, colorPicker, segmented, slider } from '../../ui/controls';
import { h, icon, notice } from '../../ui/dom';
import { icons } from '../../ui/icons';
import { createPdfLoader } from '../../ui/pdf-loader';
import { createProgress } from '../../ui/progress';
import { createTaskRunner, pagesLabel } from '../../ui/task';
import { resultButtons, deliver } from '../../ui/chain';

type ToolId = 'select' | 'text' | 'date' | 'image' | 'rect' | 'ellipse' | 'line' | 'arrow' | 'draw' | 'highlight' | 'whiteout';
type ShapeTool = 'rect' | 'ellipse' | 'line' | 'arrow';

const KINDS = [textKind, imageKind, boxShapeKind, lineKind, inkKind, highlightKind, whiteoutKind] as ElementKind[];

/** Aviso del corrector blanco: tapa a la vista, pero no borra. */
const WHITEOUT_NOTE =
  'El corrector blanco solo tapa a la vista: lo que queda debajo sigue dentro del PDF y se puede copiar, buscar o recuperar. ' +
  'Para borrar datos de verdad usa "Tapar datos".';

const HINTS: Record<ToolId, string> = {
  select: 'Arrastra un elemento para moverlo y usa el círculo de arriba para girarlo (con Shift, de 15° en 15°). Doble clic: cambiar un texto o recortar una imagen.',
  text: 'Haz clic en la página donde quieras escribir. Para terminar, haz clic fuera del texto.',
  date: 'Haz clic en la página donde quieras poner la fecha de hoy.',
  image: 'Elige una imagen: aparecerá en el centro de la página y podrás moverla y cambiarle el tamaño.',
  rect: 'Presiona y arrastra sobre la página para dibujar el rectángulo.',
  ellipse: 'Presiona y arrastra sobre la página para dibujar el círculo u óvalo.',
  line: 'Presiona donde empieza la línea y arrastra hasta donde termina.',
  arrow: 'Presiona donde empieza la flecha y arrastra hasta donde debe apuntar.',
  draw: 'Presiona y arrastra para dibujar. Puedes hacer varios trazos seguidos; cada uno se mueve y se borra por separado.',
  highlight: 'Pasa el resaltador por encima del texto. El texto sigue viéndose y se puede seleccionar.',
  whiteout: 'Presiona y arrastra sobre lo que quieres tapar. Solo tapa a la vista: no borra lo de abajo.',
};

const SHAPE_TOOLS: ShapeTool[] = ['rect', 'ellipse', 'line', 'arrow'];
/** Tamaño de una forma creada con un solo clic (sin arrastrar), en puntos. */
const DEFAULT_SHAPE = { w: 120, h: 80, line: 120 };

export function mountEdit(root: HTMLElement): () => void {
  let pdf: LoadedPdf | undefined;
  let editor: PageEditor | undefined;
  let tool: ToolId = 'select';

  const messages = h('div', { class: 'messages' });
  const progress = createProgress();
  const fileBar = h('p', { class: 'summary' });
  const editorSlot = h('div');
  const hint = h('p', { class: 'editor-hint', attrs: { role: 'status' } });

  // --- Herramientas ---
  const toolButton = (id: ToolId, label: string, svg: string) =>
    h('button', {
      class: 'btn btn-ghost tool-btn',
      attrs: { type: 'button', 'aria-pressed': 'false' },
      on: { click: () => setTool(id) },
    }, icon(svg), label);
  const toolButtons: Record<ToolId, HTMLButtonElement> = {
    select: toolButton('select', 'Seleccionar', icons.pointer),
    text: toolButton('text', 'Texto', icons.addText),
    date: toolButton('date', 'Fecha de hoy', icons.calendar),
    image: toolButton('image', 'Imagen', icons.image),
    rect: toolButton('rect', 'Rectángulo', icons.rect),
    ellipse: toolButton('ellipse', 'Círculo', icons.circle),
    line: toolButton('line', 'Línea', icons.line),
    arrow: toolButton('arrow', 'Flecha', icons.arrow),
    draw: toolButton('draw', 'Dibujar', icons.pen),
    highlight: toolButton('highlight', 'Resaltador', icons.highlighter),
    whiteout: toolButton('whiteout', 'Corrector', icons.whiteout),
  };
  // Selector de imágenes (la imagen se lee aquí mismo; no se sube a ningún lado).
  const imageInput = h('input', {
    class: 'visually-hidden',
    attrs: { type: 'file', accept: [...IMAGE_EXTENSIONS, ...IMAGE_MIME_TYPES].join(','), tabindex: '-1', 'aria-hidden': 'true' },
  });
  const undoButton = h('button', { class: 'btn btn-ghost', attrs: { type: 'button' } }, icon(icons.undo), 'Deshacer');
  const deleteButton = h('button', { class: 'btn btn-ghost', attrs: { type: 'button' } }, icon(icons.trash), 'Borrar');
  const toolbar = h('div', { class: 'toolbar editor-toolbar', attrs: { role: 'toolbar', 'aria-label': 'Herramientas de edición' } },
    toolButtons.select, toolButtons.text, toolButtons.date, toolButtons.image,
    toolButtons.rect, toolButtons.ellipse, toolButtons.line, toolButtons.arrow,
    toolButtons.draw, toolButtons.highlight, toolButtons.whiteout,
    h('span', { class: 'toolbar-gap' }),
    undoButton, deleteButton, imageInput,
  );

  // --- Opciones del texto ---
  // Valen para el texto seleccionado y quedan como punto de partida del siguiente.
  let lastApply = { key: '', time: 0 };
  const apply = (patch: Partial<TextElement>) => {
    const selected = editor?.selected;
    if (selected?.type !== 'text') return;
    // Arrastrar un control (por ejemplo el tamaño) genera muchos cambios
    // seguidos: se cuentan como un solo paso de "Deshacer".
    const key = `${selected.id}:${Object.keys(patch).join()}`;
    const now = performance.now();
    const sameGesture = key === lastApply.key && now - lastApply.time < 1000;
    lastApply = { key, time: now };
    editor!.change(selected.id, patch, { undoable: !sameGesture });
  };
  const family = segmented<FontFamily>('Fuente',
    FONT_FAMILIES.map((font) => ({ value: font.id, label: font.label })),
    'sans', (value) => apply({ family: value }));
  const size = slider('Tamaño de letra', { min: 6, max: 72, step: 1, value: 12, format: (v) => `${v} pt` },
    (value) => apply({ size: value }));
  const color = colorPicker('Color', [
    { value: '#000000', label: 'Negro' },
    { value: '#1d4ed8', label: 'Azul' },
    { value: '#c81e1e', label: 'Rojo' },
  ], '#000000', (value) => apply({ color: value }));
  const bold = checkbox('Negrita', undefined, (checked) => apply({ bold: checked }));
  const align = segmented<TextAlign>('Alineación', [
    { value: 'left', label: 'Izquierda' },
    { value: 'center', label: 'Centro' },
    { value: 'right', label: 'Derecha' },
    { value: 'justify', label: 'Justificado' },
  ], 'left', (value) => apply({ align: value }));
  // --- Giro del elemento seleccionado (texto, forma o imagen) ---
  const applyRotation = (angle: number) => {
    const selected = editor?.selected;
    if (!selected || selected.type === 'line') return;
    editor!.change(selected.id, { rotation: angle || undefined }, { undoable: true });
  };
  const textRotation = rotationControls(applyRotation);
  const drawRotation = rotationControls(applyRotation);
  const highlightRotation = rotationControls(applyRotation);
  const whiteoutRotation = rotationControls(applyRotation);
  const shapeRotation = rotationControls(applyRotation);
  const imageRotation = rotationControls(applyRotation);

  const textOptions = h('section', { class: 'panel editor-options' },
    h('h2', { class: 'panel-title', text: 'Opciones del texto' }),
    h('div', { class: 'options-grid' }, family.element, size.element, color.element, align.element, bold.element, textRotation.element),
  );

  // --- Opciones de las formas ---
  let lastShapeApply = { key: '', time: 0 };
  const applyShape = (patch: { color?: string; thickness?: number; fill?: boolean }) => {
    const selected = editor?.selected;
    if (selected?.type !== 'shape' && selected?.type !== 'line') return;
    const clean = { ...patch };
    if (selected.type === 'line') delete clean.fill;
    const key = `${selected.id}:${Object.keys(clean).join()}`;
    const now = performance.now();
    const sameGesture = key === lastShapeApply.key && now - lastShapeApply.time < 1000;
    lastShapeApply = { key, time: now };
    editor!.change(selected.id, clean, { undoable: !sameGesture });
  };
  const shapeColor = colorPicker('Color', [
    { value: '#000000', label: 'Negro' },
    { value: '#1d4ed8', label: 'Azul' },
    { value: '#c81e1e', label: 'Rojo' },
    { value: '#15803d', label: 'Verde' },
  ], '#c81e1e', (value) => applyShape({ color: value }));
  const thickness = slider('Grosor', { min: 0.5, max: 12, step: 0.5, value: 2, format: (v) => `${String(v).replace('.', ',')} pt` },
    (value) => applyShape({ thickness: value }));
  const fill = checkbox('Rellenar con el color', undefined, (checked) => applyShape({ fill: checked }));
  const shapeOptions = h('section', { class: 'panel editor-options' },
    h('h2', { class: 'panel-title', text: 'Opciones de la forma' }),
    h('div', { class: 'options-grid' }, shapeColor.element, thickness.element, fill.element, shapeRotation.element),
  );

  // --- Opciones del dibujo, el resaltador y el corrector ---
  // Valen para el elemento seleccionado de ese tipo y para los trazos siguientes.
  let lastStyleApply = { key: '', time: 0 };
  const applyStyle = (type: string, patch: Record<string, unknown>) => {
    const selected = editor?.selected;
    if (selected?.type !== type) return;
    const key = `${selected.id}:${Object.keys(patch).join()}`;
    const now = performance.now();
    const sameGesture = key === lastStyleApply.key && now - lastStyleApply.time < 1000;
    lastStyleApply = { key, time: now };
    editor!.change(selected.id, patch, { undoable: !sameGesture });
  };
  const drawColor = colorPicker('Color', [
    { value: '#000000', label: 'Negro' },
    { value: '#1d4ed8', label: 'Azul' },
    { value: '#c81e1e', label: 'Rojo' },
    { value: '#15803d', label: 'Verde' },
  ], '#1d4ed8', (value) => applyStyle('ink', { color: value }));
  const drawThickness = slider('Grosor', { min: 0.5, max: 12, step: 0.5, value: 2, format: (v) => `${String(v).replace('.', ',')} pt` },
    (value) => applyStyle('ink', { thickness: value }));
  const drawOptions = h('section', { class: 'panel editor-options' },
    h('h2', { class: 'panel-title', text: 'Opciones del dibujo' }),
    h('div', { class: 'options-grid' }, drawColor.element, drawThickness.element, drawRotation.element),
  );
  const highlightColor = colorPicker('Color', [
    { value: '#facc15', label: 'Amarillo' },
    { value: '#4ade80', label: 'Verde' },
    { value: '#f472b6', label: 'Rosado' },
    { value: '#38bdf8', label: 'Celeste' },
  ], '#facc15', (value) => applyStyle('highlight', { color: value }));
  const highlightThickness = slider('Grosor', { min: 6, max: 30, step: 1, value: 14, format: (v) => `${v} pt` },
    (value) => applyStyle('highlight', { thickness: value }));
  const highlightOptions = h('section', { class: 'panel editor-options' },
    h('h2', { class: 'panel-title', text: 'Opciones del resaltador' }),
    h('div', { class: 'options-grid' }, highlightColor.element, highlightThickness.element, highlightRotation.element),
  );
  const whiteoutColor = colorPicker('Color', [
    { value: '#ffffff', label: 'Blanco' },
  ], '#ffffff', (value) => applyStyle('whiteout', { color: value }));
  const whiteoutOptions = h('section', { class: 'panel editor-options' },
    h('h2', { class: 'panel-title', text: 'Opciones del corrector' }),
    h('div', { class: 'options-grid' }, whiteoutColor.element, whiteoutRotation.element),
    h('p', { class: 'notice notice-warn whiteout-note', text: WHITEOUT_NOTE, attrs: { role: 'note' } }),
  );

  // --- Opciones de la imagen: giro y recorte ---
  const cropButton = h('button', { class: 'btn btn-ghost', attrs: { type: 'button' } }, icon(icons.crop), 'Recortar');
  const aspect = segmented<CropAspect>('Proporción del recorte', [
    { value: 'free', label: 'Libre' },
    { value: 'square', label: 'Cuadrada' },
    { value: '4:3', label: '4:3' },
    { value: '16:9', label: '16:9' },
    { value: 'original', label: 'Original' },
  ], 'free', (value) => currentCropSession()?.setAspect(value));
  const applyCrop = h('button', { class: 'btn btn-primary', text: 'Aplicar', attrs: { type: 'button' } });
  const cancelCrop = h('button', { class: 'btn btn-ghost', text: 'Cancelar', attrs: { type: 'button' } });
  const cropTools = h('div', { class: 'crop-tools' },
    aspect.element,
    h('div', { class: 'inline-actions' }, applyCrop, cancelCrop),
  );
  const imageTools = h('div', { class: 'options-grid' },
    imageRotation.element,
    h('div', { class: 'field' },
      h('span', { class: 'field-label', text: 'Recorte' }),
      h('div', { class: 'inline-actions' }, cropButton),
      h('p', { class: 'hint', text: 'O haz doble clic en la imagen.' }),
    ),
  );
  const imageOptions = h('section', { class: 'panel editor-options' },
    h('h2', { class: 'panel-title', text: 'Opciones de la imagen' }),
    imageTools,
    cropTools,
  );
  cropButton.addEventListener('click', () => {
    const selected = editor?.selected;
    if (selected?.type === 'image') editor!.edit(selected.id);
  });
  applyCrop.addEventListener('click', () => currentCropSession()?.apply());
  cancelCrop.addEventListener('click', () => currentCropSession()?.cancel());
  const stopCropWatch = onCropSession((session) => {
    if (session) aspect.set(session.aspect);
    refresh();
  });

  // Las opciones van en un espacio de alto fijo: al cambiar de herramienta la
  // página no se mueve (si se moviera, el clic caería en otro lugar).
  const noOptions = h('p', { class: 'editor-options-empty', text: 'Elige una herramienta o selecciona un elemento para ver sus opciones (color, tamaño, grosor…).' });
  const optionsSlot = h('div', { class: 'editor-options-slot' },
    textOptions, shapeOptions, imageOptions, drawOptions, highlightOptions, whiteoutOptions, noOptions);

  const saveButton = h('button', { class: 'btn btn-primary btn-large', attrs: { type: 'button' } },
    icon(icons.download), 'Guardar cambios y descargar');
  const results = h('div', { class: 'results' },
    fileBar, toolbar, hint, optionsSlot, editorSlot, h('div', { class: 'actions' }, saveButton, resultButtons(saveButton)));
  results.hidden = true;

  function textDefaults(): Pick<TextElement, 'type' | 'size' | 'color' | 'bold' | 'family' | 'align'> {
    return { type: 'text', size: size.value, color: color.value, bold: bold.checked, family: family.value, align: align.value };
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
    if (tool === 'text') {
      editor.startPlacement({
        mode: 'click',
        repeat: true,
        onPlace: (point: PagePoint) => {
          // El clic marca dónde empieza el renglón (un poco arriba del cursor).
          const defaults = textDefaults();
          editor!.add<TextElement>({ ...defaults, page: point.page, x: point.x, y: point.y - defaults.size * 0.6, text: '' }, { edit: true });
        },
      });
    } else if (tool === 'date') {
      editor.startPlacement({
        mode: 'click',
        onPlace: (point: PagePoint) => {
          const defaults = textDefaults();
          editor!.add<TextElement>({ ...defaults, page: point.page, x: point.x, y: point.y - defaults.size * 0.6, text: todayText() });
        },
      });
    } else if (tool === 'image') {
      imageInput.click();
    } else if ((SHAPE_TOOLS as string[]).includes(tool)) {
      startShape(tool as ShapeTool);
    } else if (tool === 'draw' || tool === 'highlight') {
      startStroke(tool);
    } else if (tool === 'whiteout') {
      startWhiteout();
    }
    refresh();
  }

  /** Dibujar una forma: se presiona y se arrastra sobre la página. */
  function startShape(shape: ShapeTool): void {
    const style = () => ({ color: shapeColor.value, thickness: thickness.value });
    if (shape === 'line' || shape === 'arrow') {
      editor!.startPlacement({
        mode: 'drag',
        onStart: (point) =>
          editor!.add<LineElement>({ type: 'line', arrow: shape === 'arrow', page: point.page, ...lineFromEndpoints(point, point), ...style() }).id,
        onDrag: (id, start, point) => editor!.change(id, lineFromEndpoints(start, point)),
        onEnd: (id, start, _point, moved) => {
          // Un solo clic: línea de largo fijo hacia la derecha.
          if (!moved) editor!.change(id, lineFromEndpoints(start, { x: start.x + DEFAULT_SHAPE.line, y: start.y }));
        },
      });
      return;
    }
    const boxFrom = (a: PagePoint, b: PagePoint) => ({
      x: Math.min(a.x, b.x),
      y: Math.min(a.y, b.y),
      w: Math.max(1, Math.abs(b.x - a.x)),
      h: Math.max(1, Math.abs(b.y - a.y)),
    });
    editor!.startPlacement({
      mode: 'drag',
      onStart: (point) =>
        editor!.add<BoxShapeElement>({ type: 'shape', shape, page: point.page, ...boxFrom(point, point), fill: fill.checked, ...style() }).id,
      onDrag: (id, start, point) => editor!.change(id, boxFrom(start, point)),
      onEnd: (id, start, _point, moved) => {
        if (!moved) {
          const h = shape === 'ellipse' ? DEFAULT_SHAPE.w : DEFAULT_SHAPE.h;
          editor!.change(id, { x: start.x, y: start.y, w: DEFAULT_SHAPE.w, h });
        }
      },
    });
  }

  /**
   * Dibujo y resaltador: cada trazo (presionar, mover, soltar) es un elemento.
   * La herramienta sigue activa para hacer varios trazos seguidos.
   */
  function startStroke(which: 'draw' | 'highlight'): void {
    const type: InkElement['type'] = which === 'draw' ? 'ink' : 'highlight';
    const style = () =>
      which === 'draw'
        ? { color: drawColor.value, thickness: drawThickness.value, opacity: 1 }
        : { color: highlightColor.value, thickness: highlightThickness.value, opacity: HIGHLIGHT_OPACITY };
    let thicknessNow = 0;
    editor!.startPlacement({
      mode: 'stroke',
      repeat: true,
      onStart: (point) => {
        const current = style();
        thicknessNow = current.thickness;
        return editor!.add<InkElement>({ type, page: point.page, ...current, ...inkFromPoints([point], current.thickness) }).id;
      },
      onMove: (id, points) => editor!.change(id, inkFromPoints(points, thicknessNow)),
      // Al terminar el trazo no queda seleccionado: así no aparecen manijas encima mientras se dibuja.
      onEnd: () => editor!.select(null),
    });
  }

  /** Corrector: se presiona y se arrastra, como un rectángulo. */
  function startWhiteout(): void {
    const boxFrom = (a: PagePoint, b: PagePoint) => ({
      x: Math.min(a.x, b.x),
      y: Math.min(a.y, b.y),
      w: Math.max(1, Math.abs(b.x - a.x)),
      h: Math.max(1, Math.abs(b.y - a.y)),
    });
    editor!.startPlacement({
      mode: 'drag',
      onStart: (point) =>
        editor!.add<WhiteoutElement>({ type: 'whiteout', page: point.page, color: whiteoutColor.value, ...boxFrom(point, point) }).id,
      onDrag: (id, start, point) => editor!.change(id, boxFrom(start, point)),
      onEnd: (id, start, _point, moved) => {
        if (!moved) editor!.change(id, { x: start.x, y: start.y, w: DEFAULT_SHAPE.w, h: 20 });
      },
    });
  }

  /** Agrega la imagen elegida en el centro de la página que se está viendo. */
  async function insertImage(file: File): Promise<void> {
    if (!editor) return;
    try {
      const { imageId, width, height } = await addImageFile(file);
      const page = editor.pageSize;
      // Tamaño inicial: el de la imagen a 96 DPI, sin pasar de la mitad de la página.
      const natural = { w: width * 0.75, h: height * 0.75 };
      const fit = Math.min(1, (page.width * 0.5) / natural.w, (page.height * 0.5) / natural.h);
      const w = natural.w * fit;
      const h = natural.h * fit;
      editor.add<ImageElement>({ type: 'image', imageId, page: editor.page, x: (page.width - w) / 2, y: (page.height - h) / 2, w, h });
    } catch (error) {
      messages.replaceChildren(notice('error', friendlyMessage(error, file.name)));
    }
    setTool('select');
  }
  imageInput.addEventListener('change', () => {
    const file = imageInput.files?.[0];
    imageInput.value = '';
    if (file) void insertImage(file);
    else setTool('select');
  });
  // Si se cierra el selector sin elegir nada, se vuelve a "Seleccionar".
  imageInput.addEventListener('cancel', () => setTool('select'));

  function refresh(): void {
    if (!editor) return;
    const selected = editor.selected;
    undoButton.disabled = !editor.canUndo;
    deleteButton.disabled = !selected;
    saveButton.disabled = editor.elements.length === 0;
    const showText = tool === 'text' || tool === 'date' || selected?.type === 'text';
    const lineSelected = selected?.type === 'line';
    const shapeSelected = selected?.type === 'shape' || lineSelected;
    const shapeTool = (SHAPE_TOOLS as string[]).includes(tool);
    const showShape = shapeTool || shapeSelected;
    // Las líneas y flechas no tienen relleno.
    fill.element.hidden = lineSelected || tool === 'line' || tool === 'arrow';
    const showImage = selected?.type === 'image';
    // Con una herramienta de dibujo activa manda la herramienta; si no, el elemento seleccionado.
    const placing = tool !== 'select';
    const showDraw = tool === 'draw' || (!placing && selected?.type === 'ink');
    const showHighlight = tool === 'highlight' || (!placing && selected?.type === 'highlight');
    const showWhiteout = tool === 'whiteout' || selected?.type === 'whiteout';
    const cropping = currentCropSession() !== null;
    // Las líneas y flechas se giran moviendo sus extremos.
    shapeRotation.element.hidden = lineSelected || tool === 'line' || tool === 'arrow';
    imageTools.hidden = cropping;
    cropTools.hidden = !cropping;
    // Los paneles ocultos conservan su espacio (ver .editor-options-slot): la página no salta.
    textOptions.classList.toggle('is-off', !showText);
    shapeOptions.classList.toggle('is-off', !showShape);
    imageOptions.classList.toggle('is-off', !showImage);
    drawOptions.classList.toggle('is-off', !showDraw);
    highlightOptions.classList.toggle('is-off', !showHighlight);
    whiteoutOptions.classList.toggle('is-off', !showWhiteout);
    noOptions.classList.toggle('is-off', showText || showShape || showImage || showDraw || showHighlight || showWhiteout);
  }

  const loader = createPdfLoader({
    multiple: false,
    title: 'Arrastra aquí el PDF que quieres editar',
    messages,
    progress,
    onLoaded: ([loaded]) => {
      pdf = loaded;
      loader.element.hidden = true;
      fileBar.textContent = `${pdf.name} · ${pagesLabel(pdf.pageCount)} · ${formatSize(pdf.size)}`;
      // Las fuentes deben estar listas antes de escribir, para que el texto se
      // vea en pantalla igual que quedará en el PDF.
      void loadFonts()
        .then(() => {
          editor = createPageEditor(loaded, {
            kinds: KINDS,
            onChange: refresh,
            onSelect: (selected) => {
              // Las opciones muestran las del elemento seleccionado.
              const angle = selected?.rotation ?? 0;
              for (const control of [textRotation, shapeRotation, imageRotation, drawRotation, highlightRotation, whiteoutRotation]) {
                control.set(angle);
              }
              if (selected?.type === 'text') {
                const text = selected as TextElement;
                family.set(text.family);
                size.set(text.size);
                color.set(text.color);
                bold.set(text.bold);
                align.set(text.align);
              } else if (selected?.type === 'shape' || selected?.type === 'line') {
                const shape = selected as BoxShapeElement | LineElement;
                shapeColor.set(shape.color);
                thickness.set(shape.thickness);
                if (shape.type === 'shape') fill.set(shape.fill);
              } else if (selected?.type === 'ink') {
                const ink = selected as InkElement;
                drawColor.set(ink.color);
                drawThickness.set(ink.thickness);
              } else if (selected?.type === 'highlight') {
                const ink = selected as InkElement;
                highlightColor.set(ink.color);
                highlightThickness.set(ink.thickness);
              } else if (selected?.type === 'whiteout') {
                whiteoutColor.set((selected as WhiteoutElement).color);
              }
              refresh();
            },
            onPlacementEnd: () => setTool('select'),
          });
          editorSlot.replaceChildren(editor.element);
          results.hidden = false;
          setTool('text');
          // Se lleva la barra de herramientas arriba para que la página quede a la vista.
          toolbar.scrollIntoView({ block: 'start', behavior: 'smooth' });
        })
        .catch((error) => messages.append(notice('error', friendlyMessage(error))));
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
    editor.select(null); // termina cualquier texto que se esté escribiendo
    const elements = structuredClone(editor.elements) as typeof editor.elements;
    if (elements.length === 0) return;
    const hasWhiteout = elements.some((element) => element.type === 'whiteout');

    void run('Guardando los cambios', async (report) => {
      const doc = await openForEdit(current.bytes);
      report(0.2);
      await exportElements(doc, elements, KINDS, (fraction) => report(0.2 + fraction * 0.6));
      const bytes = await savePdf(doc);
      report(1);
      const name = outputName(current.name, 'editado', 'pdf');
      deliver(bytes, name);
      const count = elements.length;
      return `Listo: se descargó "${name}" con ${count} ${count === 1 ? 'elemento agregado' : 'elementos agregados'} (${formatSize(bytes.length)}).`;
    }).then(() => {
      // Se recuerda al descargar, por si el corrector se usó para ocultar datos.
      if (hasWhiteout && messages.querySelector('.notice-ok')) messages.append(notice('warn', WHITEOUT_NOTE));
    });
  });

  return () => {
    editor?.destroy();
    editor = undefined;
    // Las imágenes insertadas solo vivían en memoria: se borran.
    stopCropWatch();
    clearImages();
    pdf?.destroy();
    pdf = undefined;
  };
}
