// Utilidades compartidas para abrir y guardar PDF.
// - pdf.js (pdfjs-dist) se usa para LEER y dibujar páginas (miniaturas, imágenes).
// - pdf-lib se usa para CREAR y MODIFICAR PDF.
// Todo ocurre en la memoria del navegador: nada se envía por la red.

import { PDFDocument, PDFName } from 'pdf-lib';
// Se usa la compilación "legacy" de pdf.js para funcionar en más navegadores
// (Safari y versiones no tan recientes de Chrome/Edge/Firefox).
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { pdfjsResourceOptions, pdfjsWorkerOptions } from 'app-platform';
import { FriendlyError, MSG_DAMAGED } from './errors';
import { unlockPdf, type AskPassword, type UnlockKind } from './unlock';

// El "worker" de pdf.js queda empaquetado localmente por Vite (regla de privacidad 2).
const workerOptions = pdfjsWorkerOptions();
if (workerOptions.src) pdfjs.GlobalWorkerOptions.workerSrc = workerOptions.src;

// Un solo worker de pdf.js para toda la sesión, creado al abrir la app. Así
// leer y dibujar PDF sigue funcionando aunque luego no haya conexión con el
// servidor de la app (pdf.js, por defecto, lo descargaría con cada archivo).
// (Los tipos de pdf.js no admiten "port", aunque la opción existe.)
const sharedWorker = new pdfjs.PDFWorker((workerOptions.port ? { port: workerOptions.port } : {}) as ConstructorParameters<typeof pdfjs.PDFWorker>[0]);

export interface LoadedPdf {
  /** Nombre original del archivo. */
  name: string;
  /** Tamaño en bytes. */
  size: number;
  /** Contenido del archivo en memoria. */
  bytes: Uint8Array<ArrayBuffer>;
  pageCount: number;
  /**
   * Indica si el archivo original estaba protegido y cómo se abrió. Los bytes
   * de arriba ya están descifrados (solo en memoria).
   */
  unlocked?: UnlockKind;
  /** true si tenía daños y se reparó en memoria al cargarlo ("Reparar y continuar"). */
  repaired?: boolean;
  /** Documento abierto con pdf.js, para dibujar páginas. */
  preview: PDFDocumentProxy;
  /** Libera la memoria usada por pdf.js. */
  destroy(): void;
}

/** Abre unos bytes con pdf.js para poder dibujar sus páginas. */
export async function openForPreview(bytes: Uint8Array): Promise<PDFDocumentProxy> {
  // pdf.js transfiere el búfer a su worker, por eso se le entrega una copia.
  const task = pdfjs.getDocument({
    data: bytes.slice(),
    worker: sharedWorker,
    // Recursos de pdf.js, siempre desde la propia app (ver src/platform/).
    ...pdfjsResourceOptions(),
  });
  // Si el PDF tiene contraseña, pdf.js rechaza con "PasswordException" y
  // errors.ts lo convierte en un mensaje amable. No se intenta romperla.
  return task.promise;
}

/** Busca la secuencia de bytes "/Encrypt" (revisión rápida, incluso con 100 MB). */
function hasEncryptMarker(bytes: Uint8Array): boolean {
  const marker = [0x2f, 0x45, 0x6e, 0x63, 0x72, 0x79, 0x70, 0x74]; // "/Encrypt"
  let from = 0;
  for (;;) {
    const at = bytes.indexOf(marker[0], from);
    if (at < 0 || at + marker.length > bytes.length) return false;
    let match = true;
    for (let i = 1; i < marker.length; i++) {
      if (bytes[at + i] !== marker[i]) {
        match = false;
        break;
      }
    }
    if (match) return true;
    from = at + 1;
  }
}

/** Indica si el PDF está cifrado (con contraseña de apertura o de permisos). */
export async function isEncrypted(bytes: Uint8Array): Promise<boolean> {
  if (!hasEncryptMarker(bytes)) return false;
  // La marca puede aparecer por casualidad dentro del contenido: se confirma.
  try {
    const doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
    return doc.isEncrypted;
  } catch {
    return true;
  }
}

/** Lee un archivo PDF elegido por la usuaria y lo deja listo para usar. */
export async function loadPdfFile(file: File, askPassword?: AskPassword): Promise<LoadedPdf> {
  if (file.size === 0) throw new FriendlyError('El archivo está vacío.');
  let bytes = new Uint8Array(await file.arrayBuffer());
  let unlocked: UnlockKind | undefined;
  // PDF protegido: se descifra localmente (pidiendo la contraseña si hace
  // falta) y desde aquí se trabaja solo con los bytes descifrados en memoria.
  if (await isEncrypted(bytes)) {
    const result = await unlockPdf(bytes, file.name, askPassword);
    bytes = result.bytes;
    unlocked = result.kind;
  }
  const preview = await openForPreview(bytes);
  if (preview.numPages < 1) {
    void preview.loadingTask.destroy();
    throw new FriendlyError(MSG_DAMAGED);
  }
  return {
    name: file.name,
    size: file.size,
    bytes,
    pageCount: preview.numPages,
    unlocked,
    preview,
    destroy: () => void preview.loadingTask.destroy(),
  };
}

/** Abre un PDF con pdf-lib para modificarlo. Falla si tiene contraseña. */
export async function openForEdit(bytes: Uint8Array): Promise<PDFDocument> {
  return PDFDocument.load(bytes, { updateMetadata: false });
}

/** Quita los metadatos personales y deja un productor neutro. */
export function scrubMetadata(doc: PDFDocument): void {
  doc.setTitle('');
  doc.setAuthor('');
  doc.setSubject('');
  doc.setKeywords([]);
  doc.setCreator('PDF Studio');
  doc.setProducer('PDF Studio');
  // Las fechas originales revelarían cuándo se creó el documento: se
  // reemplazan por el momento actual.
  const now = new Date();
  doc.setCreationDate(now);
  doc.setModificationDate(now);
  // Algunos PDF guardan una segunda copia de autor, programa y fechas en un
  // bloque XMP (/Metadata del catálogo) que pdf-lib no actualiza: se elimina.
  doc.catalog.delete(PDFName.of('Metadata'));
}

/** Guarda un documento de pdf-lib, sin metadatos personales. */
export async function savePdf(doc: PDFDocument): Promise<Uint8Array<ArrayBuffer>> {
  scrubMetadata(doc);
  const saved = await doc.save({ useObjectStreams: true });
  return saved as Uint8Array<ArrayBuffer>;
}
