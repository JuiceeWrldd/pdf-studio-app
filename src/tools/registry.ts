// Lista de herramientas de la app, agrupadas en secciones. Cada herramienta
// vive en su propia carpeta dentro de src/tools/ y su código se carga solo
// cuando se abre (import dinámico): la pantalla de inicio no lo necesita.
//
// Los íconos son de Lucide (licencia ISC), instalados con npm y empaquetados
// dentro de la app: no se descarga nada de internet.

import {
  Camera,
  ClipboardPen,
  Combine,
  Crop,
  EyeOff,
  FileDiff,
  FileImage,
  FilePenLine,
  FileText,
  Hash,
  IdCard,
  Images,
  LayoutGrid,
  LockKeyhole,
  Scissors,
  Shrink,
  Signature,
  SquarePlus,
  Stamp,
  WandSparkles,
  Wrench,
  type IconNode,
} from 'lucide';

/** Limpieza opcional al salir de la herramienta (liberar memoria). */
export type Cleanup = () => void;

/** Dibuja la herramienta dentro de `root`. */
export type Mount = (root: HTMLElement) => Cleanup | void;

export type SectionId = 'organizar' | 'optimizar' | 'convertir' | 'editar' | 'seguridad';

export interface Section {
  id: SectionId;
  title: string;
  description: string;
}

/** Secciones del inicio, en el orden en que se muestran. Su color está en styles.css. */
export const sections: Section[] = [
  { id: 'organizar', title: 'Organizar', description: 'Junta, separa y ordena tus documentos.' },
  { id: 'optimizar', title: 'Optimizar', description: 'Reduce el peso o repara un archivo.' },
  { id: 'convertir', title: 'Convertir', description: 'Pasa de fotos a PDF y de PDF a otros formatos.' },
  { id: 'editar', title: 'Editar', description: 'Escribe, firma y completa tus documentos.' },
  { id: 'seguridad', title: 'Seguridad', description: 'Protege tus archivos y oculta datos sensibles.' },
];

export interface Tool {
  id: string;
  section: SectionId;
  title: string;
  description: string;
  icon: IconNode;
  /** Palabras extra para el buscador (sinónimos que la gente suele escribir). */
  keywords: string;
  /**
   * Carga el código de la herramienta (solo al abrirla: cada una es un archivo
   * aparte) y devuelve la función que la dibuja. Si falta, se muestra "Próximamente".
   */
  load?: () => Promise<Mount>;
  /**
   * Qué recibe de otra herramienta ("Usar en otra herramienta"): un PDF o
   * varios. Sin este campo, no aparece en la lista de herramientas a elegir.
   */
  input?: 'pdf' | 'pdfs' | 'images';
  /** Cómo queda el archivo después de esta herramienta, para el recorrido ("Datos tapados"). */
  step?: string;
}

