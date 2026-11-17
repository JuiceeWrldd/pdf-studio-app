// Formularios PDF (AcroForm) con pdf-lib: leer los campos de un PDF, con su
// posición en la página tal como se ve, y escribir los valores.

import {
  PDFCheckBox,
  PDFDropdown,
  PDFName,
  PDFOptionList,
  PDFRadioGroup,
  PDFRef,
  PDFString,
  PDFHexString,
  PDFTextField,
  type PDFDocument,
  type PDFField,
  type PDFFont,
  type PDFWidgetAnnotation,
} from 'pdf-lib';
import { FriendlyError } from './errors';
import { pdfToVisual } from './text-marks';

export type FieldKind = 'text' | 'checkbox' | 'radio' | 'dropdown' | 'list';

/** Valor de un campo: texto, casilla marcada o no, u opciones elegidas. */
export type FieldValue = string | boolean | string[];

export interface FieldWidget {
  /** Página (desde 1). */
  page: number;
  /** Recuadro en coordenadas visuales de la página (puntos, Y hacia abajo). */
  x: number;
  y: number;
  w: number;
  h: number;
  /** En las opciones (radio): el valor que elige este botón. */
  option?: string;
}

export interface FormField {
  /** Nombre completo del campo dentro del PDF (único). */
  name: string;
  /** Nombre para mostrar: la descripción del campo o la última parte del nombre. */
  label: string;
  kind: FieldKind;
  readOnly: boolean;
  required: boolean;
  multiline: boolean;
  maxLength?: number;
  /** Opciones de listas y radios. */
  options: string[];
  /** Lista que permite elegir varias opciones. */
  multiselect: boolean;
  /** Lista desplegable en la que también se puede escribir. */
  editable: boolean;
  value: FieldValue;
  widgets: FieldWidget[];
}

export interface ReadForm {
  fields: FormField[];
  /** Campos que la app no sabe llenar (botones, firmas digitales). */
  skipped: number;
  /** El PDF trae además un formulario XFA (formato antiguo de Adobe). */
  hasXfa: boolean;
}

