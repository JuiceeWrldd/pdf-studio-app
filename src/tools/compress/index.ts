// Comprimir PDF: reduce el peso de un archivo con tres niveles.

import { PDFDocument } from 'pdf-lib';
import { downloadBytes, formatSize, outputName } from '../../lib/download';
import { openForEdit, savePdf, type LoadedPdf } from '../../lib/pdf';
import { QPDF_INPUT, QPDF_OUTPUT, runQpdf } from '../../lib/qpdf';
import { rasterizePage } from '../../lib/rasterize';
import { h, icon, notice, yieldToUi } from '../../ui/dom';
import { icons } from '../../ui/icons';
import { createPdfLoader } from '../../ui/pdf-loader';
import { createProgress } from '../../ui/progress';
import { createTaskRunner, pagesLabel, type Report } from '../../ui/task';
import { heldResultButtons } from '../../ui/chain';

type Level = 'ligera' | 'recomendada' | 'maxima';

const LEVELS: { id: Level; title: string; description: string; raster?: { dpi: number; quality: number } }[] = [
  {
    id: 'ligera',
    title: 'Ligera (sin pérdida)',
    description: 'Reorganiza el archivo sin tocar el contenido. El texto sigue siendo seleccionable. Reduce poco.',
  },
  {
    id: 'recomendada',
    title: 'Recomendada',
    description: 'Convierte cada página en imagen de buena calidad (150 DPI). Reduce bastante en PDF con fotos o escaneados.',
    raster: { dpi: 150, quality: 0.7 },
  },
  {
    id: 'maxima',
    title: 'Máxima',
    description: 'Imagen de menor calidad (100 DPI). Es lo que menos pesa, pero se nota en letras pequeñas.',
    raster: { dpi: 100, quality: 0.5 },
  },
];

