// Licencias de terceros: arma la lista de librerías, fuentes y recursos que
// van dentro de la app, con su versión, autor, licencia, enlace y el texto de
// cada licencia. Se calcula sola al compilar (vite.config.ts la usa para la
// pantalla "Acerca de y licencias" y escribe LICENCIAS-TERCEROS.md).
//
// También se puede correr sola:  node scripts/licenses.mjs
//
// De dónde sale cada dato:
// - Librerías: las dependencias de package.json y las que ellas traen
//   (no las opcionales, que pdf.js solo usa fuera del navegador). Versión,
//   autor, licencia y enlace salen de su package.json; el aviso, de su archivo
//   LICENSE.
// - qpdf, libjpeg-turbo y zlib van dentro de qpdf.wasm: su versión se lee del
//   propio archivo.
// - Fuentes: versión, autor y copyright se leen de la propia fuente (TTF).
// - Recursos de pdf.js (public/pdfjs/): los archivos LICENSE de cada carpeta.

import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(join(root, 'package.json'));
const read = (file) => readFileSync(join(root, file), 'utf8').replace(/\r\n/g, '\n').trim();

/** Librerías principales: nombre corto y para qué se usan. */
const MAIN = {
  'pdfjs-dist': { title: 'pdf.js', role: 'Leer y dibujar las páginas de los PDF.' },
  'pdf-lib': {
    title: 'pdf-lib',
    role: 'Crear y modificar PDF.',
  },
  '@pdf-lib/fontkit': {
    title: 'fontkit',
    role: 'Incrustar las fuentes en los PDF.',
    note: 'Incluye por dentro partes de restructure, dfa y clone (licencia MIT).',
    author: 'Devon Govett (fontkit original); Andrew Dillon (versión para pdf-lib)',
  },
  '@neslinesli93/qpdf-wasm': {
    title: 'qpdf-wasm',
    role: 'qpdf compilado para el navegador: abrir y poner contraseñas, reparar y comprimir.',
    author: 'Tommaso Pifferi',
  },
  jszip: {
    title: 'JSZip',
    role: 'Juntar varios archivos en un .zip.',
    note: 'Tiene doble licencia (MIT o GPL-3.0); PDF Studio la usa bajo la licencia MIT.',
    license: 'MIT',
  },
  lucide: { title: 'Lucide', role: 'Íconos de las herramientas.', author: 'Lucide Contributors' },
  sortablejs: { title: 'SortableJS', role: 'Arrastrar para ordenar archivos y páginas.', author: 'SortableJS (Lebedev Konstantin y colaboradores)' },
};

/** Paquetes que solo aportan fuentes (van en la lista de fuentes). */
const FONT_PACKAGES = new Set(['@expo-google-fonts/pt-serif', '@expo-google-fonts/courier-prime']);

const LICENSE_FILES = ['LICENSE', 'LICENSE.md', 'LICENSE.markdown', 'LICENSE.txt', 'LICENCE', 'LICENCE.md', 'COPYING'];

function packageDir(name, from = root) {
  // Igual que Node: primero dentro del paquete que lo pide (versión propia) y
  // luego subiendo carpeta por carpeta hasta la raíz. Así se lista la versión
  // que de verdad va en la app (p. ej., la safe-buffer propia de JSZip).
  for (let dir = from; dir.startsWith(root); dir = dirname(dir)) {
    const candidate = join(dir, 'node_modules', name);
    if (existsSync(join(candidate, 'package.json'))) return candidate;
    if (dir === root) break;
  }
  return join(root, 'node_modules', name);
}

function authorOf(pkg) {
  const author = pkg.author;
  if (!author) return '';
  const text = typeof author === 'string' ? author : author.name ?? '';
  return text.replace(/\s*<[^>]*>/, '').replace(/\s*\([^)]*\)/, '').trim();
}

