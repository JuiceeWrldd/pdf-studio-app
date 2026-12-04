# Proyecto: "PDF Studio", herramientas PDF 100 % privadas y locales

## Objetivo
Construir una aplicación web tipo iLovePDF que funcione **completamente en el navegador del usuario**, sin enviar ningún archivo a ningún servidor. La usuaria la usará con documentos personales (cédula, contratos, extractos bancarios, documentos laborales), así que la privacidad es el requisito número uno.

La interfaz debe estar **completamente en español** y ser sencilla para alguien que no es programador.

> **Estado (04/12/2026): versión 1.4.5** (revisión final: sin HEIC, pantalla "Acerca de y licencias", `LICENCIAS-TERCEROS.md`; en la 1.4.1, Liberation Sans 2.1.5 con licencia OFL, en la 1.4.2, los créditos de JuiceeWrldd, en la 1.4.3, el primer mantenimiento (registro en la sección 12.5), en la 1.4.4, "Reparar y continuar" para PDF que se ven pero no se pueden modificar, ver el final de la sección 10, y en la 1.4.5, el repositorio preparado para hacerse público: README con presentación, capturas, arquitectura de privacidad y "Cómo se construyó", licencia MIT, enlace al código fuente en "Acerca de" y este documento movido a `docs/`; ver el registro de la sección 12.5). La 1.3 trajo compartir y recibir en el celular (sección 12.3); la 1.2, encadenar herramientas, sección 12.2; la 1.1, Copia de cédula, sección 12.1; antes, la 1.0.1: carga por partes, caché en dos pasos, memoria y encabezados COOP/CORP, al final de la sección 10). Las 12 etapas están terminadas y revisadas por la usuaria, más el modo oscuro. El detalle está en la sección 6. Las decisiones técnicas tomadas por el camino están en la sección 10 y lo pendiente en la sección 11.

---

## 1. Reglas de privacidad (obligatorias, no negociables)

1. **Cero red.** Ningún archivo, nombre de archivo ni dato del usuario sale del navegador. Prohibido: `fetch`/XHR con datos, analítica, telemetría, reporte de errores externo, fuentes de Google, CDNs o íconos remotos.
2. **Todas las librerías se instalan con npm y quedan empaquetadas localmente** (incluidos el *worker* de pdf.js, el WebAssembly de qpdf, las fuentes TTF y los íconos). Nada se carga desde internet en tiempo de ejecución.
3. **Content Security Policy** estricta en `index.html`:
   ```html
   <meta http-equiv="Content-Security-Policy"
     content="default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; connect-src 'self' blob: data:; font-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'">
   ```
   Único ajuste frente a la política original: `'wasm-unsafe-eval'` en `script-src`, necesario para ejecutar el WebAssembly **local** de pdf.js (imágenes JBIG2/JPEG 2000 de PDF escaneados) y de qpdf. No permite `eval()` ni código remoto. Cualquier otro ajuste debe justificarse y documentarse aquí.
   - **Versión de un solo archivo:** un archivo abierto con doble clic no tiene dirección propia, así que `'self'` no le serviría a su script. Ahí `script-src` permite **solo el script incrustado**, identificado por su huella SHA-256 (`'sha256-…'`, calculada al armar el archivo). El resto de la política no cambia.
4. **No guardar nada**: nada en localStorage, IndexedDB, cookies ni service workers con caché de archivos del usuario. Al cerrar la pestaña no debe quedar rastro. Lo único permitido es el service worker de la PWA, que guarda **solo los archivos de la app** (sección 9); las pruebas automáticas revisan que la caché no tenga nada más.
5. Liberar memoria: `URL.revokeObjectURL` después de cada descarga, y limpiar los archivos cargados (incluidas las imágenes insertadas en el editor) al presionar "Empezar de nuevo" o al salir de la herramienta.
6. Aviso visible y permanente: **"🔒 Tus archivos nunca salen de este computador. Puedes desconectar el internet y la app sigue funcionando."**
7. La app debe **funcionar sin conexión a internet** una vez abierta. Por eso el service worker guarda todos los archivos de la app (qpdf, fuentes, worker de pdf.js…) unos segundos después de abrirla.
8. **Contraseñas** (abrir y proteger PDF): solo viven en memoria mientras se usan. No se guardan, no aparecen en mensajes de error ni en la consola, y los campos se vacían al terminar.
9. **Lo que se oculta debe desaparecer de verdad** cuando la herramienta lo promete:
   - Al **recortar una imagen** en el editor, el PDF descargado incrusta **solo la parte visible** (una imagen nueva con esos píxeles), nunca la imagen completa escondida.
   - "Tapar datos" convierte en imagen las páginas censuradas (sección 4.10).
   - Cuando algo solo oculta a la vista (corrector blanco, Recortar PDF), la interfaz debe advertirlo.
10. **Metadatos**: los PDF generados salen sin título, autor, asunto ni palabras clave; con "PDF Studio" como creador y productor; con fecha de creación y modificación del momento de guardar; y sin el bloque XMP. Excepción: **Reparar PDF** conserva el documento lo más parecido posible al original.

---

## 2. Stack técnico

- **Vite + TypeScript, sin framework** (DOM directo con utilidades propias en `src/ui/dom.ts`).
- **pdf-lib**: crear y modificar PDF (unir, dividir, rotar, marca de agua, numeración, editor).
- **@pdf-lib/fontkit**: incrustar fuentes TTF para que funcionen tildes, ñ, ¿ y ¡.
- **pdfjs-dist** (compilación *legacy*, para más navegadores): leer y dibujar páginas. El worker va empaquetado con `?url` de Vite y los recursos (mapas de caracteres, fuentes estándar, WebAssembly, perfiles de color) se copian a `public/pdfjs/` con `npm run assets`.
- **qpdf compilado a WebAssembly** (`@neslinesli93/qpdf-wasm`): abrir PDF con contraseña, quitar restricciones, poner contraseña (AES-256), reparar y comprimir sin pérdida.
- ~~heic-to~~: se quitó en la versión 1.4 (decisión de la usuaria): las fotos HEIC no se abren; se muestra un mensaje para convertirlas a JPG (ver sección 10, versión 1.4).
- **JSZip**: descargar varios archivos en un .zip.
- **SortableJS**: reordenar arrastrando, también con el dedo.
- **Lucide** (`lucide`, instalado con npm): íconos de la pantalla de inicio.
- **Fuentes TTF locales**, todas con licencia SIL Open Font License 1.1: Liberation Sans 2.1.5 (oficial, guardada en `vendor/liberation-sans-2.1.5/`; reemplaza a la 1.07 que trae pdf.js), PT Serif y Courier Prime (`@expo-google-fonts/*`). Detalle en `LICENCIAS-TERCEROS.md`.
- CSS propio, sin frameworks remotos.
- Solo para pruebas y scripts (no van en la app): **@cantoo/pdf-lib** (genera los PDF de prueba con contraseña), **@napi-rs/canvas** (dependencia de desarrollo explícita: dibuja PDF en Node para la prueba de fuentes, crea fotos de prueba e íconos) y **@playwright/test** (pruebas de punta a punta con el Microsoft Edge instalado; no descarga navegadores).

### Cómo se ejecuta
- `npm install` y luego `npm run dev` → `http://localhost:5190` (puerto fijo, con `strictPort: true`, para no compartir almacenamiento con otros proyectos).
- `npm run build` → genera `dist/` (antes revisa los tipos con `tsc --noEmit`).
- `npm run start` → sirve `dist/` en `http://localhost:4173`.
- `npm run test-files` → crea los archivos de prueba en `test-files/`.
- `npm run test:fonts` → prueba automática de fuentes (sección 7).
- `npm run build:single` → crea `dist-single/PDF Studio.html`, la versión de **un solo archivo HTML** (unos 13 MB) que se abre con doble clic, sin servidor (sección 10). Se hizo con un script propio (`scripts/build-single-file.mjs`) en lugar de `vite-plugin-singlefile`, porque además hacía falta incrustar los workers y los recursos de pdf.js y ajustar la CSP.
- `npm test` → compila las dos versiones y corre las pruebas de Playwright (sección 7). Necesita `npm run test-files` antes.
- `npm run icons` → vuelve a crear los íconos de la PWA desde `public/favicon.svg` (solo si cambia el logo).

---

## 3. Diseño de la interfaz

- Pantalla de inicio con **tarjetas grandes**, agrupadas en **secciones de color**:
  - **Organizar** (azul): Unir PDF, Separar PDF, Organizar páginas, Comparar PDF.
  - **Optimizar** (verde): Comprimir PDF, Reparar PDF.
  - **Convertir** (naranja): Imágenes a PDF, PDF a imágenes, PDF a texto/Markdown, Escanear con cámara, Mejorar fotos de documentos.
  - **Editar** (violeta): Editar PDF, Marca de agua, Numerar páginas, Recortar PDF, Firmar PDF, Rellenar formularios, Crear formularios.
  - **Seguridad** (rojo): Proteger PDF, Tapar datos.
- **Íconos a color** de Lucide, con el color de su sección. **No copiar los íconos de iLovePDF** ni de otros servicios. Las herramientas sin terminar aparecen como "Próximamente".
- **Buscador de herramientas** arriba: filtra mientras se escribe por nombre, descripción, sección y sinónimos, sin distinguir tildes ni mayúsculas. Enter abre la primera coincidencia y Esc limpia. Lo escrito no se guarda ni se envía.
- Cada herramienta tiene: zona para **arrastrar y soltar** (y botón "Seleccionar archivos"), **miniaturas**, opciones, botón principal grande, barra de progreso, "← Volver" y "Empezar de nuevo".
- Diseño limpio, responsive y táctil, buen contraste, letra legible.
- **Modo claro y oscuro** ✅ (pedido después de la etapa 7, parte 2):
  - Por defecto sigue el modo del sistema (Windows o celular) con `prefers-color-scheme` y cambia solo cuando el sistema cambia.
  - Botón en la barra superior ("Modo oscuro" / "Modo claro"; en el celular, solo el ícono de luna o sol) para cambiarlo a mano. La elección **dura solo mientras la pestaña está abierta**: no se guarda en localStorage ni en ningún otro lado, y al recargar se vuelve al modo del sistema.
  - **Solo cambia la interfaz.** Las páginas de los PDF, las miniaturas, las vistas previas y la página del editor se ven siempre con sus colores reales sobre papel blanco, sin invertir.
  - Las 5 secciones, los íconos, botones, mensajes (error, aviso, éxito, información) y el editor (selección, manijas, marco de recorte) tienen colores propios en oscuro con buen contraste.
- Archivos descargados: nombre original + sufijo (`contrato_unido.pdf`, `cedula_marca-agua.pdf`, `documento_editado.pdf`…).
- Mensajes de error amables en español.
- **En el editor, la página no debe moverse al cambiar de herramienta**: el espacio de las opciones y el texto de ayuda tienen alto fijo (si la página saltara, el siguiente clic caería en otro lugar).

---

## 4. Herramientas y requisitos funcionales

Todas cumplen las reglas de privacidad de la sección 1 sin excepciones.

### 4.1 Unir PDF ✅
- Cargar varios PDF; tarjetas con miniatura de la primera página, nombre, páginas y tamaño.
- Reordenar arrastrando; quitar cada uno. Resultado: un solo PDF.

### 4.2 Separar / extraer páginas ✅
- Miniaturas de todas las páginas. Modos:
  - **Extraer páginas** (clic en miniaturas o rangos tipo `1-3, 5, 8-10`; se respeta el orden escrito) → un PDF.
  - **Dividir por rangos** → un PDF por rango, en .zip.
  - **Cada página por separado** → un PDF por página, en .zip.
- Rangos validados con mensajes claros (página inexistente, rango al revés, texto inválido).

### 4.3 Organizar: rotar, reordenar y eliminar páginas ✅
- Cuadrícula de miniaturas; en cada una: rotar a la izquierda, a la derecha y eliminar. Reordenar arrastrando.
- "Rotar todas", "Deshacer" (varios pasos) y "Restablecer". La rotación se ve en la miniatura.

### 4.4 Imágenes a PDF ✅
- JPG, PNG y WEBP (una foto HEIC muestra un mensaje para convertirla); reordenar y quitar. **Respeta la orientación EXIF.**
- Tamaño de página (Carta, A4, Oficio, ajustar a la imagen), orientación, márgenes y calidad (alta, media o baja).
- Botón **"Mejorar foto"** en cada imagen (etapa 10): abre el editor de la sección 4.13 en una ventana; "Aplicar" reemplaza la foto por el resultado (marcada "Mejorada"), se puede volver a abrir con los mismos ajustes y "Quitar la mejora" vuelve a la original.

