// Botón para pasar de modo claro a oscuro y al revés.
// Por defecto la app sigue el modo del sistema (Windows o celular) y cambia
// sola cuando el sistema cambia (eso lo hace el CSS con prefers-color-scheme).
// Si la persona usa el botón, la elección se guarda solo en el atributo
// data-theme de <html>: dura mientras la pestaña está abierta y al recargar se
// vuelve al modo del sistema. No se guarda nada en localStorage, cookies ni
// ningún otro lado.
//
// El botón trae los dos textos ("Modo oscuro" y "Modo claro") y el CSS muestra
// el que corresponde con la misma regla que pinta los colores. Así nunca queda
// desfasado, aunque el navegador no avise que el sistema cambió.

import { h, icon } from './dom';
import { icons } from './icons';

type Theme = 'light' | 'dark';

export function themeToggle(): HTMLButtonElement {
  const root = document.documentElement;
  const system = window.matchMedia('(prefers-color-scheme: dark)');
  const current = (): Theme => {
    const value = root.dataset.theme;
    if (value === 'light' || value === 'dark') return value;
    return system.matches ? 'dark' : 'light';
  };

  const button = h('button', {
    class: 'btn btn-ghost btn-small theme-toggle',
    title: 'Cambiar entre modo claro y oscuro',
    attrs: { type: 'button' },
  },
    // Se ve en modo claro: lleva al oscuro.
    h('span', { class: 'theme-to-dark' }, icon(icons.moon), h('span', { class: 'theme-toggle-text', text: 'Modo oscuro' })),
    // Se ve en modo oscuro: lleva al claro.
    h('span', { class: 'theme-to-light' }, icon(icons.sun), h('span', { class: 'theme-toggle-text', text: 'Modo claro' })),
  );

  button.addEventListener('click', () => {
    const next: Theme = current() === 'dark' ? 'light' : 'dark';
    root.dataset.theme = next;
    // Color de la barra del navegador en el celular. Las etiquetas de
    // index.html ya siguen al sistema; aquí solo se fija la elección manual.
    for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
      meta.content = next === 'dark' ? '#1a2028' : '#0f766e';
    }
  });
  return button;
}
