# PDF Studio

**Herramientas PDF que funcionan por completo en el navegador: tus documentos nunca se suben a un servidor.**

👉 **App publicada:** [pdf-studio-app-c2f59.web.app](https://pdf-studio-app-c2f59.web.app) · Licencia [MIT](LICENSE) · [Documento de especificación y bitácora del proyecto](docs/INSTRUCCIONES_PDF_Studio.md)

## Qué es y qué problema resuelve

Para unir, firmar, comprimir o sacar la copia de una cédula, lo habitual es usar un sitio web que **sube el documento a sus servidores**. Con contratos, extractos bancarios, historias clínicas o documentos de identidad, eso significa entregar datos personales a un tercero sin saber qué hace con ellos.

PDF Studio hace ese mismo trabajo **dentro del navegador**: los archivos se leen en la memoria del equipo, se procesan ahí y el resultado se descarga directamente. No hay servidor de procesamiento, cuentas, anuncios ni analítica, y la app sigue funcionando sin internet. Está pensada para personas sin conocimientos técnicos: la interfaz está en español, tiene botones grandes y funciona en el computador y en el celular.

## Capturas

| Inicio (modo claro) | Inicio (modo oscuro) |
|---|---|
| ![Pantalla de inicio en modo claro](docs/capturas/inicio-claro.png) | ![Pantalla de inicio en modo oscuro](docs/capturas/inicio-oscuro.png) |

| Editar PDF | Copia de cédula en el celular |
|---|---|
| ![Editor de PDF con un texto agregado sobre un contrato de prueba](docs/capturas/editor.png) | <img src="docs/capturas/copia-cedula-celular.png" alt="Copia de cédula en el celular: hoja lista para imprimir con marca de agua" width="300"> |

Las capturas usan documentos inventados de prueba y se generan con `npm run capturas`.

## Funciones

- **21 herramientas:** unir, separar, organizar y comparar PDF; comprimir y reparar; imágenes a PDF, PDF a imágenes, PDF a texto (.txt o Markdown); escanear con la cámara y mejorar fotos de documentos (perspectiva y filtros tipo escáner); editar (texto, imágenes, formas, dibujo, resaltador), marca de agua, numerar páginas, firmar, recortar; rellenar y crear formularios; proteger con contraseña y tapar datos con borrado real.
- **Copia de cédula:** frente y reverso desde la cámara o desde archivo, recortados solos y puestos a tamaño real en una hoja Carta, Oficio o A4, con marca de agua para el trámite.
- **PDF protegidos y dañados:** abre PDF con contraseña y ofrece reparar en memoria los que tienen la estructura dañada.
- **Encadenar y compartir:** el resultado de una herramienta pasa a otra sin descargarlo; en Android, la app instalada recibe archivos desde el menú Compartir.
- **Modo oscuro, app instalable (PWA) que funciona sin conexión** y una versión de **un solo archivo HTML** que se abre con doble clic.

## Tecnologías

- **TypeScript** y **Vite**, sin framework de interfaz; cada herramienta se carga por partes al abrirla.
- **pdf.js** para mostrar páginas y leer el texto; **pdf-lib** (con fontkit) para crear y modificar PDF.
- **qpdf compilado a WebAssembly** para cifrar, descifrar, reparar y comprimir, en un Web Worker.
- **Web Workers** para el trabajo pesado (fotos de documentos, comparación de textos, qpdf).
- **PWA** con un service worker propio, para instalarla y usarla sin conexión.
- **Playwright**: 78 pruebas de punta a punta sobre la versión compilada y la de un solo archivo, en Microsoft Edge.
- **Firebase Hosting**, solo para servir los archivos estáticos (sin SDK de Firebase ni otros servicios).

## Arquitectura de privacidad

La privacidad no depende de una promesa: está impuesta por el navegador y comprobada por las pruebas.

- **Política de seguridad de contenido (CSP).** La misma política va en `index.html` y en los encabezados de `firebase.json`:
  `default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self' blob: data:; form-action 'none'; object-src 'none'; base-uri 'none'; …`
  El navegador bloquea cualquier conexión, script, fuente o envío de formulario hacia otro dominio. La única excepción es `'wasm-unsafe-eval'`, necesaria para ejecutar el WebAssembly local de pdf.js y qpdf.
- **Sin red.** No hay servidor de procesamiento ni API. Las librerías, las fuentes (con licencia OFL), los íconos y el WebAssembly van dentro de la app; nada se descarga de CDN ni de terceros. No hay analítica ni rastreo.
- **Sin almacenamiento.** La app no usa localStorage, sessionStorage, IndexedDB ni cookies. Los documentos, las fotos de la cámara, las firmas y las contraseñas solo existen en memoria mientras se usa la herramienta; incluso la elección de modo claro u oscuro dura solo lo que dura la pestaña.
- **Service worker que solo guarda la app.** Al compilar se genera la lista exacta de archivos de la app (código, fuentes, íconos y recursos de pdf.js); el service worker solo guarda y responde esas direcciones y deja pasar cualquier otra petición sin guardarla. Nunca ve ni guarda un documento.
- **Archivos limpios.** Los PDF que genera salen sin autor ni título heredados; "Tapar datos" convierte las páginas tapadas en imagen para que lo que había debajo deje de existir, y recortar una imagen en el editor guarda solo la parte visible.

**Cómo se verifica (en `tests/`):**
- Todas las pruebas usan un *fixture* automático que **falla la prueba si la página hace una sola petición** a una dirección distinta de `localhost`.
- `pwa-offline.spec.ts` comprueba que la caché solo contiene archivos de la app, que localStorage, sessionStorage, IndexedDB y cookies están vacíos y que todo funciona sin conexión.
- `credits.spec.ts` comprueba que la CSP es idéntica en `index.html` y `firebase.json`.
- `single-file.spec.ts` abre la versión de un solo archivo con `file://`, sin servidor.

## Cómo se construyó

PDF Studio se desarrolló con asistencia de **Claude Code** (Anthropic). Yo definí los requisitos y la arquitectura de privacidad, revisé cada etapa, probé la app y tomé las decisiones; Claude Code escribió la mayor parte del código. El trabajo se hizo por etapas, cada una verificada antes de seguir con la siguiente; el proceso completo, con las decisiones técnicas y lo que se comprobó en cada paso, está en el [documento de especificación y bitácora del proyecto](docs/INSTRUCCIONES_PDF_Studio.md). Por eso los commits llevan la línea `Co-Authored-By: Claude`.

## Licencia

El código de PDF Studio se publica con la [licencia MIT](LICENSE). Las librerías y fuentes de terceros que van dentro de la app conservan sus propias licencias (MIT, Apache 2.0, SIL Open Font License y otras), listadas en [`LICENCIAS-TERCEROS.md`](LICENCIAS-TERCEROS.md) y en la pantalla "Acerca de y licencias" de la app.

---

# Manual de uso

> **Versión 1.4.5.** Las 21 herramientas están listas (y en "Acerca de y licencias", al pie del inicio, están las librerías y fuentes que usa), se pueden **encadenar** ("Usar en otra herramienta", desde la 1.2) y sus resultados se pueden **compartir** (en el celular, PDF Studio también recibe archivos desde el menú Compartir); en la 1.1 llegó **Copia de cédula**. Además: modo oscuro, app instalable que funciona sin conexión y una versión de un solo archivo HTML que se abre con doble clic.

## Cómo instalar y ejecutar

Necesitas [Node.js](https://nodejs.org) instalado. En una terminal, dentro de la carpeta del proyecto:

```bash
npm install
```

Para usar la app mientras se desarrolla (se abre en `http://localhost:5190`):

```bash
npm run dev
```

Para generar la versión final en la carpeta `dist/`:

```bash
npm run build
```

Para abrir esa versión final en `http://localhost:4173`:

```bash
npm run start
```

### Versión de un solo archivo (sin instalar nada)

Para crear `dist-single/PDF Studio.html`, un único archivo de unos 13 MB con toda la app adentro:

```bash
npm run build:single
```

Ese archivo se puede copiar a cualquier computador (o a una memoria USB) y se abre con **doble clic**, sin servidor y sin internet. Funciona en Chrome y Edge. Diferencias con la versión normal:

- No se instala como app ni guarda nada en el navegador (no tiene service worker).
- "Escanear con cámara" no puede usar la cámara en vivo, porque el navegador solo la permite en páginas `https` o `localhost`. Usa "Tomar o elegir una foto".
- Firefox y Safari pueden bloquear algunas funciones en archivos abiertos con doble clic; ahí conviene la versión normal.

### App instalable (PWA)

La versión de `dist/` se puede **instalar** desde el navegador (ícono "Instalar" en la barra de direcciones de Chrome o Edge, o "Agregar a la pantalla de inicio" en el celular). Después de abrirla una vez, funciona **sin conexión**, incluso si el servidor está apagado.

Para eso usa un *service worker* que guarda en el navegador **solo los archivos de la app** (código, fuentes, íconos y recursos de pdf.js). Nunca guarda tus documentos, fotos ni textos: esos se leen en la memoria y no pasan por la red. Cuando hay una versión nueva de la app, se usa al cerrar todas sus pestañas y volver a abrirla.

**Carga por partes.** Para que la primera visita sea rápida (sobre todo en el celular), al abrir la app solo se descarga la pantalla de inicio (unos 21 KB por internet, antes 628 KB). Cada herramienta trae su código al abrirla, y las piezas grandes llegan solo cuando se necesitan: qpdf al abrir un PDF protegido o usar Proteger, Reparar o Comprimir; las fuentes y fontkit al escribir texto. Mientras tanto, con la app ya en pantalla, el service worker guarda todo lo demás en segundo plano (de a pocos archivos), así que unos segundos después la app completa funciona sin internet. Si se pierde la conexión antes de que termine, la herramienta que falte avisa que hay que conectarse un momento.

### Publicar en internet (Firebase Hosting)

La app está configurada para publicarse en **Firebase Hosting** (plan gratuito Spark), en el proyecto `pdf-studio-app-c2f59`. Firebase solo entrega los archivos de la app: no se usa ningún otro servicio de Firebase (ni Analytics, Firestore, Storage, Functions o Authentication) y la app no incluye el SDK de Firebase. Tus documentos siguen sin salir de tu computador o celular.

**La primera vez**, inicia sesión con tu cuenta de Google (se abre el navegador para autorizar):

```bash
npx firebase login
```

**Para publicar** (compila la app y la sube):

```bash
npm run deploy
```

Al terminar, la app queda en `https://pdf-studio-app-c2f59.web.app` (y en `https://pdf-studio-app-c2f59.firebaseapp.com`).

**Para actualizar** después de cambiar algo, se repite `npm run deploy`. Quien ya tenga la app abierta o instalada recibe la versión nueva así:

- La app revisa si hay una versión nueva cada vez que se abre (los archivos `index.html`, `sw.js` y `manifest.webmanifest` se publican con `Cache-Control: no-cache`, así que siempre se consulta la última).
- La versión nueva se descarga en segundo plano y se usa **al cerrar todas las pestañas de la app (o la app instalada) y volver a abrirla**. Así una pestaña abierta nunca mezcla archivos de dos versiones.
- Los archivos de `assets/` llevan su huella en el nombre y se guardan un año en caché: cada versión trae nombres nuevos.

Si algo sale mal, en la consola de Firebase (Hosting → historial de versiones) se puede volver a la versión anterior con "Revertir".

**Qué hay en la configuración** (`firebase.json` y `.firebaserc`):

- Carpeta publicada: `dist/`. Proyecto: `pdf-studio-app-c2f59`.
- Encabezados de seguridad en todas las respuestas: la misma política de seguridad (CSP) de `index.html`; `X-Content-Type-Options: nosniff`; `Referrer-Policy: no-referrer`; `Permissions-Policy: camera=(self), microphone=(), geolocation=()` (la cámara solo para la propia app, sin micrófono ni ubicación); `X-Frame-Options: DENY` (nadie puede meter la app dentro de otra página); `Cross-Origin-Opener-Policy: same-origin` (otra página que abra la app no puede manejar su ventana); `Cross-Origin-Resource-Policy: same-origin` (otros sitios no pueden cargar los archivos de la app).
- Caché: `no-cache` en `/`, `index.html`, `sw.js` y `manifest.webmanifest`; un año (`immutable`) en `assets/`; lo demás (íconos, recursos de pdf.js) con la caché normal de Firebase.

Para comprobar los encabezados ya publicados:

```bash
curl -I https://pdf-studio-app-c2f59.web.app/sw.js
```

> El emulador local de Firebase (`firebase emulators:start`) no aplica los encabezados en Windows: convierte las rutas a barras invertidas y ninguna regla coincide. En Firebase Hosting (y en Mac o Linux) sí se aplican. Para probar la app con los encabezados en tu computador, después de `npm run build` usa `node scripts/serve-with-headers.mjs` (sirve `dist/` en `http://localhost:4173` con las reglas de `firebase.json`); `npm test` usa ese servidor si ya está abierto.

### Copia de seguridad en GitHub

El código está guardado en GitHub: https://github.com/JuiceeWrldd/pdf-studio-app (rama `main`).

Un commit solo guarda los cambios **en este computador**. Para que queden también en GitHub, **después de cada commit hay que hacer**:

```bash
git push
```

Si el computador se daña o se pierde, el proyecto se recupera con `git clone https://github.com/JuiceeWrldd/pdf-studio-app.git` y `npm install`. En GitHub solo está el código: nunca los archivos de prueba, la app compilada ni documentos tuyos (ver `.gitignore`). Los commits usan tu correo privado de GitHub (`…@users.noreply.github.com`), no tu correo personal.

### Pruebas

Para crear los archivos de prueba en la carpeta `test-files/`:

```bash
npm run test-files
```

Para correr todas las pruebas automáticas (compila las dos versiones y prueba cada herramienta en Microsoft Edge):

```bash
npm test
```

Para comprobar que todas las fuentes salen completas en los PDF:

```bash
npm run test:fonts
```

Para medir cuánto se descarga al abrir la app y cuánta memoria usa (útil después de actualizar dependencias):

```bash
node scripts/measure-load.mjs https://pdf-studio-app-c2f59.web.app/ --mobile
```

```bash
node scripts/measure-memory.mjs
```

El primero mide la primera visita (sin nada guardado) en la dirección indicada; con `--mobile` simula un celular y con `--detalle` lista los archivos más pesados. El segundo necesita `npm run build` y `npm run start` abiertos, y mide la memoria con el PDF de 300 páginas en Organizar páginas y Comprimir.

## Herramientas

| Sección | Herramienta | Estado |
|---|---|---|
| Organizar | Unir PDF | Lista |
| Organizar | Separar PDF (extraer, por rangos, cada página) | Lista |
| Organizar | Organizar páginas (rotar, reordenar, eliminar) | Lista |
| Organizar | Comparar PDF (lado a lado, diferencias de texto resaltadas) | Lista |
| Optimizar | Comprimir PDF (ligera, recomendada, máxima) | Lista |
| Optimizar | Reparar PDF | Lista |
| Convertir | **Copia de cédula**: frente y reverso con la cámara o desde archivo, en una hoja Carta, Oficio o A4 a tamaño real, con marca de agua para el trámite; hasta 4 documentos por hoja | Lista (versión 1.1) |
| Convertir | Imágenes a PDF (JPG, PNG, WEBP), con "Mejorar foto" | Lista |
| Convertir | PDF a imágenes (JPG o PNG; 72, 150 o 300 DPI) | Lista |
| Convertir | Escanear con cámara | Lista |
| Convertir | Mejorar fotos de documentos (perspectiva, giro, filtros tipo escáner) | Lista |
| Convertir | PDF a texto (.txt o Markdown) | Lista |
| Editar | Editar PDF: textos, fecha, imágenes, formas, dibujo, resaltador, corrector, girar y recortar | Lista |
| Editar | Marca de agua (con opción no removible) | Lista |
| Editar | Numerar páginas | Lista |
| Editar | Firmar PDF (dibujada o desde una foto, con texto debajo) | Lista |
| Editar | Recortar PDF (esta página, todas o algunas) | Lista |
| Editar | Rellenar formularios (con opción de aplanar) | Lista |
| Editar | Crear formularios (texto, casilla, opciones, lista) | Lista |
| Seguridad | Proteger PDF (poner contraseña) | Lista |
| Seguridad | Tapar datos (borrado real: la página pasa a imagen) | Lista |
| Todas | Abrir PDF protegidos (contraseña o protección contra cambios) | Lista |

**Modo oscuro:** la app usa el mismo modo que tu Windows o tu celular y cambia sola si el sistema cambia. Con el botón de arriba a la derecha (luna o sol) puedes cambiarlo a mano; esa elección dura mientras la pestaña esté abierta y no se guarda en ningún lado. Las páginas de tus PDF se ven siempre con sus colores reales.

En la pantalla de inicio hay un **buscador**: escribe lo que quieres hacer ("firmar", "cédula", "foto", "contraseña") y presiona Enter.

## Copia de cédula (versión 1.1)

Está en la sección **Convertir** de la pantalla de inicio (o escribe "cédula" en el buscador).

1. Para cada cara (**Frente** y **Reverso**) toca **Tomar foto** o **Elegir archivo** (JPG, PNG o WEBP). En el computador también puedes soltar la foto sobre la cara.
2. Con la cámara, un recuadro con la forma de la cédula ayuda a encuadrarla. Después del frente, la cámara pasa sola al reverso y se apaga al terminar.
3. Los bordes del documento se buscan solos. Revisa las 4 esquinas en "Ajustar"; con el dedo aparece una lupa para ubicarlas bien.
4. En **La hoja** elige el papel (Carta, Oficio o A4) y el tamaño: **Tamaño real** (8,56 × 5,4 cm, como la cédula; es el que piden casi todos los trámites), **Más grande** o **El doble**. La vista previa muestra la hoja tal como se va a descargar: el frente arriba y el reverso abajo, centrados.
5. **Marca de agua** (activada desde el principio): escribe para qué entidad es la copia; los botones "Banco", "EPS", "Notaría"… ponen la palabra para que solo completes el nombre. La fecha es la de hoy y se puede cambiar. Debajo se ve el texto exacto: «Copia solo para trámite ante Banco de Bogotá – 23/11/2026». Se repite inclinado sobre cada cara, en azul semitransparente, y queda dentro de la imagen: no se puede borrar.
6. **Descargar PDF.** Al imprimir, elige "Tamaño real" o "100 %" (no "Ajustar a la página"); si no, la impresora la agranda o la achica.

La hoja se guarda como una sola imagen de 300 DPI dentro del PDF. Las esquinas de cada cara se redondean como las de la tarjeta, con una línea fina alrededor para recortarla.

**Más documentos en la misma hoja:** en "Agregar otro documento" toca **Otra cédula**, **Tarjeta de identidad**, **Licencia de conducción** u **Otro documento** (cualquiera del tamaño de una tarjeta). Caben hasta 4 en una hoja Carta a tamaño real: cada documento va en una fila, con el frente a la izquierda y el reverso a la derecha. Cada documento tiene su menú "Tipo de documento" y su botón "Quitar documento".

**En el celular:** todos los botones son grandes para el dedo. Al tocar una cara (en su recuadro o en la vista previa de la hoja) se abre su editor y la pantalla baja hasta él; para mover una esquina, arrástrala con el dedo y una lupa muestra lo que queda debajo. "Listo, ver la hoja" lleva de vuelta a la vista previa.

## Usar en otra herramienta (versión 1.2)

Junto al botón de descargar hay un botón **Usar en otra herramienta**. Abre una lista con las herramientas que pueden recibir el resultado; al elegir una, el archivo pasa directo, sin descargarlo ni volver a cargarlo. Por ejemplo: Unir → Organizar páginas → Tapar datos → Proteger PDF.

- Arriba de la herramienta se ve el recorrido ("Unido → Organizado → Ahora: Tapar datos").
- El nombre conserva el original con lo que hizo cada paso: `contrato_unido_organizado_datos-tapados_protegido.pdf`.
- El archivo pasa solo en la memoria de la página: no se guarda en el navegador. Se suelta al volver al inicio, al presionar "Empezar de nuevo" o al cerrar la ventana sin elegir.
- Proteger PDF es el final del camino: un PDF con contraseña no se pasa a otra herramienta.
- Funciona en todas las herramientas que dan un archivo, incluidas Escanear con cámara, Mejorar fotos, Imágenes a PDF y Copia de cédula. Por ejemplo: Escanear con cámara → Tapar datos → Proteger PDF.
- **Varios archivos** (Separar por rangos o página por página): eliges si pasan **unidos en un solo PDF** o **solo uno** de ellos. A Unir PDF pasan todos por separado, para poder ordenarlos.
- **Imágenes** (PDF a imágenes, o Mejorar fotos guardando imágenes): pasan todas juntas a Imágenes a PDF o a Mejorar fotos.

## Compartir y recibir (versión 1.3)

Junto al botón de descargar hay un botón **Compartir**. Abre el menú Compartir del celular (o de Windows) para enviar el resultado a WhatsApp, al correo, a Drive…, sin pasar por la carpeta de Descargas. Si hay varios archivos (Separar, PDF a imágenes), se comparten todos juntos. En PDF a texto se comparte el texto como archivo `.txt`.

- El archivo solo sale del equipo hacia la app que tú elijas en ese menú.
- Si el navegador no puede compartir archivos, el botón no aparece: usa Descargar.
- Si el archivo tardó en prepararse, el navegador pide un toque nuevo: aparece "Tu archivo está listo" con otro botón **Compartir**.

**Recibir en PDF Studio:** con la app instalada en el celular (Android), PDF Studio aparece en el menú Compartir de otras apps (WhatsApp, Archivos, Galería…). Al elegirla, se abre la pantalla **Archivos recibidos**, que pregunta con qué herramienta abrirlos (PDF por un lado, fotos por otro). Los archivos pasan solo en memoria: no se guardan.

## Cómo usar Editar PDF

- **Elegir una herramienta:** Texto, Fecha de hoy, Imagen, Rectángulo, Círculo, Línea, Flecha, Dibujar, Resaltador o Corrector. Después de colocar una imagen, fecha o forma, la app vuelve sola a "Seleccionar"; Texto, Dibujar y Resaltador quedan activas para seguir.
- **Mover:** arrastra el elemento. Nada se puede sacar de la página.
- **Texto:** haz clic en la página y escribe; Enter hace un salto de línea; haz clic afuera para terminar. Doble clic para volver a cambiarlo.
  - Los óvalos de los **lados** cambian el ancho del cuadro (el texto se acomoda en varias líneas).
  - Los círculos de las **esquinas** cambian el tamaño de la letra.
  - Hay tres fuentes, colores, negrita y alineación: izquierda, centro, derecha y justificado.
- **Girar:** arrastra el círculo que aparece arriba del elemento (con Shift, de 15° en 15°), escribe el ángulo exacto en "Giro" o usa los botones de 90°.
- **Dibujar:** elige "Dibujar" y arrastra sobre la página (con el mouse o el dedo). Puedes hacer varios trazos seguidos; cada uno se mueve y se borra por separado.
- **Resaltador:** pásalo por encima del texto; el texto sigue viéndose y se puede seleccionar.
- **Corrector:** arrastra sobre lo que quieres tapar. **Ojo: solo tapa a la vista.** Lo de abajo sigue dentro del PDF y alguien podría copiarlo o recuperarlo. Para datos sensibles (cédula, cuentas) usa la herramienta "Tapar datos".
- **Recortar una imagen:** doble clic sobre ella o botón "Recortar". Ajusta el marco, elige una proporción si quieres y presiona "Aplicar" (o Esc para cancelar).
- **Deshacer:** botón "Deshacer" o Ctrl+Z. **Borrar:** la ✕ roja, la tecla Suprimir o el botón "Borrar".
- **Guardar:** "Guardar cambios y descargar". El PDF queda igual a lo que ves en el editor.

## Firmar, tapar datos y recortar

- **Firmar PDF:** dibuja tu firma o sube una foto de ella (la app le quita el fondo blanco). Tócala en "Tus firmas" para ponerla en la página que estás viendo; puedes moverla, agrandarla, girarla, recortarla y ponerla en varias páginas. Puedes agregar debajo tu nombre, cédula o la fecha. Es una firma escaneada (imagen), **no una firma digital certificada**, y no se guarda: al salir se borra.
- **Tapar datos:** dibuja recuadros negros (o blancos) sobre lo que quieres ocultar. Al descargar, cada página con recuadros se convierte en imagen: **lo tapado desaparece de verdad** del archivo. Esas páginas dejan de tener texto seleccionable; las demás quedan igual.
- **Recortar PDF:** ajusta el recuadro con la parte que quieres conservar y elige si es para esta página, todas o algunas. **Ojo:** recortar solo oculta lo de afuera, que sigue dentro del archivo. Para datos sensibles usa "Tapar datos".
- **Corrector blanco de Editar PDF:** igual que Recortar, solo tapa a la vista.

## Formularios

- **Rellenar formularios:** abre un PDF con campos (por ejemplo, un formulario de un banco o de una entidad). A la izquierda llenas cada campo; a la derecha ves la página con lo que escribiste. Tocar una casilla u opción en la página la marca. Si activas **"Aplanar el formulario"**, lo escrito queda fijo y ya no se puede cambiar.
- **Crear formularios:** agrega a cualquier PDF campos para llenar: texto, casillas, opciones (solo se marca una por grupo) y listas desplegables. Cada campo tiene un nombre que puedes cambiar.

## Fotos de documentos y cámara

- **Mejorar fotos de documentos:** carga fotos de hojas (contratos, recibos, cédulas). La app busca sola los bordes de la hoja; si no quedan bien, mueve las 4 esquinas (al arrastrar aparece una lupa). A la derecha ves el resultado: la hoja derecha, sin la mesa. Puedes girar, enderezar unos grados y elegir el filtro: **Original**, **Documento a color** (papel blanco y parejo, conserva sellos y firmas de color), **Blanco y negro** (como un escáner de oficina, el que menos pesa) o **Escala de grises**. Se guarda como un PDF (una foto por página) o como imágenes.
- **Escanear con cámara:** toca "Abrir la cámara", encuadra la hoja y toca el botón redondo; repite con cada página y toca "Listo". Luego revisas cada foto igual que en "Mejorar fotos" y creas el PDF. La cámara se apaga al tocar "Listo" o al salir.
  - La cámara en vivo solo funciona si la app se abre desde este computador (`localhost`) o desde una dirección `https`. Si no, usa "Tomar o elegir una foto": en el celular abre su cámara.
- **Imágenes a PDF** tiene en cada foto el botón **"Mejorar foto"**, con el mismo editor. Se puede volver a abrir para cambiar los ajustes o quitar la mejora.
- Para mejores resultados: la hoja sobre una mesa oscura, con buena luz y sin sombras fuertes.

## PDF a texto y Comparar PDF

- **PDF a texto:** carga un PDF y verás su texto. Elige **Texto (.txt)**, con las líneas como están en el PDF, o **Markdown (.md)**, que marca los títulos (según el tamaño de la letra), los párrafos y las listas. Puedes marcar dónde empieza cada página y elegir qué páginas sacar. Botones para **copiar** el texto o **descargarlo**.
- **Comparar PDF:** carga el documento original y el nuevo, y toca "Comparar". Los dos se ven lado a lado y se mueven juntos (se puede desactivar). Las palabras quitadas se marcan en rojo en el original y las agregadas en verde en el nuevo. Arriba está el resumen ("Se encontraron 6 cambios…"), con botones "Anterior" y "Siguiente" para ir de un cambio a otro, y abajo la lista de cambios.
- Las dos herramientas leen el **texto** del PDF. Si el PDF es escaneado (sus páginas son fotos), la app te avisa: para leerlo haría falta reconocimiento de texto (OCR), que no está en esta versión.

## PDF dañados: Reparar y continuar

Algunos PDF se pueden ver pero tienen daños en su estructura interna (por ejemplo, una entrada dañada en su índice, la tabla xref), y las herramientas que modifican el PDF no los pueden abrir así. Desde la versión 1.4.4, en lugar de solo decir que el archivo está dañado, la herramienta muestra el recuadro **"Este PDF tiene daños"** con el botón **Reparar y continuar**: lo repara en memoria, aquí mismo, y sigue en la misma herramienta, con un aviso de que se reparó (conviene revisar las páginas). El archivo original no cambia y nada se envía a internet. También se puede elegir **Omitir este archivo**. Si la reparación no funciona, aparece el mensaje de siempre («No se pudo leer este archivo…»).

- La reparación es la misma de la herramienta Reparar PDF: primero qpdf y, si no basta, el lector tolerante de pdf-lib, que puede saltarse la tabla xref dañada.
- Las herramientas que solo leen el PDF (PDF a imágenes, PDF a texto, Comparar) no preguntan: pdf.js los muestra igual.

## PDF protegidos

- **Con contraseña de apertura:** la app muestra un campo para escribirla. El PDF se descifra aquí mismo con qpdf (incluido en la app). Si la contraseña no es correcta, puedes intentarlo otra vez u omitir el archivo.
- **Protegidos solo contra cambios** (típico de extractos bancarios): la restricción se quita automáticamente y la app te avisa.
- **La contraseña no se guarda.** Solo existe en la memoria mientras se descifra el archivo.
- **El PDF que descargas no tiene contraseña.** La app te lo recuerda. Si quieres volver a protegerlo, usa "Proteger PDF".
- La app no adivina ni rompe contraseñas: necesitas conocerla.

## Por qué es privada y cómo comprobarlo

- No hay servidor: la app son solo archivos que se ejecutan en tu navegador.
- Una política de seguridad (CSP) en `index.html` hace que el navegador bloquee cualquier conexión hacia afuera.
- Todo viene dentro de la app: las librerías (pdf-lib, pdf.js, qpdf, JSZip, SortableJS), las fuentes (Liberation Sans 2.1.5, PT Serif y Courier Prime, todas con licencia SIL Open Font License) y los íconos. Nada se descarga de internet al usarla. La lista completa, con sus licencias, está en la app ("Acerca de y licencias", al pie del inicio) y en `LICENCIAS-TERCEROS.md`.
- No se guardan tus datos en el navegador: ni localStorage, ni IndexedDB, ni cookies. Las imágenes que insertas en el editor se borran al salir. Lo único que se guarda es la propia app (sus archivos), para que abra sin conexión.
- Los PDF que generas salen sin autor ni título, con fechas nuevas y con "PDF Studio" como programa creador.
- Si **recortas una imagen** en el editor, el PDF guarda solo la parte que se ve; lo recortado no queda escondido dentro del archivo.
- **Tapar datos** convierte en imagen las páginas tapadas: lo que estaba debajo deja de existir en el archivo.
- Tu **firma** solo vive en la memoria mientras usas "Firmar PDF"; al salir se borra.
- Las **fotos de la cámara** no se guardan en el celular ni en el computador: solo existen en la memoria hasta que sales de la herramienta. La cámara se apaga al terminar.

Para comprobarlo tú misma:

1. Abre la app, presiona `F12` y ve a la pestaña **Red** (Network).
2. Carga y procesa un archivo. No debe aparecer ninguna petición a direcciones distintas de la propia app (`localhost` o tu dominio).
3. En la pestaña **Aplicación** (Application) → **Almacenamiento en caché** (Cache storage) solo debe haber una caché `pdf-studio-app-…` con archivos de la app (`assets/…`, `pdfjs/…`, `icons/…`), nunca tus documentos. En **Almacenamiento local**, **IndexedDB** y **Cookies** no debe haber nada.
4. Desconecta el internet (o apaga el servidor) y vuelve a usar la app: debe seguir funcionando.

Las pruebas automáticas (`npm test`) revisan todo esto en cada herramienta: fallan si hay una sola petición a una dirección externa.

### Probarlo en tu celular Android

1. En **Chrome** del celular abre https://pdf-studio-app-c2f59.web.app y espera unos segundos con la app en pantalla (se guarda para funcionar sin internet).
2. Toca el menú **⋮** y elige **Instalar app** (o **Agregar a la pantalla principal**). Si ya la tenías instalada desde antes de la versión 1.3, **desinstálala y vuelve a instalarla**: así el celular se entera de inmediato de que PDF Studio puede recibir archivos (si no, puede tardar hasta un día en actualizarlo).
3. **Compartir:** abre PDF Studio desde su ícono, usa cualquier herramienta (por ejemplo, Unir PDF) y toca **Compartir**. Elige WhatsApp o el correo y revisa que llegue el archivo.
4. **Recibir:** en WhatsApp, en la app Archivos o en la Galería, mantén presionado un PDF o una foto, toca **Compartir** y elige **PDF Studio**. Debe abrirse "Archivos recibidos" y preguntar con qué herramienta seguir.
5. Prueba también con el modo avión activado: compartir y recibir funcionan sin internet.

**Si borras los datos del navegador:** Si se borran los datos del navegador (o los "datos del sitio" de PDF Studio), también se borra la copia de la app que guarda el service worker. Hay que **abrir la app una vez** (con internet) antes de volver a compartirle archivos desde otra app: si no, el menú Compartir no encuentra quién reciba el archivo y aparece un error del sitio.

**En iPhone:** el botón **Compartir** funciona en Safari (iOS 15 o más nuevo). Pero el iPhone **no muestra las apps web instaladas en su menú Compartir**, así que no se puede *recibir* archivos en PDF Studio desde otras apps: ahí hay que abrir PDF Studio y elegir el archivo con "Seleccionar archivos". Tampoco en el computador aparece PDF Studio en el menú Compartir de Windows.

## Fotos HEIC (iPhone)

Desde la versión 1.4, PDF Studio **no abre fotos HEIC** (el formato de las fotos del iPhone): el conversor pesaba unos 3 MB. Si eliges o compartes una, aparece: «Las fotos HEIC (formato de iPhone) no se pueden abrir aquí. Conviértela a JPG o envíala por WhatsApp, que la convierte sola». En el iPhone, al elegir una foto con "Seleccionar archivos", Safari normalmente ya la entrega como JPG.

## Créditos

PDF Studio fue creada por **JuiceeWrldd** ([github.com/JuiceeWrldd](https://github.com/JuiceeWrldd)). En la app, el crédito está al pie del inicio («Hecho por JuiceeWrldd») y arriba de la pantalla "Acerca de y licencias", donde también está el enlace al código fuente ([github.com/JuiceeWrldd/pdf-studio-app](https://github.com/JuiceeWrldd/pdf-studio-app)) y la licencia MIT. Son solo enlaces de texto que abren GitHub en una pestaña nueva si los tocas: la app no carga nada de GitHub (ni la foto del perfil ni íconos) y no cambia nada de la privacidad.

## Acerca de y licencias

Al pie de la pantalla de inicio está el enlace **Acerca de y licencias**: la versión de la app y cada librería, fuente y recurso que va dentro, con su versión, autor, licencia y enlace, y los textos completos de las licencias (SIL Open Font License 1.1, que es la de las tres fuentes, y Apache 2.0). Funciona sin internet y en la versión de un solo archivo. La misma lista está en [`LICENCIAS-TERCEROS.md`](LICENCIAS-TERCEROS.md), que se genera solo al compilar (`scripts/licenses.mjs`; también `npm run licencias`).

## Limitaciones conocidas

- No convierte PDF a Word ni hace reconocimiento de texto (OCR; en pausa por decisión de la usuaria).
- No abre fotos HEIC (formato de iPhone): hay que convertirlas a JPG.
- Recibir archivos desde el menú Compartir solo funciona con la app instalada en Android (Chrome, Edge o Samsung Internet). En iPhone y en el computador solo se puede compartir, no recibir.
- La compresión es menor que la de servicios en línea. Los niveles Recomendada y Máxima convierten las páginas en imagen (el texto deja de ser seleccionable).
- Al unir, separar u organizar, los campos de formulario rellenables del PDF original pueden perderse.
- La fuente "Clásica" (PT Serif) hace que el PDF pese unos 100 KB más, porque se incrusta completa (ver notas técnicas).
- **Recortar PDF** y el **corrector** de Editar PDF solo ocultan a la vista; para borrar de verdad está "Tapar datos".
- **Firmar PDF** pone una imagen de tu firma; no es una firma digital certificada.
- Los formularios en formato **XFA** (antiguo de Adobe) no se pueden llenar aquí.
- **Tapar datos** convierte las páginas tapadas en imagen: pesan más y su texto ya no se puede seleccionar.
- **Mejorar fotos:** la detección automática de bordes busca una hoja clara sobre un fondo más oscuro; con una mesa blanca o una sombra fuerte puede no encontrarla y hay que mover las esquinas a mano. El documento final mide como mucho 3000 píxeles de lado (unos 250 DPI en una hoja carta).
- **Cámara en vivo:** solo en `localhost` o `https`; en otros casos (incluida la versión de un solo archivo), la cámara del sistema.
- **Versión de un solo archivo:** pesa unos 13 MB y tarda un par de segundos en abrir. No convierte los colores CMYK con perfiles ICC (usa una fórmula aproximada; se nota poco).
- **PDF a texto:** los títulos de Markdown se deducen del tamaño de la letra. En documentos a dos columnas o con tablas, el texto de las columnas puede salir mezclado línea por línea.
- **Comparar PDF:** compara solo el texto, palabra por palabra; los cambios en imágenes, firmas, colores o formato no se detectan. Si los documentos son muy distintos, una parte se marca completa como quitada y agregada.
- Archivos muy grandes dependen de la memoria disponible en tu computador.

## Próximos pasos

- **Firebase Hosting:** ya configurado (ver "Publicar en internet"). Opcional más adelante: un dominio propio (Hosting → Agregar dominio personalizado).
- **App de celular:** ya es una PWA instalable (una vez publicada en `https`). Para publicarla en las tiendas, empaquetarla con Capacitor (Android/iOS).
- **App de escritorio:** la PWA se instala desde Chrome o Edge; también se puede empaquetar con Tauri o Electron (Windows/Mac).

## Funciones para una versión 2

- Reconocimiento de texto (OCR) en PDF escaneados y fotos.

---

## Notas técnicas (para quien mantenga el código)

### Estructura
- `src/tools/<herramienta>/`: una carpeta por herramienta.
- `src/lib/pdf-text.ts` y `src/lib/text-export.ts`: lectura del texto de un PDF en líneas y palabras, y conversión a texto o Markdown.
- `src/lib/compare/`: diferencias entre dos textos, palabra por palabra, en un worker.
- `src/lib/scan/`: fotos de documentos (perspectiva, filtros y detección de la hoja), con el trabajo pesado en un worker.
- `src/editor/`: editor visual reutilizable. Lo usan Editar PDF, Firmar PDF, Tapar datos, Recortar PDF y Crear formularios.
  - `page-editor.ts`: página, zoom, seleccionar, mover, manijas de tamaño y de giro, Deshacer, límites de la página.
  - `kinds/`: cada tipo de elemento (texto, imagen, formas, dibujo y resaltador, recuadros de Tapar datos, área de recorte, campos de formulario) sabe dibujarse en pantalla y exportarse al PDF.
  - `text-layout.ts`: cálculo de líneas de los cuadros de texto.
  - `pdf-geometry.ts`: conversión de cajas giradas a coordenadas del PDF.
- `src/lib/`: utilidades (abrir y guardar PDF, descargas, miniaturas, fuentes, qpdf, imágenes, formularios…).
- `src/ui/`: componentes de interfaz. `chain.ts`: botones "Usar en otra herramienta" y "Compartir", y la ventana para elegir la siguiente herramienta. `share.ts`: el menú Compartir del sistema (Web Share API). `receive.ts`: la pantalla "Archivos recibidos" (#/recibir).
- `src/lib/handoff.ts`: el archivo que pasa de una herramienta a otra, solo en memoria.
- `src/platform/`: lo que cambia entre la versión normal (`web.ts`) y la de un solo archivo (`single.ts`): cómo se crean los workers y de dónde lee pdf.js sus recursos. `vite.config.ts` elige uno u otro.
- `pwa/sw.template.js`: el service worker; al compilar se le agrega la lista de archivos de la app y cuáles son esenciales. `public/manifest.webmanifest` y `public/icons/` (creados con `npm run icons`).
- `docs/`: el documento de especificación y bitácora (`INSTRUCCIONES_PDF_Studio.md`) y las capturas del README (`capturas/`, creadas con `npm run capturas`: necesita `npm run build`, `npm run test-files` y `npm run start` abiertos).
- `scripts/`: archivos de prueba, prueba de fuentes, íconos, capturas (`make-screenshots.mjs`), el armado del archivo único (`build-single-file.mjs`), un servidor local con los encabezados de Firebase (`serve-with-headers.mjs`) y las mediciones de descarga y memoria (`measure-load.mjs`, `measure-memory.mjs`).
- `tests/`: pruebas automáticas con Playwright.

### Decisiones importantes
- **PT Serif sin subconjunto.** pdf-lib/fontkit daña PT Serif normal al incrustarla solo con las letras usadas (en el PDF faltaban todas las letras). Por eso PT Serif (normal y negrita) se incrusta completa y las demás fuentes en subconjunto. La configuración está en `src/lib/font-subset.ts` y la comparten la app y la prueba de fuentes.
- **Medición de texto con pdf-lib.** Para que los cortes de línea sean iguales en el editor y en el PDF, el ancho de cada palabra se mide con `widthOfTextAtSize` de la misma fuente que se incrusta, y un único cálculo (`text-layout.ts`) sirve a la vista y a la exportación.
- **Giro y páginas rotadas.** El editor trabaja en coordenadas de la página tal como se ve y gira cada elemento alrededor de su centro. pdf-lib gira imágenes y rectángulos desde su esquina inferior izquierda, así que se le pasa esa esquina ya girada y se suma el giro propio de la página (`pdf-geometry.ts`).
- **Trazos iguales en el PDF.** Dibujo y resaltador usan una ruta suavizada; en el PDF cada curva se escribe como cúbica (`C`) porque pdf-lib convierte `Q` en otra curva. El resaltador usa modo de mezcla "multiplicar".
- **Recorte privado.** La imagen completa solo vive en memoria mientras se edita; al exportar se incrusta una imagen nueva con los píxeles visibles.
- **Tapar datos de verdad.** Los recuadros no se escriben encima del PDF: cada página tapada se vuelve una imagen de 200 DPI con los recuadros pintados, y el PDF nuevo solo lleva las páginas.
- **Recortar PDF** cambia el área visible (CropBox) convirtiendo el recuadro con `visualToPdf`, así funciona en páginas rotadas.
- **Formularios.** Los valores se dibujan con la fuente estándar del PDF (Helvetica) y solo si falta un carácter se incrusta Liberation Sans completa. Las opciones con lista `/Opt` se emparejan por posición. A los campos de varias líneas con letra automática o exagerada se les pone un tamaño que cabe. Los campos creados se corrigen después de `addToPage` (tamaño exacto y giro de la página).
- **Fotos de documentos** (`src/lib/scan/`): corrección de perspectiva con homografía propia (sin OpenCV), proporción real de la hoja estimada con el método de Zhang y He, papel emparejado dividiendo por el color del papel estimado por zonas, blanco y negro con umbral adaptativo (Bradley) y detección de la hoja por umbral de Otsu, zona clara más grande y cuadrilátero de mayor área. Corre en un worker; si el navegador no lo permite, en la página. En el PDF, el blanco y negro se guarda con 1 bit por píxel (muy liviano y nítido).
- **Texto de los PDF** (`src/lib/pdf-text.ts`): con pdf.js; los trozos de texto se agrupan en líneas según su línea base, en la orientación en que se lee el texto (sirve para páginas rotadas). La posición de cada palabra se calcula midiendo las letras con una fuente parecida del sistema.
- **Comparar** (`src/lib/compare/`): algoritmo de Myers en espacio lineal (como diff-match-patch) sobre las palabras convertidas en números, con un límite de 5 segundos. Corre en un worker; si el navegador no lo permite, en la página. Las páginas se dibujan solo cuando están cerca de verse y se borran al alejarse, para no llenar la memoria.
- **PDF protegidos con qpdf (WebAssembly)** en un worker que se crea la primera vez que se necesita, se cierra tras 60 segundos sin uso (libera unos MB de memoria) y no escribe nada en la consola. Los mensajes entre la página y el worker están en `qpdf-protocol.ts`: la página nunca debe importar nada de `qpdf.worker.ts`, porque entonces ese código también correría en la página (pasó hasta la etapa 12: silenciaba la consola y creaba una copia de qpdf con cada mensaje interno).
- **Carga por partes.** `src/tools/registry.ts` carga cada herramienta con `import()`; `main.ts` muestra "Cargando la herramienta…" si tarda y un aviso si no se pudo (sin conexión antes de terminar de guardar la app). fontkit (`lib/text-marks.ts`), las fuentes y qpdf se piden la primera vez que se usan. Lucide se importa ícono por ícono: solo entran los que se usan.
- **Service worker (PWA), en dos partes.** Guarda solo los archivos listados al compilar (`vite.config.ts` los lista, calcula la versión y marca como esenciales los que importa de forma estática el código de inicio, más el ícono, el manifiesto y los íconos de la app). Al instalarse guarda lo esencial y reutiliza de la versión anterior lo que no cambió; la página, ya abierta, le pide (`guardar-resto`) que guarde el resto en segundo plano, primero el código y después lo pesado, de a 3 archivos. Un archivo de la lista que se pida antes se guarda al pedirlo. Solo responde a esas direcciones y a la página principal; cualquier otra petición la deja pasar sin guardarla. No se usa durante el desarrollo.
- **Memoria.** Las miniaturas (`lib/thumbnails.ts`) se dibujan al acercarse a la pantalla y se borran al quedar a más de 1500 px; si se vuelve, se dibujan otra vez. Cada lienzo de una página se libera (`width = height = 0`) apenas se convierte en imagen, también si algo falla, antes de seguir con la siguiente. Los workers de qpdf y de fotos de documentos se cierran tras 60 s sin uso (el de fotos guarda en la página una copia reducida de cada foto abierta y se la vuelve a enviar al reabrirse).
- **Archivo único** (`npm run build:single`): Vite compila en modo `single` con todo incrustado (fuentes y WebAssembly en base64, un solo .js) y `scripts/build-single-file.mjs` mete el .js y el .css dentro del HTML. Detalles que hicieron falta: los workers se compilan como scripts clásicos (desde un archivo local el navegador no deja crear workers de módulo a partir de un *blob*); pdf.js recibe sus recursos (mapas de caracteres, fuentes estándar, WebAssembly) desde datos incrustados; y como un archivo local no tiene dirección propia, la CSP permite el script incrustado por su huella SHA-256 en lugar de `'self'`.
- **Sin conexión.** Lo garantiza el service worker, que guarda todos los archivos de la app (ver arriba). Ya no se precargan qpdf ni las fuentes al abrir la app.
- **Modo oscuro:** todos los colores son variables CSS en `src/styles.css`; el modo oscuro las redefine con `prefers-color-scheme` o con el atributo `data-theme` que pone el botón (`src/ui/theme-toggle.ts`). Nada se guarda. Las páginas de PDF, miniaturas y vistas previas no cambian de color.
- **CSP:** la única excepción es `'wasm-unsafe-eval'`, necesaria para el WebAssembly local de pdf.js y qpdf. En el archivo único, `'self'` se cambia por la huella del script incrustado (ver arriba).

### Pruebas
- `npm run test:fonts`: genera un PDF con cada fuente y peso, lo dibuja con pdf.js y compara **letra por letra** contra el archivo de la fuente. Falla si alguna letra no aparece o sale como un recuadro.
- `npm run test-files`: PDF de varias páginas, rotadas, con contraseña (`prueba123`), protegido contra cambios, dañados, grande (300 páginas), fotos (horizontal, con EXIF girada, grande, PNG transparente), un PDF con formulario, fotos de documentos (hoja torcida sobre una mesa, hoja con sombra, y la hoja original para comparar), dos versiones de un contrato para comparar y un PDF escaneado sin texto.
- Cada etapa se ha verificado comparando con números el editor contra el PDF resultante (posiciones de texto, esquinas de imágenes, trazos, recortes y campos, en páginas normales y rotadas), casi siempre con descargas reales. El detalle y lo que falta probar están en [`docs/INSTRUCCIONES_PDF_Studio.md`](docs/INSTRUCCIONES_PDF_Studio.md) (secciones 7 y 11).
- `npm test` (Playwright, con el Edge instalado; no descarga navegadores): una prueba por herramienta sobre la versión compilada, con el archivo descargado revisado (páginas, metadatos, texto, fuentes, campos, cifrado); PDF con contraseña; PDF con la tabla xref dañada ("Reparar y continuar", también en Unir PDF, Reparar PDF y el archivo único); foto HEIC (mensaje para convertirla); la app instalable sin conexión, que el inicio no descargue herramientas ni piezas grandes y la caché solo con archivos de la app; que las miniaturas de un PDF de 300 páginas se liberen al alejarse; y el archivo único abierto con `file://` (qpdf, fuentes, pdf.js, los demás workers y "Acerca de y licencias"). **Todas fallan si hay una petición a una dirección externa.** "Escanear con cámara" se prueba con la cámara simulada del navegador.
