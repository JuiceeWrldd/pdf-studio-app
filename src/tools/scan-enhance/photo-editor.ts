// Editor de una foto de documento: 4 esquinas para corregir la perspectiva,
// girar, enderezar y elegir el filtro, con la vista "antes" y "después".
// Lo usan "Mejorar fotos de documentos", "Escanear con cámara" e
// "Imágenes a PDF" (botón "Mejorar foto").

import {
  detectCorners,
  fullQuad,
  isConvex,
  paintPixels,
  paintThumbnail,
  renderPreview,
  type Quad,
  type ScanFilter,
  type ScanPhoto,
} from '../../lib/scan';
import { segmented, slider } from '../../ui/controls';
import { h, icon } from '../../ui/dom';
import { icons } from '../../ui/icons';

/** Lado mayor de la vista previa del resultado. */
const PREVIEW_SIZE = 1000;
const LOUPE = 120;
const ZOOM = 3;

export const FILTER_OPTIONS: { value: ScanFilter; label: string }[] = [
  { value: 'original', label: 'Original' },
  { value: 'color', label: 'Documento a color' },
  { value: 'bw', label: 'Blanco y negro' },
  { value: 'gray', label: 'Escala de grises' },
];

const CORNER_NAMES = ['superior izquierda', 'superior derecha', 'inferior derecha', 'inferior izquierda'];

export interface PhotoEditor {
  element: HTMLElement;
  show(photo: ScanPhoto | null): void;
  /** Muestra u oculta el botón "Usar este filtro en todas". */
  setMultiple(multiple: boolean): void;
  /** Mensaje bajo la barra de botones (por ejemplo, si se encontraron los bordes). */
  say(text: string): void;
}

export interface PhotoEditorOptions {
  /** Cambiaron los ajustes o la vista previa de la foto (para refrescar su miniatura). */
  onChange?: (photo: ScanPhoto) => void;
  /** "Usar este filtro en todas las fotos". */
  onFilterAll?: (filter: ScanFilter) => void;
  /** Qué se fotografió, para los textos ("la hoja", "el documento"). */
  subject?: string;
  /** Lado mayor de la miniatura del resultado (por defecto 160). */
  thumbnailSize?: number;
  /** "Detectar bordes" busca una hoja (por defecto) o una tarjeta. */
  detectTarget?: 'sheet' | 'card';
}

