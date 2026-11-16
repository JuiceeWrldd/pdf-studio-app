// Escribe los elementos del editor en un documento de pdf-lib.

import type { PDFDocument } from 'pdf-lib';
import { embedFonts, visualSize } from '../lib/text-marks';
import type { EditorElement, ElementKind, ExportContext } from './types';

export async function exportElements(
  doc: PDFDocument,
  elements: readonly EditorElement[],
  kinds: ElementKind[],
  onProgress?: (fraction: number) => void,
): Promise<void> {
  const byType = new Map(kinds.map((kind) => [kind.type, kind]));
  const pages = doc.getPages();
  for (let i = 0; i < elements.length; i++) {
    const element = elements[i];
    const kind = byType.get(element.type);
    const page = pages[element.page - 1];
    if (kind && page) {
      const context: ExportContext = {
        doc,
        page,
        pageBox: visualSize(page),
        fonts: (family) => embedFonts(doc, true, family),
      };
      await kind.export(element, context);
    }
    onProgress?.((i + 1) / elements.length);
  }
}
