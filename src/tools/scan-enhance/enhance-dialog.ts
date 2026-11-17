// Ventana "Mejorar foto" para usar el editor de fotos de documentos desde
// otra herramienta (Imágenes a PDF).

import { cloneSettings, type ScanPhoto } from '../../lib/scan';
import { h, icon } from '../../ui/dom';
import { icons } from '../../ui/icons';
import { createPhotoEditor } from './photo-editor';

export type EnhanceChoice = 'apply' | 'cancel' | 'restore';

/**
 * Abre el editor sobre `photo`. Si se cancela, los ajustes vuelven a como
 * estaban. `canRestore` muestra "Quitar la mejora" (volver a la foto original).
 */
export function openEnhanceDialog(photo: ScanPhoto, canRestore: boolean): Promise<EnhanceChoice> {
  const before = cloneSettings(photo.settings);
  const editor = createPhotoEditor();

  return new Promise((resolve) => {
    let choice: EnhanceChoice = 'cancel';
    const close = (value: EnhanceChoice) => {
      choice = value;
      dialog.close();
    };

    const restore = h('button', { class: 'btn btn-ghost', attrs: { type: 'button' }, on: { click: () => close('restore') } },
      icon(icons.undo), 'Quitar la mejora');
    restore.hidden = !canRestore;

    const dialog = h('dialog', { class: 'scan-dialog', attrs: { 'aria-labelledby': 'scan-dialog-title' } },
      h('div', { class: 'scan-dialog-head' },
        h('h2', { class: 'panel-title', text: 'Mejorar foto', attrs: { id: 'scan-dialog-title' } }),
        h('button', {
          class: 'icon-btn',
          title: 'Cerrar sin aplicar',
          attrs: { type: 'button', 'aria-label': 'Cerrar sin aplicar' },
          on: { click: () => close('cancel') },
        }, icon(icons.close)),
      ),
      editor.element,
      h('div', { class: 'actions scan-dialog-actions' },
        restore,
        h('button', { class: 'btn btn-ghost', text: 'Cancelar', attrs: { type: 'button' }, on: { click: () => close('cancel') } }),
        h('button', { class: 'btn btn-primary', attrs: { type: 'button' }, on: { click: () => close('apply') } },
          icon(icons.check), 'Aplicar'),
      ),
    );

    // Esc también cierra (como "Cancelar").
    dialog.addEventListener('close', () => {
      if (choice === 'cancel') photo.settings = before;
      editor.show(null);
      photo.preview.remove();
      dialog.remove();
      resolve(choice);
    });

    document.body.append(dialog);
    editor.show(photo);
    dialog.showModal();
  });
}
