// Punto de entrada: pantalla de inicio y navegación entre herramientas.
// La navegación usa el "hash" de la dirección (#/unir…), así que no hay
// peticiones al servidor al cambiar de vista.

import './styles.css';
import logoUrl from './assets/logo.svg?url';
import { registerServiceWorker } from 'app-platform';
import { beginTool, deliverHandoff, takeHandoff, type Handoff } from './lib/handoff';
import { findTool, type Cleanup, type Mount, type Tool } from './tools/registry';
import { clear, h, icon, notice } from './ui/dom';
import { preventStrayDrops } from './ui/dropzone';
import { renderHome, toolIcon } from './ui/home';
import { icons } from './ui/icons';
import { themeToggle } from './ui/theme-toggle';

const app = document.getElementById('app')!;
const main = h('main', { class: 'main' });
let cleanup: Cleanup | void;
/** Cambia cada vez que se navega: una herramienta que termina de cargar tarde no se dibuja encima de otra vista. */
let navigation = 0;

function layout(): void {
  const header = h('header', { class: 'topbar' },
    h('a', { class: 'brand', attrs: { href: '#/', 'aria-label': 'PDF Studio, ir al inicio' } },
      h('img', { class: 'brand-logo', attrs: { src: logoUrl, alt: '', width: '32', height: '32' } }),
      h('span', { text: 'PDF Studio' }),
    ),
    themeToggle(),
  );
  // Regla de privacidad 6: aviso visible y permanente.
  const privacy = h('div', { class: 'privacy-banner', attrs: { role: 'note' } },
    h('span', { class: 'privacy-emoji', text: '🔒', attrs: { 'aria-hidden': 'true' } }),
    h('span', { text: 'Tus archivos nunca salen de este computador. Puedes desconectar el internet y la app sigue funcionando.' }),
  );
  app.append(header, privacy, main);
}

function renderTool(tool: Tool, incoming?: Handoff): void {
  document.title = `${tool.title} · PDF Studio`;
  const body = h('div', { class: 'tool-body' });
  // Recorrido cuando el archivo viene de otra herramienta ("Escaneado → Datos tapados → …").
  const trail = h('div', { class: 'chain-trail chain-trail-tool', attrs: { role: 'note' } });
  trail.hidden = true;

  let draw: Mount | undefined;
  /** `passed`: archivo que llega de la herramienta anterior (solo la primera vez). */
  const mount = (passed?: Handoff) => {
    cleanup?.();
    cleanup = undefined;
    clear(body);
    beginTool(tool.id, passed?.trail);
    showTrail(passed);
    if (!draw) return;
    cleanup = draw(body);
    if (passed && !deliverHandoff(passed)) {
      body.prepend(notice('error', 'Esta herramienta no pudo recibir el archivo. Descárgalo en la herramienta anterior y cárgalo aquí.'));
    }
  };

  function showTrail(passed?: Handoff): void {
    trail.hidden = !passed;
    if (!passed) {
      clear(trail);
      return;
    }
    const steps = h('ol', { class: 'chain-steps' },
      ...passed.trail.map((step) => h('li', { text: step })),
      h('li', { class: 'is-current', text: `Ahora: ${tool.title}` }),
    );
    trail.replaceChildren(
      h('span', { class: 'chain-trail-label', text: 'Viene de otra herramienta:' }),
      steps,
    );
  }

  const load = async () => {
    const current = navigation;
    if (!tool.load) {
      body.append(
        h('div', { class: 'soon-panel', attrs: { 'data-section': tool.section } },
          toolIcon(tool.icon),
          h('h2', { text: 'Próximamente' }),
          h('p', { text: 'Esta herramienta se está construyendo y estará disponible en una próxima etapa.' }),
        ),
      );
      return;
    }
    // El código de cada herramienta es un archivo aparte que se carga al abrirla.
    // Si tarda (conexión lenta la primera vez), se avisa que está cargando.
    const waiting = h('p', { class: 'tool-loading', text: 'Cargando la herramienta…', attrs: { role: 'status' } });
    const timer = setTimeout(() => body.append(waiting), 150);
    try {
      draw = await tool.load();
    } catch {
      draw = undefined;
    } finally {
      clearTimeout(timer);
      waiting.remove();
    }
    if (current !== navigation) return;
    if (draw) {
      reset.hidden = false;
      mount(incoming);
      // El archivo ya pasó a la herramienta: se suelta esta referencia.
      incoming = undefined;
    } else {
      clear(body);
      body.append(notice('error',
        'No se pudo abrir esta herramienta. Si no tienes internet, conéctate un momento y vuelve a intentarlo: '
        + 'la primera vez que se usa la app, cada herramienta termina de guardarse en el equipo unos segundos después de abrirla. '
        + 'Si tienes internet, recarga la página (tecla F5).'));
    }
  };

  const reset = h('button', {
    class: 'btn btn-ghost',
    attrs: { type: 'button' },
    on: { click: () => mount() },
  }, icon(icons.reset), 'Empezar de nuevo');
  reset.hidden = true;

  main.append(
    h('div', { class: 'tool-header', attrs: { 'data-section': tool.section } },
      h('a', { class: 'btn btn-ghost', attrs: { href: '#/' } }, icon(icons.back), 'Volver'),
      toolIcon(tool.icon, 'tool-icon tool-icon-small'),
      h('div', { class: 'tool-heading' },
        h('h1', { text: tool.title }),
        h('p', { text: tool.description }),
      ),
      reset,
    ),
    trail,
    body,
  );
  void load();
}