export function createPhotoEditor(options: PhotoEditorOptions = {}): PhotoEditor {
  let photo: ScanPhoto | null = null;
  const subject = options.subject ?? 'la hoja';
  /** "de la hoja", "del documento". */
  const ofSubject = subject.startsWith('el ') ? `del ${subject.slice(3)}` : `de ${subject}`;

  const status = h('p', { class: 'scan-status', attrs: { role: 'status' } });
  const say = (text: string) => (status.textContent = text);

  // --- Antes: la foto con las esquinas ---
  const shade = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  shade.setAttribute('class', 'scan-shade');
  shade.setAttribute('fill-rule', 'evenodd');
  const outline = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
  outline.setAttribute('class', 'scan-outline');
  const overlay = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  overlay.setAttribute('class', 'scan-overlay');
  overlay.setAttribute('viewBox', '0 0 1000 1000');
  overlay.setAttribute('preserveAspectRatio', 'none');
  overlay.setAttribute('aria-hidden', 'true');
  overlay.append(shade, outline);

  const loupe = h('canvas', { class: 'scan-loupe', attrs: { 'aria-hidden': 'true' } });
  loupe.hidden = true;
  const density = Math.min(window.devicePixelRatio || 1, 2);
  loupe.width = loupe.height = Math.round(LOUPE * density);

  const handles = CORNER_NAMES.map((name, index) => {
    const handle = h('button', {
      class: 'scan-handle',
      attrs: { type: 'button', 'aria-label': `Esquina ${name}. Usa las flechas para moverla.` },
    }, h('span', { class: 'scan-handle-dot' }));
    wireHandle(handle, index);
    return handle;
  });

  const stage = h('div', { class: 'scan-stage' }, overlay, ...handles, loupe);
  const beforePane = h('figure', { class: 'scan-pane' },
    h('figcaption', { class: 'scan-pane-title' },
      h('strong', { text: 'Antes' }),
      h('span', { text: ` · mueve las 4 esquinas hasta los bordes ${ofSubject}` }),
    ),
    h('div', { class: 'scan-frame' }, stage),
  );

  // --- Después: el resultado ---
  const result = h('canvas', { class: 'scan-result', attrs: { role: 'img', 'aria-label': 'Vista previa del resultado' } });
  const afterPane = h('figure', { class: 'scan-pane' },
    h('figcaption', { class: 'scan-pane-title' }, h('strong', { text: 'Después' })),
    h('div', { class: 'scan-frame' }, result),
  );

  // --- Controles ---
  const detectButton = h('button', { class: 'btn btn-ghost', attrs: { type: 'button' } }, icon(icons.scan), 'Detectar bordes');
  const fullButton = h('button', { class: 'btn btn-ghost', attrs: { type: 'button' } }, icon(icons.crop), 'Toda la foto');
  const leftButton = h('button', { class: 'btn btn-ghost', attrs: { type: 'button' } }, icon(icons.rotateLeft), 'Girar izquierda');
  const rightButton = h('button', { class: 'btn btn-ghost', attrs: { type: 'button' } }, icon(icons.rotateRight), 'Girar derecha');
  const filterAllButton = h('button', { class: 'btn btn-ghost', attrs: { type: 'button' } }, 'Usar este filtro en todas las fotos');
  filterAllButton.hidden = true;

  const filter = segmented<ScanFilter>('Filtro', FILTER_OPTIONS, 'color', (value) => {
    if (!photo) return;
    photo.settings.filter = value;
    refresh();
  });
  const straighten = slider('Enderezar', {
    min: -15, max: 15, step: 0.5, value: 0,
    format: (v) => `${v > 0 ? '+' : ''}${String(v).replace('.', ',')}°`,
  }, (value) => {
    if (!photo) return;
    photo.settings.angle = value;
    refresh();
  });

  const element = h('section', { class: 'panel scan-editor' },
    h('div', { class: 'scan-toolbar' }, detectButton, fullButton, leftButton, rightButton),
    status,
    h('div', { class: 'scan-panes' }, beforePane, afterPane),
    h('div', { class: 'options-grid' },
      filter.element,
      straighten.element,
    ),
    h('div', { class: 'scan-filter-all' }, filterAllButton),
    h('p', {
      class: 'hint',
      text: '"Documento a color" deja el papel blanco y parejo sin perder los colores (sellos, firmas). "Blanco y negro" se ve como un escáner de oficina y es el que menos pesa.',
    }),
  );

  detectButton.addEventListener('click', async () => {
    if (!photo) return;
    const target = photo;
    detectButton.disabled = true;
    say(`Buscando los bordes ${ofSubject}…`);
    const corners = await detectCorners(target.key, options.detectTarget);
    detectButton.disabled = false;
    if (target !== photo) return;
    if (corners) {
      setCorners(corners);
      say(`Listo: se marcaron los bordes ${ofSubject}. Revisa que cada esquina quede en su lugar.`);
    } else {
      say(`No se encontraron los bordes ${ofSubject}. Mueve las esquinas a mano.`);
    }
  });
  fullButton.addEventListener('click', () => {
    setCorners(fullQuad());
    say('Se usa la foto completa.');
  });
  leftButton.addEventListener('click', () => turn(-1));
  rightButton.addEventListener('click', () => turn(1));
  filterAllButton.addEventListener('click', () => {
    if (!photo) return;
    options.onFilterAll?.(photo.settings.filter);
    say(`Filtro "${FILTER_OPTIONS.find((f) => f.value === photo!.settings.filter)!.label}" aplicado a todas las fotos.`);
  });

  function turn(step: number): void {
    if (!photo) return;
    photo.settings.quarter = (((photo.settings.quarter + step) % 4) + 4) % 4;
    refresh();
  }

  function setCorners(corners: Quad): void {
    if (!photo) return;
    photo.settings.corners = corners.map((p) => ({ ...p })) as Quad;
    paintOverlay();
    refresh();
  }

  // --- Esquinas ---

  function paintOverlay(): void {
    if (!photo) return;
    const q = photo.settings.corners;
    const points = q.map((p) => `${(p.x * 1000).toFixed(1)},${(p.y * 1000).toFixed(1)}`);
    outline.setAttribute('points', points.join(' '));
    shade.setAttribute('d', `M0,0H1000V1000H0Z M${points.join(' L')}Z`);
    handles.forEach((handle, i) => {
      handle.style.left = `${q[i].x * 100}%`;
      handle.style.top = `${q[i].y * 100}%`;
    });
  }

  /** Mueve una esquina si el cuadrilátero sigue siendo válido. */
  function moveCorner(index: number, x: number, y: number): boolean {
    if (!photo) return false;
    const next = photo.settings.corners.map((p) => ({ ...p })) as Quad;
    next[index] = { x: Math.min(1, Math.max(0, x)), y: Math.min(1, Math.max(0, y)) };
    if (!isConvex(next)) return false;
    photo.settings.corners = next;
    paintOverlay();
    return true;
  }

  function wireHandle(handle: HTMLButtonElement, index: number): void {
    let offsetX = 0;
    let offsetY = 0;
    let dragging = false;

    handle.addEventListener('pointerdown', (event) => {
      if (!photo || event.button > 0) return;
      event.preventDefault();
      handle.focus();
      try {
        handle.setPointerCapture(event.pointerId);
      } catch {
        /* algunos navegadores no lo permiten: el arrastre sigue funcionando */
      }
      const box = handle.getBoundingClientRect();
      offsetX = event.clientX - (box.left + box.width / 2);
      offsetY = event.clientY - (box.top + box.height / 2);
      dragging = true;
      stage.classList.add('is-dragging');
      paintLoupe(index);
    });
    handle.addEventListener('pointermove', (event) => {
      if (!dragging) return;
      const rect = stage.getBoundingClientRect();
      const x = (event.clientX - offsetX - rect.left) / rect.width;
      const y = (event.clientY - offsetY - rect.top) / rect.height;
      if (moveCorner(index, x, y)) refresh();
      paintLoupe(index);
    });
    const stop = () => {
      if (!dragging) return;
      dragging = false;
      stage.classList.remove('is-dragging');
      loupe.hidden = true;
      refresh();
    };
    handle.addEventListener('pointerup', stop);
    handle.addEventListener('pointercancel', stop);
    handle.addEventListener('lostpointercapture', stop);

    handle.addEventListener('keydown', (event) => {
      if (!photo) return;
      const keys: Record<string, [number, number]> = {
        ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
      };
      const move = keys[event.key];
      if (!move) return;
      event.preventDefault();
      const rect = stage.getBoundingClientRect();
      const step = event.shiftKey ? 10 : 1;
      const p = photo.settings.corners[index];
      if (moveCorner(index, p.x + (move[0] * step) / rect.width, p.y + (move[1] * step) / rect.height)) refresh();
    });
  }

  /** Lupa: con el dedo encima no se ve la esquina; la lupa muestra esa zona ampliada. */
  function paintLoupe(index: number): void {
    if (!photo) return;
    const source = photo.preview;
    const p = photo.settings.corners[index];
    const rect = stage.getBoundingClientRect();
    const shown = rect.width / source.width; // px de pantalla por px de la copia
    const side = LOUPE / (shown * ZOOM); // zona de la copia que entra en la lupa
    const ctx = loupe.getContext('2d')!;
    const size = loupe.width;
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, size, size);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(source, p.x * source.width - side / 2, p.y * source.height - side / 2, side, side, 0, 0, size, size);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3 * density;
    ctx.beginPath();
    ctx.moveTo(size / 2, size * 0.2);
    ctx.lineTo(size / 2, size * 0.8);
    ctx.moveTo(size * 0.2, size / 2);
    ctx.lineTo(size * 0.8, size / 2);
    ctx.stroke();
    ctx.strokeStyle = '#d92d20';
    ctx.lineWidth = 1.5 * density;
    ctx.stroke();
    // La lupa va en la esquina contraria a la del dedo.
    loupe.classList.toggle('is-right', p.x < 0.5);
    loupe.classList.toggle('is-bottom', p.y < 0.35);
    loupe.hidden = false;
  }

  // --- Vista previa del resultado (la última pedida gana) ---
  let rendering = false;
  let pending = false;

  async function refresh(): Promise<void> {
    if (!photo) return;
    if (rendering) {
      pending = true;
      return;
    }
    rendering = true;
    const target = photo;
    afterPane.classList.add('is-busy');
    try {
      const pixels = await renderPreview(target, target.settings, PREVIEW_SIZE);
      if (target === photo) {
        paintPixels(pixels, result);
        paintThumbnail(target, result, options.thumbnailSize);
        options.onChange?.(target);
      }
    } catch {
      say('No se pudo mostrar la vista previa. Intenta de nuevo.');
    } finally {
      rendering = false;
      afterPane.classList.remove('is-busy');
      if (pending) {
        pending = false;
        void refresh();
      }
    }
  }

  return {
    element,
    show(next) {
      photo = next;
      element.hidden = !next;
      say('');
      if (!next) return;
      stage.querySelector('canvas.scan-source')?.remove();
      next.preview.classList.add('scan-source');
      stage.prepend(next.preview);
      filter.set(next.settings.filter);
      straighten.set(next.settings.angle);
      paintOverlay();
      void refresh();
    },
    setMultiple(multiple) {
      filterAllButton.hidden = !multiple || !options.onFilterAll;
    },
    say,
  };
}
