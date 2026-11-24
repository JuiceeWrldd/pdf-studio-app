// Proteger PDF: le pone contraseña a un PDF (cifrado AES de 256 bits) con qpdf.
//
// Privacidad: las contraseñas solo existen en los campos y en la memoria
// mientras se cifra. No se guardan, no se escriben en la consola ni aparecen
// en ningún mensaje. Los campos se vacían al terminar.

import { formatSize, outputName } from '../../lib/download';
import { deliver, shareButton } from '../../ui/chain';
import { FriendlyError } from '../../lib/errors';
import { openForEdit, savePdf, type LoadedPdf } from '../../lib/pdf';
import { ensureAvailable, QPDF_INPUT, QPDF_OUTPUT, runQpdf } from '../../lib/qpdf';
import { checkbox } from '../../ui/controls';
import { h, icon, notice } from '../../ui/dom';
import { icons } from '../../ui/icons';
import { passwordField } from '../../ui/password-field';
import { createPdfLoader } from '../../ui/pdf-loader';
import { createProgress } from '../../ui/progress';
import { createTaskRunner, pagesLabel } from '../../ui/task';

const MIN_LENGTH = 6;

export function mountProtect(root: HTMLElement): () => void {
  let pdf: LoadedPdf | undefined;

  const messages = h('div', { class: 'messages' });
  const progress = createProgress();
  const fileBar = h('p', { class: 'summary' });

  const strength = h('p', { class: 'hint' });
  const password = passwordField('Contraseña para abrir el PDF', undefined, updateStrength);
  const repeat = passwordField('Repite la contraseña');
  const owner = passwordField(
    'Contraseña de permisos (distinta de la anterior)',
    'Solo quien tenga esta segunda contraseña podrá quitar las restricciones.',
  );
  const restrict = checkbox(
    'Además, no permitir imprimir, copiar texto ni modificar',
    'Los programas lectores de PDF respetan estas restricciones, pero no son una barrera fuerte: lo que de verdad protege el archivo es la contraseña para abrirlo.',
    (checked) => {
      owner.element.hidden = !checked;
    },
  );
  owner.element.hidden = true;

  const options = h('section', { class: 'panel' },
    h('h2', { class: 'panel-title', text: 'Elige la contraseña' }),
    password.element,
    strength,
    repeat.element,
    restrict.element,
    owner.element,
    notice('warn', 'Si olvidas la contraseña, no hay forma de recuperar el archivo. Anótala en un lugar seguro y conserva también el PDF original si lo necesitas.'),
  );

  const mainButton = h('button', { class: 'btn btn-primary btn-large', attrs: { type: 'button' } },
    icon(icons.lock), 'Proteger PDF');
  const results = h('div', { class: 'results' }, fileBar, options, h('div', { class: 'actions' }, mainButton, shareButton(mainButton)));
  results.hidden = true;

  const loader = createPdfLoader({
    multiple: false,
    title: 'Arrastra aquí el PDF al que quieres ponerle contraseña',
    messages,
    progress,
    onLoaded: ([loaded]) => {
      pdf = loaded;
      loader.element.hidden = true;
      results.hidden = false;
      fileBar.textContent = `${pdf.name} · ${pagesLabel(pdf.pageCount)} · ${formatSize(pdf.size)}`;
      updateStrength();
      password.input.focus();
    },
  });

  root.append(messages, loader.element, results, progress.element);
  const run = createTaskRunner(messages, progress, () => [mainButton]);

  function updateStrength(): void {
    const length = password.value.length;
    strength.textContent =
      length === 0
        ? `Usa al menos ${MIN_LENGTH} caracteres. Mientras más larga, más segura: una frase de varias palabras funciona muy bien.`
        : length < MIN_LENGTH
          ? `Muy corta: faltan ${MIN_LENGTH - length} ${MIN_LENGTH - length === 1 ? 'carácter' : 'caracteres'}.`
          : length < 10
            ? 'Aceptable. Con 10 caracteres o más queda mejor protegido.'
            : 'Buena longitud.';
  }

  /** Revisa los campos. Devuelve true si todo está bien. */
  function validate(): boolean {
    if (password.value.length < MIN_LENGTH) {
      password.setError(`La contraseña debe tener al menos ${MIN_LENGTH} caracteres.`);
      password.input.focus();
      return false;
    }
    if (repeat.value !== password.value) {
      repeat.setError('Las dos contraseñas no coinciden. Escríbelas de nuevo.');
      repeat.input.focus();
      return false;
    }
    if (restrict.checked) {
      if (owner.value.length < MIN_LENGTH) {
        owner.setError(`La contraseña de permisos debe tener al menos ${MIN_LENGTH} caracteres.`);
        owner.input.focus();
        return false;
      }
      if (owner.value === password.value) {
        owner.setError('La contraseña de permisos debe ser distinta de la contraseña para abrir.');
        owner.input.focus();
        return false;
      }
    }
    return true;
  }

  mainButton.addEventListener('click', () => {
    if (!pdf || !validate()) return;
    const current = pdf;
    const restricted = restrict.checked;

    void run('Protegiendo el PDF', async (report) => {
      // Primero se limpia el archivo (sin autor ni fechas originales).
      const clean = await savePdf(await openForEdit(current.bytes));
      report(0.3);

      const userPassword = password.value;
      // Sin restricciones, la misma contraseña da acceso completo.
      const ownerPassword = restricted ? owner.value : userPassword;
      const encrypted = await runQpdf(clean, [
        '--encrypt',
        userPassword,
        ownerPassword,
        '256',
        ...(restricted ? ['--print=none', '--modify=none', '--extract=n'] : []),
        '--',
        QPDF_INPUT,
        QPDF_OUTPUT,
      ]);
      ensureAvailable(encrypted);
      if (encrypted.status !== 'ok') {
        throw new FriendlyError('No se pudo proteger este PDF. Inténtalo de nuevo o prueba con otro archivo.');
      }
      report(0.7);

      // Comprobación: el archivo protegido debe abrir con la contraseña elegida.
      const check = await runQpdf(encrypted.bytes, [`--password=${userPassword}`, '--decrypt', QPDF_INPUT, QPDF_OUTPUT]);
      if (check.status !== 'ok') {
        throw new FriendlyError('El archivo protegido no pasó la comprobación, así que no se descargó. Inténtalo de nuevo.');
      }
      report(1);

      const name = outputName(current.name, 'protegido', 'pdf');
      deliver(encrypted.bytes, name);
      // Las contraseñas se borran de la pantalla en cuanto termina.
      password.clear();
      repeat.clear();
      owner.clear();
      updateStrength();
      return `Listo: se descargó "${name}" protegido con contraseña (${formatSize(encrypted.bytes.length)}). Se comprobó que abre con la contraseña que elegiste. Sin ella no se puede abrir: guárdala en un lugar seguro.`;
    });
  });

  return () => {
    password.clear();
    repeat.clear();
    owner.clear();
    pdf?.destroy();
    pdf = undefined;
  };
}
