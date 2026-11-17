// Mejorar fotos de documentos: recorta la hoja con 4 esquinas, corrige la
// perspectiva, gira, endereza y aplica filtros tipo escáner. Todo ocurre en
// la memoria del navegador.

import { IMAGE_EXTENSIONS, IMAGE_MIME_TYPES } from '../../lib/images';
import { h, notice } from '../../ui/dom';
import { createDropzone } from '../../ui/dropzone';
import { createProgress } from '../../ui/progress';
import { createScanWorkspace } from './workspace';

export function mountScanEnhance(root: HTMLElement): () => void {
  const messages = h('div', { class: 'messages' });
  const progress = createProgress();

  const workspace = createScanWorkspace({
    messages,
    progress,
    defaultFilter: 'color',
    suffix: 'mejorada',
    onCountChange: (count) => dropzone.setCompact(count > 0),
  });

  const dropzone = createDropzone({
    extensions: IMAGE_EXTENSIONS,
    mimeTypes: IMAGE_MIME_TYPES,
    multiple: true,
    title: 'Arrastra aquí las fotos de tus documentos',
    onFiles: (files) => void workspace.addFiles(files),
    onRejected: (files) => {
      for (const file of files) {
        messages.append(notice('error', `"${file.name}": formato no soportado. Aquí se aceptan imágenes JPG, PNG, WEBP y HEIC.`));
      }
    },
  });

  root.append(
    messages,
    dropzone.element,
    h('p', {
      class: 'hint',
      text: 'Al cargar cada foto se buscan solos los bordes de la hoja. Para mejores resultados, toma la foto sobre una mesa oscura y con buena luz.',
    }),
    workspace.element,
    progress.element,
  );

  return () => workspace.destroy();
}
