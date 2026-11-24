// Service worker de PDF Studio (base de PWA).
//
// Privacidad: SOLO guarda en caché los archivos de la propia app, que se
// listan al compilar (npm run build). Nunca guarda documentos, imágenes, fotos,
// textos ni ningún dato de la usuaria: los archivos que se cargan en la app se
// leen en la memoria del navegador y nunca pasan por la red, así que este
// service worker ni siquiera los ve. Cualquier petición que no esté en la lista
// se deja pasar sin tocarla y sin guardarla.
//
// Recibir desde el menú Compartir del celular (share_target del manifest): el
// sistema envía los archivos a ./recibir-archivo. Se guardan SOLO en una
// variable de este service worker (memoria), nunca en la caché; la app los
// pide en cuanto se abre (mensaje 'pedir-compartidos') y aquí se sueltan al
// entregarlos.
//
// Se guarda en dos partes, para que la primera visita sea rápida (sobre todo
// en el celular):
//   1. Al instalarse: lo esencial para abrir la app (CORE).
//   2. Cuando la app ya está en pantalla, ella lo pide (mensaje
//      'guardar-resto'): el resto de FILES (código de cada herramienta, qpdf,
//      conversor HEIC, fuentes, recursos de pdf.js), en segundo plano y de a
//      pocos archivos a la vez.
// Si se abre una herramienta antes de que termine, sus archivos se guardan al
// pedirlos. Así la app se abre y funciona sin conexión.

const VERSION = '__VERSION__';
const CACHE = `pdf-studio-app-${VERSION}`;
/** Archivos esenciales para abrir la app, relativos a la carpeta del service worker. */
const CORE = __CORE__;
/** Todos los archivos de la app (incluye los esenciales). */
const FILES = __FILES__;

const scope = new URL(self.registration.scope);
const toUrl = (file) => new URL(file, scope).href;
const urls = new Set(FILES.map(toUrl));
const indexUrl = toUrl('./');
const coreUrls = [indexUrl, ...CORE.map(toUrl)];
const shareUrl = toUrl('./recibir-archivo');

/** Archivos recibidos del menú Compartir, esperando a que la app los pida. */
let shared = null;
let sharedTimer;
// Primero el código (para poder abrir cualquier herramienta) y después lo más pesado.
const restUrls = [...urls]
  .filter((url) => !coreUrls.includes(url))
  .sort((a, b) => rank(a) - rank(b));

function rank(url) {
  if (/\/assets\/[^/]+\.(js|css)$/.test(url) && !/heic-to/.test(url)) return 0;
  if (/\/assets\//.test(url)) return 1;
  return 2;
}

/**
 * Los archivos de assets/ llevan su huella en el nombre (nunca cambian); los
 * demás (íconos, recursos de pdf.js) se revalidan con el servidor para no
 * guardar una copia vieja de la caché HTTP.
 */
function requestFor(url) {
  return new Request(url, { cache: /\/assets\//.test(url) ? 'default' : 'no-cache' });
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(coreUrls.map(requestFor));
    // De una versión anterior se reutiliza (sin red) lo que no cambió.
    for (const url of restUrls) {
      if (!/\/assets\//.test(url)) continue;
      const old = await caches.match(url);
      if (old) await cache.put(url, old);
    }
  })());
});

self.addEventListener('activate', (event) => {
  // Se borran las copias de versiones anteriores de la app.
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((key) => key.startsWith('pdf-studio-app-') && key !== CACHE).map((key) => caches.delete(key))),
    ),
  );
});

let saving;

/** Guarda en segundo plano los archivos de la app que todavía falten. */
async function saveRest() {
  const cache = await caches.open(CACHE);
  const missing = [];
  for (const url of restUrls) if (!(await cache.match(url))) missing.push(url);
  // De a 3 archivos a la vez, para no acaparar la conexión del celular.
  const next = async () => {
    for (let url = missing.shift(); url; url = missing.shift()) {
      try {
        const response = await fetch(requestFor(url));
        if (response.ok) await cache.put(url, response);
      } catch {
        /* sin conexión: se intentará de nuevo la próxima vez que se abra la app */
      }
    }
  };
  await Promise.all([next(), next(), next()]);
}

self.addEventListener('message', (event) => {
  if (event.data?.type === 'pedir-compartidos') {
    // Se entregan una sola vez y se sueltan.
    const files = shared ?? [];
    shared = null;
    clearTimeout(sharedTimer);
    event.ports[0]?.postMessage({ type: 'compartidos', files });
    return;
  }
  if (event.data?.type !== 'guardar-resto') return;
  saving ??= saveRest().finally(() => (saving = undefined));
  event.waitUntil(saving);
});

/** Recibe lo que llega del menú Compartir y abre la app en #/recibir. */
async function receiveShared(request) {
  try {
    const data = await request.formData();
    shared = data.getAll('archivos').filter((value) => typeof value !== 'string');
  } catch {
    shared = [];
  }
  // Si la app no los pide en un minuto, se sueltan igual.
  clearTimeout(sharedTimer);
  sharedTimer = setTimeout(() => (shared = null), 60_000);
  return Response.redirect(toUrl('./#/recibir'), 303);
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method === 'POST') {
    const target = new URL(request.url);
    target.hash = '';
    target.search = '';
    if (target.href === shareUrl) event.respondWith(receiveShared(request));
    return;
  }
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  url.hash = '';
  url.search = '';
  let key = url.href;
  if (request.mode === 'navigate' && key.startsWith(scope.href)) {
    // Abrir la app (con cualquier #/herramienta) siempre usa la página guardada.
    if (key === indexUrl || key === toUrl('./index.html')) key = indexUrl;
    else return;
  } else if (!urls.has(key)) {
    return; // No es un archivo de la app: no se intercepta ni se guarda.
  }
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(key);
    if (cached) return cached;
    const response = await fetch(request);
    // Archivo de la app que aún no estaba guardado (herramienta abierta antes
    // de que terminara el guardado en segundo plano): se guarda ahora.
    if (response.ok && response.type === 'basic' && key !== indexUrl) {
      event.waitUntil(cache.put(key, response.clone()).catch(() => {}));
    }
    return response;
  })());
});
