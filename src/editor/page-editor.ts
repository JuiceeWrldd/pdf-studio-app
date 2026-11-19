// Editor visual de páginas (componente reutilizable).
//
// Muestra una página del PDF y, encima, una capa con los elementos que la
// usuaria va colocando. Se encarga de lo común a todas las herramientas:
// cambiar de página, zoom, seleccionar, mover, cambiar de tamaño, borrar y
// deshacer. Qué elementos existen y cómo se ven lo define cada herramienta
// con sus ElementKind (ver types.ts).

import type { LoadedPdf } from '../lib/pdf';
import { freeCanvas, renderPage, swapCanvas } from '../lib/thumbnails';
import { h, icon } from '../ui/dom';
import { icons } from '../ui/icons';
import { normalizeDegrees, rotatePoint, rotatedExtent } from './pdf-geometry';
import type { EditorElement, ElementKind, ElementView, PagePoint, Point, ViewApi } from './types';

/**
 * Cómo se coloca un elemento nuevo:
 * - 'click': un clic en la página lo coloca.
 * - 'drag': se presiona y se arrastra (formas): onStart crea el elemento y
 *   devuelve su id; onDrag lo va ajustando; onEnd termina (moved = false si
 *   solo fue un clic, para darle un tamaño por defecto).
 * - 'stroke': trazo a mano alzada (dibujo, resaltador). El editor junta los
 *   puntos por donde pasa el mouse o el dedo; onStart crea el elemento con el
 *   primer punto, onMove lo actualiza con todos los puntos y onEnd termina.
 *   Mientras está activo, los elementos ya colocados no se seleccionan al
 *   tocarlos: así se puede dibujar encima de ellos.
 */
export type Placement =
  | {
      mode: 'click';
      /** Si es true, la herramienta sigue activa después de colocar un elemento. */
      repeat?: boolean;
      onPlace(point: PagePoint): void;
    }
  | {
      mode: 'drag';
      repeat?: boolean;
      onStart(point: PagePoint): string;
      onDrag(id: string, start: PagePoint, point: PagePoint): void;
      onEnd?(id: string, start: PagePoint, point: PagePoint, moved: boolean): void;
    }
  | {
      mode: 'stroke';
      repeat?: boolean;
      onStart(point: PagePoint): string;
      onMove(id: string, points: PagePoint[]): void;
      onEnd?(id: string, points: PagePoint[]): void;
    };

export interface PageEditorOptions {
  kinds: ElementKind[];
  /** Se llama cuando cambia la lista de elementos o alguno de ellos. */
  onChange?: () => void;
  /** Se llama cuando cambia el elemento seleccionado. */
  onSelect?: (element: EditorElement | null) => void;
  /** Se llama cuando termina una colocación que no se repite. */
  onPlacementEnd?: () => void;
  /** Se llama cuando se cambia de página (con el número de la página nueva). */
  onPageChange?: (page: number) => void;
}

export interface PageEditor {
  element: HTMLElement;
  readonly elements: readonly EditorElement[];
  readonly page: number;
  /** Tamaño de la página actual tal como se ve, en puntos. */
  readonly pageSize: { width: number; height: number };
  readonly selected: EditorElement | null;
  readonly canUndo: boolean;
  /** Agrega un elemento (sin `id`; el editor se lo pone). */
  add<T extends EditorElement>(element: Omit<T, 'id'>, options?: { edit?: boolean }): T;
  /** Cambia propiedades de un elemento. Con `undoable`, se puede deshacer. */
  change(id: string, patch: Record<string, unknown>, options?: { undoable?: boolean }): void;
  remove(id: string): void;
  select(id: string | null): void;
  /** Entra al modo de edición del elemento (escribir un texto, recortar una imagen). */
  edit(id: string): void;
  undo(): void;
  startPlacement(placement: Placement): void;
  cancelPlacement(): void;
  showPage(pageNumber: number): void;
  destroy(): void;
}

const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];
/** Al girar con la manija, el ángulo "se pega" a 0°, 45°, 90°… si está a menos de esto. */
const SNAP_DEGREES = 4;
/** Con Shift, el giro avanza de a estos grados. */
const SHIFT_STEP = 15;
const MAX_UNDO = 100;
/** Con zoom 100 %, la página se ajusta al ancho disponible, hasta este máximo de px por punto. */
const MAX_FIT = 1.6;
/** En un trazo, un punto nuevo se guarda si está al menos a esta distancia (px de pantalla) del anterior. */
const STROKE_STEP = 1.5;

