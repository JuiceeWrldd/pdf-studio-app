// Pantalla de inicio: buscador y herramientas agrupadas por secciones de color.

import { createElement, Search, SearchX, type IconNode } from 'lucide';
import { sections, tools, type Tool } from '../tools/registry';
import { h } from './dom';

/** Ícono de Lucide dentro de un recuadro con el color de la sección. */
export function toolIcon(node: IconNode, className = 'tool-icon'): HTMLSpanElement {
  const span = h('span', { class: className, attrs: { 'aria-hidden': 'true' } });
  span.append(createElement(node));
  return span;
}

/** Quita tildes y mayúsculas para que "pagina" encuentre "Página". */
function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();
}

function searchableText(tool: Tool): string {
  const section = sections.find((s) => s.id === tool.section)?.title ?? '';
  return normalize(`${tool.title} ${tool.description} ${tool.keywords} ${section}`);
}

function card(tool: Tool): HTMLAnchorElement {
  const ready = !!tool.load;
  return h('a', {
    class: `tool-card${ready ? '' : ' is-soon'}`,
    attrs: { href: `#/${tool.id}`, 'data-section': tool.section },
  },
    toolIcon(tool.icon),
    h('span', { class: 'tool-text' },
      h('span', { class: 'tool-title', text: tool.title }),
      h('span', { class: 'tool-desc', text: tool.description }),
    ),
    !ready && h('span', { class: 'badge', text: 'Próximamente' }),
  );
}

export function renderHome(root: HTMLElement): void {
  // --- Buscador ---
  // Lo que se escribe aquí solo filtra las tarjetas en pantalla: no se guarda
  // ni se envía a ningún lado.
  const input = h('input', {
    class: 'search-input',
    attrs: {
      type: 'search',
      placeholder: 'Buscar una herramienta… (por ejemplo: firmar, comprimir, cédula)',
      'aria-label': 'Buscar una herramienta',
      autocomplete: 'off',
      spellcheck: 'false',
    },
  });
  const search = h('div', { class: 'search', attrs: { role: 'search' } }, toolIcon(Search, 'search-icon'), input);
  const status = h('p', { class: 'visually-hidden', attrs: { role: 'status', 'aria-live': 'polite' } });

  // --- Secciones ---
  const entries = tools.map((tool) => ({ tool, element: card(tool), text: searchableText(tool) }));
  const groups = sections.map((section) => {
    const grid = h('div', { class: 'tool-grid' });
    for (const entry of entries) if (entry.tool.section === section.id) grid.append(entry.element);
    const element = h('section', { class: 'tool-section', attrs: { 'data-section': section.id, 'aria-label': section.title } },
      h('div', { class: 'section-heading' },
        h('h2', { text: section.title }),
        h('p', { text: section.description }),
      ),
      grid,
    );
    return { section, element };
  });

  // --- Destacadas: las de uso más frecuente, arriba de todo ---
  const featured = tools.filter((tool) => tool.featured).map((tool) => {
    const element = card(tool);
    element.classList.add('tool-card-featured');
    return element;
  });
  const featuredBlock = h('section', { class: 'featured', attrs: { 'aria-label': 'Herramienta destacada' } }, ...featured);
  featuredBlock.hidden = featured.length === 0;

  const empty = h('div', { class: 'search-empty' },
    toolIcon(SearchX, 'search-empty-icon'),
    h('p', { class: 'search-empty-title' }),
    h('p', { class: 'hint', text: 'Prueba con otra palabra, por ejemplo "unir", "foto" o "contraseña".' }),
  );
  empty.hidden = true;

  function filter(): void {
    // Cada palabra escrita debe aparecer en la herramienta.
    const words = normalize(input.value).split(/\s+/).filter(Boolean);
    let shown = 0;
    for (const entry of entries) {
      const match = words.every((word) => entry.text.includes(word));
      entry.element.hidden = !match;
      if (match) shown++;
    }
    for (const group of groups) {
      group.element.hidden = !entries.some((e) => e.tool.section === group.section.id && !e.element.hidden);
    }
    // Al buscar, la destacada aparece en su sección como las demás.
    featuredBlock.hidden = featured.length === 0 || words.length > 0;
    empty.hidden = shown > 0;
    empty.querySelector('.search-empty-title')!.textContent = `No hay ninguna herramienta para "${input.value.trim()}".`;
    status.textContent = words.length === 0 ? '' : `${shown} ${shown === 1 ? 'herramienta encontrada' : 'herramientas encontradas'}`;
  }

  input.addEventListener('input', filter);
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      // Enter abre la primera herramienta que coincide.
      const first = entries.find((entry) => !entry.element.hidden);
      if (first && input.value.trim() !== '') location.hash = `#/${first.tool.id}`;
    } else if (event.key === 'Escape') {
      input.value = '';
      filter();
    }
  });

  root.append(
    h('section', { class: 'hero' },
      h('h1', { text: 'Herramientas PDF privadas' }),
      h('p', { text: 'Elige lo que quieres hacer. Todo se procesa aquí mismo, en tu navegador.' }),
      search,
      status,
    ),
    featuredBlock,
    ...groups.map((group) => group.element),
    empty,
  );
}
