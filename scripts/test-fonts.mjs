// Prueba automática de fuentes: `npm run test:fonts`
//
// Para cada fuente y peso que usa la app, genera un PDF con pdf-lib (igual que
// la app: fontkit + la configuración de subconjunto de src/lib/font-subset.ts),
// lo dibuja con pdf.js y compara, letra por letra, el resultado con la misma
// letra dibujada directamente desde el archivo TTF. Así se detecta una letra
// que falta o que sale como un recuadro, no solo si el texto se puede extraer.
//
// Además informa (sin fallar) qué fuentes se dañan si se incrustan en
// subconjunto, para saber si la configuración sigue siendo necesaria.

import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import fontkitModule from '@pdf-lib/fontkit';
import { createCanvas, GlobalFonts } from '@napi-rs/canvas';
import { PDFDocument, rgb } from 'pdf-lib';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';

const fontkit = fontkitModule.default ?? fontkitModule;
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const { SUBSET_BY_FAMILY } = await import(pathToFileURL(join(root, 'src/lib/font-subset.ts')).href);

const NM = join(root, 'node_modules');
const FONTS = [
  { family: 'sans', name: 'Liberation Sans 2.1.5 (Sencilla)', regular: '../vendor/liberation-sans-2.1.5/LiberationSans-Regular.ttf', bold: '../vendor/liberation-sans-2.1.5/LiberationSans-Bold.ttf' },
  { family: 'serif', name: 'PT Serif (Clásica)', regular: '@expo-google-fonts/pt-serif/400Regular/PTSerif_400Regular.ttf', bold: '@expo-google-fonts/pt-serif/700Bold/PTSerif_700Bold.ttf' },
  { family: 'mono', name: 'Courier Prime (Máquina de escribir)', regular: '@expo-google-fonts/courier-prime/400Regular/CourierPrime_400Regular.ttf', bold: '@expo-google-fonts/courier-prime/700Bold/CourierPrime_700Bold.ttf' },
];

// Textos de prueba: el pedido, y los que usan Marca de agua y Numerar páginas.
const TEXTS = [
  'Prueba con tildes y ñ. 14/11/2026',
  'Copia sólo para trámite – año 2026',
  'Página 3 de 12 · 3/12',
  '¿¡ÁÉÍÓÚÜÑ áéíóúüñ!?',
];

const SIZE = 40; // puntos (a escala 1, un punto = un píxel)
const MARGIN = 20;
const LINE = 70;
const MIN_MATCH = 0.7; // parecido mínimo (coeficiente de Dice) entre la letra del PDF y la de referencia

// Toda la configuración debe cubrir las tres familias de la app.
for (const family of Object.keys(SUBSET_BY_FAMILY)) {
  if (!FONTS.some((f) => f.family === family)) throw new Error(`La prueba no cubre la familia "${family}".`);
}

/** Posición de cada letra según el archivo de fuente (como la dibuja pdf-lib). */
function glyphBoxes(font, text) {
  const run = font.layout(text);
  const chars = [...text];
  if (run.glyphs.length !== chars.length) return null; // ligaduras: no se puede comparar letra por letra
  const boxes = [];
  let x = MARGIN;
  run.glyphs.forEach((glyph, i) => {
    const advance = (glyph.advanceWidth / font.unitsPerEm) * SIZE;
    boxes.push({ char: chars[i], x0: x, x1: x + advance });
    x += advance;
  });
  return boxes;
}

function inkMask(ctx, width, height) {
  const data = ctx.getImageData(0, 0, width, height).data;
  const mask = new Uint8Array(width * height);
  for (let i = 0; i < mask.length; i++) {
    const p = i * 4;
    mask[i] = data[p] + data[p + 1] + data[p + 2] < 384 ? 1 : 0; // más oscuro que gris medio
  }
  return mask;
}

