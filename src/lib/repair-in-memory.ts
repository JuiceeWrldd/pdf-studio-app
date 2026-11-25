// "Reparar y continuar": algunos PDF se pueden ver (pdf.js es tolerante) pero
// pdf-lib no los puede abrir para modificarlos; por ejemplo, con una entrada
// dañada en la tabla xref (https://github.com/Hopding/pdf-lib/issues/1802).
// Aquí se revisa eso al cargar el archivo y, si la usuaria acepta, se repara
// en memoria, igual que en la herramienta Reparar PDF: primero con qpdf y, si
// no basta, con el lector tolerante de pdf-lib. El archivo original no cambia
// y nada sale del dispositivo.

import { PDFDocument } from 'pdf-lib';
import { openForPreview, type LoadedPdf } from './pdf';

/**
 * Intenta abrir los bytes con pdf-lib, igual que las herramientas que
 * modifican el PDF. Devuelve el error si no se puede, o null si se puede.
 */
export async function editError(bytes: Uint8Array): Promise<unknown> {
  try {
    await PDFDocument.load(bytes, { updateMetadata: false });
    return null;
  } catch (error) {
    return error ?? new Error('pdf-lib no pudo abrir el archivo');
  }
}

/**
 * Copia de los bytes con las tablas xref clásicas en blanco (espacios), o
 * null si no tiene. pdf-lib lee los objetos uno por uno y no necesita esa
 * tabla; si una entrada está dañada, sin ella sí abre el archivo. Se deja el
 * mismo largo para que nada más se mueva de lugar.
 */
function withBlankXrefTables(bytes: Uint8Array): Uint8Array<ArrayBuffer> | null {
  // windows-1252: un carácter por byte, así las posiciones coinciden.
  const text = new TextDecoder('windows-1252').decode(bytes);
  const copy = new Uint8Array(bytes);
  let found = false;
  for (const match of text.matchAll(/(^|[\r\n])(xref[\r\n][\s\S]*?)(?=trailer)/g)) {
    // Solo la tabla (números, n y f): si en medio hay objetos, no se toca.
    if (/obj/.test(match[2])) continue;
    const start = match.index + match[1].length;
    copy.fill(0x20, start, start + match[2].length);
    found = true;
  }
  return found ? copy : null;
}

/**
 * Vuelve a escribir el PDF con el lector tolerante de pdf-lib (se salta los
 * objetos ilegibles). Si así no abre, lo intenta sin las tablas xref.
 * Devuelve los bytes nuevos o null si no se pudo.
 */
export async function rewriteWithPdfLib(bytes: Uint8Array): Promise<Uint8Array<ArrayBuffer> | null> {
  for (const candidate of [bytes, withBlankXrefTables(bytes)]) {
    if (!candidate) continue;
    try {
      const doc = await PDFDocument.load(candidate, { ignoreEncryption: true, throwOnInvalidObject: false, updateMetadata: false });
      return (await doc.save()) as Uint8Array<ArrayBuffer>;
    } catch {
      /* se prueba la siguiente forma */
    }
  }
  return null;
}

/** qpdf, en memoria. Devuelve los bytes reescritos o null si no pudo. */
async function rewriteWithQpdf(bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer> | null> {
  try {
    // qpdf se carga solo cuando hace falta (unos 1,3 MB de WebAssembly).
    const { runQpdf, QPDF_INPUT, QPDF_OUTPUT } = await import('./qpdf');
    // Los bytes ya están descifrados si el PDF tenía contraseña: no hace falta pedirla.
    const result = await runQpdf(bytes, [QPDF_INPUT, QPDF_OUTPUT]);
    return result.status === 'ok' ? result.bytes : null;
  } catch {
    return null;
  }
}

/**
 * Repara el PDF en memoria. Devuelve el PDF reparado (con su vista previa
 * nueva) o null si la reparación no sirvió. Quien llama libera el PDF original.
 */
export async function repairInMemory(pdf: LoadedPdf): Promise<LoadedPdf | null> {
  for (const attempt of [rewriteWithQpdf, rewriteWithPdfLib]) {
    const bytes = await attempt(pdf.bytes);
    // Sirve solo si ahora pdf-lib lo abre y pdf.js lo muestra.
    if (!bytes || (await editError(bytes))) continue;
    let preview;
    try {
      preview = await openForPreview(bytes);
    } catch {
      continue;
    }
    if (preview.numPages < 1) {
      void preview.loadingTask.destroy();
      continue;
    }
    return {
      ...pdf,
      bytes,
      pageCount: preview.numPages,
      preview,
      repaired: true,
      destroy: () => void preview.loadingTask.destroy(),
    };
  }
  return null;
}
