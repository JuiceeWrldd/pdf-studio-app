// Worker que calcula las diferencias entre dos documentos sin congelar la
// pantalla. Solo recibe números (una lista por documento); no usa la red.

import { diffWords, type DiffResult } from './diff';

self.onmessage = (event: MessageEvent<{ a: Int32Array; b: Int32Array }>) => {
  let result: DiffResult | null;
  try {
    result = diffWords(event.data.a, event.data.b);
  } catch {
    result = null;
  }
  (self as unknown as Worker).postMessage(result);
};
