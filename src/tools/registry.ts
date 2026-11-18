// Lista de herramientas de la app, agrupadas en secciones. Cada herramienta
// vive en su propia carpeta dentro de src/tools/ y se va activando etapa por
// etapa (las que aún no tienen `mount` aparecen como "Próximamente").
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
import { mountCompare } from './compare';
import { mountCompress } from './compress';
import { mountCreateForm } from './create-form';
import { mountCrop } from './crop';
import { mountEdit } from './edit';
import { mountFillForm } from './fill-form';
import { mountImagesToPdf } from './images-to-pdf';
import { mountMerge } from './merge';
import { mountOrganize } from './organize';
import { mountPageNumbers } from './page-numbers';
import { mountPdfToImages } from './pdf-to-images';
import { mountPdfToText } from './pdf-to-text';
import { mountProtect } from './protect';
import { mountRedact } from './redact';
import { mountScanEnhance } from './scan-enhance';
import { mountCameraScan } from './camera-scan';
import { mountSign } from './sign';
import { mountRepair } from './repair';
import { mountSplit } from './split';
import { mountWatermark } from './watermark';

/** Limpieza opcional al salir de la herramienta (liberar memoria). */
export type Cleanup = () => void;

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
  /** Dibuja la herramienta dentro de `root`. Si falta, se muestra "Próximamente". */
  mount?: (root: HTMLElement) => Cleanup | void;
}

export const tools: Tool[] = [
  // --- Organizar ---
  {
    id: 'merge', section: 'organizar', title: 'Unir PDF', icon: Combine, mount: mountMerge,
    description: 'Junta varios PDF en uno solo, en el orden que quieras.',
    keywords: 'juntar combinar pegar fusionar agrupar',
  },
  {
    id: 'split', section: 'organizar', title: 'Separar PDF', icon: Scissors, mount: mountSplit,
    description: 'Extrae páginas o divide un PDF en varios archivos.',
    keywords: 'dividir extraer partir cortar sacar paginas rangos',
  },
  {
    id: 'organize', section: 'organizar', title: 'Organizar páginas', icon: LayoutGrid, mount: mountOrganize,
    description: 'Rota, reordena y elimina páginas.',
    keywords: 'rotar girar voltear reordenar ordenar eliminar borrar quitar mover',
  },
  {
    id: 'compare', section: 'organizar', title: 'Comparar PDF', icon: FileDiff, mount: mountCompare,
    description: 'Mira dos PDF lado a lado y encuentra las diferencias de texto.',
    keywords: 'diferencias cambios versiones revisar lado a lado',
  },

  // --- Optimizar ---
  {
    id: 'compress', section: 'optimizar', title: 'Comprimir PDF', icon: Shrink, mount: mountCompress,
    description: 'Reduce el peso de un PDF para enviarlo más fácil.',
    keywords: 'reducir peso tamaño liviano achicar pesa mucho correo',
  },
  {
    id: 'repair', section: 'optimizar', title: 'Reparar PDF', icon: Wrench, mount: mountRepair,
    description: 'Intenta arreglar un PDF dañado o que no abre.',
    keywords: 'arreglar dañado corrupto no abre recuperar error',
  },

  // --- Convertir ---
  {
    id: 'images-to-pdf', section: 'convertir', title: 'Imágenes a PDF', icon: Images, mount: mountImagesToPdf,
    description: 'Convierte fotos (JPG, PNG, HEIC) en un PDF.',
    keywords: 'fotos jpg jpeg png heic webp imagen foto celular convertir',
  },
  {
    id: 'pdf-to-images', section: 'convertir', title: 'PDF a imágenes', icon: FileImage, mount: mountPdfToImages,
    description: 'Guarda las páginas de un PDF como JPG o PNG.',
    keywords: 'jpg jpeg png foto imagen exportar convertir captura',
  },
  {
    id: 'pdf-to-text', section: 'convertir', title: 'PDF a texto', icon: FileText, mount: mountPdfToText,
    description: 'Extrae el texto de un PDF como archivo de texto o Markdown.',
    keywords: 'txt markdown md copiar texto extraer convertir word notas',
  },
  {
    id: 'camera-scan', section: 'convertir', title: 'Escanear con cámara', icon: Camera, mount: mountCameraScan,
    description: 'Toma fotos de un documento con el celular y conviértelas en PDF.',
    keywords: 'camara foto celular escaner escanear digitalizar',
  },
  {
    id: 'scan-enhance', section: 'convertir', title: 'Mejorar fotos de documentos', icon: WandSparkles, mount: mountScanEnhance,
    description: 'Recorta, endereza y limpia fotos tipo escáner.',
    keywords: 'escaner escanear enderezar perspectiva blanco y negro limpiar foto recortar',
  },

  // --- Editar ---
  {
    id: 'edit', section: 'editar', title: 'Editar PDF', icon: FilePenLine, mount: mountEdit,
    description: 'Agrega texto, fecha, imágenes, formas y dibujos sobre las páginas.',
    keywords: 'escribir texto fecha agregar imagen forma dibujar resaltar resaltador corrector anotar llenar',
  },
  {
    id: 'watermark', section: 'editar', title: 'Marca de agua', icon: Stamp, mount: mountWatermark,
    description: 'Escribe un texto sobre las páginas, ideal para copias de la cédula.',
    keywords: 'sello cedula copia tramite texto encima marcar',
  },
  {
    id: 'page-numbers', section: 'editar', title: 'Numerar páginas', icon: Hash, mount: mountPageNumbers,
    description: 'Agrega el número de página donde prefieras.',
    keywords: 'numeros numeracion paginar foliar folio',
  },
  {
    id: 'crop', section: 'editar', title: 'Recortar PDF', icon: Crop, mount: mountCrop,
    description: 'Deja visible solo una parte de la página.',
    keywords: 'cortar margenes bordes area recorte',
  },
  {
    id: 'sign', section: 'editar', title: 'Firmar PDF', icon: Signature, mount: mountSign,
    description: 'Pon tu firma dibujada o escaneada sobre el documento.',
    keywords: 'firma firmar rubrica contrato autografo',
  },
  {
    id: 'fill-form', section: 'editar', title: 'Rellenar formularios', icon: ClipboardPen, mount: mountFillForm,
    description: 'Llena los campos de un formulario PDF.',
    keywords: 'llenar completar formulario formato campos casillas diligenciar',
  },
  {
    id: 'create-form', section: 'editar', title: 'Crear formularios', icon: SquarePlus, mount: mountCreateForm,
    description: 'Agrega campos rellenables a un PDF.',
    keywords: 'formulario campos casillas crear formato rellenable',
  },

  // --- Seguridad ---
  {
    id: 'protect', section: 'seguridad', title: 'Proteger PDF', icon: LockKeyhole, mount: mountProtect,
    description: 'Ponle contraseña a un PDF.',
    keywords: 'contraseña clave cifrar encriptar bloquear candado password',
  },
  {
    id: 'redact', section: 'seguridad', title: 'Tapar datos', icon: EyeOff, mount: mountRedact,
    description: 'Oculta de verdad la información sensible.',
    keywords: 'censurar ocultar borrar tachar datos sensibles cuenta direccion telefono privado',
  },
];

/** Nombres anteriores de herramientas, por si alguien abre una dirección vieja. */
const aliases: Record<string, string> = { 'add-text': 'edit' };

export function findTool(id: string): Tool | undefined {
  const real = aliases[id] ?? id;
  return tools.find((tool) => tool.id === real);
}
