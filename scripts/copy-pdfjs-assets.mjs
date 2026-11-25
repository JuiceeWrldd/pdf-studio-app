// Copia los recursos locales de pdf.js (mapas de caracteres, fuentes estándar,
// decodificadores WebAssembly y perfiles de color) a public/pdfjs/ para que la
// app los cargue desde su propia carpeta y nunca desde internet.
//
// Liberation Sans: pdf.js trae la versión 1.07 (licencia GPL v2 con excepción).
// Se reemplaza por la 2.1.5 oficial (SIL Open Font License), guardada en
// vendor/liberation-sans-2.1.5/. La misma copia la usa la fuente "Sencilla".
import { cp, mkdir, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const source = join(root, 'node_modules', 'pdfjs-dist');
const target = join(root, 'public', 'pdfjs');

await rm(target, { recursive: true, force: true });
await mkdir(target, { recursive: true });
for (const folder of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) {
  await cp(join(source, folder), join(target, folder), { recursive: true });
}
const liberation = join(root, 'vendor', 'liberation-sans-2.1.5');
for (const style of ['Regular', 'Bold', 'Italic', 'BoldItalic']) {
  await cp(join(liberation, `LiberationSans-${style}.ttf`), join(target, 'standard_fonts', `LiberationSans-${style}.ttf`));
}
await cp(join(liberation, 'LICENSE'), join(target, 'standard_fonts', 'LICENSE_LIBERATION'));
console.log('Recursos de pdf.js copiados a public/pdfjs/ (con Liberation Sans 2.1.5)');
