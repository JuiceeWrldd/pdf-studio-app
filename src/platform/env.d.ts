declare module 'virtual:licencias' {
  /** Un componente de terceros incluido en la app (ver scripts/licenses.mjs). */
  export interface LicenseItem {
    id: string;
    title: string;
    version: string;
    author: string;
    license: string;
    url: string;
    role: string;
    note: string;
    parent: string;
    notice: string;
    /** Texto completo al que remite el aviso ('OFL-1.1', 'Apache-2.0'…), o ''. */
    fullText: string;
  }
  const data: {
    app: { name: string; version: string };
    main: LicenseItem[];
    included: LicenseItem[];
    insideQpdf: LicenseItem[];
    fonts: LicenseItem[];
    pdfjsResources: LicenseItem[];
    texts: { id: string; title: string; text: string }[];
  };
  export default data;
}

declare module 'virtual:pdfjs-assets' {
  /** Recursos de pdf.js en base64, por tipo ("cMapUrl", "standardFontDataUrl", "wasmUrl") y nombre de archivo. */
  const assets: Record<string, Record<string, string>>;
  export default assets;
}