export function mountCompress(root: HTMLElement): () => void {
  let pdf: LoadedPdf | undefined;
  let level: Level = 'recomendada';
  /** Último resultado, listo para descargar. */
  let result: Uint8Array<ArrayBuffer> | undefined;

  const messages = h('div', { class: 'messages' });
  const progress = createProgress();
  const fileBar = h('p', { class: 'summary' });

  const levelButtons = LEVELS.map((item) =>
    h('button', {
      class: 'choice',
      attrs: { type: 'button', 'aria-pressed': 'false' },
      on: { click: () => setLevel(item.id) },
    },
      h('span', { class: 'choice-title', text: item.title }),
      h('span', { class: 'choice-desc', text: item.description }),
    ),
  );
  const warning = notice('warn', 'En los niveles Recomendada y Máxima las páginas se convierten en imagen: el texto dejará de ser seleccionable y no se podrá buscar dentro del PDF.');
  const options = h('section', { class: 'panel' },
    h('h2', { class: 'panel-title', text: '¿Cuánto quieres comprimir?' }),
    h('div', { class: 'choices' }, ...levelButtons),
    warning,
  );

  const compressButton = h('button', { class: 'btn btn-primary btn-large', attrs: { type: 'button' } },
    icon(icons.compress), 'Comprimir PDF');

  // --- Resultado ---
  const before = h('span', { class: 'size-value' });
  const after = h('span', { class: 'size-value' });
  const change = h('span', { class: 'size-change' });
  const verdict = h('p', { class: 'hint' });
  const downloadButton = h('button', { class: 'btn btn-primary btn-large', attrs: { type: 'button' } });
  const resultPanel = h('section', { class: 'panel result-panel', attrs: { 'aria-live': 'polite' } },
    h('h2', { class: 'panel-title', text: 'Resultado' }),
    h('div', { class: 'size-compare' },
      h('div', { class: 'size-box' }, h('span', { class: 'size-label', text: 'Original' }), before),
      h('span', { class: 'size-arrow', text: '→', attrs: { 'aria-hidden': 'true' } }),
      h('div', { class: 'size-box' }, h('span', { class: 'size-label', text: 'Comprimido' }), after),
      change,
    ),
    verdict,
    h('div', { class: 'actions' }, downloadButton, heldResultButtons(() =>
      pdf && result ? { name: outputName(pdf.name, 'comprimido', 'pdf'), bytes: result, type: 'application/pdf' } : undefined)),
  );
  resultPanel.hidden = true;

  const results = h('div', { class: 'results' },
    fileBar, options, h('div', { class: 'actions' }, compressButton), resultPanel);
  results.hidden = true;

  const loader = createPdfLoader({
    multiple: false,
    title: 'Arrastra aquí el PDF que quieres comprimir',
    messages,
    progress,
    onLoaded: ([loaded]) => {
      pdf = loaded;
      loader.element.hidden = true;
      results.hidden = false;
      fileBar.textContent = `${pdf.name} · ${pagesLabel(pdf.pageCount)} · ${formatSize(pdf.size)}`;
      setLevel(level);
    },
  });

  root.append(messages, loader.element, results, progress.element);
  const run = createTaskRunner(messages, progress, () => [compressButton, ...levelButtons]);

  function setLevel(next: Level): void {
    level = next;
    levelButtons.forEach((button, i) => {
      const on = LEVELS[i].id === level;
      button.classList.toggle('is-selected', on);
      button.setAttribute('aria-pressed', String(on));
    });
    warning.hidden = level === 'ligera';
    // Al cambiar de nivel, el resultado anterior deja de corresponder.
    result = undefined;
    resultPanel.hidden = true;
  }

  /** Sin pérdida: se reescribe el archivo de la forma más compacta posible. */
  async function lossless(current: LoadedPdf, report: Report): Promise<Uint8Array<ArrayBuffer>> {
    const clean = await savePdf(await openForEdit(current.bytes));
    report(0.5);
    // qpdf vuelve a comprimir los datos internos con el nivel máximo.
    const packed = await runQpdf(clean, [
      '--object-streams=generate',
      '--recompress-flate',
      '--compression-level=9',
      QPDF_INPUT,
      QPDF_OUTPUT,
    ]);
    report(0.95);
    return packed.status === 'ok' && packed.bytes.length < clean.length ? packed.bytes : clean;
  }

  /** Con pérdida: cada página se vuelve una imagen JPEG. */
  async function rasterized(
    current: LoadedPdf,
    settings: { dpi: number; quality: number },
    report: Report,
  ): Promise<Uint8Array<ArrayBuffer>> {
    const output = await PDFDocument.create();
    for (let n = 1; n <= current.pageCount; n++) {
      const page = await rasterizePage(current.preview, n, settings);
      const image = await output.embedJpg(page.jpeg);
      output.addPage([page.width, page.height]).drawImage(image, { x: 0, y: 0, width: page.width, height: page.height });
      report((n / current.pageCount) * 0.95);
      await yieldToUi();
    }
    return savePdf(output);
  }

  compressButton.addEventListener('click', () => {
    if (!pdf) return;
    const current = pdf;
    const chosen = LEVELS.find((item) => item.id === level)!;
    resultPanel.hidden = true;

    void run('Comprimiendo el PDF', async (report) => {
      const bytes = chosen.raster ? await rasterized(current, chosen.raster, report) : await lossless(current, report);
      report(1);
      result = bytes;

      const saved = current.size - bytes.length;
      const percent = Math.round((Math.abs(saved) / current.size) * 100);
      before.textContent = formatSize(current.size);
      after.textContent = formatSize(bytes.length);
      // Menos de 1 % de ahorro no vale la pena: se trata como "no mejoró".
      const smaller = saved / current.size >= 0.01;
      change.textContent = smaller ? `−${percent} %` : saved >= 0 ? 'Casi igual' : `+${percent} %`;
      change.classList.toggle('is-worse', !smaller);
      resultPanel.classList.toggle('is-worse', !smaller);
      resultPanel.hidden = false;

      if (smaller) {
        verdict.textContent = `El archivo pesa ${formatSize(saved)} menos.`;
        downloadButton.className = 'btn btn-primary btn-large';
        downloadButton.replaceChildren(icon(icons.download), 'Descargar PDF comprimido');
        return `Listo: el PDF pasó de ${formatSize(current.size)} a ${formatSize(bytes.length)} (${percent} % menos).`;
      }
      // No mejoró: se avisa y se recomienda quedarse con el original.
      verdict.textContent =
        level === 'ligera'
          ? 'Este PDF ya estaba bien comprimido: con este nivel no se puede reducir más. Te conviene conservar el original, o probar el nivel Recomendada.'
          : 'El resultado no pesa menos que el original. Suele pasar con PDF que son casi solo texto. Te conviene conservar el original, o probar el nivel Ligera.';
      downloadButton.className = 'btn btn-secondary';
      downloadButton.replaceChildren(icon(icons.download), 'Descargar de todas formas');
      return '';
    });
  });

  downloadButton.addEventListener('click', () => {
    if (!pdf || !result) return;
    const name = outputName(pdf.name, 'comprimido', 'pdf');
    downloadBytes(result, name);
    messages.replaceChildren(notice('ok', `Se descargó "${name}" (${formatSize(result.length)}).`));
    if (pdf.unlocked) {
      messages.append(notice('warn', 'El PDF resultante no tiene contraseña. Guárdalo en un lugar seguro.'));
    }
  });

  return () => {
    pdf?.destroy();
    pdf = undefined;
    result = undefined;
  };
}
