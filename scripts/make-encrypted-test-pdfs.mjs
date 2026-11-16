// Genera PDF de prueba protegidos con contraseña en test-files/.
// Usa @cantoo/pdf-lib (una variante de pdf-lib que sabe cifrar) SOLO en este
// script de pruebas: es una dependencia de desarrollo y no forma parte de la app.
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDocument, StandardFonts, rgb } from '@cantoo/pdf-lib';

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'test-files');
await mkdir(out, { recursive: true });

async function make(name, title, encryption) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  doc.setAuthor('Autora de prueba');
  doc.setTitle('Titulo secreto de prueba');
  for (let i = 0; i < 2; i++) {
    const page = doc.addPage([612, 792]);
    page.drawText(title, { x: 60, y: 700, size: 24, font, color: rgb(0.5, 0.1, 0.1) });
    page.drawText(`Pagina ${i + 1} de 2`, { x: 60, y: 650, size: 18, font });
  }
  if (encryption) doc.encrypt(encryption);
  await writeFile(join(out, name), await doc.save());
  console.log('Creado', name);
}

// 1) Pide contraseña para abrirlo. La contraseña de prueba es: prueba123
await make('prueba_con-contrasena.pdf', 'PDF con contrasena de apertura', {
  userPassword: 'prueba123',
  ownerPassword: 'propietaria123',
});

// 2) Se abre sin contraseña, pero está protegido contra cambios (caso típico
//    de extractos bancarios).
await make('prueba_protegido-contra-cambios.pdf', 'PDF protegido contra cambios', {
  userPassword: '',
  ownerPassword: 'propietaria123',
  permissions: { modifying: false, copying: false },
});

// 3) Sin cifrar pero con autor, título y fechas antiguas, para probar la limpieza de metadatos.
{
  const doc = await PDFDocument.create();
  doc.addPage([612, 792]);
  doc.setAuthor('Autora de prueba');
  doc.setTitle('Titulo secreto de prueba');
  doc.setCreationDate(new Date('2019-03-04T10:00:00Z'));
  doc.setModificationDate(new Date('2020-05-06T10:00:00Z'));
  await writeFile(join(out, 'prueba_con-metadatos.pdf'), await doc.save());
  console.log('Creado prueba_con-metadatos.pdf');
}
