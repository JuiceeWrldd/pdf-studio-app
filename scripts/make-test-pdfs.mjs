// Genera PDF de prueba en la carpeta test-files/ (no contienen datos reales).
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDocument, StandardFonts, degrees, rgb } from 'pdf-lib';

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'test-files');
await mkdir(out, { recursive: true });

const colors = [rgb(0.85, 0.93, 1), rgb(0.88, 0.97, 0.88), rgb(1, 0.93, 0.85), rgb(0.95, 0.88, 1), rgb(1, 0.97, 0.8)];

async function make(name, pages, { rotations = [], label = 'Documento de prueba' } = {}) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  const small = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 0; i < pages; i++) {
    const page = doc.addPage([612, 792]);
    page.drawRectangle({ x: 0, y: 0, width: 612, height: 792, color: colors[i % colors.length] });
    page.drawText(`${label}`, { x: 60, y: 700, size: 26, font, color: rgb(0.1, 0.2, 0.3) });
    page.drawText(`Pagina ${i + 1} de ${pages}`, { x: 60, y: 640, size: 40, font, color: rgb(0.1, 0.2, 0.3) });
    page.drawText(`${i + 1}`, { x: 230, y: 250, size: 260, font, color: rgb(0.1, 0.2, 0.3), opacity: 0.25 });
    page.drawText('Texto de ejemplo para comprobar que se puede seleccionar y buscar.', {
      x: 60, y: 590, size: 13, font: small, color: rgb(0.2, 0.2, 0.2),
    });
    if (rotations[i]) page.setRotation(degrees(rotations[i]));
  }
  await writeFile(join(out, name), await doc.save());
  console.log('Creado', name);
}

await make('prueba_5-paginas.pdf', 5);
await make('prueba_rotadas.pdf', 4, { rotations: [0, 90, 180, 270], label: 'Paginas rotadas' });
await make('prueba_una-pagina.pdf', 1, { label: 'Una sola pagina' });
await make('prueba_grande_300-paginas.pdf', 300, { label: 'Documento largo' });
await writeFile(join(out, 'archivo_danado.pdf'), 'Esto no es un PDF de verdad.');
console.log('Creado archivo_danado.pdf');
