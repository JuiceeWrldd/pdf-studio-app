// Mensajes entre la app y el worker de qpdf (qpdf.worker.ts).
//
// Va en un archivo aparte a propósito: si la página importara algo de
// qpdf.worker.ts, todo el código del worker (incluido qpdf) se ejecutaría
// también en la página.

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
