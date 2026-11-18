declare module 'virtual:pdfjs-assets' {
  /** Recursos de pdf.js en base64, por tipo ("cMapUrl", "standardFontDataUrl", "wasmUrl") y nombre de archivo. */
  const assets: Record<string, Record<string, string>>;
  export default assets;
}
