// Reordenar tarjetas arrastrando (con mouse o con el dedo), usando SortableJS
// empaquetado localmente.

import Sortable from 'sortablejs';

/**
 * Hace que los hijos de `container` se puedan reordenar arrastrando.
 * `onMove(from, to)` recibe las posiciones (desde 0) antes y después.
 * Devuelve una función para desactivarlo.
 */
export function makeSortable(container: HTMLElement, onMove: (from: number, to: number) => void): () => void {
  const sortable = Sortable.create(container, {
    animation: 150,
    ghostClass: 'is-drag-ghost',
    chosenClass: 'is-drag-chosen',
    // Los botones dentro de la tarjeta siguen funcionando con un clic normal.
    filter: 'button, input, a',
    preventOnFilter: false,
    // En pantallas táctiles hay que mantener presionado un momento para
    // arrastrar; así se puede seguir desplazando la página con el dedo.
    delay: 180,
    delayOnTouchOnly: true,
    touchStartThreshold: 5,
    onEnd: (event) => {
      const { oldIndex, newIndex } = event;
      if (oldIndex === undefined || newIndex === undefined || oldIndex === newIndex) return;
      onMove(oldIndex, newIndex);
    },
  });
  return () => sortable.destroy();
}

/** Mueve un elemento de un arreglo de la posición `from` a la posición `to`. */
export function moveItem<T>(list: T[], from: number, to: number): void {
  const [item] = list.splice(from, 1);
  list.splice(to, 0, item);
}
