// Genera fotos de prueba en test-files/ (no contienen datos reales), incluida
// una con orientación EXIF girada, como las que toman los celulares.
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCanvas } from '@napi-rs/canvas';

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'test-files');
await mkdir(out, { recursive: true });

/** Dibuja una "foto" con una flecha y la palabra ARRIBA para ver si queda derecha. */
function draw(ctx, width, height, label, color) {
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = '#1c2430';
  ctx.textAlign = 'center';
  ctx.font = `bold ${Math.round(width / 9)}px sans-serif`;
  ctx.fillText('ARRIBA', width / 2, height * 0.22);
  ctx.beginPath();
  ctx.moveTo(width / 2, height * 0.3);
  ctx.lineTo(width * 0.35, height * 0.5);
  ctx.lineTo(width * 0.65, height * 0.5);
  ctx.closePath();
  ctx.fill();
  ctx.fillRect(width * 0.46, height * 0.5, width * 0.08, height * 0.25);
  ctx.font = `${Math.round(width / 22)}px sans-serif`;
  ctx.fillText(label, width / 2, height * 0.9);
}

/** Inserta un bloque EXIF con la etiqueta de orientación en un JPEG. */
function withExifOrientation(jpeg, orientation) {
  const tiff = Buffer.from([
    0x4d, 0x4d, 0x00, 0x2a, 0x00, 0x00, 0x00, 0x08, // cabecera TIFF (big endian)
    0x00, 0x01, // 1 etiqueta
    0x01, 0x12, 0x00, 0x03, 0x00, 0x00, 0x00, 0x01, 0x00, orientation, 0x00, 0x00, // Orientation
    0x00, 0x00, 0x00, 0x00, // fin
  ]);
  const body = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff]);
  const header = Buffer.alloc(4);
  header.writeUInt16BE(0xffe1, 0);
  header.writeUInt16BE(body.length + 2, 2);
  return Buffer.concat([jpeg.subarray(0, 2), header, body, jpeg.subarray(2)]);
}

async function save(name, buffer) {
  await writeFile(join(out, name), buffer);
  console.log('Creado', name);
}

// 1) Foto horizontal normal (JPG).
{
  const canvas = createCanvas(1600, 1200);
  draw(canvas.getContext('2d'), 1600, 1200, 'Foto horizontal 1600 x 1200', '#dbeafe');
  await save('foto_horizontal.jpg', canvas.toBuffer('image/jpeg', 90));
}

// 2) Foto vertical tomada con el celular de lado: los píxeles están guardados
//    acostados y la etiqueta EXIF (orientación 6) indica que hay que girarla.
//    Si la app respeta EXIF, se verá vertical y con la flecha hacia arriba.
{
  const upright = createCanvas(1200, 1600);
  draw(upright.getContext('2d'), 1200, 1600, 'Foto de celular (EXIF girada)', '#dcfce7');
  const stored = createCanvas(1600, 1200);
  const ctx = stored.getContext('2d');
  ctx.translate(0, 1200);
  ctx.rotate(-Math.PI / 2); // se guarda girada 90° a la izquierda
  ctx.drawImage(upright, 0, 0);
  await save('foto_celular_exif-girada.jpg', withExifOrientation(stored.toBuffer('image/jpeg', 90), 6));
}

// 3) Imagen PNG con transparencia.
{
  const canvas = createCanvas(900, 600);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = 'rgba(253, 230, 138, 0.9)';
  ctx.beginPath();
  ctx.arc(450, 300, 280, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#1c2430';
  ctx.textAlign = 'center';
  ctx.font = 'bold 60px sans-serif';
  ctx.fillText('PNG transparente', 450, 320);
  await save('imagen_transparente.png', canvas.toBuffer('image/png'));
}

// 4) Foto grande (para probar la compresión media y baja).
{
  const canvas = createCanvas(4000, 3000);
  const ctx = canvas.getContext('2d');
  draw(ctx, 4000, 3000, 'Foto grande 4000 x 3000', '#fee2e2');
  // Un poco de "ruido" para que pese como una foto real.
  for (let i = 0; i < 60000; i++) {
    ctx.fillStyle = `hsl(${(i * 37) % 360} 60% ${40 + (i % 40)}%)`;
    ctx.fillRect((i * 7919) % 4000, (i * 104729) % 3000, 6, 6);
  }
  await save('foto_grande.jpg', canvas.toBuffer('image/jpeg', 92));
}

await save('archivo_que-no-es-imagen.jpg', Buffer.from('Esto no es una imagen de verdad.'));
