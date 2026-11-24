// Reparar PDF: intenta recuperar un archivo dañado o que otros programas no abren.
// Primero se prueba con qpdf (reconstruye la estructura interna del archivo) y,
// si no puede, con el lector tolerante de pdf-lib. No siempre es posible.

import { PDFDocument } from 'pdf-lib';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { downloadBytes, formatSize, outputName } from '../../lib/download';
import { FriendlyError } from '../../lib/errors';
import { isEncrypted, openForPreview } from '../../lib/pdf';
import { ensureAvailable, QPDF_INPUT, QPDF_OUTPUT, runQpdf } from '../../lib/qpdf';
import { lazyThumbnail } from '../../lib/thumbnails';
import { clear, h, icon, notice } from '../../ui/dom';
import { createDropzone } from '../../ui/dropzone';
import { icons } from '../../ui/icons';
import { promptPassword } from '../../ui/password-prompt';
import { createProgress } from '../../ui/progress';
import { createTaskRunner, pagesLabel } from '../../ui/task';
import { chainResultButton } from '../../ui/chain';

interface Repaired {
  name: string;
  bytes: Uint8Array<ArrayBuffer>;
  preview: PDFDocumentProxy;
  wasProtected: boolean;
}

const MSG_FAILED =
  'No se pudo reparar este archivo. Está demasiado dañado o no es un PDF. Si tienes otra copia (por ejemplo, en el correo donde te lo enviaron), intenta con esa.';

export function mountRepair(root: HTMLElement): () => void {
  let repaired: Repaired | undefined;

  const messages = h('div', { class: 'messages' });
  const progress = createProgress();

  const status = h('div');
  const summary = h('p', { class: 'summary' });
  const grid = h('div', { class: 'page-grid' });
  const downloadButton = h('button', { class: 'btn btn-primary btn-large', attrs: { type: 'button' } },
    icon(icons.download), 'Descargar PDF reparado');
  const resultPanel = h('div', { class: 'results' },
    status,
    summary,
    h('p', { class: 'hint', text: 'Revisa las páginas antes de descargar: si el daño era grande, puede faltar contenido.' }),
    grid,
    h('div', { class: 'actions' }, downloadButton, chainResultButton(() =>
      repaired ? { name: outputName(repaired.name, 'reparado', 'pdf'), bytes: repaired.bytes, type: 'application/pdf' } : undefined)),
  );
  resultPanel.hidden = true;

  const dropzone = createDropzone({
    extensions: ['.pdf'],
    mimeTypes: ['application/pdf'],
    multiple: false,
    title: 'Arrastra aquí el PDF que no abre o que da error',
    onFiles: ([file]) => void repair(file),
    onRejected: (files) => {
      for (const file of files) {
        messages.append(notice('error', `"${file.name}": formato no soportado. Esta herramienta solo acepta archivos PDF.`));
      }
    },
  });

  root.append(
    messages,
    dropzone.element,
    h('p', { class: 'hint', text: 'Reparar funciona con archivos que quedaron incompletos o mal guardados. No siempre es posible recuperar todo.' }),
    resultPanel,
    progress.element,
  );
  const run = createTaskRunner(messages, progress, () => [downloadButton]);

  /** Comprueba que el resultado de verdad se puede abrir. */
  async function verify(bytes: Uint8Array<ArrayBuffer>): Promise<PDFDocumentProxy | undefined> {
    try {
      const preview = await openForPreview(bytes);
      if (preview.numPages > 0) return preview;
      void preview.loadingTask.destroy();
    } catch {
      /* no abre: no sirve */
    }
    return undefined;
  }

  async function repair(file: File): Promise<void> {
    if (repaired) {
      void repaired.preview.loadingTask.destroy();
      repaired = undefined;
    }
    resultPanel.hidden = true;

    await run('Revisando y reparando el archivo', async (report) => {
      if (file.size === 0) throw new FriendlyError('El archivo está vacío: no hay nada que reparar.');
      const bytes = new Uint8Array(await file.arrayBuffer());
      report(0.15);
      const wasProtected = await isEncrypted(bytes);

      // 1) qpdf: reconstruye la estructura y reescribe el archivo completo.
      let attempt = await runQpdf(bytes, ['--password=', '--decrypt', QPDF_INPUT, QPDF_OUTPUT]);
      ensureAvailable(attempt);
      let wrong = false;
      while (attempt.status === 'password') {
        const password = await promptPassword(dropzone.element, file.name, wrong);
        if (password === null) {
          throw new FriendlyError('Este PDF tiene contraseña y hace falta escribirla para poder repararlo.');
        }
        attempt = await runQpdf(bytes, [`--password=${password}`, '--decrypt', QPDF_INPUT, QPDF_OUTPUT]);
        ensureAvailable(attempt);
        wrong = true;
      }
      report(0.6);

      let output: Uint8Array<ArrayBuffer> | undefined;
      let preview: PDFDocumentProxy | undefined;
      let hadProblems = false;
      if (attempt.status === 'ok') {
        preview = await verify(attempt.bytes);
        if (preview) {
          output = attempt.bytes;
          hadProblems = attempt.warnings;
        }
      }

      // 2) Segundo intento con el lector tolerante de pdf-lib.
      if (!output) {
        try {
          const doc = await PDFDocument.load(bytes, { ignoreEncryption: true, throwOnInvalidObject: false, updateMetadata: false });
          const saved = (await doc.save()) as Uint8Array<ArrayBuffer>;
          preview = await verify(saved);
          if (preview) {
            output = saved;
            hadProblems = true;
          }
        } catch {
          /* tampoco se pudo */
        }
      }
      report(0.9);
      if (!output || !preview) throw new FriendlyError(MSG_FAILED);

      repaired = { name: file.name, bytes: output, preview, wasProtected };
      status.replaceChildren(
        hadProblems
          ? notice('warn', 'El archivo tenía daños y se reconstruyó. Revisa las páginas: puede faltar contenido.')
          : notice('info', 'No se encontraron daños en la estructura del archivo. Se reescribió limpio de todas formas; si el original ya te abría bien, puedes conservarlo.'),
      );
      summary.textContent = `${file.name} · ${pagesLabel(preview.numPages)} · ${formatSize(file.size)} → ${formatSize(output.length)}`;
      clear(grid);
      for (let n = 1; n <= preview.numPages; n++) {
        grid.append(
          h('figure', { class: 'page-card' },
            lazyThumbnail(preview, n, { maxSize: 160 }),
            h('figcaption', {}, h('span', { class: 'page-number', text: String(n) })),
          ),
        );
      }
      dropzone.setCompact(true);
      resultPanel.hidden = false;
      report(1);
      return hadProblems
        ? `Reparado: se recuperaron ${pagesLabel(preview.numPages)}.`
        : `El archivo se pudo leer completo: ${pagesLabel(preview.numPages)}.`;
    });
  }

  downloadButton.addEventListener('click', () => {
    if (!repaired) return;
    const name = outputName(repaired.name, 'reparado', 'pdf');
    downloadBytes(repaired.bytes, name);
    messages.replaceChildren(notice('ok', `Se descargó "${name}" (${formatSize(repaired.bytes.length)}).`));
    if (repaired.wasProtected) {
      messages.append(notice('warn', 'El PDF resultante no tiene contraseña. Guárdalo en un lugar seguro.'));
    }
  });

  return () => {
    if (repaired) void repaired.preview.loadingTask.destroy();
    repaired = undefined;
  };
}
