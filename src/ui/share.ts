// "Compartir": envía el resultado al menú Compartir del sistema (WhatsApp,
// correo, Drive…) con la Web Share API, sin pasar por Descargas. El archivo
// solo sale del equipo hacia la app que la persona elige en ese menú.
//
// Los navegadores solo abren ese menú justo después de un toque. Si generar
// el archivo tardó y el permiso venció, se muestra "Tu archivo está listo"
// con un botón para compartirlo con un toque nuevo.

import { formatSize } from '../lib/download';
import type { PassedFile } from '../lib/handoff';
import { h, icon, notice } from './dom';
import { icons } from './icons';

/** Indica si este navegador puede compartir archivos (si no, el botón se oculta). */
export function canShareFiles(): boolean {
  try {
    return typeof navigator.share === 'function'
      && typeof navigator.canShare === 'function'
      && navigator.canShare({ files: [new File(['%PDF-'], 'prueba.pdf', { type: 'application/pdf' })] });
  } catch {
    return false;
  }
}

function toFiles(files: PassedFile[]): File[] {
  return files.map((file) => new File([file.bytes], file.name, { type: file.type }));
}

/** Abre el menú Compartir; si no se puede en este momento, muestra la ventana de "listo". */
export async function shareFiles(files: PassedFile[]): Promise<void> {
  const data: ShareData = { files: toFiles(files) };
  if (!navigator.canShare?.(data)) {
    openShareDialog(files, 'unsupported');
    return;
  }
  // Sin un toque reciente, el navegador rechazaría el menú: se pide un toque nuevo.
  const activation = (navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation;
  if (activation && !activation.isActive) {
    openShareDialog(files, 'ready');
    return;
  }
  try {
    await navigator.share(data);
  } catch (error) {
    const name = (error as Error)?.name;
    if (name === 'AbortError') return; // la persona cerró el menú
    openShareDialog(files, name === 'NotAllowedError' ? 'ready' : 'error');
  }
}

type DialogKind = 'ready' | 'unsupported' | 'error';

function openShareDialog(files: PassedFile[], kind: DialogKind): void {
  const total = files.reduce((sum, file) => sum + file.bytes.length, 0);
  const title = files.length === 1 ? files[0].name : `${files.length} archivos`;
  const status = h('div', { class: 'chain-status' });
  if (kind === 'unsupported') {
    status.append(notice('info', 'Este navegador no puede compartir este tipo de archivo. Descárgalo con el botón principal y envíalo desde Descargas.'));
  } else if (kind === 'error') {
    status.append(notice('error', 'No se pudo abrir el menú Compartir. Inténtalo otra vez o descarga el archivo con el botón principal.'));
  }

  const close = () => dialog.close();
  const shareNow = h('button', {
    class: 'btn btn-primary btn-large',
    attrs: { type: 'button' },
    on: {
      click: async () => {
        try {
          await navigator.share({ files: toFiles(files) });
          close();
        } catch (error) {
          if ((error as Error)?.name === 'AbortError') return;
          status.replaceChildren(notice('error', 'No se pudo abrir el menú Compartir. Descarga el archivo con el botón principal.'));
        }
      },
    },
  }, icon(icons.share), 'Compartir');
  shareNow.hidden = kind === 'unsupported';

  const dialog = h('dialog', { class: 'scan-dialog share-dialog', attrs: { 'aria-labelledby': 'share-dialog-title' } },
    h('div', { class: 'scan-dialog-head' },
      h('h2', { class: 'panel-title', text: 'Tu archivo está listo', attrs: { id: 'share-dialog-title' } }),
      h('button', {
        class: 'icon-btn',
        title: 'Cerrar',
        attrs: { type: 'button', 'aria-label': 'Cerrar' },
        on: { click: close },
      }, icon(icons.close)),
    ),
    h('div', { class: 'chain-body' },
      h('p', { class: 'chain-file' }, h('strong', { text: title }), ` · ${formatSize(total)}`),
      kind === 'ready' && h('p', { class: 'hint', text: 'Toca "Compartir" y elige a dónde enviarlo (WhatsApp, correo…). Solo sale hacia la app que elijas.' }),
      status,
    ),
    h('div', { class: 'actions scan-dialog-actions' },
      h('button', { class: 'btn btn-ghost', text: kind === 'ready' ? 'Cancelar' : 'Cerrar', attrs: { type: 'button' }, on: { click: close } }),
      shareNow,
    ),
  );
  // Al cerrar, el archivo se suelta (no queda guardado).
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
}
