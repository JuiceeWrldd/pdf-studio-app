// Service worker de PDF Studio (base de PWA).
//
// Privacidad: SOLO guarda en caché los archivos de la propia app, que se
// listan al compilar (npm run build). Nunca guarda documentos, imágenes, fotos,
// textos ni ningún dato de la usuaria: los archivos que se cargan en la app se
// leen en la memoria del navegador y nunca pasan por la red, así que este
// service worker ni siquiera los ve. Cualquier petición que no esté en la lista
// se deja pasar sin tocarla y sin guardarla.
//
// Así la app se abre y funciona sin conexión, incluso con el servidor apagado.

const VERSION = '__VERSION__';
const CACHE = `pdf-studio-app-${VERSION}`;
/** Archivos de la app, relativos a la carpeta del service worker. */
const FILES = __FILES__;

const scope = new URL(self.registration.scope);
const urls = new Set(FILES.map((file) => new URL(file, scope).href));
const indexUrl = new URL('./', scope).href;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll([indexUrl, ...urls])),
  );
});

self.addEventListener('activate', (event) => {
  // Se borran las copias de versiones anteriores de la app.
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((key) => key.startsWith('pdf-studio-app-') && key !== CACHE).map((key) => caches.delete(key))),
    ),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  url.hash = '';
  url.search = '';
  let key = url.href;
  if (request.mode === 'navigate' && key.startsWith(scope.href)) {
    // Abrir la app (con cualquier #/herramienta) siempre usa la página guardada.
    if (key === indexUrl || key === new URL('./index.html', scope).href) key = indexUrl;
    else return;
  } else if (!urls.has(key)) {
    return; // No es un archivo de la app: no se intercepta ni se guarda.
  }
  event.respondWith(
    caches.open(CACHE).then(async (cache) => (await cache.match(key)) ?? fetch(request)),
  );
});
