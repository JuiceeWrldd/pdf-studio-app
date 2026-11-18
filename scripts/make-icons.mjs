// Crea los íconos PNG de la app instalable (PWA) a partir de public/favicon.svg.
// Se ejecuta a mano (npm run icons) solo si cambia el logo; los PNG quedan en
// public/icons/ y se guardan en el repositorio.
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const svg = await readFile(join(root, 'public', 'favicon.svg'), 'utf8');
const outDir = join(root, 'public', 'icons');
await mkdir(outDir, { recursive: true });

const BRAND = '#0f766e';

async function draw(size, { maskable = false } = {}) {
  const canvas = createCanvas(size, size);
  const ctx = canvas.getContext('2d');
  if (maskable) {
    // Íconos "maskable": el sistema los recorta en círculo u otra forma, así
    // que el fondo llena todo y el dibujo queda dentro de la zona segura (80 %).
    ctx.fillStyle = BRAND;
    ctx.fillRect(0, 0, size, size);
    // Solo la hoja, sin el cuadrado redondeado del fondo.
    const inner = svg.replace(/<rect width="64" height="64"[^>]*\/>/, '');
    const image = await loadImage(Buffer.from(inner.replace('<svg ', `<svg width="${size}" height="${size}" `)));
    const scale = 0.78;
    const offset = (size * (1 - scale)) / 2;
    ctx.drawImage(image, offset, offset, size * scale, size * scale);
  } else {
    const image = await loadImage(Buffer.from(svg.replace('<svg ', `<svg width="${size}" height="${size}" `)));
    ctx.drawImage(image, 0, 0, size, size);
  }
  return canvas.encode('png');
}

const files = [
  ['icon-192.png', 192, false],
  ['icon-512.png', 512, false],
  ['icon-maskable-512.png', 512, true],
  ['apple-touch-icon.png', 180, true],
];
for (const [name, size, maskable] of files) {
  await writeFile(join(outDir, name), await draw(size, { maskable }));
  console.log(`Creado public/icons/${name}`);
}
