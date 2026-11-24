// "Usar en otra herramienta": botón junto al de descargar y ventana para
// elegir con qué herramienta seguir. El archivo pasa en memoria (ver
// src/lib/handoff.ts); no se descarga ni se vuelve a cargar.

import { downloadBytes, formatSize } from '../lib/download';
import {
  armChain,
  chainRequested,
  currentTool,
  currentTrail,
  disarmIfIdle,
  markPassed,
  sendTo,
  type PassedFile,
} from '../lib/handoff';
import { findTool, sections, tools } from '../tools/registry';
import { h, icon } from './dom';
import { toolIcon } from './home';
import { icons } from './icons';

const LABEL = 'Usar en otra herramienta';

function makeButton(onClick: () => void): HTMLButtonElement {
  return h('button', {
    class: 'btn btn-secondary btn-large chain-button',
    attrs: { type: 'button' },
    on: { click: onClick },
  }, icon(icons.chain), LABEL);
}

/** Copia el estado deshabilitado/oculto del botón principal. */
function mirror(button: HTMLButtonElement, main: HTMLButtonElement, available: () => boolean): void {
  const sync = () => {
    button.disabled = main.disabled;
    button.hidden = main.hidden || !available();
  };
  sync();
  new MutationObserver(sync).observe(main, { attributes: true, attributeFilter: ['disabled', 'hidden'] });
  button.addEventListener('chain-sync', sync);
}

/**
 * Para herramientas que generan el resultado al presionar su botón principal
 * (y lo descargan con `deliver`): hace lo mismo, pero pasa el resultado.
 */
export function chainButton(main: HTMLButtonElement, available: () => boolean = () => true): HTMLButtonElement {
  const button = makeButton(() => {
    armChain();
    main.click();
    disarmIfIdle();
  });
  mirror(button, main, available);
  return button;
}

/** Vuelve a revisar si el botón de encadenar debe verse (después de cambiar una opción). */
export function refreshChainButton(button: HTMLButtonElement): void {
  button.dispatchEvent(new Event('chain-sync'));
}

/** Para herramientas que ya tienen el resultado listo en memoria (Comprimir, Reparar). */
export function chainResultButton(result: () => PassedFile | undefined): HTMLButtonElement {
  return makeButton(() => {
    const file = result();
    if (file) openChainDialog([file]);
  });
}

/**
 * Reemplaza a `downloadBytes` en las herramientas con el botón de encadenar:
 * descarga, o pasa el resultado si se presionó "Usar en otra herramienta".
 */
export function deliver(bytes: Uint8Array<ArrayBuffer>, name: string, type = 'application/pdf'): void {
  if (!chainRequested()) {
    downloadBytes(bytes, name, type);
    return;
  }
  markPassed();
  // La ventana se abre cuando la tarea terminó y los botones se reactivaron.
  setTimeout(() => openChainDialog([{ name, bytes, type }]), 0);
}

/** Herramientas que pueden recibir estos archivos (todas menos la abierta). */
function destinations(files: PassedFile[]) {
  const pdf = files.every((file) => file.type === 'application/pdf');
  return tools.filter((tool) => tool.id !== currentTool() && pdf && (tool.input === 'pdf' || tool.input === 'pdfs'));
}

/** "Escaneado → Datos tapados → …" */
export function trailElement(steps: string[], last?: string): HTMLElement {
  const list = h('ol', { class: 'chain-steps' });
  steps.forEach((step) => list.append(h('li', { text: step })));
  if (last) list.append(h('li', { class: 'is-current', text: last }));
  return list;
}

export function openChainDialog(files: PassedFile[]): void {
  const here = findTool(currentTool());
  const step = here?.step ?? '';
  const steps = step ? [...currentTrail(), step] : currentTrail();
  const file = files[0];

  const close = () => dialog.close();
  const groups = sections.map((section) => {
    const options = destinations(files).filter((tool) => tool.section === section.id);
    if (!options.length) return null;
    return h('section', { class: 'chain-group', attrs: { 'data-section': section.id, 'aria-label': section.title } },
      h('h3', { text: section.title }),
      h('div', { class: 'chain-options' },
        ...options.map((tool) =>
          h('button', {
            class: 'chain-option',
            attrs: { type: 'button', 'data-section': tool.section, 'data-tool': tool.id },
            on: {
              click: () => {
                sendTo(tool.id, files, step);
                dialog.close();
                location.hash = `#/${tool.id}`;
              },
            },
          },
            toolIcon(tool.icon, 'tool-icon chain-option-icon'),
            h('span', { class: 'chain-option-text' },
              h('span', { class: 'chain-option-title', text: tool.title }),
              h('span', { class: 'chain-option-desc', text: tool.description }),
            ),
          ),
        ),
      ),
    );
  });

  const dialog = h('dialog', { class: 'scan-dialog chain-dialog', attrs: { 'aria-labelledby': 'chain-dialog-title' } },
    h('div', { class: 'scan-dialog-head' },
      h('h2', { class: 'panel-title', text: '¿Con qué herramienta sigues?', attrs: { id: 'chain-dialog-title' } }),
      h('button', {
        class: 'icon-btn',
        title: 'Cerrar',
        attrs: { type: 'button', 'aria-label': 'Cerrar' },
        on: { click: close },
      }, icon(icons.close)),
    ),
    h('div', { class: 'chain-body' },
      h('p', { class: 'chain-file' },
        h('strong', { text: file.name }),
        ` · ${formatSize(file.bytes.length)}`,
      ),
      steps.length > 0 && h('div', { class: 'chain-trail' }, h('span', { class: 'chain-trail-label', text: 'Recorrido:' }), trailElement(steps)),
      h('p', { class: 'hint', text: 'El archivo pasa directo a la herramienta que elijas, sin descargarlo. Sigue solo en este equipo.' }),
      ...groups,
    ),
    h('div', { class: 'actions scan-dialog-actions' },
      h('button', { class: 'btn btn-ghost', text: 'Cancelar', attrs: { type: 'button' }, on: { click: close } }),
    ),
  );

  // Si se cierra sin elegir, el resultado se suelta (no queda guardado).
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
}
