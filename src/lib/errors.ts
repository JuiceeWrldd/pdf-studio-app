// Traduce errores técnicos a mensajes amables en español.

export class FriendlyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FriendlyError';
  }
}

export const MSG_PASSWORD =
  'Este PDF está protegido con contraseña y no se pudo abrir. Inténtalo de nuevo y escribe la contraseña cuando se pida.';
export const MSG_DAMAGED =
  'No se pudo leer este archivo. Parece estar dañado o no es un PDF válido.';
export const MSG_MEMORY =
  'El archivo es demasiado grande para la memoria disponible. Cierra otras pestañas e inténtalo de nuevo.';

export function friendlyMessage(error: unknown, fileName?: string): string {
  const prefix = fileName ? `"${fileName}": ` : '';
  if (error instanceof FriendlyError) return prefix + error.message;

  const name = (error as { name?: string })?.name ?? '';
  const ctor = (error as object)?.constructor?.name ?? '';
  const message = String((error as { message?: string })?.message ?? error ?? '');
  const all = `${name} ${ctor} ${message}`.toLowerCase();

  if (all.includes('password') || all.includes('encrypted')) return prefix + MSG_PASSWORD;
  if (
    all.includes('invalidpdf') ||
    all.includes('invalid pdf') ||
    all.includes('failed to parse') ||
    all.includes('no pdf header') ||
    all.includes('missingpdf') ||
    all.includes('formaterror') ||
    all.includes('empty') ||
    all.includes('zero bytes')
  ) {
    return prefix + MSG_DAMAGED;
  }
  if (all.includes('out of memory') || all.includes('allocation') || name === 'RangeError') {
    return prefix + MSG_MEMORY;
  }
  return prefix + 'Ocurrió un problema inesperado al procesar el archivo. Inténtalo de nuevo o prueba con otro archivo.';
}
