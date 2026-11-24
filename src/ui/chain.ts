// "Usar en otra herramienta" y "Compartir": botones junto al de descargar.
// "Usar en otra herramienta" abre la ventana para elegir con qué herramienta
// seguir; el archivo pasa en memoria (ver src/lib/handoff.ts), sin descargarlo
// ni volver a cargarlo. "Compartir" lo envía al menú Compartir del sistema
// (ver share.ts).

import { PDFDocument } from 'pdf-lib';
import { baseName, downloadBlob, downloadBytes, downloadZip, formatSize, type OutputFile } from '../lib/download';
import { friendlyMessage } from '../lib/errors';
import {
  armChain,
  chainRequested,
  currentTool,
  currentTrail,
  disarmIfIdle,
  markPassed,
  passTarget,
  sendTo,
  type PassedFile,
  type PassTarget,
} from '../lib/handoff';
import { openForEdit, savePdf } from '../lib/pdf';
import { findTool, sections, tools, type Tool } from '../tools/registry';
import { segmented } from './controls';
import { h, icon, notice } from './dom';
import { toolIcon } from './home';
import { icons } from './icons';
import { canShareFiles, shareFiles } from './share';

function makeButton(to: PassTarget, onClick: () => void): HTMLButtonElement {
  return to === 'share'
    ? h('button', {
      class: 'btn btn-secondary btn-large share-button',
      title: 'Envía el archivo a otra app (WhatsApp, correo…). Solo sale hacia la app que elijas.',
      attrs: { type: 'button' },
      on: { click: onClick },
    }, icon(icons.share), 'Compartir')
    : h('button', {
      class: 'btn btn-secondary btn-large chain-button',
      attrs: { type: 'button' },
      on: { click: onClick },
    }, icon(icons.chain), 'Usar en otra herramienta');
}

/** Copia el estado deshabilitado/oculto del botón principal. */
function mirror(button: HTMLButtonElement, main: HTMLButtonElement, available = true): void {
  const sync = () => {
    button.disabled = main.disabled;
    button.hidden = main.hidden || !available;
  };
  sync();
  new MutationObserver(sync).observe(main, { attributes: true, attributeFilter: ['disabled', 'hidden'] });
}

/**
 * Para herramientas que generan el resultado al presionar su botón principal
 * (y lo descargan con `deliver`, `deliverBlob` o `deliverMany`): hace lo
 * mismo, pero pasa el resultado a otra herramienta o al menú Compartir.
 */
function passButton(main: HTMLButtonElement, to: PassTarget): HTMLButtonElement {
  const button = makeButton(to, () => {
    armChain(to);
    main.click();
    disarmIfIdle();
  });
  // "Compartir" solo aparece si el navegador puede compartir archivos.
  mirror(button, main, to === 'tool' || canShareFiles());
  return button;
}

/** "Compartir" solo (Proteger PDF: el final del camino). */
export function shareButton(main: HTMLButtonElement): HTMLButtonElement {
  return passButton(main, 'share');
}

/** "Usar en otra herramienta" y "Compartir", para poner junto al botón principal. */
export function resultButtons(main: HTMLButtonElement): DocumentFragment {
  const fragment = document.createDocumentFragment();
  fragment.append(passButton(main, 'tool'), passButton(main, 'share'));
  return fragment;
}

/** "Compartir" para un resultado que ya está listo en memoria (PDF a texto). */
export function shareResultButton(result: () => PassedFile | undefined, main?: HTMLButtonElement): HTMLButtonElement {
  const button = makeButton('share', () => {
    const file = result();
    if (file) void shareFiles([file]);
  });
  if (main) mirror(button, main, canShareFiles());
  else button.hidden = !canShareFiles();
  return button;
}

/** Los dos botones, para herramientas que ya tienen el resultado en memoria (Comprimir, Reparar). */
export function heldResultButtons(result: () => PassedFile | undefined): DocumentFragment {
  const fragment = document.createDocumentFragment();
  fragment.append(
    makeButton('tool', () => {
      const file = result();
      if (file) openChainDialog([file]);
    }),
    shareResultButton(result),
  );
  return fragment;
}

/** Entrega el resultado de la tarea a la ventana de elegir herramienta o al menú Compartir. */
function handOver(files: PassedFile[], group?: string): void {
  const to = passTarget();
  // Se abre cuando la tarea terminó y los botones se reactivaron.
  setTimeout(() => (to === 'share' ? void shareFiles(files) : openChainDialog(files, group)), 0);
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
  handOver([{ name, bytes, type }]);
}

/** Como `deliver`, para un resultado que ya es un Blob (una imagen). */
export async function deliverBlob(blob: Blob, name: string): Promise<void> {
  if (!chainRequested()) {
    downloadBlob(blob, name);
    return;
  }
  markPassed();
  handOver([await toPassed({ name, data: blob })]);
}

/** Varios archivos: se descargan en un .zip, o pasan todos a la ventana de elegir. */
export async function deliverMany(files: OutputFile[], zipName: string, onProgress?: (fraction: number) => void): Promise<void> {
  if (!chainRequested()) {
    await downloadZip(files, zipName, onProgress);
    return;
  }
  markPassed();
  const passed = await Promise.all(files.map(toPassed));
  onProgress?.(1);
  handOver(passed, baseName(zipName));
}

const TYPES: Record<string, string> = {
  pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp',
};