/** "topmostSubform[0].Page1[0].nombre_completo[0]" → "Nombre completo". */
function prettyName(name: string): string {
  const last = name.split('.').pop() ?? name;
  const clean = last.replace(/\[\d+\]/g, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  return clean ? clean.charAt(0).toUpperCase() + clean.slice(1) : name;
}

function description(field: PDFField): string | undefined {
  const tu = field.acroField.dict.lookup(PDFName.of('TU'));
  if (tu instanceof PDFString || tu instanceof PDFHexString) {
    const text = tu.decodeText().trim();
    if (text) return text;
  }
  return undefined;
}

function kindOf(field: PDFField): FieldKind | null {
  if (field instanceof PDFTextField) return 'text';
  if (field instanceof PDFCheckBox) return 'checkbox';
  if (field instanceof PDFRadioGroup) return 'radio';
  if (field instanceof PDFDropdown) return 'dropdown';
  if (field instanceof PDFOptionList) return 'list';
  return null;
}

/** Busca en qué página está cada recuadro de un campo. */
function pageIndexer(doc: PDFDocument): (widget: PDFWidgetAnnotation, ref: PDFRef | undefined) => number {
  const pages = doc.getPages();
  const byPageRef = new Map(pages.map((page, index) => [page.ref.toString(), index]));
  const byAnnot = new Map<string, number>();
  pages.forEach((page, index) => {
    const annots = page.node.Annots();
    if (!annots) return;
    for (let i = 0; i < annots.size(); i++) {
      const item = annots.get(i);
      if (item instanceof PDFRef) byAnnot.set(item.toString(), index);
    }
  });
  return (widget, ref) => {
    const p = widget.P();
    if (p instanceof PDFRef && byPageRef.has(p.toString())) return byPageRef.get(p.toString())!;
    if (ref && byAnnot.has(ref.toString())) return byAnnot.get(ref.toString())!;
    return -1;
  };
}

export function readForm(doc: PDFDocument): ReadForm {
  let form;
  try {
    form = doc.getForm();
  } catch {
    throw new FriendlyError('No se pudo leer el formulario de este PDF. Puede estar dañado.');
  }
  const pages = doc.getPages();
  const pageOf = pageIndexer(doc);
  // Referencia de cada recuadro (widget) para encontrarlo en la lista de anotaciones de su página.
  const refOf = new Map<PDFWidgetAnnotation['dict'], PDFRef>();
  for (const [ref, object] of doc.context.enumerateIndirectObjects()) refOf.set(object as PDFWidgetAnnotation['dict'], ref);

  const fields: FormField[] = [];
  let skipped = 0;
  for (const field of form.getFields()) {
    const kind = kindOf(field);
    if (!kind) {
      skipped++;
      continue;
    }
    const widgets = field.acroField.getWidgets();
    // Opción que elige cada botón redondo. Si el campo trae una lista de
    // opciones (/Opt), los botones usan números internos ("0", "1"…) y su
    // opción es la de la misma posición en esa lista.
    const radioOptions = field instanceof PDFRadioGroup ? field.getOptions() : [];
    const onValues = field instanceof PDFRadioGroup ? field.acroField.getOnValues().map((value) => value.decodeText()) : [];
    const optionAt = (index: number) =>
      radioOptions.length === widgets.length ? radioOptions[index] : onValues[index];
    const placed: FieldWidget[] = [];
    widgets.forEach((widget, index) => {
      const pageIndex = pageOf(widget, refOf.get(widget.dict));
      if (pageIndex < 0) return;
      const page = pages[pageIndex];
      const r = widget.getRectangle();
      const a = pdfToVisual(page, r.x, r.y);
      const b = pdfToVisual(page, r.x + r.width, r.y + r.height);
      const box: FieldWidget = {
        page: pageIndex + 1,
        x: Math.min(a.x, b.x),
        y: Math.min(a.y, b.y),
        w: Math.abs(b.x - a.x),
        h: Math.abs(b.y - a.y),
      };
      if (field instanceof PDFRadioGroup) box.option = optionAt(index);
      placed.push(box);
    });
    // Un campo sin ningún recuadro visible no se puede llenar a la vista: se omite.
    if (placed.length === 0) {
      skipped++;
      continue;
    }

    let value: FieldValue = '';
    let options: string[] = [];
    let multiline = false;
    let maxLength: number | undefined;
    let multiselect = false;
    let editable = false;
    if (field instanceof PDFTextField) {
      value = field.getText() ?? '';
      multiline = field.isMultiline();
      maxLength = field.getMaxLength();
    } else if (field instanceof PDFCheckBox) {
      value = field.isChecked();
    } else if (field instanceof PDFRadioGroup) {
      options = field.getOptions();
      value = field.getSelected() ?? '';
    } else if (field instanceof PDFDropdown) {
      options = field.getOptions();
      value = field.getSelected()[0] ?? '';
      editable = field.isEditable();
    } else if (field instanceof PDFOptionList) {
      options = field.getOptions();
      value = field.getSelected();
      multiselect = field.isMultiselect();
    }
    fields.push({
      name: field.getName(),
      label: description(field) ?? prettyName(field.getName()),
      kind,
      readOnly: field.isReadOnly(),
      required: field.isRequired(),
      multiline,
      maxLength,
      options,
      multiselect,
      editable,
      value,
      widgets: placed,
    });
  }
  // En el orden en que aparecen: por página, de arriba abajo y de izquierda a derecha.
  const first = (field: FormField) => field.widgets[0];
  fields.sort((a, b) => first(a).page - first(b).page || first(a).y - first(b).y || first(a).x - first(b).x);
  return { fields, skipped, hasXfa: form.hasXFA() };
}

/**
 * Los campos de varias líneas con tamaño de letra automático (o con un tamaño
 * exagerado, que es lo que guarda pdf-lib cuando crea un formulario) salen con
 * la letra enorme y cortada. Se les pone un tamaño fijo que cabe: unas 11 pt,
 * o menos si el campo es bajito.
 */
function fixMultilineSize(field: PDFTextField): void {
  if (!field.isMultiline()) return;
  const da = field.acroField.getDefaultAppearance() ?? '';
  const size = Number(/([\d.]+)\s+Tf/.exec(da)?.[1] ?? 0);
  if (size > 0 && size <= 14) return;
  // El lado más corto del recuadro (en un campo girado 90°, el alto del texto es el ancho del recuadro).
  const sides = field.acroField.getWidgets().map((widget) => {
    const rect = widget.getRectangle();
    return Math.min(Math.abs(rect.width), Math.abs(rect.height));
  });
  const lowest = Math.min(...sides);
  field.setFontSize(Math.max(6, Math.min(11, Math.floor(lowest / 1.4))));
}

/**
 * Dibuja cómo se ven los campos. Primero con la fuente estándar del PDF
 * (Helvetica, que trae tildes, ñ, ¿ y ¡ y no agrega peso). Si algún texto
 * tiene un carácter que esa fuente no tiene, se usa `fallback`: una fuente
 * incrustada completa.
 */
export async function updateAppearances(doc: PDFDocument, fallback: () => Promise<PDFFont>): Promise<void> {
  const form = doc.getForm();
  try {
    form.updateFieldAppearances();
  } catch {
    form.updateFieldAppearances(await fallback());
  }
}

/**
 * Escribe los valores en el formulario. Con `flatten`, los campos se vuelven
 * parte fija de la página.
 */
export async function writeForm(
  doc: PDFDocument,
  values: Map<string, FieldValue>,
  fallbackFont: () => Promise<PDFFont>,
  flatten: boolean,
): Promise<void> {
  const form = doc.getForm();
  for (const [name, value] of values) {
    const field = form.getFieldMaybe(name);
    if (!field || field.isReadOnly()) continue;
    if (field instanceof PDFTextField && typeof value === 'string') {
      const max = field.getMaxLength();
      field.setText(max !== undefined ? value.slice(0, max) : value);
      fixMultilineSize(field);
    } else if (field instanceof PDFCheckBox && typeof value === 'boolean') {
      if (value) field.check();
      else field.uncheck();
    } else if (field instanceof PDFRadioGroup && typeof value === 'string') {
      if (value) field.select(value);
      else field.clear();
    } else if (field instanceof PDFDropdown && typeof value === 'string') {
      if (value) field.select(value);
      else field.clear();
    } else if (field instanceof PDFOptionList && Array.isArray(value)) {
      if (value.length) field.select(value);
      else field.clear();
    }
  }
  // Si el PDF trae también un formulario XFA, los lectores podrían mostrar
  // ese en vez del que se llenó: se quita.
  if (form.hasXFA()) form.deleteXFA();
  await updateAppearances(doc, fallbackFont);
  if (flatten) form.flatten({ updateFieldAppearances: false });
}
