// Fotos de prueba para "Mejorar fotos de documentos" y "Escanear con cámara":
// una hoja fotografiada torcida sobre una mesa oscura, con luz despareja, y
// otra que ocupa toda la foto con una sombra. También guarda la hoja
// original (sin foto) para comparar el resultado de la corrección.
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCanvas } from '@napi-rs/canvas';

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'test-files');
await mkdir(out, { recursive: true });

// --- La hoja: texto negro, un sello rojo, una firma azul y marcas en las esquinas ---
const PAGE_W = 850;
const PAGE_H = 1100;
const page = createCanvas(PAGE_W, PAGE_H);
{
  const ctx = page.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, PAGE_W, PAGE_H);
  ctx.fillStyle = '#111111';
  ctx.font = 'bold 40px sans-serif';
  ctx.fillText('CONTRATO DE PRUEBA', 70, 110);
  ctx.font = '22px sans-serif';
  const words = 'Este documento es una prueba para la herramienta de escaneo. El texto debe quedar derecho y legible después de corregir la perspectiva.'.split(' ');
  for (let line = 0; line < 22; line++) {
    let text = '';
    for (let w = 0; w < 9; w++) text += `${words[(line * 9 + w) % words.length]} `;
    ctx.fillText(text, 70, 190 + line * 34);
  }
  // Marcas de registro en las esquinas (sirven para medir la corrección).
  for (const [x, y] of [[40, 40], [PAGE_W - 40, 40], [PAGE_W - 40, PAGE_H - 40], [40, PAGE_H - 40]]) {
    ctx.fillRect(x - 12, y - 2, 24, 4);
    ctx.fillRect(x - 2, y - 12, 4, 24);
  }
  ctx.strokeStyle = '#c62828';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(640, 960, 70, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#c62828';
  ctx.font = 'bold 24px sans-serif';
  ctx.fillText('SELLO', 603, 968);
  ctx.strokeStyle = '#1e3a8a';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(90, 990);
  ctx.bezierCurveTo(140, 900, 180, 1040, 230, 960);
  ctx.bezierCurveTo(270, 900, 300, 1010, 360, 950);
  ctx.stroke();
}
await writeFile(join(out, 'hoja_original.png'), page.toBuffer('image/png'));
const pageData = page.getContext('2d').getImageData(0, 0, PAGE_W, PAGE_H).data;

// --- Homografía (cuadrado unidad → cuadrilátero) y su inversa ---
function squareToQuadMatrix(q) {
  const [p0, p1, p2, p3] = q;
  const dx1 = p1[0] - p2[0], dx2 = p3[0] - p2[0], dx3 = p0[0] - p1[0] + p2[0] - p3[0];
  const dy1 = p1[1] - p2[1], dy2 = p3[1] - p2[1], dy3 = p0[1] - p1[1] + p2[1] - p3[1];
  const den = dx1 * dy2 - dx2 * dy1;
  const g = (dx3 * dy2 - dx2 * dy3) / den;
  const h = (dx1 * dy3 - dx3 * dy1) / den;
  return [
    [p1[0] - p0[0] + g * p1[0], p3[0] - p0[0] + h * p3[0], p0[0]],
    [p1[1] - p0[1] + g * p1[1], p3[1] - p0[1] + h * p3[1], p0[1]],
    [g, h, 1],
  ];
}
function invert(m) {
  const [[a, b, c], [d, e, f], [g, h, i]] = m;
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C;
  return [
    [A / det, -(b * i - c * h) / det, (b * f - c * e) / det],
    [B / det, (a * i - c * g) / det, -(a * f - c * d) / det],
    [C / det, -(a * h - b * g) / det, (a * e - b * d) / det],
  ];
}
function samplePage(u, v) {
  const x = Math.min(PAGE_W - 1.001, Math.max(0, u * PAGE_W - 0.5));
  const y = Math.min(PAGE_H - 1.001, Math.max(0, v * PAGE_H - 0.5));
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
  const out = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    const p = (yy, xx) => pageData[(yy * PAGE_W + xx) * 4 + c];
    out[c] = (p(y0, x0) * (1 - fx) + p(y0, x0 + 1) * fx) * (1 - fy) + (p(y0 + 1, x0) * (1 - fx) + p(y0 + 1, x0 + 1) * fx) * fy;
  }
  return out;
}