### 4.5 PDF a imágenes ✅
- Elegir páginas; JPG o PNG; 72, 150 o 300 DPI; calidad JPG. Una página → descarga directa; varias → .zip.
- Páginas enormes se reducen para no agotar la memoria, con aviso.

### 4.6 Marca de agua ✅
- Texto con tildes y ñ; tamaño, color, opacidad, rotación (0°, 45° o personalizada).
- Posición: centro, **mosaico** (ideal para cédulas), arriba o abajo. Todas las páginas o un rango.
- **"No removible"**: las páginas marcadas se convierten en imagen (150 DPI, JPEG 0,85); el texto deja de ser seleccionable (se avisa).
- Vista previa en vivo con paginador.

### 4.7 Numerar páginas ✅
- Seis posiciones; formatos `1`, `Página 1`, `Página 1 de N`, `1/N`; número inicial; omitir la portada (ni se numera ni se cuenta); tamaño de letra y distancia al borde.
- Correcto en páginas rotadas. Vista previa.

### 4.8 Comprimir PDF ✅
- **Ligera (sin pérdida):** pdf-lib + qpdf con compresión máxima; se conserva el resultado más pequeño.
- **Recomendada:** páginas a imagen a 150 DPI, JPEG 0,7. **Máxima:** 100 DPI, JPEG 0,5. Se avisa que el texto deja de ser seleccionable.
- Muestra **tamaño original → nuevo y % de reducción** antes de descargar. Si ahorra menos de 1 % o pesa más, lo avisa y recomienda conservar el original ("Descargar de todas formas").

### 4.9 Firmar PDF ✅ (etapa 8)
- **Crear la firma**, dos formas:
  - **Dibujarla** con mouse o dedo en un recuadro blanco con línea guía (negro o azul, grosor ajustable, "Deshacer trazo" y "Borrar todo"). Trazos suavizados.
  - **Subir una foto** (JPG, PNG o WEBP): "Quitar fondo" (umbral ajustable, con borde suave) vuelve transparente el papel; color de la tinta como en la foto, negro o azul. Vista previa sobre cuadros (lo transparente se ve a cuadros).
  - En ambos casos se recortan los bordes vacíos y queda un PNG con fondo transparente.
- **Colocarla** con el editor visual: aparece en el centro de la página que se está viendo (unos 6 cm de ancho). Mover, cambiar de tamaño con proporción, **girar** (manija, ángulo exacto, 90°) y **recortar** (heredado del editor). Las firmas creadas quedan en "Tus firmas": un toque la vuelve a poner, en la misma o en otra página.
- **Texto opcional debajo**: nombre, cédula y/o fecha de hoy, centrado bajo la firma (se puede cambiar con doble clic y su tamaño con un control).
- Cada firma se incrusta **una sola vez** en el PDF aunque se use en muchas páginas.
- Aviso: *es una firma escaneada (una imagen), no una firma digital certificada; tu firma no se guarda y al salir de la herramienta se borra.*
- Verificado: posición y giro iguales al editor (0,001 pt) en una página rotada 180°; transparencia conservada (imagen con máscara alfa); el texto debajo es texto real.

### 4.10 Tapar datos ✅ (etapa 8)
- Dibujar **recuadros negros** (o blancos) arrastrando, varios seguidos y en varias páginas; moverlos, cambiarles el tamaño, borrarlos y deshacer. Los blancos llevan un borde punteado en el editor para verlos.
- **Al aplicar, cada página con recuadros se convierte en imagen** (200 DPI, JPEG de calidad 0,9) con los recuadros ya pintados; el texto, las imágenes y los campos de debajo dejan de existir. Las páginas sin recuadros se copian tal cual.
- El PDF nuevo solo lleva las páginas: sin marcadores, adjuntos ni metadatos del original.
- Aviso permanente: "Las páginas censuradas se convierten en imagen; su texto dejará de ser seleccionable." Un contador dice cuántas páginas se convertirán.
- **Prueba hecha:** con un PDF de 5 páginas y recuadros en la página 2, la extracción de texto del resultado no encuentra nada en la página 2; las páginas 1, 3, 4 y 5 conservan su texto.

### 4.11 Rellenar formularios PDF ✅ (etapa 9)
- Detecta los campos con `pdf-lib` (`getForm()`): texto (una o varias líneas, con largo máximo), casillas, opciones (radio), listas desplegables (también las que dejan escribir) y listas de varias opciones. Botones y firmas digitales se omiten y se avisa.
- **Formulario lateral** con nombres legibles (la descripción del campo, `/TU`, o la última parte de su nombre técnico, sin `[0]` ni guiones bajos), agrupado por página, con "(obligatorio)" y "(solo lectura)".
- **La página al lado** con lo escrito encima de cada campo, ✓ en casillas y ● en la opción elegida. Tocar un campo en la página marca la casilla o la opción, o lleva a su casilla en la lista. Funciona en páginas rotadas.
- Opción **"Aplanar el formulario"**: los campos pasan a ser parte fija de la página.
- Solo se escriben los campos que cambiaron; el resto queda exactamente como venía.
- Valores con la fuente estándar del PDF (Helvetica, con tildes y ñ, sin agregar peso). Si un texto tiene un carácter que esa fuente no tiene, se incrusta Liberation Sans **completa** (no en subconjunto, para que quien llene el PDF después en otro programa pueda escribir cualquier letra).
- Si el PDF trae además un formulario XFA (antiguo de Adobe), se quita al guardar y se avisa; si solo trae XFA, se explica que no se puede llenar aquí.
- Sin campos: "Este PDF no tiene campos para llenar. Usa la herramienta 'Editar PDF' para escribir encima.", con un botón para ir a Editar PDF.
- Verificado con `prueba_formulario.pdf`: valores leídos de vuelta con pdf-lib, largo máximo respetado, aplanado (sin campos y con el texto fijo en la página) y campo de la página rotada en su lugar.

### 4.12 Editar PDF ✅ (etapa 7; reemplaza a "Agregar texto y fecha")
Editor visual sobre las páginas, construido como **componente reutilizable** (`src/editor/`) que también usan Firmar PDF, Tapar datos, Recortar PDF y Crear formularios.

**Común a todos los elementos** ✅
- Seleccionar, mover, cambiar de tamaño y borrar (✕, tecla Suprimir o botón Borrar). **Deshacer** de varios pasos (botón y Ctrl+Z).
- **Nada se puede sacar de la página**: ni moviendo, ni agrandando, ni cuando un texto crece; las manijas asoman por el borde en vez de quedar cortadas.
- Cambiar de página y zoom (50 % a 300 %). Funciona con mouse y con el dedo (manijas más grandes en pantallas táctiles).
- Las opciones (color, tamaño…) valen para el elemento seleccionado y quedan como punto de partida del siguiente.

**Cuadros de texto** ✅
- Clic en la página para escribir; Enter respeta los saltos de línea. Doble clic (o Enter con el cuadro seleccionado) para cambiarlo.
- Tres fuentes: **Sencilla** (Liberation Sans), **Clásica** (PT Serif) y **Máquina de escribir** (Courier Prime); tamaño, color, negrita.
- **Fecha de hoy** (`dd/mm/aaaa`) con un botón.
- **Ancho ajustable, como en Word:**
  - Manijas **laterales** (izquierda y derecha): cambian solo el ancho; el texto se acomoda en varias líneas y el alto se ajusta solo.
  - Manijas de las **esquinas**: agrandan o achican la letra (con ancho fijo, el ancho crece en la misma proporción y los cortes de línea no cambian).
  - Un cuadro sin ancho fijo que llega al borde derecho pasa solo a tener ancho fijo hasta ese borde (mínimo 2 pulgadas) y sigue en varias líneas desde donde se hizo clic.
  - Palabras que no caben se parten letra por letra. Ancho mínimo: el de la letra más ancha del texto. El cuadro no se angosta más si su alto ya no cabe en la página.
- **Alineación:** izquierda, centro, derecha y justificado (la última línea de cada párrafo, a la izquierda).
- **El PDF queda idéntico al editor:** mismos cortes de línea en los mismos lugares (ver sección 10).

**Imágenes** ✅
- JPG, PNG y WEBP. Orientación EXIF respetada, transparencia del PNG conservada, fotos de más de 2500 px reducidas. Aparecen en el centro de la página; se redimensionan manteniendo la proporción.
- **Recortar:** doble clic o botón "Recortar". Marco ajustable con manijas en bordes y esquinas; lo de afuera se ve oscurecido. Proporciones: libre, cuadrada, 4:3, 16:9 y original (con proporción fija solo se usan las esquinas). "Aplicar" y "Cancelar" (también Esc; un clic afuera aplica). El recorte se puede volver a ajustar porque la app conserva la imagen completa mientras se edita.
- **Privacidad:** al descargar, se incrusta **solo la parte recortada** (regla 1.9).

**Formas** ✅
- Rectángulo y círculo/óvalo (se dibujan arrastrando; color, grosor y relleno opcional).
- Línea y flecha (se dibujan arrastrando; una manija en cada extremo; se tocan solo sobre la línea, no en toda su caja).

**Girar** ✅ (imágenes, rectángulos, círculos, cuadros de texto, dibujos, resaltados y correctores; las líneas y flechas se giran moviendo sus extremos)
- Manija de giro (un círculo arriba del elemento) para girarlo alrededor de su centro.
- Se pega a 0°, 45°, 90°… si está a menos de 4°; con **Shift**, de 15° en 15°.
- Campo con el **ángulo exacto** y botones para girar **90°** a la izquierda y a la derecha.
- Las manijas de tamaño funcionan bien con el elemento girado (la esquina o lado opuesto queda fijo) y se selecciona haciendo clic sobre su forma girada.
- El PDF queda idéntico al editor, también en páginas que ya vienen rotadas (ver sección 10).

**Dibujo, resaltador y corrector (parte 3)** ✅
- **Dibujar:** a mano alzada con mouse o dedo. Colores negro, azul (por defecto), rojo, verde u otro; grosor de 0,5 a 12 pt. La herramienta queda activa para hacer varios trazos seguidos; **cada trazo es un elemento** que se mueve, gira, cambia de tamaño (manteniendo la proporción, para que una firma no se deforme) y se borra por separado. Deshacer quita el último trazo completo.
- **Resaltador:** franja semitransparente (40 %) en amarillo (por defecto), verde, rosado o celeste; grosor de 6 a 30 pt. Se mezcla en modo **"multiplicar"**, en pantalla y en el PDF, para que el texto de abajo siga viéndose oscuro. Se puede alargar sin que cambie su alto.
- Mientras Dibujar o Resaltador están activos, lo ya colocado no se selecciona al tocarlo: se puede dibujar encima.
- Con el dedo, mientras hay una herramienta de trazo, corrector o forma activa, arrastrar sobre la página dibuja en vez de desplazarla. Con Texto o Seleccionar el dedo sí desplaza.
- **Corrector blanco:** rectángulo de color sin borde (blanco por defecto; se puede elegir otro color si el papel no es blanco). En el editor lleva un borde punteado para encontrarlo; ese borde no va al PDF.
- **Aviso del corrector:** en sus opciones y otra vez al descargar: *solo tapa a la vista; lo de abajo sigue dentro del PDF y se puede copiar, buscar o recuperar. Para borrar datos de verdad, "Tapar datos".*

### 4.13 Mejorar fotos de documentos ✅ (etapa 10)
- Herramienta propia y, con el mismo editor, botón "Mejorar foto" en Imágenes a PDF y revisión de las fotos en Escanear con cámara.
- **4 esquinas** sobre la foto (lo de afuera, oscurecido) para **corregir la perspectiva** con una homografía propia en un worker (sin OpenCV ni librerías remotas). Al arrastrar una esquina aparece una **lupa** con la zona ampliada (el dedo tapa la esquina). Las esquinas también se mueven con las flechas del teclado.
- **Detección automática de la hoja** al cargar cada foto; botones "Detectar bordes" y "Toda la foto". Si no la encuentra con seguridad, usa la foto completa.
- Girar 90° a cada lado y **enderezar** de −15° a +15° (paso de 0,5°).
- Filtros: **Original**, **Documento a color** (papel blanco y parejo, conserva colores), **Blanco y negro** tipo escáner (umbral adaptativo) y **Escala de grises**. Botón "Usar este filtro en todas las fotos".
- Vista **antes y después** lado a lado (una sobre otra en el celular); el resultado se actualiza mientras se mueve una esquina.
- Varias fotos: miniaturas con el resultado, numeradas como páginas, que se reordenan arrastrando y se quitan.
- Guardar como **un PDF** (una foto por página; opciones de Imágenes a PDF, por defecto Carta y sin margen) o como **imágenes** (blanco y negro en PNG, lo demás en JPG; varias en .zip).
- Verificado con una foto de prueba hecha con una cámara simulada (proyección real de una hoja inclinada): las marcas de las esquinas de la hoja quedan a menos de 0,2 px de su lugar después de corregir, la proporción sale 0,772 (la real es 0,773) y la detección automática queda a menos de 8 px de las esquinas reales en una foto de 1500 × 2000.

