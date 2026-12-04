// Pantalla #/acerca, "Acerca de y licencias": versión de la app y la lista de
// librerías, fuentes y recursos de terceros que van dentro, con su licencia.
// La lista se arma sola al compilar (scripts/licenses.mjs) y viaja dentro de
// la app, así que se ve sin internet y en la versión de un solo archivo.

import licenses, { type LicenseItem } from 'virtual:licencias';
import { AUTHOR_LINK_ATTRS, AUTHOR_NAME, REPO_LINK_ATTRS, REPO_URL } from '../lib/author';
import { h } from './dom';

function item(entry: LicenseItem): HTMLElement {
  const fullText = licenses.texts.find((text) => text.id === entry.fullText);
  return h('li', { class: 'about-item' },
    h('p', { class: 'about-name' },
      h('strong', { text: entry.title }),
      h('span', { class: 'about-version', text: ` ${entry.version}` }),
    ),
    entry.role && h('p', { class: 'about-role', text: entry.role }),
    h('dl', { class: 'about-facts' },
      h('dt', { text: 'Autor' }), h('dd', { text: entry.author }),
      h('dt', { text: 'Licencia' }), h('dd', { text: entry.license }),
      h('dt', { text: 'Enlace' }), h('dd', {},
        h('a', { text: entry.url.replace(/^https?:\/\//, ''), attrs: { href: entry.url, target: '_blank', rel: 'noopener noreferrer' } }),
      ),
      entry.parent && h('dt', { text: 'Viene con' }), entry.parent && h('dd', { text: entry.parent }),
    ),
    entry.note && h('p', { class: 'hint', text: entry.note }),
    h('details', { class: 'about-details' },
      h('summary', { text: 'Ver aviso de licencia' }),
      h('pre', { class: 'about-text', text: entry.notice }),
      fullText && h('p', { class: 'hint', text: `El texto completo está abajo, en "${fullText.title}".` }),
    ),
  );
}

function section(title: string, hint: string, entries: LicenseItem[]): HTMLElement | null {
  if (!entries.length) return null;
  return h('section', { class: 'about-section', attrs: { 'aria-label': title } },
    h('h2', { text: title }),
    hint && h('p', { class: 'hint', text: hint }),
    h('ul', { class: 'about-list' }, ...entries.map(item)),
  );
}

export function mountAbout(root: HTMLElement): void {
  root.append(
    h('section', { class: 'panel about' },
      h('h1', { class: 'about-title', text: 'Acerca de PDF Studio' }),
      h('div', { class: 'about-credits' },
        h('p', { class: 'about-app' },
          h('strong', { text: licenses.app.name }),
          h('span', { class: 'about-version', text: ` Versión ${licenses.app.version}` }),
        ),
        h('p', { class: 'about-author' }, 'Creada por ', h('a', { text: AUTHOR_NAME, attrs: AUTHOR_LINK_ATTRS })),
        h('p', { class: 'about-repo' },
          'Código fuente: ', h('a', { text: REPO_URL.replace(/^https:\/\//, ''), attrs: REPO_LINK_ATTRS }),
          ' · Licencia MIT',
        ),
        h('p', { class: 'about-tagline', text: 'Herramientas PDF privadas: tus archivos nunca salen de tu dispositivo.' }),
      ),
      h('p', { text: 'Todo se procesa aquí mismo, en tu equipo. No hay cuentas ni anuncios.' }),
      h('p', { text: 'PDF Studio está hecha con estas librerías, fuentes y recursos de código abierto. Gracias a sus autores. La misma lista está en el archivo LICENCIAS-TERCEROS.md del proyecto.' }),
      h('p', { class: 'hint', text: 'Los enlaces abren la página de cada proyecto en internet (solo si los tocas).' }),
    ),
    ...[
      section('Librerías', '', licenses.main),
      section('Incluidas dentro de las librerías', 'Piezas pequeñas que las librerías de arriba traen consigo.', licenses.included),
      section('Dentro de qpdf', 'qpdf-wasm trae qpdf ya compilado, con estas partes.', licenses.insideQpdf),
      section('Fuentes', 'Las tres fuentes para escribir en los PDF.', licenses.fonts),
      section('Recursos que trae pdf.js', 'Archivos que pdf.js usa para mostrar ciertos PDF (caracteres asiáticos, imágenes JPEG 2000 y JBIG2, colores, fuentes estándar).', licenses.pdfjsResources),
    ].filter((element): element is HTMLElement => !!element),
    h('section', { class: 'about-section', attrs: { 'aria-label': 'Textos completos de las licencias' } },
      h('h2', { text: 'Textos completos de las licencias' }),
      ...licenses.texts.map((text) =>
        h('details', { class: 'about-details' },
          h('summary', { text: text.title }),
          h('pre', { class: 'about-text', text: text.text }),
        ),
      ),
    ),
  );
}
