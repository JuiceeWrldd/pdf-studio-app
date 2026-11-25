// Archivos de prueba adicionales en test-files/ (se generan a partir de los
// que crean los otros scripts, así que este debe ejecutarse al final).
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { degrees, PDFDocument, PDFName, PDFString, StandardFonts } from 'pdf-lib';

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

// 3) PDF con formulario rellenable: texto (una y varias líneas), casilla,
//    opciones (radio), lista desplegable, lista de varias opciones, un campo
//    de solo lectura y una segunda página rotada 90° con otro campo.
{
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const form = doc.getForm();
  const page = doc.addPage([612, 792]);
  const label = (text, y) => page.drawText(text, { x: 60, y: y + 6, size: 11, font });
  page.drawText('Formulario de prueba', { x: 60, y: 720, size: 22, font: bold });

  label('Nombre completo:', 660);
  const name = form.createTextField('topmostSubform[0].Page1[0].nombre_completo[0]');
  name.addToPage(page, { x: 200, y: 652, width: 300, height: 24 });
  // Nombre "técnico" con una descripción legible (TU), como en muchos formularios reales.
  name.acroField.dict.set(PDFName.of('TU'), PDFString.of('Nombre completo'));

  label('Cédula:', 620);
  const id = form.createTextField('cedula');
  id.setMaxLength(12);
  id.addToPage(page, { x: 200, y: 612, width: 160, height: 24 });

  label('Dirección:', 576);
  const address = form.createTextField('direccion');
  address.enableMultiline();
  address.addToPage(page, { x: 200, y: 522, width: 300, height: 60 });

  label('Acepto los términos:', 488);
  form.createCheckBox('acepto').addToPage(page, { x: 200, y: 486, width: 16, height: 16 });

  label('Tipo de persona:', 450);
  const kind = form.createRadioGroup('tipo_persona');
  kind.addOptionToPage('natural', page, { x: 200, y: 448, width: 16, height: 16 });
  page.drawText('Natural', { x: 222, y: 451, size: 11, font });
  kind.addOptionToPage('empresa', page, { x: 290, y: 448, width: 16, height: 16 });
  page.drawText('Empresa', { x: 312, y: 451, size: 11, font });

  label('Ciudad:', 410);
  const city = form.createDropdown('ciudad');
  city.addOptions(['Bogotá', 'Medellín', 'Cali', 'Barranquilla']);
  city.addToPage(page, { x: 200, y: 402, width: 180, height: 24 });

  label('Intereses:', 360);
  const interests = form.createOptionList('intereses');
  interests.addOptions(['Ahorro', 'Crédito', 'Seguros', 'Inversión']);
  interests.enableMultiselect();
  interests.addToPage(page, { x: 200, y: 290, width: 180, height: 76 });

  label('Código interno:', 250);
  const code = form.createTextField('codigo_interno');
  code.setText('ABC-123');
  code.enableReadOnly();
  code.addToPage(page, { x: 200, y: 242, width: 160, height: 24 });

  const turned = doc.addPage([612, 792]);
  turned.setRotation(degrees(90));
  // Texto y campo girados 90° para que se lean derechos al mostrar la página.
  turned.drawText('Pagina rotada 90 grados', { x: 560, y: 60, size: 18, font: bold, rotate: degrees(90) });
  turned.drawText('Observaciones:', { x: 500, y: 60, size: 11, font, rotate: degrees(90) });
  const notes = form.createTextField('observaciones');
  notes.addToPage(turned, { x: 490, y: 160, width: 400, height: 30, rotate: degrees(90) });

  form.updateFieldAppearances(font);
  await writeFile(join(out, 'prueba_formulario.pdf'), await doc.save({ useObjectStreams: false }));
  console.log('Creado prueba_formulario.pdf');
}

// 4) PDF con una entrada dañada en su tabla xref clásica (la generación en
//    blanco), como en https://github.com/Hopding/pdf-lib/issues/1802: pdf.js
//    lo muestra, pero pdf-lib no lo abre ("Failed to parse number"). Las
//    herramientas ofrecen "Reparar y continuar" (qpdf, en memoria).
{
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let n = 1; n <= 3; n++) {
    const page = doc.addPage([612, 792]);
    page.drawText(`Pagina ${n} de un PDF con la tabla xref danada`, { x: 60, y: 700, size: 18, font });
  }
  const text = Buffer.from(await doc.save({ useObjectStreams: false })).toString('latin1');
  const start = text.lastIndexOf('\nxref\n') + 1;
  const lines = text.slice(start).split('\n');
  // lines[0] = "xref", lines[1] = "0 N", lines[2] = entrada 0; se daña la entrada 1:
  // "0000000015 00000 n " -> "0000000015       n " (mismo largo, así el resto sigue en su lugar).
  if (!/^\d{10} \d{5} n/.test(lines[3])) throw new Error('No se encontró la tabla xref esperada');
  lines[3] = `${lines[3].slice(0, 11)}     ${lines[3].slice(16)}`;
  await writeFile(join(out, 'prueba_xref-danada.pdf'), Buffer.from(text.slice(0, start) + lines.join('\n'), 'latin1'));
  console.log('Creado prueba_xref-danada.pdf');
}