### 4.14 Proteger PDF ✅
- Contraseña de apertura con qpdf, **AES de 256 bits**. Escribirla dos veces (mostrar/ocultar); mínimo 6 caracteres, se recomiendan 10 o más.
- Opcional: no permitir imprimir, copiar ni modificar, con una **contraseña de permisos distinta** (se aclara que no es una barrera fuerte).
- Antes de descargar, se comprueba que el archivo abre con la contraseña elegida.
- Advertencia: si se olvida la contraseña, no hay forma de recuperar el archivo.

### 4.15 Recortar PDF ✅ (etapa 8)
- Recuadro con el área a conservar (lo de afuera se ve oscurecido, con guías en tercios). Se mueve y se ajusta con las esquinas; no se puede borrar. Botones "Toda la página" y "Márgenes iguales"; muestra el tamaño en milímetros.
- El recuadro acompaña la página que se está viendo (si la página es más chica, se ajusta a ella).
- Aplicar a: **esta página, todas o algunas** (rangos como "1-3, 5"). En páginas de otro tamaño se usa la parte del recuadro que cae dentro; si no cae nada, esa página queda igual y se avisa.
- Cambia el área visible (**CropBox**), también en **páginas rotadas** (el recuadro está en coordenadas de la página tal como se ve y se convierte con `visualToPdf`).
- Aviso: cambia solo el área visible; lo de afuera se oculta pero sigue en el archivo. Para eliminar información de verdad, "Tapar datos".
- Verificado en páginas rotadas 0°, 90°, 180° y 270°: la página recortada mide exactamente lo elegido y se ve igual que esa parte del original (diferencias de suavizado en menos del 0,4 % de los píxeles).

### 4.16 Reparar PDF ✅
- Primero qpdf (reconstruye la estructura); si no puede, el lector tolerante de pdf-lib. Se comprueba que el resultado abre.
- Resultado claro (sin daños, reparado con posibles faltantes, o no se pudo) y miniaturas antes de descargar. Pide la contraseña si hace falta.

### 4.17 Crear formularios ✅ (etapa 9)
- Con el editor visual: **campos de texto** (una o varias líneas), **casillas**, **opciones** (botones redondos agrupados: solo se marca una por grupo; "Nuevo grupo de opciones") y **listas desplegables** (opciones, una por línea). Se dibujan arrastrando o con un clic; se mueven, se cambian de tamaño, se borran y se deshace.
- Cada campo tiene **nombre** (automático: `texto_1`, `casilla_1`, `grupo_1` con `opcion_1`, `lista_1`…, y se puede cambiar). Antes de guardar se revisa que no haya nombres vacíos o repetidos, que no choquen con campos que el PDF ya trae, que las opciones de un grupo tengan valores distintos y que las listas tengan opciones.
- Funciona en páginas rotadas: el campo se ve derecho (giro del campo igual al de la página).
- Verificado: al leer el PDF creado con el lector de "Rellenar formularios", cada campo queda exactamente donde estaba en el editor (0,000 pt), y se puede llenar.

### 4.18 Comparar PDF ✅ (etapa 11)
- Dos zonas de carga: "Documento original" y "Documento nuevo" (cada una con "Cambiar archivo"); botón "Comparar".
- Los dos PDF **lado a lado**, cada uno en su columna con desplazamiento propio; **desplazamiento sincronizado** por página (misma página y misma altura dentro de ella), con casilla para desactivarlo. Las páginas se dibujan solo cerca de la vista y se borran al alejarse.
- Diferencias de texto **palabra por palabra**: quitado en rojo sobre el original, agregado en verde sobre el nuevo (colores fijos, porque van sobre el papel). Resumen ("Se encontraron N cambios: X palabras quitadas y Y agregadas"), botones "Anterior" / "Siguiente" (el cambio actual queda con borde amarillo y ambas columnas saltan a él) y lista de cambios (hasta 300) con página, texto quitado y agregado.
- Avisos: documento sin texto (escaneado: no se comparan palabras, solo se ven lado a lado), páginas sueltas sin texto, documentos muy distintos (se acabó el tiempo y una parte se marca completa) y "no hay diferencias" (recordando que imágenes, firmas, colores y formato no se comparan).

### 4.19 PDF a texto / Markdown ✅ (etapa 11)
- Texto con pdf.js, armado en líneas como se ve la página (también en páginas rotadas). Formatos **Texto (.txt)** (líneas como en el PDF, línea vacía entre párrafos) y **Markdown (.md)** (títulos `#`, `##`, `###` según el tamaño de letra, párrafos unidos, palabras cortadas con guion unidas, listas con viñetas y numeradas, caracteres especiales escapados).
- Casilla "Marcar dónde empieza cada página" (`--- Página N ---` en .txt; `---` y `*Página N*` en .md). Selector de páginas plegado (por defecto, todas).
- Vista previa con cantidad de palabras, botón **"Copiar texto"** (portapapeles del sistema; si no se puede, deja el texto seleccionado para Ctrl + C) y descarga `nombre_texto.txt` / `.md` en UTF-8.
- Aviso si no hay texto (documento escaneado: haría falta OCR) o si algunas páginas no lo tienen.

### 4.20 Escanear con cámara ✅ (etapa 10)
- **Cámara en vivo** (`getUserMedia`, cámara trasera si la hay, resolución alta): botón redondo para tomar cada página, contador de fotos, "Cambiar de cámara" si hay varias y "Listo". Con `ImageCapture.takePhoto()` (Chrome y Edge) la foto sale con toda la resolución del sensor; si no se puede, se copia la imagen del video (el botón se libera apenas se copia).
- Cada foto pasa a la mesa de trabajo de Mejorar fotos (detección de la hoja y filtro "Documento a color") y de ahí al PDF (`escaneo_AAAA-MM-DD.pdf`). "Tomar más fotos" vuelve a la cámara.
- **Sin cámara en vivo** (página que no es `https` ni `localhost`, navegador sin la función o permiso negado): botón "Tomar o elegir una foto" (`<input capture="environment">`), que en el celular abre su cámara. Los errores (permiso negado, sin cámara, cámara ocupada) tienen mensajes en español.
- Las fotos solo existen en memoria. La cámara se apaga al tocar "Listo", al salir de la herramienta o con "Empezar de nuevo".

---

## 5. Requisitos generales

- Mostrar el tamaño de cada archivo cargado.
- Archivos de al menos 100 MB y 300 páginas sin bloquear la interfaz (por lotes, cediendo el control y con progreso; miniaturas que se dibujan solo al verse).
- **PDF protegidos, en todas las herramientas** ✅:
  - **Contraseña de apertura:** campo para escribirla (mostrar/ocultar) y descifrado local con qpdf. Contraseña incorrecta → mensaje amable y nuevo intento; también se puede omitir el archivo. Nunca se intenta adivinarla.
  - **Protegido solo contra cambios** (típico de extractos bancarios): la restricción se quita sola, con aviso.
  - Se trabaja con los bytes descifrados en memoria; al descargar se avisa: "El PDF resultante no tiene contraseña."
- Metadatos según la regla 1.10.
- Código organizado:
  - `src/tools/<herramienta>/` (una carpeta por herramienta: `merge`, `split`, `organize`, `images-to-pdf`, `pdf-to-images`, `watermark`, `page-numbers`, `compress`, `repair`, `protect`, `edit`, `sign` (con `signature-maker.ts`), `redact`, `crop`, `fill-form`, `create-form`, `scan-enhance` (con `photo-editor.ts`, `workspace.ts` y `enhance-dialog.ts`), `camera-scan`, `compare` y `pdf-to-text`). `src/platform/` tiene lo que cambia entre la versión normal (`web.ts`) y la de un solo archivo (`single.ts`); `pwa/sw.template.js` es el service worker y `tests/` las pruebas de Playwright. `images-to-pdf/pdf-builder.ts` arma el PDF de imágenes para las tres herramientas de fotos.
  - `src/editor/`: el editor visual reutilizable (`page-editor.ts`, `types.ts`, `text-layout.ts`, `pdf-geometry.ts`, `export.ts` y los elementos en `kinds/`: `text`, `image`, `shapes`, `ink` (dibujo, resaltador y corrector), `redact`, `crop-area` y `form-field`).
  - `src/lib/`: utilidades (`pdf.ts`, `download.ts`, `thumbnails.ts`, `text-marks.ts`, `font-subset.ts`, `qpdf.ts`, `unlock.ts`, `images.ts`, `rasterize.ts`, `ranges.ts`, `errors.ts`, `forms.ts`) `src/lib/pdf-text.ts` (texto de un PDF en líneas y palabras) y `src/lib/text-export.ts` (a texto o Markdown), `src/lib/compare/` (diferencias palabra por palabra: `diff.ts`, `diff.worker.ts` e `index.ts`) y `src/lib/scan/` (fotos de documentos: `ops.ts` con las operaciones de píxeles, `engine.ts`, `scan.worker.ts` e `index.ts`).
  - `src/ui/`: componentes de interfaz (zona de carga, controles, contraseña, giro, selector de páginas, vista previa, botón de modo oscuro…).
  - `scripts/`: archivos de prueba y pruebas automáticas.

---

## 6. Orden de trabajo (por etapas)

Trabajar por etapas, verificar cada una y esperar la confirmación de la usuaria antes de seguir:

1. ✅ Esqueleto del proyecto, CSP, pantalla de inicio, carga de archivos, miniaturas y descargas.
2. ✅ Unir, Separar y Organizar.
3. ✅ Imágenes a PDF y PDF a imágenes. **Además:** abrir PDF protegidos en todas las herramientas (qpdf).
4. ✅ Marca de agua y Numerar páginas.
5. ✅ Nueva pantalla de inicio: secciones con color, íconos de Lucide y buscador.
6. ✅ Comprimir, Reparar PDF y Proteger PDF.
7. ✅ Editar PDF, por partes:
   - ✅ Parte 1: editor reutilizable, texto y fecha. **Cambios pedidos después:** PT Serif sin subconjunto y prueba automática de fuentes; elementos que no salen de la página; cuadros de texto con ancho ajustable, ajuste de línea y alineación.
   - ✅ Parte 2: imágenes y formas. **Cambio pedido después:** girar elementos y recortar imágenes.
   - ✅ Parte 3: dibujo a mano alzada, resaltador y corrector blanco.
   - ✅ **Además:** modo oscuro (sección 3).
8. ✅ Firmar, Tapar datos y Recortar PDF (reutilizan el editor, incluidos giro y recorte).
9. ✅ Rellenar formularios y Crear formularios.
10. ✅ Mejorar fotos de documentos y Escanear con cámara (y "Mejorar foto" en Imágenes a PDF).
11. ✅ Comparar PDF y PDF a texto/Markdown.
12. ✅ **Versión 1.0:** base de PWA (manifest, íconos y service worker que solo guarda la app), pruebas finales con Playwright (una por herramienta, privacidad, sin conexión y archivo único), versión de un solo archivo HTML, README final y pulido: un error grave encontrado con las pruebas (la página ejecutaba el código del worker de qpdf, ver sección 10), "Listo" de la cámara que perdía la última foto y Rellenar formularios que no se reajustaba al cambiar el ancho.

---

## 7. Verificación

**Cómo se ha verificado cada etapa (mantener):**
- **Descargas reales** a la carpeta del equipo, no solo interceptadas por código, y **abrir los PDF resultantes** (con pdf.js) para revisarlos.
- **Comparar el editor con el PDF descargado** con números, no solo a la vista: posiciones de texto (inicio, fin, línea base) y las 4 esquinas de cada imagen, en páginas normales y rotadas. Resultado actual: diferencias menores a 0,15 pt en texto y a 0,01 pt en imágenes.
- **Extraer las imágenes incrustadas** del PDF para confirmar que una imagen recortada solo contiene la parte visible.
- **Privacidad:** sin peticiones a dominios externos y nada guardado en el navegador (localStorage, sessionStorage, IndexedDB, cookies).
- Después de probar con código dentro de la página, **recargar la pestaña** para no dejar nada alterado.
- `npm run build` sin errores ni advertencias.
- Contraste revisado con un cálculo automático sobre todos los textos visibles, en claro y oscuro, en computador y en vista de celular (desde el modo oscuro, en cada herramienta nueva).