/**
 * Pantallas que no son herramientas: "Archivos recibidos" (lo que llega del
 * menú Compartir del celular, src/ui/receive.ts) y "Acerca de y licencias"
 * (src/ui/about.ts). Su código se carga aparte, como el de las herramientas.
 */
function renderPage(title: string, load: () => Promise<Mount>): void {
  document.title = `${title} · PDF Studio`;
  const body = h('div', { class: 'tool-body' });
  main.append(
    h('div', { class: 'tool-header' }, h('a', { class: 'btn btn-ghost', attrs: { href: '#/' } }, icon(icons.back), 'Volver')),
    body,
  );
  const current = navigation;
  load()
    .then((mount) => {
      if (current === navigation) cleanup = mount(body);
    })
    .catch(() => {
      if (current === navigation) body.append(notice('error', 'No se pudo abrir esta pantalla. Recarga la página (tecla F5).'));
    });
}

function route(): void {
  navigation++;
  cleanup?.();
  cleanup = undefined;
  clear(main);
  const id = location.hash.replace(/^#\/?/, '');
  const tool = id ? findTool(id) : undefined;
  // Un archivo pasado con "Usar en otra herramienta" solo llega a la
  // herramienta elegida; en cualquier otro caso se suelta aquí.
  const incoming = takeHandoff(tool?.id ?? '');
  beginTool(tool?.id ?? '');
  if (tool) {
    renderTool(tool, incoming);
  } else if (id === 'recibir') {
    renderPage('Archivos recibidos', () => import('./ui/receive').then((m) => m.mountReceive));
  } else if (id === 'acerca') {
    renderPage('Acerca de y licencias', () => import('./ui/about').then((m) => m.mountAbout));
  } else {
    document.title = 'PDF Studio · herramientas PDF privadas';
    renderHome(main);
  }
  window.scrollTo(0, 0);
}

layout();
preventStrayDrops();
window.addEventListener('hashchange', route);
route();

// Base de PWA: la app queda guardada en el navegador (solo sus propios archivos)
// para abrirse sin conexión. Al abrirla por primera vez se guarda lo esencial y,
// ya con la app en pantalla, el resto (herramientas, qpdf,
// fuentes, recursos de pdf.js) en segundo plano. Ver src/platform/web.ts y
// pwa/sw.template.js.
window.addEventListener('load', registerServiceWorker);
