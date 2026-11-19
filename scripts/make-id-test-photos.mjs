// Fotos de prueba para "Copia de cédula": el frente y el reverso de un
// documento INVENTADO (dice "DOCUMENTO DE PRUEBA" y no imita ningún documento
// real), del tamaño de una tarjeta (85,6 × 54 mm), fotografiado torcido sobre
// una mesa oscura. También guarda cada cara original, sin foto, para comparar.
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCanvas } from '@napi-rs/canvas';

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'test-files');
await mkdir(out, { recursive: true });

const CARD_W = 856;
const CARD_H = 540;

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function front() {
  const canvas = createCanvas(CARD_W, CARD_H);
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createLinearGradient(0, 0, CARD_W, CARD_H);
  gradient.addColorStop(0, '#f3efe2');
  gradient.addColorStop(1, '#dfe9e4');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, CARD_W, CARD_H);
  ctx.fillStyle = '#1f5f8b';
  ctx.fillRect(0, 0, CARD_W, 70);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 34px sans-serif';
  ctx.fillText('DOCUMENTO DE PRUEBA', 40, 48);
  // Foto: silueta gris.
  ctx.fillStyle = '#c9cfd6';
  ctx.fillRect(40, 110, 220, 290);
  ctx.fillStyle = '#8c96a3';
  ctx.beginPath();
  ctx.arc(150, 210, 60, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillRect(70, 290, 160, 110);
  ctx.fillStyle = '#1c2430';
  ctx.font = '22px sans-serif';
  ctx.fillText('NÚMERO', 300, 130);
  ctx.font = 'bold 40px sans-serif';
  ctx.fillText('000.000.000', 300, 175);
  ctx.font = '22px sans-serif';
  ctx.fillText('NOMBRE', 300, 230);
  ctx.font = 'bold 32px sans-serif';
  ctx.fillText('PERSONA DE EJEMPLO', 300, 270);
  ctx.font = '22px sans-serif';
  ctx.fillText('SOLO PARA PRUEBAS · SIN VALIDEZ', 300, 330);
  // Marca roja en la esquina superior derecha: sirve para saber si quedó derecha.
  ctx.fillStyle = '#c62828';
  ctx.fillRect(CARD_W - 90, 95, 50, 50);
  return canvas;
}

function back() {
  const canvas = createCanvas(CARD_W, CARD_H);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#eef1ea';
  ctx.fillRect(0, 0, CARD_W, CARD_H);
  ctx.fillStyle = '#1c2430';
  ctx.font = 'bold 30px sans-serif';
  ctx.fillText('REVERSO DE PRUEBA', 40, 70);
  ctx.font = '22px sans-serif';
  ctx.fillText('FECHA: 01/01/2000 · LUGAR: CIUDAD DE EJEMPLO', 40, 120);
  // Código de barras inventado.
  let x = 40;
  for (let i = 0; i < 90; i++) {
    const w = 2 + ((i * 7) % 5);
    if (i % 2 === 0) ctx.fillRect(x, 300, w, 160);
    x += w + 2;
  }
  ctx.fillStyle = '#1f5f8b';
  ctx.fillRect(CARD_W - 90, 95, 50, 50);
  return canvas;
}

// --- Foto: el documento proyectado sobre una mesa (homografía) ---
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

let seed = 11;
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);

function photo(card, width, height, quad) {
  const data = card.getContext('2d').getImageData(0, 0, CARD_W, CARD_H).data;
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');
  const image = ctx.createImageData(width, height);
  const inv = invert(squareToQuadMatrix(quad));
  const radius = 0.035; // esquinas redondeadas de la tarjeta
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const X = x + 0.5, Y = y + 0.5;
      const w = inv[2][0] * X + inv[2][1] * Y + inv[2][2];
      const u = (inv[0][0] * X + inv[0][1] * Y + inv[0][2]) / w;
      const v = (inv[1][0] * X + inv[1][1] * Y + inv[1][2]) / w;
      let rgb;
      const cu = Math.max(radius - u, u - (1 - radius), 0) / radius;
      const cv = Math.max(radius * 1.585 - v, v - (1 - radius * 1.585), 0) / (radius * 1.585);
      if (u >= 0 && u <= 1 && v >= 0 && v <= 1 && cu * cu + cv * cv <= 1) {
        const px = Math.min(CARD_W - 1, Math.floor(u * CARD_W));
        const py = Math.min(CARD_H - 1, Math.floor(v * CARD_H));
        const i = (py * CARD_W + px) * 4;
        rgb = [data[i], data[i + 1], data[i + 2]];
      } else {
        const grain = 18 * Math.sin(y / 11 + Math.sin(x / 70) * 3);
        rgb = [70 + grain, 48 + grain * 0.7, 34 + grain * 0.5];
      }
      const light = 0.78 + 0.22 * (x / width);
      const n = (rand() - 0.5) * 8;
      const i = (y * width + x) * 4;
      image.data[i] = rgb[0] * light + n;
      image.data[i + 1] = rgb[1] * light * 0.98 + n;
      image.data[i + 2] = rgb[2] * light * 0.94 + n;
      image.data[i + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

const sides = { frente: front(), reverso: back() };
// Un poco en perspectiva y girada, como al tomarla con el celular en la mano.
const quads = {
  frente: [[310, 330], [1290, 290], [1330, 950], [270, 960]],
  reverso: [[260, 300], [1250, 360], [1220, 1000], [230, 930]],
};
for (const [name, card] of Object.entries(sides)) {
  await writeFile(join(out, `cedula-prueba_${name}_original.png`), card.toBuffer('image/png'));
  const canvas = photo(card, 1600, 1200, quads[name]);
  await writeFile(join(out, `cedula-prueba_${name}.jpg`), canvas.toBuffer('image/jpeg', 90));
  console.log(`Creado cedula-prueba_${name}.jpg; esquinas reales (fracciones):`,
    quads[name].map(([x, y]) => `(${(x / 1600).toFixed(4)}, ${(y / 1200).toFixed(4)})`).join(' '));
}