**Cómo se verificó cada herramienta nueva:**
- **Tapar datos:** extracción de texto con pdf.js del PDF resultante (la página tapada no tiene texto; las demás sí). Buscar las palabras en los bytes del archivo no sirve como prueba: el texto va codificado por número de letra.
- **Recortar PDF:** se dibujan con pdf.js la página original y la recortada, y se comparan píxel por píxel en la zona del recuadro, en páginas rotadas 0°, 90°, 180° y 270°.
- **Firmar y dibujo:** esquinas de las imágenes y muestras a lo largo de los trazos, comparadas con el editor.
- **Formularios:** valores leídos de vuelta con pdf-lib; el PDF creado con "Crear" se lee con el lector de "Rellenar" para comparar la posición de cada campo con el editor. En la etapa 9 las descargas del panel del navegador no llegaron a la carpeta Descargas (el panel estaba oculto), así que el PDF se generó con los mismos módulos de la app dentro de la página y se revisó ahí mismo; la herramienta sí llegó a "Listo".
- **Fotos de documentos:** las operaciones (`src/lib/scan/ops.ts`) se probaron en Node con las fotos de prueba: posición de las marcas de las esquinas después de corregir, proporción de la hoja, error de la detección automática y tiempos (menos de 0,3 s por filtro en una foto de 1500 × 2000). En el navegador: arrastre de esquinas y lupa, PDF leído con pdf.js (2 páginas carta; la de blanco y negro guardada con 1 bit por píxel, 31 KB; metadatos de PDF Studio), .zip con JPG y PNG, ventana "Mejorar foto" (aplicar, volver a abrir, cancelar, quitar la mejora).
- **Cámara:** el navegador de pruebas no tiene cámara, así que se reemplazó `getUserMedia` por la imagen de un lienzo (`captureStream`) con la foto de prueba: tomar fotos, contador, "Listo" (la cámara queda apagada), "Tomar más fotos" y PDF final.
- **PDF a texto y Comparar:** la lectura, el Markdown y las diferencias se probaron en Node con los contratos de prueba (títulos, listas, palabra con guion, página rotada; 6 cambios encontrados, los esperados). El algoritmo de diferencias se probó con 3000 pares al azar (aplicar los cambios al original siempre da el nuevo; nunca marca menos palabras que el mínimo) y en velocidad: 120 000 palabras con 200 cambios en 31 ms; dos documentos sin nada en común se cortan a los 5 s. En el navegador: los resaltados se compararon con la tinta de la página dibujada (quedan a 1–4 px de las letras y sin tinta justo afuera, también en la página rotada); desplazamiento sincronizado (misma página y altura en ambas columnas), Anterior/Siguiente y la lista; PDF iguales, PDF escaneado, 300 páginas contra 5 (8,5 s, solo se dibujan las páginas cercanas); copiar con un clic real; descargas .txt y .md; el worker de diferencias en la versión compilada.
- **Etapa 12:** la suite de Playwright (abajo) sobre la versión compilada y el archivo único. Además, en el panel del navegador: después de usar varias herramientas, la caché (`caches`) solo tenía archivos de la app (448 entradas de dos versiones, ninguna con datos); con el servidor de `npm run start` **apagado**, la app se recargó y sacó el texto de un PDF. Rellenar formularios probado a 1280 y 360 px de ancho (la página pasa de 459 a 270 px y vuelve).
- Los scripts de comparación usados en las etapas anteriores (por ejemplo, comparar trazos, imágenes y recortes) quedaron fuera del proyecto; la carpeta `_diagnostico/` se borró en la etapa 12.

**Archivos de prueba** (`npm run test-files`, carpeta `test-files/`): PDF de 1, 4 (rotadas 0°/90°/180°/270°), 5 y 300 páginas; con contraseña (`prueba123`); protegido contra cambios; con metadatos y fechas antiguas; con fotos (para comprimir); con formulario (`prueba_formulario.pdf`: texto, varias líneas, largo máximo, casilla, opciones, listas, solo lectura y un campo en una página rotada); fotos de documentos (`foto_documento_inclinada.jpg`, hoja inclinada sobre una mesa con luz despareja, proyectada con una cámara simulada; `foto_documento_sombra.jpg`, hoja que ocupa toda la foto con una sombra marcada; `hoja_original.png`, la hoja sin foto para comparar); dos versiones de un contrato para comparar (`contrato_version-1.pdf` y `contrato_version-2.pdf`: un valor cambiado, una frase quitada, una cláusula y un punto nuevos, títulos de varios tamaños, listas, una palabra cortada con guion y una página rotada 90°); un PDF escaneado sin texto (`prueba_escaneado.pdf`); dañado recuperable y dañado sin arreglo; fotos JPG horizontal, con EXIF girada y grande; PNG transparente; un archivo que no es imagen.

**Pruebas automáticas:**
- ✅ `npm run test:fonts`: genera un PDF con cada fuente y peso (texto "Prueba con tildes y ñ. 14/11/2026" y textos de marca de agua y numeración), lo dibuja con pdf.js y compara **letra por letra** contra la misma letra dibujada desde el archivo TTF. Detecta letras ausentes o reemplazadas por recuadros, no solo si el texto se puede extraer. También informa qué fuentes se dañarían si se incrustaran en subconjunto.
- ✅ `npm test` (Playwright con el Edge instalado; 28 pruebas, unos 50 s):
  - **Una por herramienta** (`tests/tools.spec.ts`), sobre `npm run build` + `npm run start`: carga archivos de prueba, usa la herramienta y revisa lo descargado con pdf-lib y pdf.js (páginas, metadatos de la regla 1.10, texto, fuentes incrustadas, campos, cifrado, CropBox, texto borrado al tapar). "Escanear con cámara" usa la cámara simulada del navegador. También: PDF con contraseña (incorrecta y correcta) y foto HEIC (mensaje para convertirla).
  - **Privacidad:** todas las pruebas fallan si la página hace una sola petición a una dirección que no sea la app.
  - **PWA y sin conexión** (`tests/pwa-offline.spec.ts`): después de usar varias herramientas, la caché tiene exactamente los archivos que lista el service worker (y nada con nombres de archivos de prueba); localStorage, sessionStorage, cookies e IndexedDB vacíos; sin conexión, la app se recarga y funcionan Organizar, Proteger (qpdf) y Marca de agua (fuentes).
  - **Archivo único** (`tests/single-file.spec.ts`), abierto con `file://`: abre sin errores en la consola (ni bloqueos de la CSP); qpdf (PDF con contraseña, protegido contra cambios, proteger y reparar); el mensaje de las fotos HEIC; las tres fuentes con tildes en Editar PDF y en Numerar páginas; pdf.js con sus recursos incrustados, Mejorar fotos y Comparar (workers incrustados).

---

## 8. Entregables

- Código fuente completo.
- `README.md` en español con: instalación y ejecución, versión de un solo archivo HTML, por qué es privada y cómo comprobarlo, limitaciones conocidas, próximos pasos y funciones para la versión 2.

---

## 9. Preparar el proyecto para el futuro (no implementar ahora)

La primera versión fue **solo local**. Después de la versión 1.0 se eligió **Firebase Hosting (plan gratuito Spark)**, proyecto `pdf-studio-app-c2f59` (ver abajo y el README). Más adelante se decidirá si además se hace **app para celular y computador**:

- **Todo estático**: sin backend. `dist/` usa rutas relativas y se puede subir tal cual a cualquier hosting estático.
- ✅ **Base de una PWA** (etapa 12): `public/manifest.webmanifest` ("PDF Studio", colores de la app, íconos de 192 y 512 px y uno "maskable" en `public/icons/`) y un service worker que **solo guarda en caché los archivos de la app** (nunca los documentos). Al guardar también los recursos de pdf.js, ya no se piden al servidor la primera vez que se usan.
- **Diseño responsive y táctil** desde el principio.
- Probar en Chrome y Edge, y si es posible en Safari y Firefox.
- README, sección "Próximos pasos":
  - ✅ **Firebase Hosting** (después de la versión 1.0): `firebase-tools` como dependencia de desarrollo (no global) y `npm run deploy` (= `npm run build` + `firebase deploy --only hosting`). `firebase.json` y `.firebaserc` escritos a mano, sin `firebase init`: `public: "dist"`, solo Hosting; sin Analytics, Firestore, Storage, Functions ni Authentication, y sin el SDK de Firebase en la app.
    - Encabezados en todas las respuestas: la misma CSP de `index.html` (si se cambia una, cambiar la otra), `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Permissions-Policy: camera=(self), microphone=(), geolocation=()`, `X-Frame-Options: DENY`, y desde la versión 1.0.1 `Cross-Origin-Opener-Policy: same-origin` y `Cross-Origin-Resource-Policy: same-origin` (verificados con `scripts/serve-with-headers.mjs`: pasan todas las pruebas, incluidas la cámara simulada, los workers y qpdf).
    - Caché: `no-cache` en `/`, `index.html`, `sw.js` y `manifest.webmanifest` (para que las actualizaciones lleguen); `public, max-age=31536000, immutable` en `assets/` (sus nombres llevan huella).
    - Verificación: el emulador de Firebase **no aplica encabezados en Windows** (superstatic convierte las rutas a `\…` y ninguna regla coincide). Se comprobó con el mismo comparador de reglas usando barras normales (como en el servidor real) y sirviendo `dist/` con esos encabezados en local: pasaron las pruebas de todas las herramientas, la cámara simulada y la de PWA sin conexión. Falta mirar los encabezados reales después de la primera publicación (`curl -I`).
  - **App de celular**: PWA instalable o Capacitor (Android/iOS).
  - **App de escritorio**: Tauri o Electron (Windows/Mac).
- **Versión 2** (solo listar): **OCR**. Abrir PDF con contraseña, quitar la protección y poner contraseña ya forman parte de la versión actual.

---

## 10. Decisiones técnicas tomadas

**Texto y fuentes**
- **PT Serif se incrusta completa (sin subconjunto)**, en normal y negrita. Motivo: pdf-lib/fontkit daña PT Serif normal al hacer el subconjunto (en el PDF faltaban todas las letras). Las demás fuentes sí van en subconjunto. La configuración vive en `src/lib/font-subset.ts`, que comparten la app y la prueba `test:fonts`. Costo: unos 100–120 KB más por cada peso de PT Serif usado.
- **Medición del texto con pdf-lib:** el ancho de cada palabra se mide con `widthOfTextAtSize` de la **misma fuente** (mismo archivo y misma forma de incrustarla) que se usa al generar el PDF, en un documento de trabajo que nunca se guarda (`textMeasure` en `text-marks.ts`).
- **Un solo cálculo de líneas** (`src/editor/text-layout.ts`) para la vista y para la exportación. La vista dibuja cada línea y cada palabra en la posición calculada; el navegador no decide los cortes. Mientras se escribe, el navegador acomoda el texto para poder mover el cursor; al terminar se vuelve a dibujar con el cálculo propio.
- En pantalla: ligaduras comunes sí y ajuste de pares (kerning) no, igual que pdf-lib.
- La línea base del texto en el PDF se calcula con las métricas de la fuente del navegador para que coincida con la pantalla (diferencia medida menor a 0,1 pt).

**Coordenadas, rotación y páginas rotadas**
- Todo el editor trabaja en **coordenadas visuales** (puntos desde la esquina superior izquierda de la página tal como se ve, Y hacia abajo). `visualToPdf` las convierte al PDF teniendo en cuenta la rotación de la página.
- Los elementos giran alrededor de su centro. pdf-lib gira imágenes y rectángulos desde su **esquina inferior izquierda**: se le pasa esa esquina ya girada y el ángulo `giro de la página − giro del elemento`. Las elipses sí giran desde su centro. Todo está en `src/editor/pdf-geometry.ts`.
- Al cambiar de tamaño un elemento girado, el arrastre se convierte al sistema del elemento y luego se corre la caja para que la esquina o el lado opuesto quede fijo.

**Imágenes**
- Las imágenes del editor se guardan **una sola vez en memoria** (no dentro de cada paso de Deshacer) y se borran al salir.
- Se dejan derechas según EXIF; las de más de 2500 px se reducen; PNG y WEBP conservan la transparencia.
- Recorte: se guarda como fracciones de la imagen completa; al exportar se genera una imagen nueva con los píxeles visibles.

**PDF protegidos y qpdf**
- Un solo worker de qpdf, creado la primera vez que se necesita (desde la 1.0.1; antes, al abrir la app) y cerrado tras 60 s sin uso; una copia nueva de qpdf por archivo, que se descarta al terminar.
- Los mensajes de qpdf se redirigen a memoria dentro del worker (antes llegaban a la consola); el worker solo responde con un estado.
- Detección de cifrado: búsqueda rápida de `/Encrypt` en los bytes y confirmación con pdf-lib.

