// Archivos de prueba adicionales en test-files/ (se generan a partir de los
// que crean los otros scripts, así que este debe ejecutarse al final).
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDocument, StandardFonts } from 'pdf-lib';

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'test-files');

// 1) PDF pesado con fotos, para probar la compresión.
{
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  doc.setAuthor('Autora de prueba');
  for (const name of ['foto_grande.jpg', 'foto_horizontal.jpg', 'foto_grande.jpg']) {
    // Cada foto se incrusta por separado (como en un escaneo real).
    const image = await doc.embedJpg(await readFile(join(out, name)));
    const page = doc.addPage([792, 612]);
    page.drawImage(image, { x: 36, y: 60, width: 720, height: 516 });
    page.drawText('Documento escaneado de prueba, con texto encima de la foto.', { x: 36, y: 30, size: 12, font });
  }
  await writeFile(join(out, 'prueba_con-fotos.pdf'), await doc.save({ useObjectStreams: false }));
  console.log('Creado prueba_con-fotos.pdf');
}

// 2) PDF dañado pero recuperable: se le corta el final, donde está el índice
//    interno del archivo (como cuando una descarga queda incompleta).
{
  const good = await readFile(join(out, 'prueba_5-paginas.pdf'));
  const text = good.toString('latin1');
  const cut = text.lastIndexOf('xref');
  const end = cut > 0 ? cut : Math.floor(good.length * 0.9);
  await writeFile(join(out, 'prueba_danado-recuperable.pdf'), good.subarray(0, end));
  console.log('Creado prueba_danado-recuperable.pdf');
}
