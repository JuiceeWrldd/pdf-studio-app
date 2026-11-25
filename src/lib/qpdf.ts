// Puerta de entrada a qpdf (WebAssembly), que corre en un worker de la app.
// Lo usan: abrir PDF protegidos, Proteger PDF, Reparar PDF, Comprimir PDF y
// "Reparar y continuar" (lib/repair-in-memory.ts).
//
// El worker (y con él qpdf, unos 1,3 MB de WebAssembly) se crea la primera vez
// que se necesita y se reutiliza mientras se esté usando. Si pasa un rato sin
// usarse se cierra para liberar memoria; la próxima vez se vuelve a crear desde
// los archivos de la app (que el service worker guarda para usarlos sin internet).

import { createQpdfWorker } from 'app-platform';
import { FriendlyError } from './errors';
import { QPDF_INPUT, QPDF_OUTPUT, type QpdfRequest, type QpdfResponse } from './qpdf-protocol';

export { QPDF_INPUT, QPDF_OUTPUT };

export type QpdfResult =
  | { status: 'ok'; bytes: Uint8Array<ArrayBuffer>; warnings: boolean }
  | { status: 'password' }
  | { status: 'error' }
  | { status: 'unavailable' };

let worker: Worker | undefined;
let nextId = 1;
const waiting = new Map<number, (response: QpdfResponse) => void>();

/** Tiempo sin usarse tras el cual se cierra el worker de qpdf. */
const IDLE_MS = 60_000;
let idleTimer: ReturnType<typeof setTimeout> | undefined;

function scheduleIdleClose(): void {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    if (waiting.size > 0) return;
    worker?.terminate();
    worker = undefined;
  }, IDLE_MS);
}

function failAll(): void {
  clearTimeout(idleTimer);
  worker?.terminate();
  worker = undefined;
  for (const [id, resolve] of waiting) resolve({ id, status: 'unavailable' });
  waiting.clear();
}

function getWorker(): Worker {
  if (worker) return worker;
  const created = createQpdfWorker();
  created.onmessage = (event: MessageEvent<QpdfResponse>) => {
    const resolve = waiting.get(event.data.id);
    waiting.delete(event.data.id);
    if (waiting.size === 0) scheduleIdleClose();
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

type Outgoing = { kind: 'run'; bytes: Uint8Array<ArrayBuffer>; args: string[] };

function send(message: Outgoing): Promise<QpdfResponse> {
  return new Promise((resolve) => {
    clearTimeout(idleTimer);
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
