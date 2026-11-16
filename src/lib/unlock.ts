// Abre PDF protegidos, siempre de forma local:
// - Si solo están protegidos contra cambios, se les quita la restricción.
// - Si piden contraseña para abrirse, se le pregunta a la usuaria.
// El descifrado lo hace qpdf (WebAssembly) dentro de un worker de la propia app.

import { FriendlyError } from './errors';
import { ensureAvailable, QPDF_INPUT, QPDF_OUTPUT, runQpdf, type QpdfResult } from './qpdf';

/** Cómo se desbloqueó el archivo. */
export type UnlockKind = 'password' | 'restrictions';

/**
 * Pide la contraseña a la usuaria. `wrong` indica que el intento anterior
 * falló. Devuelve null si decide omitir el archivo.
 */
export type AskPassword = (fileName: string, wrong: boolean) => Promise<string | null>;

/** La usuaria decidió no escribir la contraseña (no es un error). */
export class SkippedFileError extends Error {
  constructor() {
    super('skipped');
    this.name = 'SkippedFileError';
  }
}

const MSG_UNLOCK_FAILED =
  'No se pudo quitar la protección de este PDF. Puede estar dañado o usar un tipo de protección no compatible.';

function decrypt(bytes: Uint8Array<ArrayBuffer>, password: string): Promise<QpdfResult> {
  return runQpdf(bytes, [`--password=${password}`, '--decrypt', QPDF_INPUT, QPDF_OUTPUT]);
}

function check(result: QpdfResult): void {
  ensureAvailable(result);
  if (result.status === 'error') throw new FriendlyError(MSG_UNLOCK_FAILED);
}

export interface Unlocked {
  bytes: Uint8Array<ArrayBuffer>;
  kind: UnlockKind;
}

/** Devuelve los bytes del PDF sin protección. Todo ocurre en memoria. */
export async function unlockPdf(
  bytes: Uint8Array<ArrayBuffer>,
  fileName: string,
  askPassword?: AskPassword,
): Promise<Unlocked> {
  // 1) Sin contraseña: funciona cuando el PDF solo está protegido contra cambios.
  let result = await decrypt(bytes, '');
  if (result.status === 'ok') return { bytes: result.bytes, kind: 'restrictions' };
  check(result);

  // 2) Pide contraseña de apertura: se pregunta hasta que sea correcta o se omita.
  if (!askPassword) {
    throw new FriendlyError('Este PDF está protegido con contraseña y aquí no se puede escribir.');
  }
  let wrong = false;
  for (;;) {
    const password = await askPassword(fileName, wrong);
    if (password === null) throw new SkippedFileError();
    result = await decrypt(bytes, password);
    if (result.status === 'ok') return { bytes: result.bytes, kind: 'password' };
    check(result);
    wrong = true;
  }
}
