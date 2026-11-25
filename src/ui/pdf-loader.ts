// Zona de carga especializada en PDF: lee los archivos, muestra el progreso y
// convierte los errores (contraseña, archivo dañado, formato) en mensajes amables.

import { friendlyMessage } from '../lib/errors';
import { loadPdfFile, type LoadedPdf } from '../lib/pdf';
import { editError, repairInMemory } from '../lib/repair-in-memory';
import { SkippedFileError, type AskPassword } from '../lib/unlock';
import { clear, notice, yieldToUi } from './dom';
import { createDropzone, type Dropzone } from './dropzone';
import { promptPassword } from './password-prompt';
import { promptRepair } from './repair-prompt';
import type { Progress } from './progress';

export const NO_PASSWORD_NOTE = 'El PDF resultante no tiene contraseña.';

export interface PdfLoaderOptions {
  multiple: boolean;
  title: string;
  /** Contenedor donde se muestran los mensajes de error. */
  messages: HTMLElement;
  progress: Progress;
  /**
   * true si la herramienta solo lee el PDF (lo muestra o saca su texto) y no
   * lo modifica con pdf-lib: entonces no hace falta revisar si pdf-lib lo abre.
   */
  readOnly?: boolean;
  /** PDF leídos correctamente (uno solo si multiple es false). */
  onLoaded: (pdfs: LoadedPdf[]) => void;
}

export function createPdfLoader(options: PdfLoaderOptions): Dropzone {
  const { messages, progress } = options;
  let loading = false;
  // El recuadro de contraseña aparece justo debajo de la zona de carga.
  const askPassword: AskPassword = (fileName, wrong) => promptPassword(dropzone.element, fileName, wrong);

  async function load(files: File[]): Promise<void> {
    if (loading) return;
    loading = true;
    clear(messages);
    const label = files.length === 1 ? 'Leyendo el archivo' : 'Leyendo archivos';
    progress.show(label);
    const loaded: LoadedPdf[] = [];
    for (let i = 0; i < files.length; i++) {
      const name = files[i].name;
      try {
        let pdf = await loadPdfFile(files[i], askPassword);
        // pdf.js lo muestra, pero ¿pdf-lib lo puede modificar? Si no, se ofrece
        // "Reparar y continuar" (qpdf, en memoria) en lugar de solo fallar.
        const problem = options.readOnly ? null : await editError(pdf.bytes);
        if (problem) {
          const repaired = (await promptRepair(dropzone.element, name)) ? await repairInMemory(pdf).catch(() => null) : undefined;
          pdf.destroy();
          if (repaired === undefined) {
            messages.append(notice('info', `"${name}" no se cargó porque no se reparó. También puedes repararlo con la herramienta Reparar PDF.`));
            continue;
          }
          if (!repaired) {
            messages.append(notice('error', friendlyMessage(problem, name)));
            continue;
          }
          pdf = repaired;
          messages.append(notice('warn', `"${name}" tenía daños y se reparó aquí mismo, en tu dispositivo, para poder seguir. Tu archivo original no cambió. Revisa las páginas: puede faltar contenido.`));
        }
        loaded.push(pdf);
        if (pdf.unlocked === 'restrictions') {
          messages.append(notice('info', `"${name}" estaba protegido contra cambios. Se le quitó esa restricción aquí mismo, en tu computador, para poder trabajar con él. ${NO_PASSWORD_NOTE}`));
        } else if (pdf.unlocked === 'password') {
          messages.append(notice('info', `"${name}" se abrió con tu contraseña. La contraseña no se guardó. ${NO_PASSWORD_NOTE}`));
        }
      } catch (error) {
        if (error instanceof SkippedFileError) {
          messages.append(notice('info', `"${name}" no se cargó porque no se escribió su contraseña.`));
        } else {
          messages.append(notice('error', friendlyMessage(error, name)));
        }
      }
      progress.set((i + 1) / files.length, label);
      await yieldToUi();
    }
    progress.hide();
    loading = false;
    if (loaded.length) options.onLoaded(loaded);
  }

  const dropzone = createDropzone({
    extensions: ['.pdf'],
    mimeTypes: ['application/pdf'],
    multiple: options.multiple,
    title: options.title,
    onFiles: (files) => void load(files),
    onRejected: (files) => {
      for (const file of files) {
        messages.append(
          notice('error', `"${file.name}": formato no soportado. Esta herramienta solo acepta archivos PDF.`),
        );
      }
    },
  });
  return dropzone;
}