**Funcionamiento sin conexión y rendimiento**
- **Desde la 1.0.1 nada pesado se carga al abrir la app.** El inicio solo trae su propio código (unos 21 KB por internet). Cada herramienta carga su código al abrirla (`import()` en `registry.ts`), y las piezas grandes llegan la primera vez que se usan: el worker de pdf.js (uno compartido) al abrir una herramienta que lee PDF; qpdf con un PDF protegido o en Proteger, Reparar y Comprimir; fontkit y las fuentes al escribir texto. (Hasta la 1.3 también el conversor HEIC con la primera foto HEIC; se quitó en la 1.4.)
- **Sin conexión lo garantiza el service worker**, no la memoria: al instalarse guarda lo esencial y, con la app ya abierta, guarda en segundo plano todos los demás archivos de la app (código de las herramientas, qpdf, fuentes, recursos de pdf.js). Unos segundos después de la primera visita, la app completa funciona sin internet aunque nunca se haya abierto una herramienta. Si se pierde la conexión antes, la herramienta que falte muestra un aviso para conectarse un momento. (Hasta la 1.0, en cambio, se precargaban en memoria qpdf, el conversor HEIC y las fuentes al abrir la app.)
- **Memoria:** las miniaturas se liberan al alejarse de la pantalla y se redibujan al volver; cada lienzo se libera antes de pasar a la página siguiente; los workers de qpdf y de fotos de documentos se cierran tras 60 s sin uso. Mediciones en la sección "Versión 1.0.1", al final de esta sección.
- Las páginas se dibujan con `intent: 'print'` para que pdf.js no dependa de que la pestaña esté visible.
- Vite reemplaza `fs`, `path` y `crypto` de Node por un módulo vacío (los menciona qpdf-wasm, pero solo los usa fuera del navegador).

**Modo oscuro**
- Todos los colores de la interfaz son variables CSS en `:root` (`src/styles.css`). El modo oscuro las redefine dos veces: dentro de `@media (prefers-color-scheme: dark)` para `:root:not([data-theme='light'])` (sigue al sistema) y para `:root[data-theme='dark']` (elegido con el botón). No hay colores fijos fuera de esas variables, salvo el blanco del papel y el relleno de las manijas.
- El botón (`src/ui/theme-toggle.ts`) solo cambia el atributo `data-theme` de `<html>`. Trae los dos textos y el CSS muestra el que corresponde con la misma regla que pinta los colores, así nunca queda desfasado aunque el navegador no avise que el sistema cambió.
- `color-scheme` hace que los controles del navegador (casillas, campos de número, selector de color, barras de desplazamiento) también se vean oscuros. El color de la barra del navegador en el celular (`theme-color`) tiene una versión para cada modo en `index.html`.
- En oscuro el color principal es un verde azulado claro con texto oscuro encima (el original con texto blanco tenía poco contraste sobre fondo oscuro).
- Verificado con un cálculo automático de contraste sobre todos los textos visibles de cada herramienta (mínimo 4,5:1, o 3:1 en letra grande), en oscuro y en claro, en computador y en vista de celular, con archivos cargados, avisos y errores a la vista. Íconos, selección del editor y foco: más de 3:1.

**Dibujo y resaltador**
- Cada trazo guarda sus puntos como **fracciones de su caja** (con medio grosor de margen), así se estira al cambiar el tamaño de la caja; el grosor no cambia. Se toman también los puntos intermedios que el navegador agrupa (`getCoalescedEvents`) y se descartan los que están a menos de 1,5 px del anterior.
- **Suavizado:** curvas cuadráticas que usan cada punto como control y terminan en el punto medio con el siguiente (`smoothPath` en `src/editor/kinds/ink.ts`). En pantalla se dibujan como SVG `Q`.
- **En el PDF cada curva se escribe como la cúbica exactamente equivalente (`C`)**, no como `Q`: pdf-lib convierte `Q` en el operador `v` del PDF, que es otra curva y deformaba el trazo. Uniones y extremos redondeados (las uniones se fijan con `setLineJoin`, porque `drawSvgPath` no tiene esa opción).
- Resaltador: opacidad 0,4 y modo de mezcla `Multiply` en el PDF; en pantalla, `mix-blend-mode: multiply` en el elemento.
- Verificado: el trazo del PDF coincide con el del editor con diferencias de 0,013 pt o menos, muestreando 24 puntos por tramo, en una página normal y en una rotada 90°, con trazos girados.

**Etapa 8: cambios en el editor reutilizable**
- `change()` puede mover un elemento a otra página (lo muestra u oculta según la página que se ve) y hay un aviso `onPageChange`: así el recuadro de Recortar acompaña la página.
- Opciones nuevas de los tipos de elemento: `removable: false` (sin ✕ ni Suprimir, para el área de recorte) y `updateOnMove` (redibujar mientras se arrastra, para el oscurecido del recorte). `ViewApi` da también el alto de la página.
- Los recuadros de Tapar datos solo saben pintarse en un canvas (`paint`): nunca se escriben encima del PDF, la página entera pasa a imagen.
- Firmas: `addPngImage` guarda en memoria una imagen PNG hecha por la app; cada firma se registra una vez y se reutiliza, así el PDF la incrusta una sola vez.

**Etapa 9: formularios**
- `src/lib/forms.ts` lee los campos con su posición en la página tal como se ve (`pdfToVisual`, lo contrario de `visualToPdf`) y escribe los valores.
- **Opciones (radio) con lista `/Opt`:** los botones usan números internos ("0", "1"…) y su opción es la de la misma posición en esa lista. Sin esto, elegir una opción fallaba.
- **Varias líneas:** pdf-lib dibuja la letra enorme cuando el tamaño es automático, y al crear formularios guarda tamaños exagerados (51 pt en el de prueba). A los campos de varias líneas con tamaño 0 o mayor que 14 pt se les pone uno que cabe (11 pt o menos).
- **Crear:** después de `addToPage` se le pone a cada recuadro el tamaño exacto (pdf-lib lo agranda según el borde) y el giro de la página (`/MK /R`), para que se vea derecho en páginas rotadas.

**Etapa 10: fotos de documentos**
- Todo el proceso de píxeles es código propio en `src/lib/scan/ops.ts` (funciones puras): corre en un worker (`scan.worker.ts`) y, si el navegador no lo permite, en la página. El worker guarda en memoria solo la copia reducida de cada foto (1200 px) para la vista previa; al guardar se procesa la foto a como mucho 4000 px y se entrega un documento de como mucho 3000 px de lado. Se libera al quitar la foto o salir.
- **Perspectiva:** homografía del rectángulo de salida al cuadrilátero (fórmula cerrada de Heckbert) con interpolación bilineal. Las esquinas se guardan como fracciones de la foto.
- **Proporción de la hoja:** medir los lados en la foto la deforma (salía 0,71 en vez de 0,77). Se estima la proporción real con el método de Zhang y He (distancia focal a partir de las 4 esquinas, centro óptico en el centro de la foto). Si la foto es casi frontal o la estimación se aleja mucho de lo medido, se usan los lados medidos.
- **Papel parejo:** por bloques se toma el color promedio del 10 % más claro; los bloques mucho más oscuros que sus vecinos (letra o fotos) se reemplazan, se suaviza y cada píxel se divide por ese color de papel. No se "agrandan" los claros: eso hacía que una sombra marcada dejara una franja negra.
- **Blanco y negro:** umbral adaptativo de Bradley sobre el papel ya emparejado; negro siempre por debajo de 90, y solo puede ser negro lo que está por debajo de 150 (evita franjas en el borde de una sombra).
- **Detección de la hoja:** foto reducida a 500 px, umbral de Otsu, zona clara conectada más grande, contorno convexo y cuadrilátero de mayor área. Se descarta si la hoja casi no se distingue (diferencia menor a 30), si ocupa menos del 15 % o más del 97 %, o si 3 esquinas tocan el borde de la foto (sombra o reflejo). Las esquinas se entran 1 px de la copia reducida para no dejar una línea de la mesa.
- **En el PDF, el blanco y negro va con 1 bit por píxel** (DeviceGray, comprimido sin pérdida): se escribe el objeto de imagen a mano y se le pasa a pdf-lib con un "embedder" de su tipo PNG que no hace nada más (pdf-lib rechaza otro tipo).
- Las fotos de la cámara y de "Mejorar foto" nunca se escriben en disco; las herramientas liberan la memoria al salir.
- Colores fijos fuera de las variables: el contorno y las esquinas sobre la foto (verde azulado con borde blanco) y el fondo negro de la cámara, porque van encima de una imagen y no dependen del modo claro u oscuro.