async function toPassed(file: OutputFile): Promise<PassedFile> {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  if (file.data instanceof Blob) {
    return { name: file.name, bytes: new Uint8Array(await file.data.arrayBuffer()), type: file.data.type || TYPES[ext] || '' };
  }
  return { name: file.name, bytes: file.data, type: TYPES[ext] ?? 'application/pdf' };
}

type Kind = 'pdf' | 'images';

function kindOf(files: PassedFile[]): Kind | null {
  if (files.every((file) => file.type === 'application/pdf')) return 'pdf';
  if (files.every((file) => file.type.startsWith('image/'))) return 'images';
  return null;
}

/** Herramientas que pueden recibir estos archivos (todas menos la abierta). */
function destinations(kind: Kind | null): Tool[] {
  return tools.filter((tool) => tool.id !== currentTool() && (
    kind === 'pdf' ? tool.input === 'pdf' || tool.input === 'pdfs' : kind === 'images' && tool.input === 'images'));
}

/** Une varios PDF en uno, en el mismo orden. */
async function mergePdfs(files: PassedFile[], name: string): Promise<PassedFile> {
  const output = await PDFDocument.create();
  for (const file of files) {
    const source = await openForEdit(file.bytes);
    for (const page of await output.copyPages(source, source.getPageIndices())) output.addPage(page);
  }
  return { name, bytes: await savePdf(output), type: 'application/pdf' };
}

/** "Escaneado → Datos tapados → …" */
function trailElement(steps: string[]): HTMLElement {
  return h('ol', { class: 'chain-steps' }, ...steps.map((step) => h('li', { text: step })));
}

/**
 * Ventana "¿Con qué herramienta sigues?". Con varios PDF deja unirlos en uno
 * o elegir uno solo; varias imágenes pasan todas juntas. `group` es el nombre
 * base del PDF unido (por ejemplo "contrato_dividido"). `stepLabel` reemplaza
 * al paso de la herramienta abierta en el recorrido (por ejemplo, para lo que
 * llega desde el menú Compartir del celular).
 */
export function openChainDialog(files: PassedFile[], group = baseName(files[0].name), stepLabel?: string): void {
  const step = stepLabel ?? findTool(currentTool())?.step ?? '';
  const steps = step ? [...currentTrail(), step] : currentTrail();
  const kind = kindOf(files);
  const total = files.reduce((sum, file) => sum + file.bytes.length, 0);
  const several = files.length > 1;
  const pdfChoice = kind === 'pdf' && several;

  // --- Varios PDF: unirlos en uno o pasar solo uno ---
  const picker = h('select', { class: 'text-input chain-select', attrs: { 'aria-label': 'Archivo que se pasa' } },
    ...files.map((file, index) => h('option', { text: file.name, attrs: { value: String(index) } })));
  picker.hidden = true;
  const what = pdfChoice
    ? segmented<'merge' | 'one'>('¿Qué quieres pasar?', [
      { value: 'merge', label: `Los ${files.length} unidos en un solo PDF` },
      { value: 'one', label: 'Solo uno' },
    ], 'merge', (value) => { picker.hidden = value !== 'one'; })
    : null;
  const status = h('div', { class: 'chain-status' });

  let busy = false;
  async function choose(tool: Tool): Promise<void> {
    if (busy) return;
    let chosen = files;
    if (what?.value === 'one') {
      chosen = [files[Number(picker.value)]];
    } else if (pdfChoice && tool.input !== 'pdfs') {
      // Unir PDF los recibe por separado (para poder ordenarlos); las demás, ya unidos.
      busy = true;
      dialog.classList.add('is-busy');
      status.replaceChildren(notice('info', 'Uniendo los archivos…'));
      try {
        chosen = [await mergePdfs(files, `${group}.pdf`)];
      } catch (error) {
        status.replaceChildren(notice('error', friendlyMessage(error)));
        return;
      } finally {
        busy = false;
        dialog.classList.remove('is-busy');
      }
    }
    sendTo(tool.id, chosen, step);
    dialog.close();
    location.hash = `#/${tool.id}`;
  }

  const close = () => dialog.close();
  const options = destinations(kind);
  const groups = sections.map((section) => {
    const inSection = options.filter((tool) => tool.section === section.id);
    if (!inSection.length) return null;
    return h('section', { class: 'chain-group', attrs: { 'data-section': section.id, 'aria-label': section.title } },
      h('h3', { text: section.title }),
      h('div', { class: 'chain-options' },
        ...inSection.map((tool) =>
          h('button', {
            class: 'chain-option',
            attrs: { type: 'button', 'data-section': tool.section, 'data-tool': tool.id },
            on: { click: () => void choose(tool) },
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

  const title = several ? `${files.length} ${kind === 'images' ? 'imágenes' : 'archivos PDF'}` : files[0].name;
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
      h('p', { class: 'chain-file' }, h('strong', { text: title }), ` · ${formatSize(total)}`),
      steps.length > 0 && h('div', { class: 'chain-trail' }, h('span', { class: 'chain-trail-label', text: 'Recorrido:' }), trailElement(steps)),
      what && h('div', { class: 'chain-what' }, what.element, picker),
      h('p', {
        class: 'hint',
        text: several
          ? 'Los archivos pasan directo a la herramienta que elijas, sin descargarlos. Siguen solo en este equipo.'
          : 'El archivo pasa directo a la herramienta que elijas, sin descargarlo. Sigue solo en este equipo.',
      }),
      status,
      ...groups,
      options.length === 0 && notice('info', 'Ninguna herramienta recibe este tipo de archivo. Descárgalo con el botón principal.'),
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