/** Genera el PDF de una fuente con todos los textos, y su referencia dibujada desde el TTF. */
async function check(fontInfo, weight, subset) {
  const bytes = await readFile(join(NM, fontInfo[weight]));
  const font = fontkit.create(bytes);
  const width = 1300;
  const height = MARGIN * 2 + LINE * TEXTS.length;

  // PDF, igual que la app.
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const embedded = await doc.embedFont(bytes, { subset });
  const page = doc.addPage([width, height]);
  TEXTS.forEach((text, i) => {
    const baseline = MARGIN + LINE * i + SIZE;
    page.drawText(text, { x: MARGIN, y: height - baseline, size: SIZE, font: embedded, color: rgb(0, 0, 0) });
  });
  const pdfBytes = await doc.save();

  // Lo dibuja pdf.js (convierte las letras del PDF en trazos, sin usar fuentes del sistema).
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(pdfBytes), disableFontFace: true, useSystemFonts: false, verbosity: 0 }).promise;
  const pdfPage = await pdf.getPage(1);
  const viewport = pdfPage.getViewport({ scale: 1 });
  const rendered = createCanvas(width, height);
  const rctx = rendered.getContext('2d');
  rctx.fillStyle = '#fff';
  rctx.fillRect(0, 0, width, height);
  await pdfPage.render({ canvas: rendered, canvasContext: rctx, viewport, background: '#ffffff' }).promise;
  await pdf.loadingTask.destroy();

  // Referencia: las mismas letras dibujadas directamente desde el TTF, en las mismas posiciones.
  const alias = `ref-${fontInfo.family}-${weight}`;
  GlobalFonts.register(bytes, alias);
  const reference = createCanvas(width, height);
  const fctx = reference.getContext('2d');
  fctx.fillStyle = '#fff';
  fctx.fillRect(0, 0, width, height);
  fctx.fillStyle = '#000';
  fctx.font = `${SIZE}px "${alias}"`;
  fctx.textBaseline = 'alphabetic';

  const lines = TEXTS.map((text, i) => ({ text, baseline: MARGIN + LINE * i + SIZE, boxes: glyphBoxes(font, text) }));
  for (const line of lines) for (const box of line.boxes ?? []) fctx.fillText(box.char, box.x0, line.baseline);

  const got = inkMask(rctx, width, height);
  const want = inkMask(fctx, width, height);

  const problems = [];
  for (const line of lines) {
    if (!line.boxes) {
      problems.push(`"${line.text}": no se pudo comparar letra por letra`);
      continue;
    }
    const top = Math.max(0, Math.floor(line.baseline - SIZE * 1.05));
    const bottom = Math.min(height, Math.ceil(line.baseline + SIZE * 0.35));
    for (const box of line.boxes) {
      if (box.char.trim() === '') continue;
      let a = 0;
      let b = 0;
      let both = 0;
      for (let y = top; y < bottom; y++) {
        for (let x = Math.floor(box.x0); x < Math.ceil(box.x1); x++) {
          const g = got[y * width + x];
          const w = want[y * width + x];
          a += g;
          b += w;
          both += g & w;
        }
      }
      const match = a + b === 0 ? 1 : (2 * both) / (a + b);
      if (match < MIN_MATCH) {
        problems.push(`"${box.char}" en "${line.text}" (${a === 0 ? 'no aparece' : `parecido ${Math.round(match * 100)} %`})`);
      }
    }
  }
  return { problems, size: pdfBytes.length };
}

let failed = false;
console.log('Prueba de fuentes: cada letra dibujada por pdf.js se compara con la del archivo TTF.\n');

for (const fontInfo of FONTS) {
  for (const weight of ['regular', 'bold']) {
    const subset = SUBSET_BY_FAMILY[fontInfo.family];
    const label = `${fontInfo.name}, ${weight === 'bold' ? 'negrita' : 'normal'}`;
    const result = await check(fontInfo, weight, subset);
    const mode = subset ? 'subconjunto' : 'completa';
    if (result.problems.length === 0) {
      console.log(`  OK     ${label} (${mode}, PDF de ${Math.round(result.size / 1024)} KB)`);
    } else {
      failed = true;
      console.log(`  FALLA  ${label} (${mode}): ${result.problems.length} letras mal`);
      for (const problem of result.problems.slice(0, 12)) console.log(`           - ${problem}`);
    }
  }
}

// Informativo: ¿qué pasaría si todas se incrustaran en subconjunto?
console.log('\nInformativo: resultado de incrustar cada fuente en subconjunto.');
for (const fontInfo of FONTS) {
  for (const weight of ['regular', 'bold']) {
    const result = await check(fontInfo, weight, true);
    const label = `${fontInfo.name}, ${weight === 'bold' ? 'negrita' : 'normal'}`;
    const status = result.problems.length === 0 ? 'bien' : `${result.problems.length} letras mal (p. ej. ${result.problems[0]})`;
    console.log(`  ${label}: ${status}`);
  }
}

console.log(failed ? '\nResultado: FALLA' : '\nResultado: todas las fuentes se ven completas.');
process.exit(failed ? 1 : 0);
