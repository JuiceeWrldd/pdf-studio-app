// Diferencias entre dos listas de palabras (algoritmo de Myers en espacio
// lineal, como diff-match-patch). Las palabras llegan como números (cada
// palabra distinta tiene su número) para comparar rápido.
// Funciones puras: corren en un worker o, si no se puede, en la página.

/** Cambio: palabras [aStart, aEnd) quitadas del original y [bStart, bEnd) agregadas en el nuevo. */
export interface Change {
  aStart: number;
  aEnd: number;
  bStart: number;
  bEnd: number;
}

export interface DiffResult {
  changes: Change[];
  /** true si se acabó el tiempo y una parte se marcó entera como cambiada. */
  timedOut: boolean;
}

type Op = [kind: 0 | 1 | 2, aStart: number, aEnd: number, bStart: number, bEnd: number]; // 0 igual, 1 quitado, 2 agregado

export function diffWords(a: Int32Array, b: Int32Array, timeLimitMs = 5000): DiffResult {
  const deadline = Date.now() + timeLimitMs;
  const ops: Op[] = [];
  let timedOut = false;

  const emit = (kind: 0 | 1 | 2, aS: number, aE: number, bS: number, bE: number) => {
    if (aE > aS || bE > bS) ops.push([kind, aS, aE, bS, bE]);
  };

  function diffRange(aS: number, aE: number, bS: number, bE: number): void {
    // Principio y final iguales.
    let p = 0;
    while (aS + p < aE && bS + p < bE && a[aS + p] === b[bS + p]) p++;
    emit(0, aS, aS + p, bS, bS + p);
    aS += p;
    bS += p;
    let s = 0;
    while (aE - s > aS && bE - s > bS && a[aE - s - 1] === b[bE - s - 1]) s++;
    const tailA = aE - s;
    const tailB = bE - s;
    if (aS === tailA || bS === tailB) {
      emit(1, aS, tailA, bS, bS);
      emit(2, tailA, tailA, bS, tailB);
    } else {
      bisect(aS, tailA, bS, tailB);
    }
    emit(0, tailA, aE, tailB, bE);
  }

  function bisect(aS: number, aE: number, bS: number, bE: number): void {
    const n = aE - aS;
    const m = bE - bS;
    const maxD = Math.ceil((n + m) / 2);
    const offset = maxD;
    const length = 2 * maxD + 2;
    const v1 = new Int32Array(length).fill(-1);
    const v2 = new Int32Array(length).fill(-1);
    v1[offset + 1] = 0;
    v2[offset + 1] = 0;
    const delta = n - m;
    const front = delta % 2 !== 0;
    let k1start = 0;
    let k1end = 0;
    let k2start = 0;
    let k2end = 0;
    for (let d = 0; d < maxD; d++) {
      if ((d & 63) === 0 && Date.now() > deadline) {
        timedOut = true;
        break;
      }
      for (let k1 = -d + k1start; k1 <= d - k1end; k1 += 2) {
        const k1o = offset + k1;
        let x1 = k1 === -d || (k1 !== d && v1[k1o - 1] < v1[k1o + 1]) ? v1[k1o + 1] : v1[k1o - 1] + 1;
        let y1 = x1 - k1;
        while (x1 < n && y1 < m && a[aS + x1] === b[bS + y1]) {
          x1++;
          y1++;
        }
        v1[k1o] = x1;
        if (x1 > n) k1end += 2;
        else if (y1 > m) k1start += 2;
        else if (front) {
          const k2o = offset + delta - k1;
          if (k2o >= 0 && k2o < length && v2[k2o] !== -1) {
            const x2 = n - v2[k2o];
            if (x1 >= x2) return split(aS, aE, bS, bE, x1, y1);
          }
        }
      }
      for (let k2 = -d + k2start; k2 <= d - k2end; k2 += 2) {
        const k2o = offset + k2;
        let x2 = k2 === -d || (k2 !== d && v2[k2o - 1] < v2[k2o + 1]) ? v2[k2o + 1] : v2[k2o - 1] + 1;
        let y2 = x2 - k2;
        while (x2 < n && y2 < m && a[aE - x2 - 1] === b[bE - y2 - 1]) {
          x2++;
          y2++;
        }
        v2[k2o] = x2;
        if (x2 > n) k2end += 2;
        else if (y2 > m) k2start += 2;
        else if (!front) {
          const k1o = offset + delta - k2;
          if (k1o >= 0 && k1o < length && v1[k1o] !== -1) {
            const x1 = v1[k1o];
            const y1 = offset + x1 - k1o;
            if (x1 >= n - x2) return split(aS, aE, bS, bE, x1, y1);
          }
        }
      }
    }
    // Sin nada en común (o sin tiempo): todo quitado y todo agregado.
    emit(1, aS, aE, bS, bS);
    emit(2, aE, aE, bS, bE);
  }

  function split(aS: number, aE: number, bS: number, bE: number, x: number, y: number): void {
    diffRange(aS, aS + x, bS, bS + y);
    diffRange(aS + x, aE, bS + y, bE);
  }

  diffRange(0, a.length, 0, b.length);
  return { changes: toChanges(ops), timedOut };
}

/**
 * Agrupa quitados y agregados seguidos en cambios. Si entre dos cambios quedan
 * una o dos palabras iguales ("de", "la"), se juntan en un solo cambio para que
 * la lista se lea mejor.
 */
function toChanges(ops: Op[]): Change[] {
  const raw: Change[] = [];
  let current: Change | undefined;
  for (const [kind, aS, aE, bS, bE] of ops) {
    if (kind === 0) {
      if (current) raw.push(current);
      current = undefined;
      continue;
    }
    if (!current) current = { aStart: aS, aEnd: aE, bStart: bS, bEnd: bE };
    else {
      current.aEnd = Math.max(current.aEnd, aE);
      current.bEnd = Math.max(current.bEnd, bE);
    }
  }
  if (current) raw.push(current);

  const merged: Change[] = [];
  for (const change of raw) {
    const last = merged[merged.length - 1];
    if (last) {
      const gap = change.aStart - last.aEnd; // palabras iguales entre ambos
      const size = (c: Change) => c.aEnd - c.aStart + c.bEnd - c.bStart;
      if (gap <= 2 && gap < size(last) && gap < size(change)) {
        last.aEnd = change.aEnd;
        last.bEnd = change.bEnd;
        continue;
      }
    }
    merged.push({ ...change });
  }
  return merged;
}
