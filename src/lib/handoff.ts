// Encadenar herramientas: el resultado de una herramienta pasa a otra sin
// descargarlo ni volver a cargarlo. Todo vive solo en variables de esta
// página (memoria): nunca en localStorage, IndexedDB ni en la caché. Al pasar
// a la siguiente herramienta, al volver al inicio o al presionar "Empezar de
// nuevo", las referencias se sueltan y el navegador libera esa memoria.

export interface PassedFile {
  name: string;
  bytes: Uint8Array<ArrayBuffer>;
  /** Tipo MIME, por ejemplo 'application/pdf'. */
  type: string;
}

/** Lo que llega a una herramienta desde la anterior. */
export interface Handoff {
  files: PassedFile[];
  /** Pasos ya hechos, por ejemplo ['Escaneado', 'Datos tapados']. */
  trail: string[];
}

interface Pending extends Handoff {
  to: string;
}

/** Resultado esperando a que se abra la herramienta elegida (dura un instante). */
let pending: Pending | null = null;

/** Herramienta abierta y los pasos que traía su archivo. */
let current: { tool: string; trail: string[] } = { tool: '', trail: [] };

/** Zona de carga de la herramienta abierta que recibe el archivo. */
let receiver: ((files: File[]) => void) | null = null;

/** Guarda el resultado para la herramienta `to`. Quien llama navega a ella. */
export function sendTo(to: string, files: PassedFile[], step: string): void {
  pending = { to, files, trail: step ? [...current.trail, step] : [...current.trail] };
}

/** Lo que espera a la herramienta `tool`; siempre suelta lo pendiente. */
export function takeHandoff(tool: string): Handoff | undefined {
  const found = pending && pending.to === tool ? { files: pending.files, trail: pending.trail } : undefined;
  pending = null;
  return found;
}

/** Se llama al dibujar una herramienta (o al volver a empezarla). */
export function beginTool(tool: string, trail: string[] = []): void {
  current = { tool, trail };
  receiver = null;
}

export function currentTool(): string {
  return current.tool;
}

export function currentTrail(): string[] {
  return current.trail;
}

/**
 * La primera zona de carga que se crea en la herramienta se ofrece a recibir
 * el archivo que viene de otra (en Comparar, el primer PDF).
 */
export function offerReceiver(handle: (files: File[]) => void): void {
  receiver ??= handle;
}

/** Entrega los archivos a la zona de carga. Devuelve false si no había ninguna. */
export function deliverHandoff(handoff: Handoff): boolean {
  if (!receiver) return false;
  const files = handoff.files.map((file) => new File([file.bytes], file.name, { type: file.type }));
  receiver(files);
  return true;
}

// --- "Usar en otra herramienta" y "Compartir" en herramientas que generan y descargan ---
// El botón arma el modo y presiona el botón principal: la herramienta hace lo
// de siempre, pero al final entrega el resultado a la ventana de elegir
// herramienta (o al menú Compartir del sistema) en lugar de descargarlo.

/** A dónde va el resultado: otra herramienta o el menú Compartir. */
export type PassTarget = 'tool' | 'share';

let chain: 'off' | 'armed' | 'running' = 'off';
let target: PassTarget = 'tool';
let passed = false;

export function armChain(to: PassTarget = 'tool'): void {
  chain = 'armed';
  target = to;
}

/** A dónde debe ir el resultado de la tarea en curso. */
export function passTarget(): PassTarget {
  return target;
}

/** Si el botón principal no empezó ninguna tarea, se desarma. */
export function disarmIfIdle(): void {
  if (chain === 'armed') chain = 'off';
}

/** Lo llama el ejecutor de tareas al empezar. */
export function chainTaskStarted(): void {
  passed = false;
  if (chain === 'armed') chain = 'running';
}

/** Indica si la tarea en curso debe pasar el resultado en lugar de descargarlo. */
export function chainRequested(): boolean {
  return chain === 'running';
}

export function markPassed(): void {
  passed = true;
}

/** Al terminar la tarea: indica si el resultado se pasó y desarma. */
export function chainTaskEnded(): boolean {
  const result = passed;
  chain = 'off';
  passed = false;
  return result;
}
