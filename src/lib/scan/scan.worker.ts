// Worker que procesa las fotos de documentos sin congelar la pantalla.
// Recibe y devuelve píxeles; no tiene acceso a la red ni guarda nada.

import { createHandler, type ScanRequest, type ScanResponse } from './engine';

const handle = createHandler();

self.onmessage = (event: MessageEvent<{ id: number; request: ScanRequest }>) => {
  const { id, request } = event.data;
  let response: ScanResponse;
  try {
    response = handle(request);
  } catch {
    response = { kind: 'error' };
  }
  const transfer = response.kind === 'pixels' ? [response.pixels.data.buffer as ArrayBuffer] : [];
  (self as unknown as Worker).postMessage({ id, response }, transfer);
};
