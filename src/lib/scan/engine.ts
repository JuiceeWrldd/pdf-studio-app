// Pedidos que entiende el procesador de fotos. La misma función `handle`
// corre dentro del worker (lo normal) o en la página si el navegador no
// permite el worker. Solo maneja píxeles en memoria: nada se guarda.

import { detectCard, detectDocument, processScan, type Pixels, type Quad, type ScanSettings } from './ops';

export type ScanRequest =
  /** Guarda en memoria la versión reducida de una foto (para la vista previa). */
  | { kind: 'source'; key: string; pixels: Pixels }
  | { kind: 'drop'; key: string }
  /** Busca los bordes: de una hoja (por defecto) o de una tarjeta. */
  | { kind: 'detect'; key: string; target?: 'sheet' | 'card' }
  | { kind: 'preview'; key: string; settings: ScanSettings; maxSide: number }
  /** Proceso a resolución completa: la foto viene en el pedido y no se guarda. */
  | { kind: 'render'; pixels: Pixels; settings: ScanSettings; maxSide: number };

export type ScanResponse =
  | { kind: 'done' }
  | { kind: 'corners'; corners: Quad | null }
  | { kind: 'pixels'; pixels: Pixels }
  | { kind: 'error' };

export function createHandler(): (request: ScanRequest) => ScanResponse {
  const sources = new Map<string, Pixels>();
  return (request) => {
    switch (request.kind) {
      case 'source':
        sources.set(request.key, request.pixels);
        return { kind: 'done' };
      case 'drop':
        sources.delete(request.key);
        return { kind: 'done' };
      case 'detect': {
        const source = sources.get(request.key);
        if (!source) return { kind: 'error' };
        return { kind: 'corners', corners: request.target === 'card' ? detectCard(source) : detectDocument(source) };
      }
      case 'preview': {
        const source = sources.get(request.key);
        if (!source) return { kind: 'error' };
        return { kind: 'pixels', pixels: processScan(source, request.settings, request.maxSide) };
      }
      case 'render':
        return { kind: 'pixels', pixels: processScan(request.pixels, request.settings, request.maxSide) };
    }
  };
}