export const tools: Tool[] = [
  // --- Organizar ---
  {
    id: 'merge', section: 'organizar', title: 'Unir PDF', icon: Combine, load: () => import('./merge').then((m) => m.mountMerge),
    description: 'Junta varios PDF en uno solo, en el orden que quieras.',
    keywords: 'juntar combinar pegar fusionar agrupar',
    input: 'pdfs',
    step: 'Unido',
  },
  {
    id: 'split', section: 'organizar', title: 'Separar PDF', icon: Scissors, load: () => import('./split').then((m) => m.mountSplit),
    description: 'Extrae páginas o divide un PDF en varios archivos.',
    keywords: 'dividir extraer partir cortar sacar paginas rangos',
    input: 'pdf',
    step: 'Separado',
  },
  {
    id: 'organize', section: 'organizar', title: 'Organizar páginas', icon: LayoutGrid, load: () => import('./organize').then((m) => m.mountOrganize),
    description: 'Rota, reordena y elimina páginas.',
    keywords: 'rotar girar voltear reordenar ordenar eliminar borrar quitar mover',
    input: 'pdf',
    step: 'Organizado',
  },
  {
    id: 'compare', section: 'organizar', title: 'Comparar PDF', icon: FileDiff, load: () => import('./compare').then((m) => m.mountCompare),
    description: 'Mira dos PDF lado a lado y encuentra las diferencias de texto.',
    keywords: 'diferencias cambios versiones revisar lado a lado',
    input: 'pdf',
  },

  // --- Optimizar ---
  {
    id: 'compress', section: 'optimizar', title: 'Comprimir PDF', icon: Shrink, load: () => import('./compress').then((m) => m.mountCompress),
    description: 'Reduce el peso de un PDF para enviarlo más fácil.',
    keywords: 'reducir peso tamaño liviano achicar pesa mucho correo',
    input: 'pdf',
    step: 'Comprimido',
  },
  {
    id: 'repair', section: 'optimizar', title: 'Reparar PDF', icon: Wrench, load: () => import('./repair').then((m) => m.mountRepair),
    description: 'Intenta arreglar un PDF dañado o que no abre.',
    keywords: 'arreglar dañado corrupto no abre recuperar error',
    input: 'pdf',
    step: 'Reparado',
  },

  // --- Convertir ---
  {
    id: 'id-copy', section: 'convertir', title: 'Copia de cédula', icon: IdCard,
    load: () => import('./id-copy').then((m) => m.mountIdCopy),
    description: 'Foto del frente y del reverso de tu cédula, recortadas y listas para imprimir en una hoja.',
    keywords: 'cedula ciudadania documento identidad tarjeta fotocopia copia frente reverso tramite foto camara',
    step: 'Copia de cédula',
  },
  {
    id: 'images-to-pdf', section: 'convertir', title: 'Imágenes a PDF', icon: Images, load: () => import('./images-to-pdf').then((m) => m.mountImagesToPdf),
    description: 'Convierte fotos (JPG, PNG, HEIC) en un PDF.',
    keywords: 'fotos jpg jpeg png heic webp imagen foto celular convertir',
    input: 'images',
    step: 'Fotos en PDF',
  },
  {
    id: 'pdf-to-images', section: 'convertir', title: 'PDF a imágenes', icon: FileImage, load: () => import('./pdf-to-images').then((m) => m.mountPdfToImages),
    description: 'Guarda las páginas de un PDF como JPG o PNG.',
    keywords: 'jpg jpeg png foto imagen exportar convertir captura',
    input: 'pdf',
    step: 'En imágenes',
  },
  {
    id: 'pdf-to-text', section: 'convertir', title: 'PDF a texto', icon: FileText, load: () => import('./pdf-to-text').then((m) => m.mountPdfToText),
    description: 'Extrae el texto de un PDF como archivo de texto o Markdown.',
    keywords: 'txt markdown md copiar texto extraer convertir word notas',
    input: 'pdf',
  },
  {
    id: 'camera-scan', section: 'convertir', title: 'Escanear con cámara', icon: Camera, load: () => import('./camera-scan').then((m) => m.mountCameraScan),
    description: 'Toma fotos de un documento con el celular y conviértelas en PDF.',
    keywords: 'camara foto celular escaner escanear digitalizar',
    step: 'Escaneado',
  },
  {
    id: 'scan-enhance', section: 'convertir', title: 'Mejorar fotos de documentos', icon: WandSparkles, load: () => import('./scan-enhance').then((m) => m.mountScanEnhance),
    description: 'Recorta, endereza y limpia fotos tipo escáner.',
    keywords: 'escaner escanear enderezar perspectiva blanco y negro limpiar foto recortar',
    input: 'images',
    step: 'Fotos mejoradas',
  },

  // --- Editar ---
  {
    id: 'edit', section: 'editar', title: 'Editar PDF', icon: FilePenLine, load: () => import('./edit').then((m) => m.mountEdit),
    description: 'Agrega texto, fecha, imágenes, formas y dibujos sobre las páginas.',
    keywords: 'escribir texto fecha agregar imagen forma dibujar resaltar resaltador corrector anotar llenar',
    input: 'pdf',
    step: 'Editado',
  },
  {
    id: 'watermark', section: 'editar', title: 'Marca de agua', icon: Stamp, load: () => import('./watermark').then((m) => m.mountWatermark),
    description: 'Escribe un texto sobre las páginas, ideal para copias de la cédula.',
    keywords: 'sello cedula copia tramite texto encima marcar',
    input: 'pdf',
    step: 'Con marca de agua',
  },
  {
    id: 'page-numbers', section: 'editar', title: 'Numerar páginas', icon: Hash, load: () => import('./page-numbers').then((m) => m.mountPageNumbers),
    description: 'Agrega el número de página donde prefieras.',
    keywords: 'numeros numeracion paginar foliar folio',
    input: 'pdf',
    step: 'Numerado',
  },
  {
    id: 'crop', section: 'editar', title: 'Recortar PDF', icon: Crop, load: () => import('./crop').then((m) => m.mountCrop),
    description: 'Deja visible solo una parte de la página.',
    keywords: 'cortar margenes bordes area recorte',
    input: 'pdf',
    step: 'Recortado',
  },
  {
    id: 'sign', section: 'editar', title: 'Firmar PDF', icon: Signature, load: () => import('./sign').then((m) => m.mountSign),
    description: 'Pon tu firma dibujada o escaneada sobre el documento.',
    keywords: 'firma firmar rubrica contrato autografo',
    input: 'pdf',
    step: 'Firmado',
  },
  {
    id: 'fill-form', section: 'editar', title: 'Rellenar formularios', icon: ClipboardPen, load: () => import('./fill-form').then((m) => m.mountFillForm),
    description: 'Llena los campos de un formulario PDF.',
    keywords: 'llenar completar formulario formato campos casillas diligenciar',
    input: 'pdf',
    step: 'Formulario llenado',
  },
  {
    id: 'create-form', section: 'editar', title: 'Crear formularios', icon: SquarePlus, load: () => import('./create-form').then((m) => m.mountCreateForm),
    description: 'Agrega campos rellenables a un PDF.',
    keywords: 'formulario campos casillas crear formato rellenable',
    input: 'pdf',
    step: 'Con campos de formulario',
  },

  // --- Seguridad ---
  {
    id: 'protect', section: 'seguridad', title: 'Proteger PDF', icon: LockKeyhole, load: () => import('./protect').then((m) => m.mountProtect),
    description: 'Ponle contraseña a un PDF.',
    keywords: 'contraseña clave cifrar encriptar bloquear candado password',
    input: 'pdf',
    step: 'Protegido',
  },
  {
    id: 'redact', section: 'seguridad', title: 'Tapar datos', icon: EyeOff, load: () => import('./redact').then((m) => m.mountRedact),
    description: 'Oculta de verdad la información sensible.',
    keywords: 'censurar ocultar borrar tachar datos sensibles cuenta direccion telefono privado',
    input: 'pdf',
    step: 'Datos tapados',
  },
];

/** Nombres anteriores de herramientas, por si alguien abre una dirección vieja. */
const aliases: Record<string, string> = { 'add-text': 'edit' };

export function findTool(id: string): Tool | undefined {
  const real = aliases[id] ?? id;
  return tools.find((tool) => tool.id === real);
}
