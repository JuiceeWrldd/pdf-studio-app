// Worker que ejecuta qpdf (compilado a WebAssembly) para abrir, proteger,
// reparar y optimizar PDF. qpdf queda empaquetado dentro de la app: nada se
// descarga de internet y ni los archivos ni las contraseñas salen de la
// memoria de este computador.
//
// El worker se inicia al abrir la app y guarda en memoria el programa de qpdf.
// Así sigue funcionando aunque después se pierda la conexión con el servidor
// de la app (o se apague). Para cada archivo se crea una copia nueva de qpdf,
// que se descarta al terminar junto con la memoria donde estuvo la contraseña.
//
// Privacidad: este worker no escribe nada en la consola ni devuelve el texto
// de los mensajes de qpdf; solo responde con un estado.

import createModule from '@neslinesli93/qpdf-wasm';
import wasmUrl from '@neslinesli93/qpdf-wasm/dist/qpdf.wasm?url';

/** Nombres del archivo de entrada y de salida dentro de la memoria de qpdf. */
export const QPDF_INPUT = '/entrada.pdf';
export const QPDF_OUTPUT = '/salida.pdf';

export type QpdfRequest =
  | { id: number; kind: 'warm' }
  | { id: number; kind: 'run'; bytes: Uint8Array<ArrayBuffer>; args: string[] };

export type QpdfResponse = { id: number } & (
  | { status: 'ready' }
  /** `warnings`: qpdf terminó, pero avisó de problemas en el archivo. */
  | { status: 'ok'; bytes: Uint8Array<ArrayBuffer>; warnings: boolean }
  /** La contraseña no es correcta (o hace falta una). */
  | { status: 'password' }
  | { status: 'error' }
  /** No se pudo cargar qpdf (por ejemplo, el servidor de la app no responde). */
  | { status: 'unavailable' }
);

interface QpdfInstance {
  callMain(args: string[]): number;
  FS: {
    writeFile(path: string, data: Uint8Array): void;
    readFile(path: string): Uint8Array;
  };
}

type Factory = (options: Record<string, unknown>) => Promise<QpdfInstance>;

// qpdf-wasm escribe sus mensajes directamente en la consola. Dentro de este
// worker se redirigen a una lista en memoria: así nada llega a la consola del
// navegador y se puede saber si el fallo fue por contraseña incorrecta.
const captured: string[] = [];
const capture = (...parts: unknown[]) => void captured.push(parts.map(String).join(' '));
console.log = console.info = console.warn = console.error = console.debug = capture;

const reply = (message: QpdfResponse, transfer: Transferable[] = []) =>
  (self as unknown as Worker).postMessage(message, transfer);

/** Dirección en memoria (blob:) del programa de qpdf, descargado una sola vez. */
let wasmInMemory: Promise<string> | undefined;

function loadWasm(): Promise<string> {
  wasmInMemory ??= (async () => {
    const response = await fetch(wasmUrl);
    if (!response.ok) throw new Error('wasm');
    const blob = new Blob([await response.arrayBuffer()], { type: 'application/wasm' });
    return URL.createObjectURL(blob);
  })();
  // Si falla, se permite reintentar en la próxima solicitud.
  wasmInMemory.catch(() => (wasmInMemory = undefined));
  return wasmInMemory;
}

self.onmessage = async (event: MessageEvent<QpdfRequest>) => {
  const request = event.data;
  const { id } = request;

  let wasm: string;
  try {
    wasm = await loadWasm();
  } catch {
    reply({ id, status: 'unavailable' });
    return;
  }
  if (request.kind === 'warm') {
    reply({ id, status: 'ready' });
    return;
  }

  captured.length = 0;
  try {
    // Una copia nueva de qpdf por archivo: al terminar se descarta completa.
    const qpdf = await (createModule as unknown as Factory)({
      locateFile: () => wasm,
      noInitialRun: true,
      print: capture,
      printErr: capture,
    });
    qpdf.FS.writeFile(QPDF_INPUT, request.bytes);

    let code: number;
    try {
      code = qpdf.callMain(request.args);
    } catch (exit) {
      code = (exit as { status?: number })?.status ?? 2;
    }

    // 0 = correcto; 3 = correcto con advertencias (el archivo sí se generó).
    let output: Uint8Array<ArrayBuffer> | undefined;
    if (code === 0 || code === 3) {
      try {
        output = new Uint8Array(qpdf.FS.readFile(QPDF_OUTPUT));
      } catch {
        output = undefined;
      }
    }
    if (output && output.length > 0) {
      reply({ id, status: 'ok', bytes: output, warnings: code === 3 }, [output.buffer]);
    } else if (captured.some((line) => /invalid password/i.test(line))) {
      reply({ id, status: 'password' });
    } else {
      reply({ id, status: 'error' });
    }
  } catch {
    reply({ id, status: 'error' });
  } finally {
    captured.length = 0;
  }
};
