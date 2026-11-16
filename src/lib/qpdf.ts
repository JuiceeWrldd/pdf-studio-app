// Puerta de entrada a qpdf (WebAssembly), que corre en un worker de la app.
// Lo usan: abrir PDF protegidos, Proteger PDF, Reparar PDF y Comprimir PDF.
//
// El worker se crea una sola vez (al abrir la app) y se reutiliza. De esa
// forma qpdf ya está en memoria y funciona aunque luego no haya conexión con
// el servidor de la app.

import { FriendlyError } from './errors';
import { QPDF_INPUT, QPDF_OUTPUT, type QpdfRequest, type QpdfResponse } from './qpdf.worker';

export { QPDF_INPUT, QPDF_OUTPUT };

export type QpdfResult =
  | { status: 'ok'; bytes: Uint8Array<ArrayBuffer>; warnings: boolean }
  | { status: 'password' }
  | { status: 'error' }
  | { status: 'unavailable' };

let worker: Worker | undefined;
let nextId = 1;
const waiting = new Map<number, (response: QpdfResponse) => void>();

function failAll(): void {
  worker?.terminate();
  worker = undefined;
  for (const [id, resolve] of waiting) resolve({ id, status: 'unavailable' });
  waiting.clear();
}

function getWorker(): Worker {
  if (worker) return worker;
  const created = new Worker(new URL('./qpdf.worker.ts', import.meta.url), { type: 'module' });
  created.onmessage = (event: MessageEvent<QpdfResponse>) => {
    const resolve = waiting.get(event.data.id);
    waiting.delete(event.data.id);
    resolve?.(event.data);
  };
  // Si el worker no pudo cargarse, se descarta para reintentar la próxima vez.
  // A propósito no se registra el detalle del error (regla de privacidad).
  created.onerror = (event) => {
    event.preventDefault();
    failAll();
  };
  worker = created;
  return created;
}

type Outgoing = { kind: 'warm' } | { kind: 'run'; bytes: Uint8Array<ArrayBuffer>; args: string[] };

function send(message: Outgoing): Promise<QpdfResponse> {
  return new Promise((resolve) => {
    const id = nextId++;
    waiting.set(id, resolve);
    const request: QpdfRequest = { id, ...message };
    try {
      getWorker().postMessage(request);
    } catch {
      waiting.delete(id);
      resolve({ id, status: 'unavailable' });
    }
  });
}

/** Deja qpdf cargado en memoria desde que se abre la app (ver main.ts). */
export function warmUpQpdf(): void {
  void send({ kind: 'warm' }).then((response) => {
    if (response.status !== 'ready') failAll();
  });
}

/**
 * Ejecuta qpdf sobre unos bytes. `args` son los argumentos de qpdf y deben
 * incluir QPDF_INPUT y QPDF_OUTPUT como archivo de entrada y de salida.
 */
export async function runQpdf(bytes: Uint8Array<ArrayBuffer>, args: string[]): Promise<QpdfResult> {
  const response = await send({ kind: 'run', bytes, args });
  if (response.status === 'ready') return { status: 'error' };
  if (response.status === 'ok') return { status: 'ok', bytes: response.bytes, warnings: response.warnings };
  return { status: response.status };
}

export const MSG_QPDF_UNAVAILABLE =
  'No se pudo cargar un componente de la app. Recarga la página (tecla F5) e inténtalo de nuevo.';

/** Lanza un error amable si qpdf no está disponible. */
export function ensureAvailable(result: QpdfResult): void {
  if (result.status === 'unavailable') throw new FriendlyError(MSG_QPDF_UNAVAILABLE);
}
