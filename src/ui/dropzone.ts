// Zona para arrastrar y soltar archivos, con botón "Seleccionar archivos".
// Los archivos se leen en memoria con la API File del navegador: no se suben.

import { offerReceiver } from '../lib/handoff';
import { h, icon } from './dom';
import { icons } from './icons';

export interface DropzoneOptions {
  /** Extensiones aceptadas, en minúscula y con punto: ['.pdf'] */
  extensions: string[];
  /** Tipos MIME aceptados (opcional): ['application/pdf'] */
  mimeTypes?: string[];
  multiple?: boolean;
  /** Texto principal, por ejemplo "Arrastra aquí tus PDF". */
  title: string;
  /** Texto del botón; por defecto "Seleccionar archivos". */
  buttonLabel?: string;
  /** Archivos válidos elegidos por la usuaria. */
  onFiles: (files: File[]) => void;
  /** Archivos descartados por tener un formato no soportado. */
  onRejected?: (files: File[]) => void;
}

export interface Dropzone {
  element: HTMLElement;
  /** Versión compacta para cuando ya hay archivos cargados. */
  setCompact(compact: boolean): void;
}

export function createDropzone(options: DropzoneOptions): Dropzone {
  const { extensions, mimeTypes = [], multiple = true } = options;

  const accepts = (file: File) => {
    const name = file.name.toLowerCase();
    return extensions.some((ext) => name.endsWith(ext)) || (!!file.type && mimeTypes.includes(file.type));
  };

  const handle = (list: FileList | File[] | null | undefined) => {
    if (!list || list.length === 0) return;
    let files = Array.from(list);
    const rejected = files.filter((f) => !accepts(f));
    files = files.filter(accepts);
    if (!multiple && files.length > 1) files = files.slice(0, 1);
    if (files.length) options.onFiles(files);
    if (rejected.length) options.onRejected?.(rejected);
  };

  const input = h('input', {
    class: 'visually-hidden',
    attrs: {
      type: 'file',
      accept: [...extensions, ...mimeTypes].join(','),
      tabindex: '-1',
      'aria-hidden': 'true',
    },
  });
  input.multiple = multiple;
  input.addEventListener('change', () => {
    handle(input.files);
    input.value = ''; // permite volver a elegir el mismo archivo
  });

  const button = h('button', {
    class: 'btn btn-primary',
    text: options.buttonLabel ?? (multiple ? 'Seleccionar archivos' : 'Seleccionar archivo'),
    attrs: { type: 'button' },
    on: {
      click: (event) => {
        event.stopPropagation();
        input.click();
      },
    },
  });

  const element = h(
    'div',
    { class: 'dropzone', on: { click: () => input.click() } },
    icon(icons.upload, 'dropzone-icon'),
    h('p', { class: 'dropzone-title', text: options.title }),
    h('p', { class: 'dropzone-hint', text: 'o' }),
    button,
    h('p', {
      class: 'dropzone-formats',
      text: `Formatos: ${extensions.map((e) => e.replace('.', '').toUpperCase()).join(', ')}`,
    }),
    input,
  );

  // Contador para que el resaltado no parpadee al pasar sobre elementos hijos.
  let depth = 0;
  element.addEventListener('dragenter', (event) => {
    event.preventDefault();
    depth++;
    element.classList.add('is-dragover');
  });
  element.addEventListener('dragover', (event) => {
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
  });
  element.addEventListener('dragleave', () => {
    depth = Math.max(0, depth - 1);
    if (depth === 0) element.classList.remove('is-dragover');
  });
  element.addEventListener('drop', (event) => {
    event.preventDefault();
    depth = 0;
    element.classList.remove('is-dragover');
    handle(event.dataTransfer?.files);
  });

  // Si la herramienta se abrió con "Usar en otra herramienta", el archivo
  // llega por aquí, como si se hubiera elegido (ver src/lib/handoff.ts).
  offerReceiver(handle);

  return {
    element,
    setCompact(compact: boolean) {
      element.classList.toggle('is-compact', compact);
    },
  };
}

/** Evita que el navegador abra un archivo soltado fuera de la zona de carga. */
export function preventStrayDrops(): void {
  for (const type of ['dragover', 'drop'] as const) {
    window.addEventListener(type, (event) => {
      if (!(event.target as Element | null)?.closest?.('.dropzone')) event.preventDefault();
    });
  }
}
