// Pantalla #/recibir: archivos que llegaron desde el menú Compartir del
// celular (PDF Studio instalada como app). Pregunta con qué herramienta
// abrirlos y se los pasa en memoria, igual que "Usar en otra herramienta".
// Nada se guarda: al salir de esta pantalla, los archivos se sueltan.

import { takeSharedFiles } from 'app-platform';
import { formatSize } from '../lib/download';
import { HEIC_MESSAGE, isHeic } from '../lib/images';
import type { PassedFile } from '../lib/handoff';
import { openChainDialog } from './chain';
import { h, icon, notice } from './dom';
import { icons } from './icons';

const STEP = 'Compartido desde otra app';
const IMAGE = /\.(jpe?g|png|webp)$/i;

function isPdf(file: File): boolean {
  return file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
}

function isImage(file: File): boolean {
  return !isHeic(file) && (file.type.startsWith('image/') || IMAGE.test(file.name));
}

/** Tipo para la app (algunos celulares envían las fotos sin tipo). */
function typeOf(file: File): string {
  if (isPdf(file)) return 'application/pdf';
  if (file.type.startsWith('image/')) return file.type;
  return /\.png$/i.test(file.name) ? 'image/png' : /\.webp$/i.test(file.name) ? 'image/webp' : 'image/jpeg';
}

async function toPassed(file: File): Promise<PassedFile> {
  return { name: file.name || 'documento', bytes: new Uint8Array(await file.arrayBuffer()), type: typeOf(file) };
}

export function mountReceive(root: HTMLElement): () => void {
  let alive = true;
  const status = h('p', { class: 'tool-loading', text: 'Recibiendo los archivos…', attrs: { role: 'status' } });
  const body = h('div', { class: 'receive-body' }, status);
  root.append(
    h('section', { class: 'panel receive' },
      h('h1', { class: 'receive-title', text: 'Archivos recibidos' }),
      h('p', { class: 'hint', text: 'Llegaron desde el menú Compartir de tu celular. Siguen solo en este equipo: no se guardan.' }),
      body,
    ),
  );

  void (async () => {
    const files = await takeSharedFiles();
    if (!alive) return;
    const pdfs = files.filter(isPdf);
    const images = files.filter((file) => !isPdf(file) && isImage(file));
    const heic = files.filter(isHeic);
    const others = files.filter((file) => !isPdf(file) && !isImage(file) && !isHeic(file));
    const groups = [
      { label: pdfs.length === 1 ? 'PDF' : `${pdfs.length} PDF`, files: await Promise.all(pdfs.map(toPassed)) },
      { label: images.length === 1 ? '1 imagen' : `${images.length} imágenes`, files: await Promise.all(images.map(toPassed)) },
    ].filter((group) => group.files.length > 0);
    if (!alive) return;

    body.replaceChildren();
    for (const file of heic) body.append(notice('warn', `"${file.name}": ${HEIC_MESSAGE}`));
    if (others.length) {
      body.append(notice('warn', `${others.length === 1 ? 'Un archivo no se puede' : `${others.length} archivos no se pueden`} abrir aquí (solo PDF e imágenes JPG, PNG o WEBP): ${others.map((file) => file.name).join(', ')}.`));
    }
    if (!groups.length) {
      if (!others.length && !heic.length) body.append(notice('info', 'No llegó ningún archivo. Vuelve a compartirlo desde la otra app y elige PDF Studio.'));
      body.append(h('div', { class: 'actions' }, h('a', { class: 'btn btn-primary btn-large', attrs: { href: '#/' } }, 'Ir al inicio')));
      return;
    }

    for (const group of groups) {
      const total = group.files.reduce((sum, file) => sum + file.bytes.length, 0);
      body.append(
        h('div', { class: 'receive-group' },
          h('p', { class: 'chain-file' }, h('strong', { text: group.files.length === 1 ? group.files[0].name : group.label }), ` · ${formatSize(total)}`),
          group.files.length > 1 && h('ul', { class: 'receive-list' }, ...group.files.map((file) => h('li', { text: file.name }))),
          h('div', { class: 'actions' },
            h('button', {
              class: 'btn btn-primary btn-large',
              attrs: { type: 'button' },
              on: { click: () => openChainDialog(group.files, undefined, STEP) },
            }, icon(icons.chain), 'Elegir la herramienta'),
          ),
        ),
      );
    }
    // Con un solo tipo de archivo, la ventana se abre sola.
    if (groups.length === 1) openChainDialog(groups[0].files, undefined, STEP);
  })();

  return () => {
    alive = false;
    body.replaceChildren();
  };
}
