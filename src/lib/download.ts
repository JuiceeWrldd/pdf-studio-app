// Descargas locales: el archivo se crea en memoria y el navegador lo guarda
// directamente en el computador. No pasa por ningún servidor.

import JSZip from 'jszip';

export interface OutputFile {
  name: string;
  data: Uint8Array<ArrayBuffer> | Blob;
}

/** Nombre sin extensión y sin caracteres problemáticos. */
export function baseName(fileName: string): string {
  const withoutExt = fileName.replace(/\.[^./\\]+$/, '');
  const clean = withoutExt.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').trim();
  return clean || 'documento';
}

/** Ejemplo: outputName('contrato.pdf', 'unido', 'pdf') → 'contrato_unido.pdf' */
export function outputName(original: string, suffix: string, ext: string): string {
  return `${baseName(original)}_${suffix}.${ext}`;
}

export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.style.display = 'none';
  document.body.append(link);
  link.click();
  link.remove();
  // Regla de privacidad 5: liberar la memoria después de cada descarga.
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function downloadBytes(bytes: Uint8Array<ArrayBuffer>, fileName: string, mime = 'application/pdf'): void {
  downloadBlob(new Blob([bytes], { type: mime }), fileName);
}

/** Evita nombres repetidos dentro del .zip agregando (2), (3)… */
function uniqueNames(files: OutputFile[]): OutputFile[] {
  const seen = new Map<string, number>();
  return files.map((file) => {
    const key = file.name.toLowerCase();
    const count = (seen.get(key) ?? 0) + 1;
    seen.set(key, count);
    if (count === 1) return file;
    const dot = file.name.lastIndexOf('.');
    const name = dot > 0 ? `${file.name.slice(0, dot)} (${count})${file.name.slice(dot)}` : `${file.name} (${count})`;
    return { ...file, name };
  });
}

/** Empaqueta varios archivos en un solo .zip y lo descarga. */
export async function downloadZip(
  files: OutputFile[],
  zipName: string,
  onProgress?: (fraction: number) => void,
): Promise<void> {
  const zip = new JSZip();
  for (const file of uniqueNames(files)) zip.file(file.name, file.data);
  // STORE (sin comprimir): PDF e imágenes ya vienen comprimidos y así es mucho más rápido.
  const blob = await zip.generateAsync({ type: 'blob', compression: 'STORE' }, (meta) =>
    onProgress?.(meta.percent / 100),
  );
  downloadBlob(blob, zipName);
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(kb < 10 ? 1 : 0)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(mb < 10 ? 2 : 1)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}