interface Mounted {
  host: HTMLElement;
  view: ElementView;
  kind: ElementKind;
}

let nextId = 1;

export function createPageEditor(pdf: LoadedPdf, options: PageEditorOptions): PageEditor {
  const kinds = new Map(options.kinds.map((kind) => [kind.type, kind]));
  let elements: EditorElement[] = [];
  let history: EditorElement[][] = [];
  let selectedId: string | null = null;
  let current = 1;
  let zoomIndex = ZOOMS.indexOf(1);
  /** Píxeles de pantalla por punto PDF. */
  let scale = 1;
  let pageBox = { width: 612, height: 792 };
  let placement: Placement | null = null;
  let renderToken = 0;
  const mounted = new Map<string, Mounted>();

  // --- Estructura --------------------------------------------------------------
  const canvasSlot = h('div', { class: 'editor-canvas' });
  const layer = h('div', { class: 'editor-layer' });
  const pageNode = h('div', { class: 'editor-page' }, canvasSlot, layer);
  const stage = h('div', { class: 'editor-stage' }, pageNode);

  const pageLabel = h('span', { class: 'editor-label' });
  const previous = barButton('Página anterior', icons.back, () => showPage(current - 1));
  const next = barButton('Página siguiente', icons.forward, () => showPage(current + 1));
  const zoomLabel = h('span', { class: 'editor-label' });
  const zoomOut = barButton('Alejar', icons.minus, () => setZoom(zoomIndex - 1));
  const zoomIn = barButton('Acercar', icons.plus, () => setZoom(zoomIndex + 1));
  const bar = h('div', { class: 'editor-bar' },
    h('div', { class: 'editor-group' }, previous, pageLabel, next),
    h('div', { class: 'editor-group' }, zoomOut, zoomLabel, zoomIn),
  );

  const element = h('div', { class: 'editor', attrs: { tabindex: '0', 'aria-label': 'Editor de páginas' } }, bar, stage);

  function barButton(label: string, svg: string, action: () => void): HTMLButtonElement {
    return h('button', {
      class: 'icon-btn icon-btn-small is-neutral',
      title: label,
      attrs: { type: 'button', 'aria-label': label },
      on: { click: action },
    }, icon(svg));
  }

  // --- Estado y deshacer ---------------------------------------------------------
  const find = (id: string | null) => elements.find((item) => item.id === id) ?? null;
  const changed = () => options.onChange?.();

  function remember(): void {
    history.push(structuredClone(elements));
    if (history.length > MAX_UNDO) history.shift();
  }
  function forget(): void {
    history.pop();
  }

  const api: ViewApi = {
    get scale() {
      return scale;
    },
    get pageWidth() {
      return pageBox.width;
    },
    get pageHeight() {
      return pageBox.height;
    },
    remember,
    forget,
    change: (id, patch) => change(id, patch),
    remove: (id) => remove(id),
    removeQuietly: (id) => removeNow(id),
  };

  // --- Vistas de los elementos -----------------------------------------------------
  function place(host: HTMLElement, item: EditorElement): void {
    host.style.left = `${item.x * scale}px`;
    host.style.top = `${item.y * scale}px`;
    if (item.w !== undefined) host.style.width = `${item.w * scale}px`;
    if (item.h !== undefined) host.style.height = `${item.h * scale}px`;
    // Pegado al borde superior, el botón de borrar va abajo para que no quede tapado.
    host.classList.toggle('is-near-top', item.y * scale < 40);
    // Giro alrededor del centro de la caja (igual que en el PDF, ver pdf-geometry.ts).
    host.style.transform = item.rotation ? `rotate(${item.rotation}deg)` : '';
  }

  function mount(item: EditorElement): void {
    const kind = kinds.get(item.type);
    if (!kind) return;
    const host = h('div', { class: `ed-el ed-el-${item.type}`, attrs: { 'data-id': item.id } });
    place(host, item);
    const view = kind.createView(item, host, api);
    view.update(item, scale);
    mounted.set(item.id, { host, view, kind });
    attachPointer(host, item.id);
    layer.append(host);
    keepInside(item.id);
    if (item.id === selectedId) decorate(item.id);
  }

  function rebuildViews(): void {
    for (const entry of mounted.values()) entry.host.remove();
    mounted.clear();
    for (const item of elements) if (item.page === current) mount(item);
  }

  function refresh(id: string): void {
    const item = find(id);
    const entry = mounted.get(id);
    if (!item || !entry) return;
    place(entry.host, item);
    entry.view.update(item, scale);
    keepInside(id);
    if (id === selectedId) positionPointHandles(id);
  }

  /** Ubica las manijas de los extremos (líneas y flechas) sobre los extremos actuales. */
  function positionPointHandles(id: string): void {
    const item = find(id);
    const entry = mounted.get(id);
    if (!item || !entry || entry.kind.handles !== 'endpoints' || !entry.kind.endpoints) return;
    const points = entry.kind.endpoints(item);
    entry.host.querySelectorAll<HTMLElement>('.ed-handle-point').forEach((handle) => {
      const point = points[handle.dataset.corner === 'b' ? 1 : 0];
      handle.style.left = `${(point.x - item.x) * scale}px`;
      handle.style.top = `${(point.y - item.y) * scale}px`;
    });
  }

  /** Agrega al elemento seleccionado las asas para cambiar tamaño y el botón de borrar. */
  function decorate(id: string): void {
    const entry = mounted.get(id);
    if (!entry) return;
    entry.host.classList.add('is-selected');
    const corners =
      entry.kind.handles === 'none' ? [] : entry.kind.handles === 'endpoints' ? ['a', 'b'] : ['nw', 'ne', 'sw', 'se'];
    // Manijas laterales: solo cambian el ancho.
    if (entry.kind.widthHandles) corners.push('w', 'e');
    for (const corner of corners) {
      const side = corner === 'w' || corner === 'e' ? ' ed-handle-side' : corner === 'a' || corner === 'b' ? ' ed-handle-point' : '';
      const handle = h('span', { class: `ed-handle ed-handle-${corner}${side}`, attrs: { 'data-corner': corner, 'aria-hidden': 'true' } });
      attachResize(handle, id, corner);
      entry.host.append(handle);
    }
    const remover = h('button', {
      class: 'ed-delete',
      title: 'Borrar este elemento',
      attrs: { type: 'button', 'aria-label': 'Borrar este elemento' },
      on: { click: (event) => { event.stopPropagation(); remove(id); } },
    }, icon(icons.close));
    remover.addEventListener('pointerdown', (event) => event.stopPropagation());
    if (entry.kind.removable !== false) entry.host.append(remover);
    if (entry.kind.rotatable) {
      const rotator = h('span', { class: 'ed-rotate', title: 'Girar (con Shift, de 15° en 15°)', attrs: { 'aria-hidden': 'true' } });
      attachRotate(rotator, id);
      entry.host.append(rotator);
    }
    positionPointHandles(id);
  }

  function undecorate(id: string): void {
    const entry = mounted.get(id);
    if (!entry) return;
    entry.host.classList.remove('is-selected');
    entry.host.querySelectorAll('.ed-handle, .ed-delete, .ed-rotate').forEach((node) => node.remove());
  }

  function stopEditing(): void {
    for (const entry of mounted.values()) if (entry.view.isEditing?.()) entry.view.stopEditing?.();
  }

  // --- Operaciones -----------------------------------------------------------------
  function select(id: string | null): void {
    if (id === selectedId) return;
    if (selectedId) {
      const before = mounted.get(selectedId);
      if (before?.view.isEditing?.()) before.view.stopEditing?.();
      undecorate(selectedId);
    }
    selectedId = id && find(id) ? id : null;
    if (selectedId) decorate(selectedId);
    options.onSelect?.(find(selectedId));
  }

  function add<T extends EditorElement>(data: Omit<T, 'id'>, addOptions: { edit?: boolean } = {}): T {
    remember();
    const item = { ...data, id: `e${nextId++}` } as T;
    elements.push(item);
    if (item.page === current) mount(item);
    select(item.id);
    if (addOptions.edit) mounted.get(item.id)?.view.startEditing?.();
    changed();
    return item;
  }

  function change(id: string, patch: Record<string, unknown>, changeOptions: { undoable?: boolean } = {}): void {
    const item = find(id);
    if (!item) return;
    if (changeOptions.undoable) remember();
    Object.assign(item, patch);
    // Si cambió de página, se muestra u oculta según la página que se está viendo.
    const entry = mounted.get(id);
    if (entry && item.page !== current) {
      if (selectedId === id) select(null);
      entry.host.remove();
      mounted.delete(id);
    } else if (!entry && item.page === current) {
      mount(item);
    }
    refresh(id);
    changed();
    if (id === selectedId) options.onSelect?.(item);
  }

  function removeNow(id: string): void {
    if (!find(id)) return;
    if (selectedId === id) {
      selectedId = null;
      options.onSelect?.(null);
    }
    elements = elements.filter((item) => item.id !== id);
    mounted.get(id)?.host.remove();
    mounted.delete(id);
    changed();
  }

  function remove(id: string): void {
    if (!find(id)) return;
    remember();
    removeNow(id);
  }

  function edit(id: string): void {
    const entry = mounted.get(id);
    if (!entry?.view.startEditing) return;
    select(id);
    // El foco pasa al editor, para que funcionen Esc (cancelar) y Ctrl+Z.
    element.focus({ preventScroll: true });
    entry.view.startEditing();
  }

  function undo(): void {
    stopEditing();
    const snapshot = history.pop();
    if (!snapshot) return;
    elements = snapshot;
    selectedId = null;
    rebuildViews();
    options.onSelect?.(null);
    changed();
  }

  // --- Mover con el mouse o el dedo --------------------------------------------------
  /** Tamaño del elemento en puntos (los textos no guardan ancho y alto: se miden). */
  function sizeOf(item: EditorElement): { w: number; h: number } {
    const host = mounted.get(item.id)?.host;
    return {
      w: item.w ?? (host ? host.offsetWidth / scale : 0),
      h: item.h ?? (host ? host.offsetHeight / scale : 0),
    };
  }

  /**
   * Mantiene el elemento completo dentro de la página. Si es más grande que la
   * página, queda pegado a la esquina superior izquierda.
   */
  function clamp(item: EditorElement): void {
    const { w, h: height } = sizeOf(item);
    // Con giro, lo que no debe salir de la página es la caja que ocupa el elemento girado.
    const extent = rotatedExtent(w, height, item.rotation);
    const fit = (center: number, size: number, page: number) =>
      size >= page ? size / 2 : Math.min(page - size / 2, Math.max(size / 2, center));
    const cx = fit(item.x + w / 2, extent.w, pageBox.width);
    const cy = fit(item.y + height / 2, extent.h, pageBox.height);
    item.x = cx - w / 2;
    item.y = cy - height / 2;
  }

  /** Vuelve a meter el elemento en la página si quedó por fuera (creció, cambió de letra…). */
  function keepInside(id: string): void {
    const item = find(id);
    const entry = mounted.get(id);
    if (!item || !entry) return;
    const { x, y } = item;
    clamp(item);
    if (item.x !== x || item.y !== y) place(entry.host, item);
  }

  let lastTap = { id: '', time: 0 };

  function attachPointer(host: HTMLElement, id: string): void {
    host.addEventListener('pointerdown', (event) => {
      if (event.button > 0) return;
      const entry = mounted.get(id);
      const item = find(id);
      if (!entry || !item) return;
      if (entry.view.isEditing?.()) return; // se está escribiendo: el clic mueve el cursor de texto
      event.preventDefault();
      event.stopPropagation();
      element.focus({ preventScroll: true });
      select(id);

      const start = { px: event.clientX, py: event.clientY, x: item.x, y: item.y };
      let moved = false;
      host.setPointerCapture(event.pointerId);

      const move = (moveEvent: PointerEvent) => {
        const dx = (moveEvent.clientX - start.px) / scale;
        const dy = (moveEvent.clientY - start.py) / scale;
        if (!moved && Math.hypot(dx, dy) * scale < 3) return; // un clic no es un arrastre
        if (!moved) {
          moved = true;
          remember();
        }
        item.x = start.x + dx;
        item.y = start.y + dy;
        clamp(item);
        place(host, item);
        if (entry.kind.updateOnMove) entry.view.update(item, scale);
      };
      const end = () => {
        host.removeEventListener('pointermove', move);
        host.removeEventListener('pointerup', end);
        host.removeEventListener('pointercancel', end);
        if (moved) {
          changed();
          return;
        }
        // Dos toques seguidos (o doble clic) sobre un texto: entrar a escribir.
        const now = performance.now();
        if (lastTap.id === id && now - lastTap.time < 400) entry.view.startEditing?.();
        lastTap = { id, time: now };
      };
      host.addEventListener('pointermove', move);
      host.addEventListener('pointerup', end);
      host.addEventListener('pointercancel', end);
    });
  }

  // --- Cambiar de tamaño ---------------------------------------------------------------
  function attachResize(handle: HTMLElement, id: string, corner: string): void {
    handle.addEventListener('pointerdown', (event) => {
      const entry = mounted.get(id);
      const item = find(id);
      if (!entry || !item) return;
      event.preventDefault();
      event.stopPropagation();
      if (entry.view.isEditing?.()) entry.view.stopEditing?.();
      const { kind, host } = entry;
      const original = structuredClone(item);
      const box = { w: host.offsetWidth / scale, h: host.offsetHeight / scale };
      const start = { px: event.clientX, py: event.clientY };
      const min = kind.minSize ?? 8;
      let resized = false;
      handle.setPointerCapture(event.pointerId);

      const theta = original.rotation ?? 0;
      const endpoint = corner === 'a' || corner === 'b';
      // Punto que debe quedar quieto (el lado o la esquina opuesta), en fracciones de la caja.
      const anchor = {
        x: corner.includes('w') ? 1 : corner.includes('e') ? 0 : 0.5,
        y: corner.includes('n') ? 1 : corner.includes('s') ? 0 : 0.5,
      };
      const anchorAt = (b: { x: number; y: number }, w: number, hgt: number) =>
        rotatePoint({ x: b.x + anchor.x * w, y: b.y + anchor.y * hgt }, { x: b.x + w / 2, y: b.y + hgt / 2 }, theta);
      const fixedPoint = anchorAt(original, box.w, box.h);

      const move = (moveEvent: PointerEvent) => {
        const rawX = (moveEvent.clientX - start.px) / scale;
        const rawY = (moveEvent.clientY - start.py) / scale;
        // Con el elemento girado, el arrastre se mide en su propio sistema (sin girar).
        const local = endpoint ? { x: rawX, y: rawY } : rotatePoint({ x: rawX, y: rawY }, { x: 0, y: 0 }, -theta);
        const dx = local.x;
        const dy = local.y;
        if (!resized) {
          resized = true;
          remember();
        }
        const left = corner.includes('w');
        const top = corner.includes('n');
        if ((corner === 'a' || corner === 'b') && kind.endpoints && kind.fromEndpoints) {
          // Extremo de una línea: se mueve solo ese extremo, sin salir de la página.
          const [a, b] = kind.endpoints(original);
          const moving = corner === 'a' ? a : b;
          const moved: Point = {
            x: Math.min(pageBox.width, Math.max(0, moving.x + dx)),
            y: Math.min(pageBox.height, Math.max(0, moving.y + dy)),
          };
          Object.assign(item, kind.fromEndpoints(original, corner === 'a' ? moved : a, corner === 'a' ? b : moved));
        } else if (corner === 'e' || corner === 'w') {
          // Manija lateral: cambia solo el ancho. El lado opuesto queda fijo y no se sale de la página.
          const minWidth = kind.minWidth?.(original) ?? min;
          const maxWidth = left ? original.x + box.w : pageBox.width - original.x;
          const apply = (w: number) => {
            item.w = w;
            item.x = left ? original.x + box.w - w : original.x;
            refresh(id);
            return host.offsetHeight / scale <= pageBox.height + 0.5;
          };
          const wanted = Math.min(maxWidth, Math.max(minWidth, box.w + (left ? -dx : dx)));
          // Al angostar, el texto ocupa más líneas. Si ya no cabe a lo alto en
          // la página, se busca el ancho más angosto que todavía cabe.
          if (!apply(wanted)) {
            let fits = Math.max(wanted, box.w);
            let tooNarrow = wanted;
            for (let step = 0; step < 14 && fits - tooNarrow > 0.25; step++) {
              const middle = (fits + tooNarrow) / 2;
              if (apply(middle)) fits = middle;
              else tooNarrow = middle;
            }
            apply(fits);
          }
        } else if (kind.handles === 'scale') {
          // Esquina: agranda o achica todo. La esquina opuesta queda fija y nada sale de la página.
          const limit = Math.min(
            left ? (original.x + box.w) / box.w : (pageBox.width - original.x) / box.w,
            top ? (original.y + box.h) / box.h : (pageBox.height - original.y) / box.h,
          );
          const wanted = Math.max((box.w + (left ? -dx : dx)) / box.w, (box.h + (top ? -dy : dy)) / box.h);
          const factor = Math.max(0.1, Math.min(wanted, limit));
          Object.assign(item, kind.scaled?.(original, factor));
          // El tamaño real se conoce después de dibujar (el tamaño de letra se redondea).
          refresh(id);
          const now = { w: host.offsetWidth / scale, h: host.offsetHeight / scale };
          item.x = left ? original.x + box.w - now.w : original.x;
          item.y = top ? original.y + box.h - now.h : original.y;
        } else {
          // Cada esquina mueve los lados que toca; la esquina opuesta queda fija.
          let w = Math.max(min, box.w + (left ? -dx : dx));
          let hgt = Math.max(min, box.h + (top ? -dy : dy));
          if (kind.keepRatio) {
            const ratio = box.w / box.h;
            if (w / hgt > ratio) hgt = w / ratio;
            else w = hgt * ratio;
          }
          // La esquina que se arrastra no puede salir de la página.
          const maxW = left ? original.x + box.w : pageBox.width - original.x;
          const maxH = top ? original.y + box.h : pageBox.height - original.y;
          if (kind.keepRatio) {
            const fit = Math.min(1, maxW / w, maxH / hgt);
            w *= fit;
            hgt *= fit;
          } else {
            w = Math.min(w, maxW);
            hgt = Math.min(hgt, maxH);
          }
          item.w = w;
          item.h = hgt;
          item.x = left ? original.x + box.w - w : original.x;
          item.y = top ? original.y + box.h - hgt : original.y;
        }
        refresh(id);
        if (theta && !endpoint) {
          // Girado: se corre la caja para que el lado o la esquina opuesta quede donde estaba.
          const now = anchorAt(item, host.offsetWidth / scale, host.offsetHeight / scale);
          item.x += fixedPoint.x - now.x;
          item.y += fixedPoint.y - now.y;
          refresh(id);
        }
      };
      const end = () => {
        handle.removeEventListener('pointermove', move);
        handle.removeEventListener('pointerup', end);
        handle.removeEventListener('pointercancel', end);
        if (resized) {
          changed();
          options.onSelect?.(find(id));
        }
      };
      handle.addEventListener('pointermove', move);
      handle.addEventListener('pointerup', end);
      handle.addEventListener('pointercancel', end);
    });
  }

  // --- Girar --------------------------------------------------------------------------
  /** Ángulo con "imán": cerca de 0°, 45°, 90°… se pega; con Shift avanza de 15° en 15°. */
  function snapAngle(angle: number, shift: boolean): number {
    if (shift) return normalizeDegrees(Math.round(angle / SHIFT_STEP) * SHIFT_STEP);
    const nearest = Math.round(angle / 45) * 45;
    return normalizeDegrees(Math.abs(angle - nearest) <= SNAP_DEGREES ? nearest : Math.round(angle));
  }

  function attachRotate(handle: HTMLElement, id: string): void {
    handle.addEventListener('pointerdown', (event) => {
      const entry = mounted.get(id);
      const item = find(id);
      if (!entry || !item) return;
      event.preventDefault();
      event.stopPropagation();
      if (entry.view.isEditing?.()) entry.view.stopEditing?.();
      // El centro no se mueve al girar: se toma una sola vez.
      const rect = entry.host.getBoundingClientRect();
      const center = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      let turned = false;
      handle.setPointerCapture(event.pointerId);
      const move = (moveEvent: PointerEvent) => {
        // La manija está arriba del elemento: apuntar hacia arriba es 0°.
        const raw = (Math.atan2(moveEvent.clientY - center.y, moveEvent.clientX - center.x) * 180) / Math.PI + 90;
        const angle = snapAngle(raw, moveEvent.shiftKey);
        if (!turned) {
          if (angle === normalizeDegrees(item.rotation ?? 0)) return;
          turned = true;
          remember();
        }
        item.rotation = angle;
        refresh(id);
        options.onSelect?.(item);
      };
      const end = () => {
        handle.removeEventListener('pointermove', move);
        handle.removeEventListener('pointerup', end);
        handle.removeEventListener('pointercancel', end);
        if (turned) changed();
      };
      handle.addEventListener('pointermove', move);
      handle.addEventListener('pointerup', end);
      handle.addEventListener('pointercancel', end);
    });
  }

  // El navegador, al presionar el mouse, le pasa el foco a lo que se tocó. Aquí
  // se evita, porque le quitaría el foco al texto que se acaba de crear o se
  // está moviendo. (Mientras se escribe sí se deja, para poder mover el cursor.)
  layer.addEventListener('mousedown', (event) => {
    const host = (event.target as HTMLElement).closest('.ed-el');
    const editingHere = host?.classList.contains('is-editing');
    if (!editingHere) event.preventDefault();
  });

  // --- Clic en la página: colocar o quitar la selección ---------------------------------
  layer.addEventListener('pointerdown', (event) => {
    if (event.target !== layer || event.button > 0) return;
    const editing = [...mounted.values()].some((entry) => entry.view.isEditing?.());
    if (editing) {
      // Un clic afuera mientras se escribe solo termina de escribir.
      stopEditing();
      return;
    }
    if (!placement) {
      select(null);
      return;
    }
    event.preventDefault();
    const pointAt = (clientX: number, clientY: number): PagePoint => {
      const rect = layer.getBoundingClientRect();
      return {
        page: current,
        x: Math.min(pageBox.width, Math.max(0, (clientX - rect.left) / scale)),
        y: Math.min(pageBox.height, Math.max(0, (clientY - rect.top) / scale)),
      };
    };
    const point = pointAt(event.clientX, event.clientY);
    const active = placement;
    const finish = () => {
      if (!active.repeat) {
        placement = null;
        layer.classList.remove('is-placing', 'is-drawing', 'is-drag-placing');
        options.onPlacementEnd?.();
      }
    };

    if (active.mode === 'click') {
      if (!active.repeat) {
        placement = null;
        layer.classList.remove('is-placing');
      }
      active.onPlace(point);
      if (!active.repeat) options.onPlacementEnd?.();
      return;
    }

    if (active.mode === 'stroke') {
      // Trazo: se juntan los puntos (incluidos los intermedios que el navegador agrupa).
      const id = active.onStart(point);
      const points: PagePoint[] = [point];
      layer.setPointerCapture(event.pointerId);
      const move = (moveEvent: PointerEvent) => {
        const samples = moveEvent.getCoalescedEvents?.() ?? [];
        let added = false;
        for (const sample of samples.length ? samples : [moveEvent]) {
          const next = pointAt(sample.clientX, sample.clientY);
          const last = points[points.length - 1];
          if (Math.hypot(next.x - last.x, next.y - last.y) * scale < STROKE_STEP) continue;
          points.push(next);
          added = true;
        }
        if (added) active.onMove(id, points);
      };
      const end = () => {
        layer.removeEventListener('pointermove', move);
        layer.removeEventListener('pointerup', end);
        layer.removeEventListener('pointercancel', end);
        active.onEnd?.(id, points);
        finish();
      };
      layer.addEventListener('pointermove', move);
      layer.addEventListener('pointerup', end);
      layer.addEventListener('pointercancel', end);
      return;
    }

    // 'drag': el elemento se crea al presionar y crece mientras se arrastra.
    const id = active.onStart(point);
    let last = point;
    let moved = false;
    layer.setPointerCapture(event.pointerId);
    const move = (moveEvent: PointerEvent) => {
      last = pointAt(moveEvent.clientX, moveEvent.clientY);
      if (!moved && Math.hypot(last.x - point.x, last.y - point.y) * scale < 4) return;
      moved = true;
      active.onDrag(id, point, last);
    };
    const end = () => {
      layer.removeEventListener('pointermove', move);
      layer.removeEventListener('pointerup', end);
      layer.removeEventListener('pointercancel', end);
      active.onEnd?.(id, point, last, moved);
      finish();
    };
    layer.addEventListener('pointermove', move);
    layer.addEventListener('pointerup', end);
    layer.addEventListener('pointercancel', end);
  });

  function startPlacement(next: Placement): void {
    stopEditing();
    select(null);
    placement = next;
    layer.classList.add('is-placing');
    layer.classList.toggle('is-drawing', next.mode === 'stroke');
    // Con el dedo: mientras se dibuja o se arrastra una forma, el dedo dibuja en vez de desplazar.
    layer.classList.toggle('is-drag-placing', next.mode !== 'click');
  }

  function cancelPlacement(): void {
    placement = null;
    layer.classList.remove('is-placing', 'is-drawing', 'is-drag-placing');
  }

  // --- Teclado ---------------------------------------------------------------------------
  element.addEventListener('keydown', (event) => {
    const target = event.target as HTMLElement;
    const typing = target.isContentEditable || target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement;
    if (event.key === 'Escape') {
      const editing = [...mounted.values()].find((entry) => entry.view.isEditing?.());
      if (editing?.view.cancelEditing) {
        editing.view.cancelEditing();
        return;
      }
      if (typing) {
        stopEditing();
        element.focus({ preventScroll: true });
      } else if (placement) {
        cancelPlacement();
        options.onPlacementEnd?.();
      } else {
        select(null);
      }
      return;
    }
    if (typing) return;
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
      event.preventDefault();
      undo();
      return;
    }
    const item = find(selectedId);
    if (!item) return;
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      if (kinds.get(item.type)?.removable !== false) remove(item.id);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      mounted.get(item.id)?.view.startEditing?.();
    } else if (event.key.startsWith('Arrow')) {
      event.preventDefault();
      const step = event.shiftKey ? 10 : 1;
      remember();
      if (event.key === 'ArrowLeft') item.x -= step;
      if (event.key === 'ArrowRight') item.x += step;
      if (event.key === 'ArrowUp') item.y -= step;
      if (event.key === 'ArrowDown') item.y += step;
      clamp(item);
      refresh(item.id);
      changed();
    }
  });

  // --- Página y zoom -----------------------------------------------------------------------
  function updateBar(): void {
    pageLabel.textContent = `Página ${current} de ${pdf.pageCount}`;
    previous.disabled = current <= 1;
    next.disabled = current >= pdf.pageCount;
    zoomLabel.textContent = `${Math.round(ZOOMS[zoomIndex] * 100)} %`;
    zoomOut.disabled = zoomIndex <= 0;
    zoomIn.disabled = zoomIndex >= ZOOMS.length - 1;
  }

  async function render(): Promise<void> {
    const token = ++renderToken;
    updateBar();
    try {
      const page = await pdf.preview.getPage(current);
      const view = page.getViewport({ scale: 1 });
      if (token !== renderToken) return;
      pageBox = { width: view.width, height: view.height };
      const available = Math.max(200, stage.clientWidth - 32);
      scale = Math.min(MAX_FIT, available / view.width) * ZOOMS[zoomIndex];
      pageNode.style.width = `${view.width * scale}px`;
      pageNode.style.height = `${view.height * scale}px`;
      rebuildViews();

      const density = Math.min(window.devicePixelRatio || 1, 2);
      const canvas = await renderPage(pdf.preview, current, { scale: scale * density });
      if (token !== renderToken) return freeCanvas(canvas);
      canvas.style.width = '100%';
      canvas.style.height = '100%';
      swapCanvas(canvasSlot, canvas);
    } catch {
      /* si la página no se puede dibujar, la capa de elementos sigue funcionando */
    }
  }

  function showPage(pageNumber: number): void {
    const target = Math.min(pdf.pageCount, Math.max(1, pageNumber));
    if (target === current && canvasSlot.firstChild) return;
    stopEditing();
    select(null);
    current = target;
    stage.scrollTop = 0;
    void render();
    options.onPageChange?.(current);
  }

  function setZoom(index: number): void {
    const target = Math.min(ZOOMS.length - 1, Math.max(0, index));
    if (target === zoomIndex) return;
    stopEditing();
    zoomIndex = target;
    void render();
  }

  // Si cambia el ancho disponible (por ejemplo al girar el celular), se reajusta.
  let lastWidth = 0;
  let resizeTimer = 0;
  const observer = new ResizeObserver(() => {
    const width = stage.clientWidth;
    if (Math.abs(width - lastWidth) < 4 || width === 0) return;
    lastWidth = width;
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => void render(), 150);
  });
  observer.observe(stage);

  // Primer dibujo: no se depende solo del observador de tamaño, porque el
  // navegador no lo ejecuta mientras la pestaña está en segundo plano.
  const firstRender = () => {
    if (canvasSlot.firstChild || stage.clientWidth === 0) return;
    lastWidth = stage.clientWidth;
    void render();
  };
  const firstTimers = [0, 300, 1200].map((delay) => window.setTimeout(firstRender, delay));

  updateBar();

  return {
    element,
    get elements() {
      return elements;
    },
    get page() {
      return current;
    },
    get pageSize() {
      return { ...pageBox };
    },
    get selected() {
      return find(selectedId);
    },
    get canUndo() {
      return history.length > 0;
    },
    add,
    change,
    remove,
    select,
    edit,
    undo,
    startPlacement,
    cancelPlacement,
    showPage,
    destroy() {
      observer.disconnect();
      window.clearTimeout(resizeTimer);
      firstTimers.forEach((timer) => window.clearTimeout(timer));
      renderToken++;
      canvasSlot.querySelectorAll('canvas').forEach(freeCanvas);
      elements = [];
      history = [];
      mounted.clear();
    },
  };
}
