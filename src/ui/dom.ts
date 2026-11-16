// Utilidades mínimas para crear elementos del DOM sin frameworks.

type Child = Node | string | null | undefined | false;

interface Props {
  class?: string;
  text?: string;
  title?: string;
  attrs?: Record<string, string>;
  on?: { [K in keyof HTMLElementEventMap]?: (event: HTMLElementEventMap[K]) => void };
}

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Props = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (props.class) el.className = props.class;
  if (props.text !== undefined) el.textContent = props.text;
  if (props.title) el.title = props.title;
  if (props.attrs) for (const [k, v] of Object.entries(props.attrs)) el.setAttribute(k, v);
  if (props.on) {
    for (const [name, handler] of Object.entries(props.on)) {
      el.addEventListener(name, handler as EventListener);
    }
  }
  for (const child of children) if (child) el.append(child);
  return el;
}

/** Inserta un ícono SVG propio (cadena constante incluida en la app, nunca remota). */
export function icon(svg: string, className = 'icon'): HTMLSpanElement {
  const span = h('span', { class: className, attrs: { 'aria-hidden': 'true' } });
  span.innerHTML = svg;
  return span;
}

export function clear(el: Element): void {
  el.replaceChildren();
}

export type NoticeKind = 'error' | 'info' | 'ok' | 'warn';

export function notice(kind: NoticeKind, text: string): HTMLDivElement {
  return h('div', {
    class: `notice notice-${kind}`,
    text,
    attrs: { role: kind === 'error' ? 'alert' : 'status' },
  });
}

/** Cede el control al navegador para que la interfaz no se congele. */
export function yieldToUi(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}
