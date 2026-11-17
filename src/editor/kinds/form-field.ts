// Campos de formulario para "Crear formularios": texto, casilla, opción
// (botón redondo) y lista desplegable. En el editor son recuadros con su
// nombre; al exportar se convierten en campos rellenables reales del PDF
// (AcroForm), también en páginas rotadas.

import { rgb, PDFRadioGroup, type PDFField, type PDFPage } from 'pdf-lib';
import { visualToPdf } from '../../lib/text-marks';
import { pageTurn } from '../pdf-geometry';
import type { EditorElement, ElementKind, ElementView } from '../types';

export type FieldType = 'field-text' | 'field-check' | 'field-radio' | 'field-dropdown';

export interface FormFieldElement extends EditorElement {
  type: FieldType;
  w: number;
  h: number;
  /** Nombre del campo (en las opciones, el nombre del grupo). */
  name: string;
  /** Opción (botón redondo): el valor que elige este botón dentro del grupo. */
  value?: string;
  /** Lista desplegable: sus opciones. */
  options?: string[];
  /** Texto: permite varias líneas. */
  multiline?: boolean;
}

const BORDER = rgb(0.42, 0.47, 0.55);

/** Recuadro del campo en coordenadas del PDF. */
function pdfRect(page: PDFPage, box: FormFieldElement) {
  const a = visualToPdf(page, box.x, box.y);
  const b = visualToPdf(page, box.x + box.w, box.y + box.h);
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(b.x - a.x), height: Math.abs(b.y - a.y) };
}

/**
 * pdf-lib agranda y corre un poco el recuadro según el grosor del borde, y
 * no sabe de páginas rotadas. Después de agregarlo se le pone el recuadro
 * exacto y el giro de la página, para que el campo se vea derecho.
 */
function fixLastWidget(field: PDFField, page: PDFPage, box: FormFieldElement): void {
  const widgets = field.acroField.getWidgets();
  const widget = widgets[widgets.length - 1];
  widget.setRectangle(pdfRect(page, box));
  widget.getOrCreateAppearanceCharacteristics().setRotation(pageTurn(page));
}

function createView(host: HTMLElement): ElementView {
  const node = document.createElement('div');
  node.className = 'ed-field';
  const mark = document.createElement('span');
  mark.className = 'ed-field-mark';
  const label = document.createElement('span');
  label.className = 'ed-field-label';
  node.append(mark, label);
  host.append(node);
  return {
    update(next, scale) {
      const field = next as FormFieldElement;
      node.dataset.kind = field.type;
      mark.textContent = field.type === 'field-dropdown' ? '▾' : '';
      label.textContent = field.type === 'field-radio' ? `${field.name}: ${field.value ?? ''}` : field.name;
      node.style.fontSize = `${Math.max(9, Math.min(13, field.h * scale * 0.45))}px`;
    },
  };
}

/** Tamaño de letra de un campo de texto: que quepa en su alto. */
function textSize(box: FormFieldElement, turned: boolean): number {
  const side = turned ? box.w : box.h;
  return box.multiline ? Math.max(6, Math.min(11, Math.floor(side / 1.4))) : Math.max(6, Math.min(12, Math.round(side * 0.6)));
}

const common = {
  handles: 'corners' as const,
  minSize: 8,
  createView: (_element: FormFieldElement, host: HTMLElement) => createView(host),
};

export const textFieldKind: ElementKind<FormFieldElement> = {
  ...common,
  type: 'field-text',
  async export(box, { doc, page }) {
    const field = doc.getForm().createTextField(box.name);
    if (box.multiline) field.enableMultiline();
    field.addToPage(page, { ...pdfRect(page, box), borderWidth: 1, borderColor: BORDER });
    field.setFontSize(textSize(box, pageTurn(page) % 180 !== 0));
    fixLastWidget(field, page, box);
  },
};

export const checkFieldKind: ElementKind<FormFieldElement> = {
  ...common,
  type: 'field-check',
  keepRatio: true,
  async export(box, { doc, page }) {
    const field = doc.getForm().createCheckBox(box.name);
    field.addToPage(page, { ...pdfRect(page, box), borderWidth: 1, borderColor: BORDER });
    fixLastWidget(field, page, box);
  },
};

export const radioFieldKind: ElementKind<FormFieldElement> = {
  ...common,
  type: 'field-radio',
  keepRatio: true,
  async export(box, { doc, page }) {
    // Todos los botones con el mismo nombre de grupo forman una sola pregunta.
    const form = doc.getForm();
    const existing = form.getFieldMaybe(box.name);
    const group = existing instanceof PDFRadioGroup ? existing : form.createRadioGroup(box.name);
    group.addOptionToPage(box.value ?? 'opcion', page, { ...pdfRect(page, box), borderWidth: 1, borderColor: BORDER });
    fixLastWidget(group, page, box);
  },
};

export const dropdownFieldKind: ElementKind<FormFieldElement> = {
  ...common,
  type: 'field-dropdown',
  async export(box, { doc, page }) {
    const field = doc.getForm().createDropdown(box.name);
    field.addOptions(box.options ?? []);
    field.addToPage(page, { ...pdfRect(page, box), borderWidth: 1, borderColor: BORDER });
    field.setFontSize(textSize({ ...box, multiline: false }, pageTurn(page) % 180 !== 0));
    fixLastWidget(field, page, box);
  },
};

export const FORM_FIELD_KINDS = [textFieldKind, checkFieldKind, radioFieldKind, dropdownFieldKind] as ElementKind[];
