// PDF de prueba para "PDF a texto" y "Comparar PDF" (etapa 11):
// - contrato_version-1.pdf y contrato_version-2.pdf: el mismo contrato con
//   algunos cambios (un valor, una frase quitada, una cláusula nueva y un
//   párrafo que cambia de línea). Títulos de varios tamaños, listas, una
//   palabra cortada con guion y una tercera página rotada 90°.
// - prueba_escaneado.pdf: una página que solo tiene una imagen (sin texto).
// Se ejecuta al final de "npm run test-files" (usa hoja_original.png).
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { degrees, PDFDocument, StandardFonts } from 'pdf-lib';

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'test-files');

function wrap(text, font, size, width) {
  const lines = [];
  let line = '';
  for (const word of text.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (line && font.widthOfTextAtSize(next, size) > width) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

async function contract(version) {
  const v2 = version === 2;
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  doc.setTitle(`Contrato de arrendamiento (versión ${version})`);

  let page;
  let y;
  const left = 72;
  const width = 468;
  const newPage = () => {
    page = doc.addPage([612, 792]);
    y = 720;
  };
  const title = (text, size) => {
    y -= size * 0.4;
    page.drawText(text, { x: left, y, size, font: bold });
    y -= size * 1.6;
  };
  const paragraph = (text, size = 11) => {
    for (const line of wrap(text, font, size, width)) {
      page.drawText(line, { x: left, y, size, font });
      y -= size * 1.35;
    }
    y -= size * 0.9;
  };
  const item = (marker, text, size = 11) => {
    const lines = wrap(text, font, size, width - 22);
    lines.forEach((line, i) => {
      if (i === 0) page.drawText(marker, { x: left + 4, y, size, font });
      page.drawText(line, { x: left + 22, y, size, font });
      y -= size * 1.35;
    });
    y -= 3;
  };

  newPage();
  title('Contrato de arrendamiento de vivienda', 20);
  paragraph('Entre los suscritos, María Fernanda López Ruiz, identificada con cédula de ciudadanía número 1.234.567.890, quien en adelante se denominará la ARRENDADORA, y Jorge Andrés Peña Díaz, identificado con cédula 9.876.543.210, quien se denominará el ARRENDATARIO, se celebra el presente contrato.');
  title('1. Objeto', 15);
  paragraph('La ARRENDADORA entrega en arrendamiento al ARRENDATARIO el apartamento ubicado en la Calle 45 # 12-34, apartamento 502, de la ciudad de Bogotá, con todos sus servicios.');
  title('2. Canon y forma de pago', 15);
  paragraph(v2
    ? 'El canon mensual será de un millón novecientos mil pesos ($1.900.000), pagaderos dentro de los primeros cinco días de cada mes mediante transferencia a la cuenta que indique la ARRENDADORA.'
    : 'El canon mensual será de un millón ochocientos mil pesos ($1.800.000), pagaderos dentro de los primeros cinco días de cada mes mediante transferencia a la cuenta que indique la ARRENDADORA.');
  paragraph('El incumplimiento en el pago dará lugar al cobro de intereses de mora a la tasa máxima autorizada por la ley.' +
    (v2 ? '' : ' Además, la ARRENDADORA podrá dar por terminado el contrato de manera inmediata.'));
  title('Obligaciones del arrendatario', 13);
  item('•', 'Pagar el canon en las fechas acordadas.');
  item('•', 'Cuidar el inmueble y devolverlo en el mismo estado en que lo recibió, salvo el deterioro normal por el uso.');
  item('•', v2 ? 'No subarrendar ni ceder el contrato sin autorización escrita.' : 'No subarrendar el inmueble.');
  if (v2) item('•', 'Permitir las visitas de inspección con aviso previo de dos días.');

  newPage();
  title('3. Duración', 15);
  paragraph('El contrato tendrá una duración de doce (12) meses contados a partir del primero de diciembre de 2026, prorrogables automáticamente por periodos iguales.');
  title('4. Entrega del inmueble', 15);
  item('1.', 'Inventario firmado por ambas partes.');
  item('2.', 'Entrega de dos juegos de llaves.');
  item('3.', 'Lectura de los contadores de agua, luz y gas.');
  // Palabra cortada con guion al final de una línea.
  page.drawText('Las partes declaran que han leído este documento y que lo encuen-', { x: left, y, size: 11, font });
  y -= 11 * 1.35;
  page.drawText('tran conforme en todas sus partes.', { x: left, y, size: 11, font });
  y -= 11 * 2.2;
  if (v2) {
    title('5. Depósito', 15);
    paragraph('El ARRENDATARIO entrega un depósito equivalente a un canon, que se devolverá al terminar el contrato.');
  }

  // Tercera página rotada 90° (como un anexo escaneado de lado, pero con texto).
  newPage();
  page.setRotation(degrees(90));
  page.drawText('Anexo: inventario del apartamento', { x: left, y: 720, size: 16, font: bold });
  page.drawText(v2 ? 'Nevera, estufa de cuatro puestos y calentador a gas.' : 'Nevera, estufa de cuatro puestos y calentador eléctrico.',
    { x: left, y: 690, size: 11, font });

  return doc.save({ useObjectStreams: false });
}

await writeFile(join(out, 'contrato_version-1.pdf'), await contract(1));
console.log('Creado contrato_version-1.pdf');
await writeFile(join(out, 'contrato_version-2.pdf'), await contract(2));
console.log('Creado contrato_version-2.pdf');

{
  const doc = await PDFDocument.create();
  const image = await doc.embedPng(await readFile(join(out, 'hoja_original.png')));
  const page = doc.addPage([612, 792]);
  page.drawImage(image, { x: 0, y: 0, width: 612, height: 792 });
  await writeFile(join(out, 'prueba_escaneado.pdf'), await doc.save());
  console.log('Creado prueba_escaneado.pdf');
}