**Etapa 11: texto, Markdown y comparación**
- **Líneas:** cada trozo de texto de pdf.js se ubica por su línea base; se agrupan los que están a la misma altura (tolerancia: 45 % del tamaño de letra) y se ordenan de izquierda a derecha. Se agrega un espacio si la separación supera el 18 % del tamaño de letra, y se omiten los trozos repetidos encima del anterior (negrita simulada).
- **Orientación de lectura:** se mira hacia dónde va la mayor parte del texto en el PDF y las líneas se arman con la página girada para que ese texto quede de izquierda a derecha. Sin esto, una página con `/Rotate` salía en desorden. Las palabras se ubican siempre en la página tal como se ve.
- **Posición de cada palabra:** pdf.js da el ancho del trozo, no el de cada letra; se reparte midiendo las letras con la fuente genérica del sistema (serif, sans-serif o monospace, según pdf.js). Repartirlo en partes iguales dejaba los resaltados corridos.
- **Markdown:** el tamaño de letra del texto normal es el más usado (contando letras). Son títulos las líneas un 18 % más grandes y de hasta 140 caracteres; los tamaños a menos de un 8 % entre sí van al mismo nivel (#, ##, ###). Un cambio de tamaño de letra o un espacio mayor que 1,75 líneas separa párrafos. Una línea sigue en un elemento de lista solo si empieza más adentro que la viñeta.
- **Diferencias:** sobre palabras (no letras ni líneas), porque al cambiar una palabra cambia dónde se cortan las líneas. Tras el algoritmo de Myers, dos cambios separados por una o dos palabras iguales ("de", "la") se juntan en uno para que la lista se lea mejor. Si un documento no tiene texto, no se marcan cambios.

**Etapa 12: PWA, archivo único y pruebas**
- **Service worker** (`pwa/sw.template.js`): al compilar, `vite.config.ts` lista todos los archivos de `dist/` y calcula una versión con su contenido. El service worker guarda esa lista al instalarse; responde **solo** a esas direcciones y a la página principal (cualquier `#/herramienta`), y deja pasar sin guardar todo lo demás. Nunca guarda nada en el momento. Al activarse borra las cachés de versiones anteriores. No usa `skipWaiting`: la versión nueva se usa al cerrar todas las pestañas (así una pestaña abierta nunca mezcla archivos de dos versiones). Solo se registra en la versión compilada y en `http(s)`.
- **Archivo único:** `vite build --mode single` usa `src/platform/single.ts` en vez de `web.ts`, incrusta todo (fuentes, WebAssembly y el ícono en base64; un solo .js) y no copia `public/`; `scripts/build-single-file.mjs` mete el .js y el .css en el HTML, quita el manifest y pone la huella SHA-256 del script en la CSP. Lo que hizo falta para que funcione con `file://`:
  - Los **workers** (pdf.js, qpdf, fotos y comparar) van incrustados y se compilan como **scripts clásicos**: desde un archivo local, el navegador no deja crear workers *de módulo* a partir de un `blob:` (pdf.js se quedaba en "Leyendo el archivo · 0 %"). El de pdf.js se le entrega como `port`.
  - pdf.js recibe sus **recursos** (mapas de caracteres, fuentes estándar y WebAssembly: unos 3,7 MB) desde datos incrustados, con su opción `BinaryDataFactory` y `useWorkerFetch: false`. Los perfiles ICC no se incluyen (pdf.js los pide de forma síncrona): los colores CMYK usan su fórmula aproximada.
  - (Hasta la 1.3, cuando la app traía heic-to.) heic-to ya trae su decodificador incrustado y crea un worker clásico desde un `blob:`, así que funciona igual que en la versión normal.
- **Error grave corregido (qpdf en la página):** `qpdf.ts` importaba dos constantes de `qpdf.worker.ts`, y con eso todo el código del worker (incluido qpdf) se ejecutaba también en la página. Consecuencias: la consola de la página quedaba silenciada y, con cada mensaje interno de la página, se creaba una copia nueva de qpdf (268 al abrir la pantalla de inicio). Esas eran las "lecturas `blob:`" sin explicación de las etapas anteriores. Ahora los mensajes viven en `qpdf-protocol.ts` y la página nunca importa nada de un archivo de worker. El archivo único bajó de 15 a 13,2 MB.
- **Escanear con cámara:** "Listo" ahora espera a que termine la foto que se está tomando antes de apagar la cámara (antes, tocar "Listo" justo después del botón redondo perdía esa foto).
- **Rellenar formularios:** la página se vuelve a ajustar cuando cambia el ancho disponible (girar el celular, cambiar el tamaño de la ventana). Para medir el ancho libre, la página se encoge un instante; si no, ella misma mantenía ancho su contenedor.
- **Pruebas con Playwright:** usan el canal `msedge` (el Edge instalado) y la cámara simulada del navegador (`--use-fake-device-for-media-stream`). En la página del editor, antes de hacer clic se desplaza la ventana hasta el punto (la página puede ser más alta que la ventana).

**Interfaz del editor**
- El campo de ángulo solo aplica lo que la persona escribió (antes, al salir del campo, el número podía aplicarse a otro elemento recién seleccionado).
- Al entrar al modo de edición (por ejemplo, Recortar desde su botón) el foco pasa al editor para que funcionen Esc y Ctrl+Z.
- El área para dibujar la firma tolera que el navegador no permita "capturar" el puntero (no se corta el trazo).
- La página de Rellenar formularios se dibuja tan ancha como quepa (en el celular, el ancho de la pantalla), sin pasar de 520 px.

**Versión 1.0.1: carga por partes, caché en dos pasos y memoria (18/11/2026)**
- **Carga por partes:** cada herramienta se carga con `import()` al abrirla (`registry.ts`); el código del inicio pasó de 1,99 MB a unos 30 KB (sin comprimir). heic-to, qpdf, fontkit y las fuentes se piden la primera vez que se usan; ya no se precargan al abrir la app. Lucide ya se importaba ícono por ícono: solo entran los 22 que se usan.
- **Service worker en dos pasos:** al instalarse guarda lo esencial (página, código de inicio, estilos, ícono, manifiesto e íconos de la app: unos 96 KB sin comprimir); la página, ya abierta, le pide guardar el resto en segundo plano, primero el código y después lo pesado, de a 3 archivos. Sigue guardando solo archivos de la app. La prueba sin conexión comprueba además que el inicio no descarga herramientas ni piezas grandes.
- **Descarga en la primera visita**, medida en la app publicada con `scripts/measure-load.mjs` (tamaños comprimidos, como viajan por internet; igual en computador y en celular simulado):

  | | Antes (1.0) | Después (1.0.1) |
  |---|---|---|
  | Para ver el inicio | 628 KB, 3 archivos | 21 KB, 3 archivos |
  | Todo lo que pide la página sola, sin abrir herramientas | 1.880 KB, 14 archivos (código completo, HEIC, qpdf, fuentes) | 22 KB, 4 archivos |
  | Guardado para usar sin internet (service worker) | ~4,1 MB, todo al instalarse | ~4,2 MB: 96 KB al instalarse y el resto en segundo plano |

  La medición de 1.0 dio 3,76 MB de total, pero quedó contada de menos: la página y el service worker se repartían algunos archivos y unos 400 KB (por ejemplo el worker de pdf.js) figuraron como 0 KB.
- **Memoria:** miniaturas que se liberan al alejarse de la pantalla y se redibujan al volver; cada lienzo se libera (también si algo falla) antes de pasar a la página siguiente; los workers de qpdf y de fotos de documentos se cierran tras 60 s sin uso (comprobado: se cierran y vuelven a funcionar). Medido con `scripts/measure-memory.mjs` sobre `npm run build`, PDF de 300 páginas, una medición por caso (Edge, todos sus procesos):

  | | Antes | Después |
  |---|---|---|
  | App abierta, sin archivo | 348 MB | 312 MB |
  | Organizar páginas, tras recorrer las 300 miniaturas | +246 MB (300 lienzos) | +160 MB (24 lienzos) |
  | Organizar páginas, máximo | 652 MB | 525 MB |
  | Comprimir (Recomendada), máximo | 467 MB | 412 MB |
  | Comprimir, al terminar | 388 MB | 347 MB |

**Versión 1.4 (24/11/2026), revisión final:**
- **Peso:** la app completa (lo que se guarda para usarla sin conexión) pasó de 11.988 KB a 8.947 KB (−3.041 KB, −25 %) y el archivo único de 13.590 KB a 10.549 KB (−22 %). La pantalla de licencias suma 107 KB, que solo se cargan al abrirla. En la **1.4.1**, con Liberation Sans 2.1.5 (más caracteres, una sola copia), la app quedó en 9.688 KB (−2.300 KB, −19 % frente a la 1.3) y el archivo único en 11.569 KB (−15 %).
- **`npm audit`** (24/11/2026): 14 avisos moderados, todos de `firebase-tools` (solo se usa para publicar, no va dentro de la app); `npm audit --omit=dev`: 0. `npm audit fix --force` no se aplicó: bajaría `firebase-tools` de la 15 a la 13.
- **Sin HEIC** (decisión de la usuaria): se desinstaló `heic-to` (unos 3 MB) y se quitó la conversión. `.heic`, `.heif`, `image/heic` e `image/heif` ya no están en los tipos aceptados (zonas de carga, selectores de imagen ni `share_target`). `isHeic()` (en `src/lib/images.ts`) solo reconoce la foto para avisar: «Las fotos HEIC (formato de iPhone) no se pueden abrir aquí. Conviértela a JPG o envíala por WhatsApp, que la convierte sola.» Sale al soltarla o elegirla en Imágenes a PDF, Mejorar fotos, Escanear (cámara del sistema), Copia de cédula, Editar PDF y Firmar (`decodableBlob` y `rejectedImageMessage`), y al compartirla desde otra app (`receive.ts`). Al elegir una foto en el iPhone con "Seleccionar archivos", Safari suele entregarla ya como JPG.
- **Licencias:** `scripts/licenses.mjs` arma la lista al compilar (plugin `thirdPartyLicenses` en `vite.config.ts`): librerías de `dependencies` y lo que ellas traen (sin las opcionales), qpdf/libjpeg-turbo/zlib leídos del propio `qpdf.wasm`, las fuentes leídas de sus TTF y los recursos de `public/pdfjs/` con sus `LICENSE`. La pantalla "Acerca de y licencias" (`#/acerca`, `src/ui/about.ts`, enlace al pie del inicio) los lee del módulo `virtual:licencias`, así que funciona sin internet y en el archivo único. Cada compilación escribe también `LICENCIAS-TERCEROS.md` (no editarlo a mano). `npm run licencias` lo regenera sin compilar.
- **Liberation Sans 2.1.5 (OFL) en lugar de la 1.07 (GPL):** la que trae pdf.js es la versión 1.07.4, con licencia GPL v2 con excepción para fuentes. Por decisión de la usuaria se cambió por la versión oficial 2.1.5 (SIL Open Font License 1.1), descargada con su autorización de https://github.com/liberationfonts/liberation-fonts/releases/tag/2.1.5 y guardada sin cambios en `vendor/liberation-sans-2.1.5/` (normal, negrita, cursiva y negrita cursiva, `LICENSE`, `AUTHORS` y `ORIGEN.md` con la huella SHA-256 del archivo descargado).
  - `scripts/copy-pdfjs-assets.mjs` (se ejecuta antes de cada compilación) copia esos 4 archivos sobre los de pdf.js en `public/pdfjs/standard_fonts/` y su licencia como `LICENSE_LIBERATION`: pdf.js también la usa para mostrar los PDF que no traen sus fuentes.
  - La fuente "Sencilla" ya no lleva una copia aparte: `standardFontUrl()` (en `src/platform/web.ts` y `single.ts`) le da la dirección de esa misma copia (en el archivo único, los datos incrustados). Así la fuente va una sola vez en la app.
  - Diferencias con la 1.07: trae 2.328 caracteres (antes 669: suma griego, cirílico y más símbolos), por eso pesa más (410 KB por estilo, antes 139 KB). De los caracteres de la 1.07 solo le faltan 5 internos o de uso privado (U+2011, U+F001, U+F002, U+F005, U+FFFF) y cambia el ancho de 8 poco usados (por ejemplo, el punto medio «·»). Las letras, números, tildes, ñ y signos comunes miden igual. Los PDF con campos de formulario que incrustan la fuente completa (cuando falta un carácter en Helvetica) pesan unos 270 KB más.
- **Créditos (1.4.2):** al pie del inicio, junto a "Acerca de y licencias", el enlace «Hecho por JuiceeWrldd»; arriba de "Acerca de y licencias", el nombre de la app, la versión, «Creada por JuiceeWrldd» y «Herramientas PDF privadas: tus archivos nunca salen de tu dispositivo». El enlace va a https://github.com/JuiceeWrldd en una pestaña nueva (`target="_blank"`, `rel="noopener noreferrer"`) y está en `src/lib/author.ts`. Es solo texto: no se carga nada de GitHub (ni foto ni íconos) y la CSP no cambió. `package.json` tiene `"author": "JuiceeWrldd (https://github.com/JuiceeWrldd)"`. Lo prueba `tests/credits.spec.ts`.

---

## 11. Pendientes y problemas conocidos

No hay cambios de código pendientes conocidos. Las pruebas automáticas (Playwright) pasan; esto es lo que **falta probar con cosas reales**:

- **Celular de verdad:** instalar la app desde Firebase (https://pdf-studio-app-c2f59.web.app), usarla sin conexión, y el menú Compartir de Android (enviar desde PDF Studio y recibir en PDF Studio). En iPhone, el botón Compartir de Safari.
- **Cámara real** (celular y computador): Escanear con cámara y Copia de cédula; también con varias cámaras ("Cambiar de cámara"). Solo se probó con la cámara simulada del navegador.
- **Con un dedo de verdad** (celular o pantalla táctil): dibujo, resaltador, corrector, firmar dibujando, tapar datos, recortar, crear formularios y las esquinas de Mejorar fotos y Copia de cédula.
- **Fotos reales de documentos** en Mejorar fotos (papel arrugado, mesa clara, flash) y **cédulas de verdad** en Copia de cédula (reflejos, mesa blanca). **Imprimir** la copia de la cédula y medirla con una regla (85,6 × 54 mm).
- **Firma real** en papel (foto) en Firmar PDF.
- **Documentos reales** en PDF a texto y Comparar (contratos de Word, extractos con tablas, dos columnas: en dos columnas el texto puede salir mezclado) y **formularios reales** de bancos o entidades en Rellenar formularios (incluidos los que solo traen XFA).
- **Archivo único** en Chrome, Firefox y Safari (solo se probó en Edge).
- **A mano, una vez:** Esc para cancelar un recorte de imagen, Deshacer de un recorte aplicado y girar con Shift (pasos de 15°).

Problemas conocidos (menores):
- **Firmar:** la firma aparece en la página que se está viendo cuando termina de prepararse; si se cambia de página justo en ese momento, puede quedar en la nueva.
- En el panel del navegador de la app de escritorio de pruebas, las descargas pueden quedar un rato como `.tmp`. Es del entorno de pruebas, no de la app.

---

## 12. Próximas mejoras (desde la versión 1.1), en este orden

Mismas reglas de siempre: todo local, sin red, sin almacenamiento; trabajar por partes, verificar cada una y esperar la confirmación de la usuaria; commit y `git push` al terminar cada mejora; `npm run deploy` para publicarla.

### 12.1 Copia de cédula en un clic
- Herramienta nueva (sección Convertir o Editar): pide la foto del **frente** y del **reverso** (cámara o archivo; desde la 1.4, sin HEIC).
- Cada foto pasa por Mejorar fotos (recorte con 4 esquinas, corrección de perspectiva, filtro "documento") con detección automática de bordes si es posible y ajuste manual siempre disponible.
- Arma **una sola hoja tamaño Carta** (opción Oficio/A4) con las dos caras una debajo de la otra, a **tamaño real** del documento (85,6 × 54 mm, tipo tarjeta) por defecto, con opción de agrandar.
- Marca de agua opcional, activada por defecto: "Copia solo para trámite ante ___ – fecha ___" (campos editables, fecha de hoy dd/mm/aaaa), en mosaico sobre cada cara y **no removible** (la hoja se genera como imagen).
- Opción de agregar más documentos con el mismo formato (por ejemplo, otra cédula o la tarjeta de identidad).
- Botones: Descargar, Compartir (12.3) y Usar en otra herramienta (12.2).

**Avance, por partes (cada una espera la confirmación de la usuaria):**
- ✅ **Parte 1, captura (19/11/2026).** Herramienta `id-copy` en la sección Convertir del inicio. (Al principio también iba destacada en un bloque arriba de todo; el 23/11/2026 la usuaria pidió quitarlo: ahora aparece solo en su sección, como las demás, y se borró el código del bloque destacado.) Dos caras, cada una con "Tomar foto" (cámara en vivo con un recuadro de 85,6 × 54; pasa sola del frente al reverso y se apaga al terminar; sin cámara en vivo, la del sistema) y "Elegir archivo" (JPG, PNG o WEBP; también arrastrando la foto). Cada foto pasa por el editor de Mejorar fotos (4 esquinas con lupa, girar, enderezar, filtro; por defecto "Original" para no alterar la foto de la persona).
  - **Detección de bordes para tarjetas** (`detectCard` en `src/lib/scan/ops.ts`): las cédulas tienen franjas oscuras o de colores, así que no sirve buscar "la zona más clara" como con una hoja (la franja azul de la prueba quedaba afuera). Se mide el color de la mesa en el borde de la foto y es documento lo que se aparta de él; se aceptan tarjetas chicas en la foto (desde 3 %) y las esquinas se entran un poco más. Si falla, se intenta como hoja. Con las fotos de prueba quedan a menos de 2 % de las reales.
  - La cámara en vivo pasó a `src/lib/camera.ts`, compartida con Escanear con cámara.
  - Fotos de prueba de un documento inventado ("DOCUMENTO DE PRUEBA"): `scripts/make-id-test-photos.mjs`. Pruebas en `tests/id-copy.spec.ts`: está una sola vez en el inicio, en Convertir; bordes encontrados y ajuste manual, cámara simulada (frente → reverso → se apaga), foto HEIC (mensaje para convertirla).
  - Encontrado y corregido con las pruebas: si el frente aún se estaba preparando al tomar el reverso, la cámara volvía a pedir el frente.
- ✅ **Parte 2, la hoja (23/11/2026).** Papel Carta (215,9 × 279,4 mm), Oficio (215,9 × 330,2 mm, 8,5 × 13 pulgadas, el de Colombia) o A4; cédula a tamaño real (85,6 × 54 mm, norma ISO/IEC 7810 ID-1), "Más grande" (1,5×) o "El doble" (2×).
  - `src/tools/id-copy/sheet.ts`: `layoutSheet` ubica las caras en mm (cada documento en una columna, frente arriba y reverso abajo, centrado en la hoja; espacio entre caras de 12 mm o 30 % del alto, el que sea mayor; margen mínimo de 12 mm; si no cabe, achica y lo avisa). Ya contempla varios documentos (dos columnas) para la parte 4. `drawSheet` dibuja la misma hoja para la vista previa (con las miniaturas) y para el PDF (con cada cara procesada a buena resolución), así lo que se ve es lo que se descarga.
  - Cada cara se ajusta a la medida exacta de la tarjeta (no a la proporción estimada de la foto), con las esquinas redondeadas (radio 3,18 mm, como la tarjeta real: así no se ve la mesa en las esquinas) y una línea gris fina para recortar. Una cara vertical (más alta que ancha) se pone vertical.
  - El PDF lleva una sola imagen JPEG de la hoja completa a 300 DPI (Carta: 2550 × 3300 px), sin metadatos. Nombre: `copia-cedula_aaaa-mm-dd.pdf`. Se recuerda imprimir a "Tamaño real" o "100 %".
  - Pruebas: extraen la imagen del PDF y miden cada cara en mm: 85,6 × 54 con menos de 0,5 mm de diferencia, centradas a lo ancho y a lo alto, con 12 a 25 mm entre ellas; y Oficio al doble (171,2 × 108 mm).
- ✅ **Parte 3, marca de agua (23/11/2026).** Activada por defecto. Texto: «Copia solo para trámite ante {entidad} – {dd/mm/aaaa}» (sin entidad: «Copia solo para trámite – fecha», con un aviso para escribirla). Campo de la entidad (máx. 60 letras, mayúscula inicial en el celular, Enter cierra el teclado) con atajos "Banco", "EPS", "Notaría", "Empresa", "Universidad", "Inmobiliaria" que ponen la palabra y dejan el cursor al final; fecha con el selector de fechas del navegador, hoy por defecto; vista del texto exacto antes de descargar.
  - `drawWatermark` en `sheet.ts`: filas inclinadas −18° del mismo texto, corridas media palabra en filas alternas (como ladrillos), en negrita de 2,9 mm × escala, azul oscuro al 42 %, recortadas a la forma de cada cara. Se dibuja en la misma imagen de la hoja, así que no es una capa que se pueda quitar. Sin marca de agua se muestra un aviso.
  - Prueba: descarga con y sin marca de agua y compara la imagen de la hoja píxel por píxel: cambia más del 8 % de cada cara y ningún píxel fuera de ellas; el PDF sigue teniendo una sola imagen (no hay texto aparte que borrar).
- ✅ **Parte 4, más documentos y uso con el dedo (23/11/2026).** Botones "Otra cédula", "Tarjeta de identidad", "Licencia de conducción" y "Otro documento" (todos tamaño tarjeta, con frente y reverso); hasta 4 por hoja (`MAX_DOCUMENTS`). Cada documento tiene un menú "Tipo de documento" y "Quitar documento" (pide confirmación si ya tiene fotos).
  - Hoja: con un documento, frente arriba y reverso abajo; con varios, uno por fila (frente a la izquierda, reverso a la derecha, 12 mm entre ellos y entre filas): 4 documentos caben a tamaño real en Carta (252 de 255 mm útiles). Si no cabe con el tamaño elegido, se achica y se avisa.
  - La cámara pasa sola del frente al reverso del mismo documento y se apaga.
  - Con el dedo: todos los botones miden al menos 44 px de alto (se subieron a 44 px los botones de opciones de toda la app y los atajos de entidades); tocar una cara en la vista previa de la hoja la abre en el editor y baja la pantalla hasta él; "Listo, ver la hoja" vuelve a la vista previa; las manijas de las esquinas ya medían 44 px, no desplazan la página al arrastrarlas y muestran la lupa.
  - Pruebas: dos documentos en la hoja (dos filas, cuatro caras de 85,6 × 54 mm), límite de 4 y quitar con confirmación; en un celular simulado (Pixel 7): tamaño de todos los botones, tocar la hoja para abrir una cara y arrastrar una esquina con eventos táctiles. En total, 38 pruebas.
- **Pendiente de probar con cosas reales:** cámara de un celular, cédulas de verdad (reflejos, mesa blanca) e imprimir para medir con una regla.

### 12.2 Encadenar herramientas
- Junto al botón de descargar de cada herramienta, un botón **"Usar en otra herramienta"** que abre la lista de herramientas compatibles y pasa el resultado **en memoria**, sin descargarlo ni volver a cargarlo.
- Ejemplo: Escanear con cámara → Tapar datos → Proteger PDF.
- El archivo se pasa como bytes en memoria (nunca localStorage, IndexedDB ni caché). Al salir o presionar "Empezar de nuevo" se libera.
- Mostrar el recorrido ("Escaneado → Datos tapados → …") y conservar el nombre original con los sufijos de cada paso.
- Si el resultado son varios archivos (por ejemplo, Separar), dejar elegir cuál pasar o unirlos.

**Avance, por partes (cada una espera la confirmación de la usuaria):**
- ✅ **Parte 1, la base y las herramientas de PDF a PDF (24/11/2026).**
  - `src/lib/handoff.ts` guarda el archivo que pasa solo en una variable de la página, nada más mientras se abre la herramienta elegida. `main.ts` lo toma al navegar y lo entrega a la primera zona de carga de la herramienta (`offerReceiver` en `dropzone.ts`), como si se hubiera elegido el archivo; en cualquier otra navegación lo suelta. "Empezar de nuevo" vuelve a dibujar la herramienta sin el archivo y sin recorrido.
  - `src/ui/chain.ts`: botón "Usar en otra herramienta" y ventana "¿Con qué herramienta sigues?", que muestra el nombre, el peso, el recorrido y las herramientas agrupadas por sección. Se ofrecen las que tienen `input` en `registry.ts` (menos la abierta); cada herramienta tiene un `step` para el recorrido ("Datos tapados").
  - Herramientas que generan al presionar su botón (Unir, Organizar, Marca de agua, Numerar, Recortar, Firmar, Editar, Rellenar y Crear formularios, Tapar datos): `chainButton(botónPrincipal)` arma el modo encadenar y presiona el botón principal; la herramienta llama `deliver` en lugar de `downloadBytes`, que pasa el resultado en lugar de descargarlo. El ejecutor de tareas (`task.ts`) no muestra "se descargó" en ese caso. Comprimir y Reparar ya tienen el resultado en memoria: `chainResultButton`.
  - Proteger PDF recibe, pero no ofrece pasar (es el final del camino: un PDF con contraseña pediría la clave en la siguiente y saldría sin ella). Comparar, PDF a imágenes y PDF a texto reciben, pero no dan un PDF.
  - El nombre conserva el original con los sufijos de cada paso (`prueba_una-pagina_unido_organizado_datos-tapados_protegido.pdf`).
  - Pruebas en `tests/chain.spec.ts`: Unir → Organizar → Tapar datos → Proteger sin ninguna descarga en el camino y con el recorrido y el nombre correctos; el texto tapado no vuelve al pasar a Numerar; Cancelar no descarga y el botón principal sigue descargando; Comprimir → Reparar → Comparar; se libera con "Empezar de nuevo" y al volver al inicio, y no queda nada en localStorage, sessionStorage, IndexedDB, cookies ni en la caché. En total, 43 pruebas.
- ✅ **Parte 2, fotos y escaneos (24/11/2026).** Escanear con cámara, Mejorar fotos, Imágenes a PDF y Copia de cédula pasan su PDF con el mismo `chainButton` + `deliver`. En Escanear y Mejorar fotos (comparten `scan-enhance/workspace.ts`) el botón al principio solo aparecía con "Guardar como: Un PDF"; desde la parte 3 también pasa las imágenes. El recorrido usa el `step` de la herramienta abierta ("Escaneado" o "Fotos mejoradas"). Al pasar desde Escanear, la cámara se apaga al salir de la herramienta.
  - Pruebas: Escanear (cámara simulada) → Tapar datos sin descargas y con la cámara apagada; Mejorar fotos muestra u oculta el botón según "Guardar como" y pasa a Numerar; Imágenes a PDF → Marca de agua; Copia de cédula → Proteger (`copia-cedula_aaaa-mm-dd_protegido.pdf`). En total, 47 pruebas.
- ✅ **Parte 3, varios archivos e imágenes (24/11/2026).**
  - `chain.ts`: `deliverMany(archivos, nombreZip)` reemplaza a `downloadZip` y `deliverBlob` a `downloadBlob`; en modo encadenar convierten todo a bytes en memoria y abren la ventana con todos los archivos.
  - Varios PDF (Separar por rangos o cada página): la ventana pregunta "¿Qué quieres pasar?": "Los N unidos en un solo PDF" (por defecto; se unen con pdf-lib al elegir la herramienta, nombre del .zip con `.pdf`, por ejemplo `contrato_paginas-separadas.pdf`) o "Solo uno" (lista para elegir cuál). Unir PDF (`input: 'pdfs'`) los recibe por separado, para poder ordenarlos.
  - Imágenes (PDF a imágenes; Mejorar fotos y Escanear con "Guardar como: Imágenes"): pasan todas a las herramientas con `input: 'images'` (Imágenes a PDF y Mejorar fotos). Con esto, el botón de Mejorar fotos y Escanear ya se ve con las dos opciones de "Guardar como".
  - PDF a imágenes tiene `step: 'En imágenes'` para el recorrido. Si ninguna herramienta recibe el tipo de archivo, la ventana lo dice.
  - Pruebas: Separar → los 5 unidos a Numerar; Separar → solo la página 3 a Organizar; Separar → Unir PDF recibe los 5; PDF a imágenes → Imágenes a PDF (solo se ofrecen las de imágenes); Mejorar fotos pasa 2 imágenes a Imágenes a PDF. En total, 51 pruebas.
- ✅ **Parte 4, revisión final (24/11/2026). Versión 1.2.0.**
  - Celular (Pixel 7 simulado, con toques): Escanear → Tapar datos → Proteger. El botón mide al menos 44 px, la ventana cabe en la pantalla sin desplazamiento a los lados y todos sus botones miden al menos 44 px. Así se encontró que la X para cerrar las ventanas medía 40 px: ahora mide 44 px (también en "Mejorar foto").
  - Memoria con el PDF de 300 páginas (versión compilada, Edge, después de forzar la limpieza de memoria): al volver al inicio no queda ninguna ventana (`HTMLDialogElement`) ni archivo (`File`) en memoria. Tres vueltas de Organizar → Comprimir → Volver: sin encadenar, el total de Edge pasó de 486 a 521 MB; encadenando, de 549 a 573 MB (crece igual o menos: son las cachés del navegador, no copias del archivo). La memoria de JavaScript queda en 5 a 6 MB.
  - En total, 52 pruebas.

### 12.3 Compartir y recibir en el celular
- **Compartir:** botón "Compartir" en los resultados, con la Web Share API (`navigator.share` con archivos), para enviar a WhatsApp, correo, etc. sin pasar por Descargas. Si el navegador no lo soporta, ocultar el botón.
- **Recibir:** agregar `share_target` al manifest (método POST, archivos PDF e imágenes) para que PDF Studio aparezca en el menú "Compartir" del celular cuando la app está instalada. El service worker recibe el archivo y lo entrega a la app **solo en memoria** (sin guardarlo en caché ni almacenamiento) y la app pregunta con qué herramienta abrirlo.
- Probar en Android con la app instalada desde Firebase (requiere https). Documentar que en iPhone el menú Compartir de las PWA tiene limitaciones.

**Avance, por partes (cada una espera la confirmación de la usuaria):**
- ✅ **Parte 1, compartir (24/11/2026).**
  - Botón "Compartir" junto a "Usar en otra herramienta" en todas las herramientas que dan un archivo (`resultButtons(botónPrincipal)` en `chain.ts`, que pone los dos), en Comprimir y Reparar (`heldResultButtons`), en Proteger PDF (solo Compartir: `shareButton`) y en PDF a texto (`shareResultButton`: el texto como `.txt`, `text/plain`, porque más apps lo aceptan que `.md`).
  - Usa el mismo mecanismo que encadenar: `armChain('share')` y `deliver`/`deliverBlob`/`deliverMany` entregan a `shareFiles` (`src/ui/share.ts`) en lugar de a la ventana de herramientas. Varios archivos se comparten juntos.
  - El botón solo aparece si `navigator.canShare({ files: [PDF] })` es verdadero (Chrome y Edge en Android y Windows, Safari); si no, se oculta y queda Descargar.
  - Los navegadores solo abren el menú justo después de un toque. Si generar el archivo tardó y el permiso venció (`navigator.userActivation.isActive` falso, o `NotAllowedError`), aparece "Tu archivo está listo" con un botón "Compartir" para un toque nuevo. Si la persona cierra el menú (`AbortError`), no se muestra nada.
  - Privacidad: el archivo solo sale hacia la app que la persona elige en el menú del sistema; la app no lo envía a ningún otro lado. No se guarda nada: al cerrar, se suelta.
  - Pruebas en `tests/share.spec.ts`, con un menú Compartir simulado (el real del sistema no se puede abrir en una prueba automática): Unir → Compartir sin descargar; Separar comparte los 5 juntos; Proteger comparte el PDF con contraseña y vacía los campos; Comprimir y PDF a texto (.txt); "Tu archivo está listo" cuando se necesita un toque nuevo; sin soporte, el botón no aparece. En total, 58 pruebas.
- ✅ **Parte 2, recibir (24/11/2026).**
  - `public/manifest.webmanifest`: `share_target` con `action: ./recibir-archivo`, POST `multipart/form-data`, campo `archivos` que acepta PDF y fotos (JPG, PNG, WEBP; HEIC/HEIF hasta la 1.3).
  - `pwa/sw.template.js`: un POST a `./recibir-archivo` se responde en el propio service worker (nunca llega a Firebase): lee los archivos, los deja solo en una variable (memoria, nunca en la caché) y redirige a `./#/recibir`. La app los pide con el mensaje `pedir-compartidos` (por un `MessageChannel`); se entregan una sola vez y se sueltan. Si nadie los pide en un minuto, también se sueltan.
  - `takeSharedFiles()` en `src/platform/web.ts` (en la versión de un solo archivo devuelve una lista vacía: no se instala).
  - `src/ui/receive.ts`, pantalla "Archivos recibidos" (`#/recibir`, se carga aparte como las herramientas): separa los PDF de las fotos y para cada grupo ofrece "Elegir la herramienta", que abre la misma ventana de "Usar en otra herramienta" con el paso "Compartido desde otra app" en el recorrido. Con un solo tipo de archivo, la ventana se abre sola. Archivos que no son PDF ni imagen se nombran en un aviso. Si no llegó nada (por ejemplo, el celular cerró el service worker), lo dice y ofrece "Ir al inicio".
  - La CSP sigue con `form-action 'none'`: el menú Compartir no envía un formulario de la página, así que no le afecta.
  - Pruebas en `tests/receive.spec.ts`: el envío del celular se simula con un formulario en una página en blanco (fuera de la app) hacia `./recibir-archivo`, con la app ya controlada por el service worker. Un PDF → Organizar (5 páginas, recorrido "Compartido desde otra app", nada en la caché y no se puede pedir otra vez); dos fotos → solo se ofrecen las herramientas de imágenes; PDF y fotos juntos → dos grupos; un archivo que no se puede abrir; `#/recibir` sin nada. También pasan con los encabezados de Firebase (`serve-with-headers.mjs`). En total, 63 pruebas.
- ✅ **Parte 3, publicación (24/11/2026). Versión 1.3.0.**
  - README: pasos para probar en un Android (instalar desde Chrome; si ya estaba instalada, desinstalar y volver a instalar para que el celular registre el `share_target` de inmediato, porque la app instalada en Android actualiza su manifest por su cuenta y puede tardar hasta un día), y lo que el iPhone no permite.
  - **iPhone:** Safari (iOS 15+) sí tiene `navigator.share` con archivos, así que el botón Compartir funciona. Pero WebKit no implementa `share_target`: una app web instalada en iPhone no aparece en el menú Compartir del sistema, así que ahí no se puede recibir. Tampoco en Windows ni en macOS (Chrome solo lo usa en Android y ChromeOS). Firefox para Android no tiene `share_target`.
  - Publicada con `npm run deploy` y revisada en la dirección real (manifest con `share_target`, recibir y compartir sin internet).
- **Datos del navegador borrados:** Si se borran los datos del navegador (o los "datos del sitio" de PDF Studio), también se borra la copia de la app que guarda el service worker. Hay que **abrir la app una vez** (con internet) antes de volver a compartirle archivos desde otra app: si no, el menú Compartir no encuentra quién reciba el archivo y aparece un error del sitio.
- **Pendiente de probar con un celular de verdad:** el menú Compartir de Android (enviar y recibir), con la app instalada desde Firebase.

### 12.4 OCR — en pausa por decisión de la usuaria
> En pausa (24/11/2026): no se va a hacer por ahora. Lo de abajo queda como idea para el futuro.

- Reconocimiento de texto en PDF escaneados y fotos (español), por ejemplo con Tesseract compilado a WebAssembly, incluido en el proyecto (nada de CDN).
- El modelo de idioma se descarga **desde la propia app** solo la primera vez que se usa, para no hacer más pesada la carga inicial; luego queda en la caché de archivos de la app (nunca documentos).
- Resultado: PDF con texto que se puede buscar y copiar, y opción de exportar a texto.

### 12.5 Mantenimiento
- Cada 2 o 3 meses: actualizar dependencias (`npm outdated`, `npm update` y revisar versiones mayores con cuidado), `npm audit`, correr `npm test` y `npm run test:fonts`, revisar que no haya peticiones externas, hacer commit, `git push` y `npm run deploy`.
- Hacer commit solo en el repositorio de PDF Studio (nunca en otro repositorio de la carpeta de usuario) y usar el correo privado de GitHub.
- **pdf-lib:** en cada mantenimiento, revisar su estado (últimas versiones y problemas abiertos en https://github.com/Hopding/pdf-lib: hace tiempo que no publica versiones nuevas). Si aparece algún problema (un error que afecte a la app, un aviso de seguridad o que deje de funcionar con los navegadores), evaluar cambiarlo por `@cantoo/pdf-lib`, una continuación mantenida que se usa igual; después del cambio, correr todas las pruebas y `npm run test:fonts`.
- `LICENCIAS-TERCEROS.md` se regenera solo al compilar: revisar en el `git diff` que las versiones nuevas aparezcan y que no se haya colado una librería con una licencia distinta.

**Registro de mantenimientos**

| Fecha | Versión | Qué se hizo |
|---|---|---|
| 25/11/2026 | 1.4.3 | **Dependencias:** `npm outdated` no mostró versiones mayores; se actualizaron las menores y de parche con `npm update`: Lucide 1.72.0 → 1.80.0 (la única que va dentro de la app), Vite 8.3.7 → 8.3.8, firebase-tools 15.36.0 → 15.37.0 y @napi-rs/canvas 1.1.1 → 1.2.1 (estas tres solo se usan para compilar, publicar y en las pruebas). JSZip y pdf-lib siguen usando las mismas versiones de sus piezas internas (npm solo las movió de carpeta). **Licencias:** `scripts/licenses.mjs` ahora busca cada pieza como Node (subiendo carpeta por carpeta), para listar la versión que de verdad va en la app (sin el arreglo habría mostrado safe-buffer 5.2.1 y string_decoder 1.3.0 en lugar de las 5.1.2 y 1.1.1 de JSZip); en `LICENCIAS-TERCEROS.md` solo cambió Lucide. **pdf-lib:** sigue en 1.17.1 (mayo de 2022), sin avisos de seguridad ni avisos en `npm audit`; el repositorio no recibe cambios desde julio de 2024 y cierra solos los problemas sin respuesta. Dos problemas recientes: [#1802](https://github.com/Hopding/pdf-lib/issues/1802), un PDF con una entrada dañada en la tabla `xref` no se abre ("Failed to parse number"); se comprobó: pdf-lib falla, `@cantoo/pdf-lib` 2.11.1 y pdf.js lo abren; en la app, pdf.js lo muestra pero las herramientas que modifican el PDF dicen que está dañado. (Aquí se anotó que Reparar PDF lo arreglaba: no se había comprobado y no era así; ver la 1.4.4.) Y [#1799](https://github.com/Hopding/pdf-lib/issues/1799), nombres y referencias que quedan en memoria después de cerrar un documento: en una pestaña del navegador el efecto es pequeño y se libera al recargar. Queda a decisión de la usuaria cambiar a `@cantoo/pdf-lib`. **`npm audit`:** 14 avisos moderados, todos de `firebase-tools` (solo para publicar); `npm audit --omit=dev`: 0. No se aplicó `--force` (bajaría firebase-tools a la 13). **Pruebas:** pasan las 70 de `npm test` (ninguna petición externa) y `npm run test:fonts`. |
| 25/11/2026 | 1.4.4 | **"Reparar y continuar"** (por decisión de la usuaria, en lugar de cambiar a `@cantoo/pdf-lib`): al cargar un PDF, las herramientas que lo modifican revisan si pdf-lib lo abre (unos 80 ms con 300 páginas); si no, `src/ui/repair-prompt.ts` muestra "Este PDF tiene daños" con **Reparar y continuar** y **Omitir este archivo**. `src/lib/repair-in-memory.ts` lo repara en memoria: primero qpdf y, si no basta, pdf-lib tolerante; si tampoco abre, pdf-lib con las tablas xref clásicas en blanco (pdf-lib lee los objetos uno por uno y no las necesita). Sirve solo si después pdf-lib lo abre y pdf.js lo muestra; si no, se muestra el mensaje de siempre. Aviso: «"archivo" tenía daños y se reparó aquí mismo…». PDF a imágenes, PDF a texto y Comparar llevan `readOnly: true` en `createPdfLoader` y no preguntan. **Hallazgo:** el qpdf de qpdf-wasm 0.3.1 no reconstruye índices dañados ni ausentes (falla con "invalid xref entry" y "can't find startxref"); Reparar PDF arreglaba los archivos incompletos gracias a su segundo intento con pdf-lib. Ahora Reparar PDF usa el mismo `rewriteWithPdfLib` y también arregla la tabla xref dañada. **Licencias:** `scripts/licenses.mjs` leía mal la versión de qpdf (tomaba "11.7.0" de un texto de ayuda); la real es **12.2.0** (la misma que da `qpdf --version`). **Pruebas:** `test-files/prueba_xref-danada.pdf` (lo crea `scripts/make-extra-test-files.mjs`) y `tests/repair-continue.spec.ts` (reparar y seguir, unir varios, omitir, Reparar PDF, falla de la reparación, herramientas que solo leen) y una en el archivo único; pasan las 78 de `npm test` y `npm run test:fonts`. |
| 04/12/2026 | 1.4.5 | **Repositorio público** (para mostrarlo en una postulación): el README empieza con una presentación (qué problema resuelve, enlace a la app, 4 capturas en `docs/capturas/`, funciones, tecnologías, "Arquitectura de privacidad" con las pruebas que la verifican, "Cómo se construyó" con la asistencia de Claude Code, y la licencia), y el manual de uso sigue debajo. Las capturas se generan con `npm run capturas` (`scripts/make-screenshots.mjs`, con documentos inventados de `test-files/`). Licencia **MIT** a nombre de JuiceeWrldd (`LICENSE`, y `license` y `repository` en `package.json`). En "Acerca de", debajo de «Creada por JuiceeWrldd», el enlace al código fuente (github.com/JuiceeWrldd/pdf-studio-app) y «Licencia MIT»; `tests/credits.spec.ts` lo comprueba. Este documento pasó a `docs/INSTRUCCIONES_PDF_Studio.md`. Antes de hacerlo público se revisó que el código y el historial de Git no tengan datos personales: todos los commits usan el correo privado de GitHub. |
