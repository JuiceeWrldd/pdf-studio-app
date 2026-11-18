// Punto de entrada: pantalla de inicio y navegación entre herramientas.
// La navegación usa el "hash" de la dirección (#/unir…), así que no hay
// peticiones al servidor al cambiar de vista.

import './styles.css';
import logoUrl from './assets/logo.svg?url';
import { registerServiceWorker } from 'app-platform';
import { preloadHeicConverter } from './lib/images';
import { preloadFonts } from './lib/text-marks';
import { warmUpQpdf } from './lib/qpdf';
import { findTool, type Cleanup, type Tool } from './tools/registry';
import { clear, h, icon } from './ui/dom';
import { preventStrayDrops } from './ui/dropzone';
import { renderHome, toolIcon } from './ui/home';
import { icons } from './ui/icons';
import { themeToggle } from './ui/theme-toggle';

const app = document.getElementById('app')!;
const main = h('main', { class: 'main' });
let cleanup: Cleanup | void;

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

function renderTool(tool: Tool): void {
  document.title = `${tool.title} · PDF Studio`;
  const body = h('div', { class: 'tool-body' });

  const mount = () => {
    cleanup?.();
    cleanup = undefined;
    clear(body);
    if (tool.mount) {
      cleanup = tool.mount(body);
    } else {
      body.append(
        h('div', { class: 'soon-panel', attrs: { 'data-section': tool.section } },
          toolIcon(tool.icon),
          h('h2', { text: 'Próximamente' }),
          h('p', { text: 'Esta herramienta se está construyendo y estará disponible en una próxima etapa.' }),
        ),
      );
    }
  };

  const reset = h('button', {
    class: 'btn btn-ghost',
    attrs: { type: 'button' },
    on: { click: mount },
  }, icon(icons.reset), 'Empezar de nuevo');
  reset.hidden = !tool.mount;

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
    body,
  );
  mount();
}

function route(): void {
  cleanup?.();
  cleanup = undefined;
  clear(main);
  const id = location.hash.replace(/^#\/?/, '');
  const tool = id ? findTool(id) : undefined;
  if (tool) {
    renderTool(tool);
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

// Con la app ya en pantalla, se cargan en memoria las piezas que de otro modo
// se pedirían al usarlas por primera vez. Todo viene de la propia app; así
// sigue funcionando aunque después se pierda la conexión con su servidor.
setTimeout(() => {
  warmUpQpdf();
  preloadHeicConverter();
  preloadFonts();
}, 300);

// Base de PWA: la app queda guardada en el navegador (solo sus propios archivos)
// para abrirse sin conexión. Ver src/platform/web.ts y pwa/sw.template.js.
window.addEventListener('load', registerServiceWorker);
