// Qué fuentes se pueden incrustar "en subconjunto" (solo con las letras usadas).
//
// El subconjunto hace los PDF mucho más livianos, pero pdf-lib/fontkit daña
// PT Serif al recortarla: en el PDF final faltan letras. Por eso PT Serif se
// incrusta completa. La prueba `npm run test:fonts` comprueba, dibujando cada
// fuente con pdf.js, que esta configuración produce texto completo.
//
// Este archivo no importa nada: lo usan tanto la app como esa prueba.

export const SUBSET_BY_FAMILY: Record<'sans' | 'serif' | 'mono', boolean> = {
  sans: true, // Liberation Sans
  serif: false, // PT Serif: el subconjunto pierde letras
  mono: true, // Courier Prime
};