function urlOf(pkg) {
  const repo = typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url;
  const url = pkg.homepage || repo || `https://www.npmjs.com/package/${pkg.name}`;
  const clean = url.replace(/^git\+/, '').replace(/^git:\/\//, 'https://').replace(/\.git$/, '').replace(/#readme$/, '');
  // "dueño/proyecto" (forma corta de GitHub).
  return /^[\w.-]+\/[\w.-]+$/.test(clean) ? `https://github.com/${clean}` : clean;
}

function standardText(license, author) {
  const holder = author || 'sus autores';
  if (license === 'ISC') {
    return `ISC License\n\nCopyright (c) ${holder}\n\nPermission to use, copy, modify, and/or distribute this software for any purpose with or without fee is hereby granted, provided that the above copyright notice and this permission notice appear in all copies.\n\nTHE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.`;
  }
  return `MIT License\n\nCopyright (c) ${holder}\n\nPermission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:\n\nThe above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.\n\nTHE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`;
}

const APACHE_NOTE = (who) => `Copyright ${who}.\n\nLicensed under the Apache License, Version 2.0. El texto completo está al final ("Apache License 2.0").`;

function noticeOf(dir, pkg, license, author) {
  const file = LICENSE_FILES.map((name) => join(dir, name)).find((path) => existsSync(path));
  let text = file ? readFileSync(file, 'utf8').replace(/\r\n/g, '\n').trim() : '';
  if (/Apache License\s+Version 2\.0/.test(text)) return { text: APACHE_NOTE(author || 'sus autores'), full: 'Apache-2.0' };
  // JSZip: solo la parte MIT (la que se usa).
  if (pkg.name === 'jszip') text = text.split(/\n(?=GPL version 3|GNU GENERAL PUBLIC LICENSE)/)[0].trim();
  return { text: text || standardText(license, author) };
}

/** Librerías incluidas: las principales y lo que ellas traen. */
function collectLibraries() {
  const app = JSON.parse(read('package.json'));
  const result = [];
  const seen = new Set();
  const queue = Object.keys(app.dependencies ?? {})
    .filter((name) => !FONT_PACKAGES.has(name))
    .map((name) => ({ name, from: root, parent: '' }));
  while (queue.length) {
    const { name, from, parent } = queue.shift();
    if (seen.has(name)) continue;
    seen.add(name);
    const dir = packageDir(name, from);
    const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
    const main = MAIN[name];
    const author = main?.author ?? (authorOf(pkg) || (name === 'pdfjs-dist' ? 'Mozilla Foundation y colaboradores de pdf.js' : ''));
    const license = (main?.license ?? (typeof pkg.license === 'string' ? pkg.license : pkg.license?.type ?? 'Ver aviso')).replace(/^\((.*)\)$/, '$1');
    const notice = noticeOf(dir, pkg, license, author);
    // Sin autor en package.json: el del aviso de copyright.
    const holder = notice.text.match(/Copyright\s*(?:\(c\)|©)?\s*(?:\d{4}(?:\s*[-–,]\s*\d{4})*,?\s*)?([^\n]+)/i)?.[1]?.replace(/\s*<[^>]*>/, '').replace(/\.?\s*All rights reserved\.?/i, '').replace(/^by\s+/i, '').replace(/[.,]\s*$/, '').trim();
    result.push({
      id: name,
      title: main?.title ?? name,
      version: pkg.version,
      author: author || holder || 'Ver aviso de copyright',
      license,
      url: urlOf(pkg),
      role: main?.role ?? '',
      note: main?.note ?? '',
      parent,
      notice: notice.text,
      fullText: notice.full ?? '',
    });
    const top = parent || (main ? main.title : name);
    for (const dep of Object.keys(pkg.dependencies ?? {})) queue.push({ name: dep, from: dir, parent: top });
  }
  return result;
}

/** qpdf, libjpeg-turbo y zlib van dentro de qpdf.wasm. */
function collectInsideQpdf() {
  const wasm = readFileSync(join(root, 'node_modules/@neslinesli93/qpdf-wasm/dist/qpdf.wasm')).toString('latin1');
  // La versión de qpdf va sola, como texto suelto (la misma que da "qpdf --version").
  // Ojo: "qpdf 11.7.0" también aparece en la ayuda ("introduced in qpdf 11.7.0"),
  // por eso no se busca "qpdf X.Y.Z".
  const qpdf = [...wasm.matchAll(/\0(\d{2,}\.\d+\.\d+)\0/g)].map((match) => match[1])[0] ?? 'no indicada';
  const jpeg = wasm.match(/libjpeg-turbo version (\d+\.\d+\.\d+)/)?.[1] ?? 'no indicada';
  const zlib = /incorrect header check/.test(wasm);
  const items = [
    {
      id: 'qpdf', title: 'qpdf', version: qpdf, author: 'Jay Berkenbilt y colaboradores', license: 'Apache-2.0',
      url: 'https://github.com/qpdf/qpdf', role: 'Abrir PDF protegidos, poner contraseñas, reparar y comprimir.', note: '', parent: 'qpdf-wasm',
      notice: APACHE_NOTE('Jay Berkenbilt y colaboradores de qpdf'), fullText: 'Apache-2.0',
    },
    {
      id: 'libjpeg-turbo', title: 'libjpeg-turbo', version: jpeg, author: 'The libjpeg-turbo Project y el Independent JPEG Group',
      license: 'IJG AND BSD-3-Clause AND Zlib', url: 'https://libjpeg-turbo.org', role: 'Imágenes JPEG dentro de qpdf.', note: '', parent: 'qpdf-wasm',
      notice: 'This software is based in part on the work of the Independent JPEG Group.\n(Este software se basa en parte en el trabajo del Independent JPEG Group.)\n\nlibjpeg-turbo se distribuye bajo la licencia IJG, la licencia BSD de 3 cláusulas y la licencia zlib: https://github.com/libjpeg-turbo/libjpeg-turbo/blob/main/LICENSE.md',
      fullText: '',
    },
  ];
  if (zlib) {
    items.push({
      id: 'zlib', title: 'zlib', version: 'no indicada en el archivo', author: 'Jean-loup Gailly y Mark Adler', license: 'Zlib',
      url: 'https://zlib.net', role: 'Compresión dentro de qpdf.', note: '', parent: 'qpdf-wasm',
      notice: "This software is provided 'as-is', without any express or implied warranty. In no event will the authors be held liable for any damages arising from the use of this software.\n\nPermission is granted to anyone to use this software for any purpose, including commercial applications, and to alter it and redistribute it freely, subject to the following restrictions:\n\n1. The origin of this software must not be misrepresented; you must not claim that you wrote the original software. If you use this software in a product, an acknowledgment in the product documentation would be appreciated but is not required.\n2. Altered source versions must be plainly marked as such, and must not be misrepresented as being the original software.\n3. This notice may not be removed or altered from any source distribution.\n\nJean-loup Gailly        Mark Adler",
      fullText: '',
    });
  }
  return items;
}

/** Recursos de pdf.js que se copian en public/pdfjs/ (cada carpeta trae su LICENSE). */
const PDFJS_RESOURCES = {
  'cmaps/LICENSE': { title: 'Mapas de caracteres (CMaps) de Adobe', license: 'BSD-3-Clause', author: 'Adobe Systems Incorporated', url: 'https://github.com/adobe-type-tools/cmap-resources' },
  'iccs/LICENSE': { title: 'Perfil de color ICC (CGATS001Compat)', license: 'CC0-1.0', author: 'Dominio público', url: 'https://github.com/mozilla/pdf.js' },
  'standard_fonts/LICENSE_FOXIT': { title: 'Fuentes estándar de Foxit (PDFium)', license: 'BSD-3-Clause', author: 'PDFium Authors', url: 'https://pdfium.googlesource.com/pdfium/' },
  'wasm/LICENSE_OPENJPEG': { title: 'OpenJPEG', license: 'BSD-2-Clause', author: 'Université catholique de Louvain (UCL) y colaboradores de OpenJPEG', url: 'https://github.com/uclouvain/openjpeg' },
  'wasm/LICENSE_PDFJS_OPENJPEG': { title: 'OpenJPEG para pdf.js', license: 'BSD-2-Clause', author: 'Mozilla Foundation', url: 'https://github.com/mozilla/pdf.js.openjpeg' },
  'wasm/LICENSE_JBIG2': { title: 'JBIG2 de PDFium', license: 'BSD-3-Clause', author: 'The PDFium Authors', url: 'https://pdfium.googlesource.com/pdfium/' },
  'wasm/LICENSE_PDFJS_JBIG2': { title: 'JBIG2 para pdf.js', license: 'Apache-2.0', author: 'Mozilla Foundation', url: 'https://github.com/mozilla/pdf.js' },
  'wasm/LICENSE_QCMS': { title: 'qcms (manejo de color)', license: 'MIT', author: 'Mozilla Corporation y Marti Maria', url: 'https://github.com/FirefoxGraphics/qcms' },
  'wasm/LICENSE_PDFJS_QCMS': { title: 'qcms para pdf.js', license: 'MIT', author: 'Mozilla Foundation', url: 'https://github.com/mozilla/pdf.js' },
  'wasm/LICENSE_QUICKJS': { title: 'QuickJS', license: 'MIT', author: 'Fabrice Bellard y Charlie Gordon', url: 'https://bellard.org/quickjs/' },
  'wasm/LICENSE_PDFJS_QUICKJS': { title: 'QuickJS para pdf.js', license: 'MIT', author: 'Mozilla Foundation', url: 'https://github.com/mozilla/pdf.js' },
};

function collectPdfjsResources() {
  const base = 'public/pdfjs';
  const found = [];
  for (const folder of readdirSync(join(root, base))) {
    for (const file of readdirSync(join(root, base, folder))) {
      if (!file.startsWith('LICENSE')) continue;
      const key = `${folder}/${file}`;
      if (key === 'standard_fonts/LICENSE_LIBERATION') continue; // va con las fuentes
      const info = PDFJS_RESOURCES[key] ?? { title: key, license: 'Ver aviso', author: 'Ver aviso', url: 'https://github.com/mozilla/pdf.js' };
      const text = read(`${base}/${key}`);
      const apache = info.license === 'Apache-2.0' && /Apache License/.test(text);
      found.push({
        id: key, title: info.title, version: `pdf.js ${JSON.parse(read('node_modules/pdfjs-dist/package.json')).version}`,
        author: info.author, license: info.license, url: info.url, role: `Recurso de pdf.js (public/pdfjs/${folder}/).`, note: '', parent: 'pdf.js',
        notice: apache ? text.split('\n').slice(0, 3).join('\n') + '\n\nEl texto completo de la licencia Apache 2.0 está al final.' : text,
        fullText: apache ? 'Apache-2.0' : '',
      });
    }
  }
  return found.sort((a, b) => a.title.localeCompare(b.title));
}

/** Lee versión, autor y copyright de la propia fuente. */
function fontInfo(file) {
  const fontkit = require('@pdf-lib/fontkit');
  const font = fontkit.create(readFileSync(join(root, file)));
  const records = font.name.records;
  const get = (key) => {
    const record = records[key];
    return record ? (record.en ?? Object.values(record)[0]) : '';
  };
  return {
    family: get('fontFamily'),
    version: get('version').replace(/^Version\s*/i, ''),
    copyright: get('copyright'),
    designer: get('designer'),
    manufacturer: get('manufacturer'),
  };
}

function oflHeader(file) {
  return read(file).split(/\n(?=SIL OPEN FONT LICENSE Version 1\.1)/)[0].replace(/-{5,}/g, '').trim();
}

function collectFonts() {
  const fonts = [
    {
      file: 'node_modules/@expo-google-fonts/pt-serif/400Regular/PTSerif_400Regular.ttf', pkg: '@expo-google-fonts/pt-serif',
      license: 'OFL-1.1', url: 'https://www.paratype.com/fonts/pt/pt-serif', use: 'Fuente "Clásica" para escribir en los PDF.',
      notice: () => oflHeader('node_modules/@expo-google-fonts/pt-serif/LICENSE_FONT') + '\n\nEl texto completo de la licencia SIL Open Font License 1.1 está al final.',
      fullText: 'OFL-1.1',
    },
    {
      file: 'node_modules/@expo-google-fonts/courier-prime/400Regular/CourierPrime_400Regular.ttf', pkg: '@expo-google-fonts/courier-prime',
      license: 'OFL-1.1', url: 'https://github.com/quoteunquoteapps/CourierPrime', use: 'Fuente "Máquina de escribir" para escribir en los PDF.',
      notice: () => oflHeader('node_modules/@expo-google-fonts/courier-prime/LICENSE_FONT') + '\n\nEl texto completo de la licencia SIL Open Font License 1.1 está al final.',
      fullText: 'OFL-1.1',
    },
    {
      file: 'vendor/liberation-sans-2.1.5/LiberationSans-Regular.ttf', pkg: '',
      license: 'OFL-1.1', url: 'https://github.com/liberationfonts/liberation-fonts',
      use: 'Fuente "Sencilla" para escribir en los PDF. También la usa pdf.js para mostrar los PDF que no traen sus fuentes (reemplaza a la versión 1.07 que viene con pdf.js).',
      notice: () => read('vendor/liberation-sans-2.1.5/LICENSE').split(/\n(?=SIL OPEN FONT LICENSE Version 1\.1)/)[0].replace(/-{5,}/g, '').trim() + '\n\nEl texto completo de la licencia SIL Open Font License 1.1 está al final.',
      fullText: 'OFL-1.1',
      author: 'Steve Matteson (diseño original, Ascender); Red Hat, Inc.; Google (Arimo)',
    },
  ];
  return fonts.map((font) => {
    const info = fontInfo(font.file);
    const packageVersion = font.pkg ? JSON.parse(read(`node_modules/${font.pkg}/package.json`)).version : '';
    return {
      id: info.family, title: info.family, version: info.version + (packageVersion ? ` (paquete ${font.pkg} ${packageVersion})` : ''),
      author: font.author ?? ([info.designer, info.manufacturer].filter((v, i, all) => v && all.indexOf(v) === i).join(' — ') || info.copyright),
      license: font.license, url: font.url, role: font.use, note: info.copyright, parent: '',
      notice: font.notice(), fullText: font.fullText,
    };
  });
}

function fullTexts() {
  const ofl = read('node_modules/@expo-google-fonts/pt-serif/LICENSE_FONT').split(/\n(?=SIL OPEN FONT LICENSE Version 1\.1)/)[1].trim();
  return [
    { id: 'OFL-1.1', title: 'SIL Open Font License 1.1 (PT Serif, Courier Prime y Liberation Sans)', text: ofl },
    { id: 'Apache-2.0', title: 'Apache License 2.0 (pdf.js y qpdf)', text: read('node_modules/pdfjs-dist/LICENSE') },
  ];
}

export function collectLicenses() {
  const app = JSON.parse(read('package.json'));
  const libraries = collectLibraries();
  return {
    app: { name: 'PDF Studio', version: app.version },
    main: libraries.filter((item) => !item.parent).sort((a, b) => Object.keys(MAIN).indexOf(a.id) - Object.keys(MAIN).indexOf(b.id)),
    included: libraries.filter((item) => item.parent),
    insideQpdf: collectInsideQpdf(),
    fonts: collectFonts(),
    pdfjsResources: collectPdfjsResources(),
    texts: fullTexts(),
  };
}

function row(item) {
  const link = `[${item.url.replace(/^https?:\/\//, '')}](${item.url})`;
  return `| ${item.title} | ${item.version} | ${item.author} | ${item.license} | ${link} |`;
}

function table(items, withParent = false) {
  const head = withParent
    ? '| Nombre | Versión | Autor | Licencia | Enlace | Viene con |\n|---|---|---|---|---|---|'
    : '| Nombre | Versión | Autor | Licencia | Enlace |\n|---|---|---|---|---|';
  return [head, ...items.map((item) => (withParent ? `${row(item)} ${item.parent} |` : row(item)))].join('\n');
}

export function licensesMarkdown(data = collectLicenses()) {
  const sections = [
    ['Librerías', data.main],
    ['Incluidas dentro de las librerías', data.included],
    ['Dentro de qpdf-wasm', data.insideQpdf],
    ['Recursos que trae pdf.js', data.pdfjsResources],
    ['Fuentes', data.fonts],
  ];
  const all = sections.flatMap(([, items]) => items);
  const fence = (text) => `\`\`\`text\n${text}\n\`\`\``;
  return [
    '# Licencias de terceros',
    '',
    `${data.app.name} ${data.app.version} incluye estas librerías, fuentes y recursos de código abierto. Gracias a sus autores.`,
    '',
    '> Este archivo se genera solo al compilar (`scripts/licenses.mjs`), a partir de los paquetes instalados. No lo edites a mano: los cambios se perderían. La misma lista está en la app, en "Acerca de y licencias" (al pie del inicio).',
    '',
    ...sections.flatMap(([title, items]) => [`## ${title}`, '', table(items, title === 'Incluidas dentro de las librerías'), '']),
    '## Avisos de copyright y licencia de cada componente',
    '',
    ...all.flatMap((item) => [`### ${item.title} ${item.version}`, '', item.role ? `${item.role}${item.note ? ` ${item.note}` : ''}` : item.note, '', fence(item.notice), '']),
    '## Textos completos de las licencias',
    '',
    ...data.texts.flatMap((text) => [`### ${text.title}`, '', fence(text.text), '']),
  ].join('\n');
}

export function writeLicensesFile(data = collectLicenses()) {
  const file = join(root, 'LICENCIAS-TERCEROS.md');
  const text = licensesMarkdown(data);
  const old = existsSync(file) ? readFileSync(file, 'utf8') : '';
  if (old !== text) writeFileSync(file, text);
  return file;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const data = collectLicenses();
  console.log(`Escrito ${writeLicensesFile(data)}`);
  for (const [title, items] of Object.entries({ Librerías: data.main, Incluidas: data.included, 'Dentro de qpdf': data.insideQpdf, Fuentes: data.fonts, 'Recursos de pdf.js': data.pdfjsResources })) {
    console.log(`${title}: ${items.map((item) => `${item.title} ${item.version} (${item.license})`).join(', ')}`);
  }
}
