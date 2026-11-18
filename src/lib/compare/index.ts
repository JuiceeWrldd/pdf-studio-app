// Comparar dos textos palabra por palabra. El cálculo corre en un worker de la
// app; si el navegador no lo permite, en la página.

import { diffWords, type Change, type DiffResult } from './diff';

export type { Change, DiffResult };

/** Forma de comparar las palabras: ignora la forma Unicode de las tildes. */
function normalize(word: string): string {
  return word.normalize('NFC');
}

/** Convierte las palabras de ambos documentos en números (misma palabra, mismo número). */
export function encodeWords(a: string[], b: string[]): { a: Int32Array; b: Int32Array } {
  const ids = new Map<string, number>();
  const encode = (words: string[]) => {
    const out = new Int32Array(words.length);
    words.forEach((word, i) => {
      const key = normalize(word);
      let id = ids.get(key);
      if (id === undefined) {
        id = ids.size;
        ids.set(key, id);
      }
      out[i] = id;
    });
    return out;
  };
  return { a: encode(a), b: encode(b) };
}

function runInWorker(a: Int32Array, b: Int32Array): Promise<DiffResult | null> {
  return new Promise((resolve) => {
    let worker: Worker;
    try {
      worker = new Worker(new URL('./diff.worker.ts', import.meta.url), { type: 'module' });
    } catch {
      resolve(null);
      return;
    }
    worker.onmessage = (event: MessageEvent<DiffResult | null>) => {
      worker.terminate();
      resolve(event.data);
    };
    // A propósito no se registra el detalle del error (regla de privacidad).
    worker.onerror = (event) => {
      event.preventDefault();
      worker.terminate();
      resolve(null);
    };
    worker.postMessage({ a, b }, [a.buffer, b.buffer]);
  });
}

export async function compareWords(a: string[], b: string[]): Promise<DiffResult> {
  const encoded = encodeWords(a, b);
  const fromWorker = await runInWorker(encoded.a.slice(), encoded.b.slice());
  return fromWorker ?? diffWords(encoded.a, encoded.b);
}