/** Proyecta las 4 esquinas de la hoja con una cámara estenopeica. */
function projectPage(W, H, { tiltX, tiltY, spin, focal, distance }) {
  const rad = (d) => (d * Math.PI) / 180;
  const half = [PAGE_W / 2, PAGE_H / 2];
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => [sx * half[0] * 1.6, sy * half[1] * 1.6, 0]);
  const rotZ = ([x, y, z], a) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a), z];
  const rotX = ([x, y, z], a) => [x, y * Math.cos(a) - z * Math.sin(a), y * Math.sin(a) + z * Math.cos(a)];
  const rotY = ([x, y, z], a) => [x * Math.cos(a) + z * Math.sin(a), y, -x * Math.sin(a) + z * Math.cos(a)];
  return corners.map((p) => {
    let q = rotZ(p, rad(spin));
    q = rotX(q, rad(tiltX));
    q = rotY(q, rad(tiltY));
    const z = q[2] + distance;
    return [Math.round((focal * q[0]) / z + W / 2), Math.round((focal * q[1]) / z + H / 2)];
  });
}

/** Ruido determinista (siempre las mismas fotos). */
let seed = 7;
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);

function photo(width, height, quad, light, background) {
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');
  const image = ctx.createImageData(width, height);
  const inv = invert(squareToQuadMatrix(quad));
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const X = x + 0.5, Y = y + 0.5;
      const w = inv[2][0] * X + inv[2][1] * Y + inv[2][2];
      const u = (inv[0][0] * X + inv[0][1] * Y + inv[0][2]) / w;
      const v = (inv[1][0] * X + inv[1][1] * Y + inv[1][2]) / w;
      let rgb;
      if (u >= 0 && u <= 1 && v >= 0 && v <= 1) rgb = samplePage(u, v);
      else rgb = background(x, y);
      const l = light(x / width, y / height);
      const n = (rand() - 0.5) * 10;
      const i = (y * width + x) * 4;
      image.data[i] = rgb[0] * l * 0.97 + n;
      image.data[i + 1] = rgb[1] * l * 0.95 + n;
      image.data[i + 2] = rgb[2] * l * 0.9 + n; // luz un poco amarilla, como en una casa
      image.data[i + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

// 1) Hoja torcida sobre una mesa oscura, con un lado más oscuro.
{
  const W = 1500, H = 2000;
  // Esquinas calculadas con una cámara real (estenopeica, centro óptico en el
  // centro de la foto): la hoja, de proporción 850 × 1100, inclinada 28° hacia
  // atrás, 8° de lado y girada 5°. Así la foto es físicamente posible.
  const quad = projectPage(W, H, { tiltX: 28, tiltY: -8, spin: 5, focal: 1.1 * H, distance: 1.55 * H });
  const canvas = photo(W, H, quad,
    (x, y) => 0.62 + 0.38 * x - 0.08 * y,
    (x, y) => {
      const grain = 30 * Math.sin(y / 9 + Math.sin(x / 60) * 3);
      return [95 + grain, 62 + grain * 0.7, 40 + grain * 0.5];
    });
  await writeFile(join(out, 'foto_documento_inclinada.jpg'), canvas.toBuffer('image/jpeg', 90));
  console.log('Creado foto_documento_inclinada.jpg; esquinas reales (fracciones):',
    quad.map(([x, y]) => `(${(x / W).toFixed(4)}, ${(y / H).toFixed(4)})`).join(' '));
}

// 2) La hoja ocupa toda la foto, con una sombra diagonal.
{
  const W = 1275, H = 1650;
  const canvas = photo(W, H, [[0, 0], [W, 0], [W, H], [0, H]],
    (x, y) => (x + y < 0.9 ? 0.55 : 0.92) + 0.06 * y,
    () => [0, 0, 0]);
  await writeFile(join(out, 'foto_documento_sombra.jpg'), canvas.toBuffer('image/jpeg', 90));
  console.log('Creado foto_documento_sombra.jpg');
}
