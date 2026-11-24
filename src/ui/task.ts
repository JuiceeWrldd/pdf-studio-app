// Ejecuta una operación larga mostrando progreso, bloqueando los botones
// mientras dura y mostrando el resultado o un error amable al terminar.

import { friendlyMessage } from '../lib/errors';
import { chainTaskEnded, chainTaskStarted } from '../lib/handoff';
import { clear, notice } from './dom';
import type { Progress } from './progress';

/** Informa el avance: fracción entre 0 y 1. */
export type Report = (fraction: number) => void;

export type TaskRunner = (label: string, task: (report: Report) => Promise<string>) => Promise<void>;

/**
 * `task` debe devolver el mensaje de éxito, por ejemplo
 * 'Listo: se descargó "contrato_unido.pdf".'
 */
export function createTaskRunner(
  messages: HTMLElement,
  progress: Progress,
  buttons: () => HTMLButtonElement[],
  /** Indica si algún archivo de origen estaba protegido (para avisar al descargar). */
  sourceWasProtected: () => boolean = () => false,
): TaskRunner {
  let busy = false;
  return async (label, task) => {
    if (busy) return;
    busy = true;
    const locked = buttons().filter((b) => !b.disabled);
    for (const button of locked) button.disabled = true;
    clear(messages);
    progress.show(label);
    chainTaskStarted();
    try {
      const done = await task((fraction) => progress.set(fraction, label));
      // Si el resultado pasó a otra herramienta, no se descargó: no hay mensaje.
      if (chainTaskEnded()) return;
      // Un mensaje vacío significa que la herramienta muestra su propio resultado.
      if (done) messages.append(notice('ok', done));
      if (sourceWasProtected()) {
        messages.append(notice('warn', 'El PDF resultante no tiene contraseña. Guárdalo en un lugar seguro.'));
      }
    } catch (error) {
      messages.append(notice('error', friendlyMessage(error)));
    } finally {
      chainTaskEnded();
      progress.hide();
      for (const button of locked) button.disabled = false;
      busy = false;
    }
  };
}

export function pagesLabel(count: number): string {
  return `${count} ${count === 1 ? 'página' : 'páginas'}`;
}
