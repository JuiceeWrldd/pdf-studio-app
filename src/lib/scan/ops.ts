// Operaciones sobre los píxeles de una foto de documento: corregir la
// perspectiva, girar, enderezar, filtros tipo escáner y detección automática
// de los bordes de la hoja. Son funciones puras (sin DOM), así que corren
// igual dentro del worker o, si el navegador no lo permite, en la página.
// Todo es código propio: no hay librerías remotas.

export interface Pixels {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

/** Punto como fracción del ancho y del alto de la foto (0 a 1). */
export interface Point {
  x: number;
  y: number;
}

/** Esquinas de la hoja: superior izquierda, superior derecha, inferior derecha, inferior izquierda. */
export type Quad = [Point, Point, Point, Point];

export type ScanFilter = 'original' | 'color' | 'bw' | 'gray';

export interface ScanSettings {
  corners: Quad;
  /** Cuartos de vuelta a la derecha (0 a 3). */
  quarter: number;
  /** Enderezar: grados extra (positivo = a la derecha). */
  angle: number;
  filter: ScanFilter;
}

export function fullQuad(): Quad {
  return [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }];
}

export function isFullQuad(quad: Quad): boolean {
  const full = fullQuad();
  return quad.every((p, i) => Math.abs(p.x - full[i].x) < 1e-6 && Math.abs(p.y - full[i].y) < 1e-6);
}

/** Las 4 esquinas forman un cuadrilátero convexo (si no, la corrección no tiene sentido). */
export function isConvex(quad: Quad): boolean {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = quad[i];
    const b = quad[(i + 1) % 4];
    const c = quad[(i + 2) % 4];
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(cross) < 1e-9) return false;
    const s = Math.sign(cross);
    if (sign === 0) sign = s;
    else if (s !== sign) return false;
  }
  return true;
}

const WHITE = 255;

function blank(width: number, height: number): Pixels {
  const data = new Uint8ClampedArray(width * height * 4);
  data.fill(WHITE);
  return { data, width, height };
}

/** Lee el píxel (x, y) con interpolación bilineal; fuera de la imagen, blanco. */
function sample(src: Pixels, x: number, y: number, out: Uint8ClampedArray, o: number): void {
  const { data, width, height } = src;
  // Centro de los píxeles en .5
  x -= 0.5;
  y -= 0.5;
  if (x < -0.5 || y < -0.5 || x > width - 0.5 || y > height - 0.5) {
    out[o] = out[o + 1] = out[o + 2] = out[o + 3] = WHITE;
    return;
  }
  const x0 = Math.max(0, Math.min(width - 1, Math.floor(x)));
  const y0 = Math.max(0, Math.min(height - 1, Math.floor(y)));
  const x1 = Math.min(width - 1, x0 + 1);
  const y1 = Math.min(height - 1, y0 + 1);
  const fx = Math.max(0, Math.min(1, x - x0));
  const fy = Math.max(0, Math.min(1, y - y0));
  const i00 = (y0 * width + x0) * 4;
  const i10 = (y0 * width + x1) * 4;
  const i01 = (y1 * width + x0) * 4;
  const i11 = (y1 * width + x1) * 4;
  const w00 = (1 - fx) * (1 - fy);
  const w10 = fx * (1 - fy);
  const w01 = (1 - fx) * fy;
  const w11 = fx * fy;
  for (let c = 0; c < 4; c++) {
    out[o + c] = data[i00 + c] * w00 + data[i10 + c] * w10 + data[i01 + c] * w01 + data[i11 + c] * w11;
  }
}

/**
 * Homografía que lleva el cuadrado unidad (u, v) al cuadrilátero `q`
 * (en píxeles de la foto). Fórmula cerrada de Heckbert.
 */
export function squareToQuad(q: Point[]): (u: number, v: number) => Point {
  const [p0, p1, p2, p3] = q;
  const dx1 = p1.x - p2.x;
  const dx2 = p3.x - p2.x;
  const dx3 = p0.x - p1.x + p2.x - p3.x;
  const dy1 = p1.y - p2.y;
  const dy2 = p3.y - p2.y;
  const dy3 = p0.y - p1.y + p2.y - p3.y;
  let g = 0;
  let hh = 0;
  if (Math.abs(dx3) > 1e-12 || Math.abs(dy3) > 1e-12) {
    const den = dx1 * dy2 - dx2 * dy1;
    g = (dx3 * dy2 - dx2 * dy3) / den;
    hh = (dx1 * dy3 - dx3 * dy1) / den;
  }
  const a = p1.x - p0.x + g * p1.x;
  const b = p3.x - p0.x + hh * p3.x;
  const c = p0.x;
  const d = p1.y - p0.y + g * p1.y;
  const e = p3.y - p0.y + hh * p3.y;
  const f = p0.y;
  return (u, v) => {
    const w = g * u + hh * v + 1;
    return { x: (a * u + b * v + c) / w, y: (d * u + e * v + f) / w };
  };
}

const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * Proporción real (ancho / alto) de la hoja, deshaciendo el efecto de la
 * perspectiva (método de Zhang y He, "Whiteboard scanning", 2007): con las 4
 * esquinas se estima la distancia focal de la cámara y, con ella, la forma
 * del rectángulo original. Supone el centro óptico en el centro de la foto.
 * Devuelve null si la foto es casi frontal (entonces basta con medir los lados).
 */
function trueAspect(q: Point[], width: number, height: number): number | null {
  const [tl, tr, br, bl] = q.map((p) => [p.x - width / 2, p.y - height / 2, 1]);
  const cross = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const m14 = cross(tl, br);
  const k2 = dot(m14, bl) / dot(cross(tr, br), bl);
  const k3 = dot(m14, tr) / dot(cross(bl, br), tr);
  const n2 = tr.map((v, i) => k2 * v - tl[i]);
  const n3 = bl.map((v, i) => k3 * v - tl[i]);
  // Lados casi paralelos en la foto: no hay perspectiva que corregir.
  if (Math.abs(n2[2]) < 1e-4 || Math.abs(n3[2]) < 1e-4) return null;
  const f2 = -(n2[0] * n3[0] + n2[1] * n3[1]) / (n2[2] * n3[2]);
  if (!(f2 > 0) || !Number.isFinite(f2)) return null;
  const ratio = Math.sqrt((n2[0] ** 2 + n2[1] ** 2 + f2 * n2[2] ** 2) / (n3[0] ** 2 + n3[1] ** 2 + f2 * n3[2] ** 2));
  return Number.isFinite(ratio) && ratio > 0 ? ratio : null;
}

/** Medidas del documento enderezado, en píxeles de la foto. */
export function warpSize(src: { width: number; height: number }, quad: Quad): { width: number; height: number } {
  const q = quad.map((p) => ({ x: p.x * src.width, y: p.y * src.height }));
  const width = Math.max(dist(q[0], q[1]), dist(q[3], q[2]));
  const height = Math.max(dist(q[0], q[3]), dist(q[1], q[2]));
  const measured = width / height;
  const ratio = trueAspect(q, src.width, src.height);
  // Si la estimación se aleja mucho de lo medido, no es confiable.
  if (ratio === null || ratio < measured / 1.6 || ratio > measured * 1.6) return { width, height };
  // Se conserva el lado mayor medido y el otro sale de la proporción real.
  return ratio >= measured ? { width, height: width / ratio } : { width: height * ratio, height };
}

/** Corrige la perspectiva: lo que hay dentro de las 4 esquinas pasa a ser un rectángulo. */
export function warp(src: Pixels, quad: Quad, maxSide: number): Pixels {
  const size = warpSize(src, quad);
  const scale = Math.min(1, maxSide / Math.max(size.width, size.height));
  const width = Math.max(1, Math.round(size.width * scale));
  const height = Math.max(1, Math.round(size.height * scale));

  if (isFullQuad(quad) && width === src.width && height === src.height) {
    return { data: new Uint8ClampedArray(src.data), width, height };
  }
  const map = squareToQuad(quad.map((p) => ({ x: p.x * src.width, y: p.y * src.height })));
  const out = new Uint8ClampedArray(width * height * 4);
  for (let j = 0; j < height; j++) {
    const v = (j + 0.5) / height;
    for (let i = 0; i < width; i++) {
      const p = map((i + 0.5) / width, v);
      sample(src, p.x, p.y, out, (j * width + i) * 4);
    }
  }
  return { data: out, width, height };
}

/** Gira la imagen; lo que queda descubierto en las esquinas se rellena de blanco. */
export function rotate(src: Pixels, degrees: number): Pixels {
  const turns = ((Math.round(degrees / 90) % 4) + 4) % 4;
  if (Math.abs(degrees - Math.round(degrees / 90) * 90) < 1e-9) {
    if (turns === 0) return src;
    // Cuartos de vuelta exactos, sin interpolar.
    const { width: w, height: hgt, data } = src;
    const W = turns % 2 ? hgt : w;
    const H = turns % 2 ? w : hgt;
    const out = new Uint8ClampedArray(W * H * 4);
    const pixels = new Uint32Array(data.buffer, data.byteOffset, w * hgt);
    const target = new Uint32Array(out.buffer);
    for (let y = 0; y < hgt; y++) {
      for (let x = 0; x < w; x++) {
        let X: number;
        let Y: number;
        if (turns === 1) { X = hgt - 1 - y; Y = x; }
        else if (turns === 2) { X = w - 1 - x; Y = hgt - 1 - y; }
        else { X = y; Y = w - 1 - x; }
        target[Y * W + X] = pixels[y * w + x];
      }
    }
    return { data: out, width: W, height: H };
  }
  const rad = (degrees * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const W = Math.max(1, Math.round(Math.abs(src.width * cos) + Math.abs(src.height * sin)));
  const H = Math.max(1, Math.round(Math.abs(src.width * sin) + Math.abs(src.height * cos)));
  const out = blank(W, H);
  const cx = src.width / 2;
  const cy = src.height / 2;
  for (let j = 0; j < H; j++) {
    const dy = j + 0.5 - H / 2;
    for (let i = 0; i < W; i++) {
      const dx = i + 0.5 - W / 2;
      // Giro inverso: de la imagen nueva a la original.
      const x = dx * cos + dy * sin + cx;
      const y = -dx * sin + dy * cos + cy;
      sample(src, x, y, out.data, (j * W + i) * 4);
    }
  }
  return out;
}

// --- Filtros --------------------------------------------------------------

const lum = (r: number, g: number, b: number) => 0.299 * r + 0.587 * g + 0.114 * b;

/**
 * Estima el color del papel en cada zona de la foto (la luz casi nunca es
 * pareja: sombras, un lado más oscuro). Por bloques se toma el promedio de
 * los píxeles más claros, se agranda para borrar la letra y se suaviza.
 * Devuelve una función que da el color del papel en cualquier píxel.
 */
function paperColor(src: Pixels): (x: number, y: number, out: Float32Array) => void {
  const { data, width, height } = src;
  const block = Math.max(8, Math.round(Math.max(width, height) / 50));
  const gw = Math.ceil(width / block);
  const gh = Math.ceil(height / block);
  const grid = new Float32Array(gw * gh * 3);
  const hist = new Uint32Array(256);

  for (let by = 0; by < gh; by++) {
    for (let bx = 0; bx < gw; bx++) {
      const x0 = bx * block;
      const y0 = by * block;
      const x1 = Math.min(width, x0 + block);
      const y1 = Math.min(height, y0 + block);
      hist.fill(0);
      let count = 0;
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const i = (y * width + x) * 4;
          hist[lum(data[i], data[i + 1], data[i + 2]) | 0]++;
          count++;
        }
      }
      // Umbral: el 10 % más claro del bloque.
      let threshold = 255;
      for (let acc = 0; threshold > 0; threshold--) {
        acc += hist[threshold];
        if (acc >= count * 0.1) break;
      }
      let r = 0;
      let g = 0;
      let b = 0;
      let n = 0;
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const i = (y * width + x) * 4;
          if (lum(data[i], data[i + 1], data[i + 2]) >= threshold) {
            r += data[i];
            g += data[i + 1];
            b += data[i + 2];
            n++;
          }
        }
      }
      const k = (by * gw + bx) * 3;
      grid[k] = r / n;
      grid[k + 1] = g / n;
      grid[k + 2] = b / n;
    }
  }

  // Bloques casi llenos de letra o de una foto salen mucho más oscuros que sus
  // vecinos: se reemplazan por el vecino más claro. Los demás no se tocan, así
  // una sombra marcada no se "derrama" sobre la parte iluminada (ni al revés).
  let current = grid;
  for (let pass = 0; pass < 2; pass++) {
    const next = new Float32Array(current);
    for (let y = 0; y < gh; y++) {
      for (let x = 0; x < gw; x++) {
        const around: number[] = [];
        let best = -1;
        let bi = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const X = x + dx;
            const Y = y + dy;
            if ((!dx && !dy) || X < 0 || Y < 0 || X >= gw || Y >= gh) continue;
            const k = (Y * gw + X) * 3;
            const l = lum(current[k], current[k + 1], current[k + 2]);
            around.push(l);
            if (l > best) {
              best = l;
              bi = k;
            }
          }
        }
        around.sort((a, b) => a - b);
        const median = around[around.length >> 1] ?? 0;
        const k = (y * gw + x) * 3;
        if (lum(current[k], current[k + 1], current[k + 2]) < median * 0.75) {
          next[k] = current[bi];
          next[k + 1] = current[bi + 1];
          next[k + 2] = current[bi + 2];
        }
      }
    }
    current = next;
  }
  // Suavizado (promedio 3 × 3).
  for (let pass = 0; pass < 1; pass++) {
    const next = new Float32Array(current.length);
    for (let y = 0; y < gh; y++) {
      for (let x = 0; x < gw; x++) {
        let r = 0;
        let g = 0;
        let b = 0;
        let n = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const X = x + dx;
            const Y = y + dy;
            if (X < 0 || Y < 0 || X >= gw || Y >= gh) continue;
            const k = (Y * gw + X) * 3;
            r += current[k];
            g += current[k + 1];
            b += current[k + 2];
            n++;
          }
        }
        const k = (y * gw + x) * 3;
        next[k] = r / n;
        next[k + 1] = g / n;
        next[k + 2] = b / n;
      }
    }
    current = next;
  }

  const smooth = current;
  return (x, y, out) => {
    // Interpolación bilineal entre los centros de los bloques.
    const gx = Math.max(0, Math.min(gw - 1, (x + 0.5) / block - 0.5));
    const gy = Math.max(0, Math.min(gh - 1, (y + 0.5) / block - 0.5));
    const x0 = Math.floor(gx);
    const y0 = Math.floor(gy);
    const x1 = Math.min(gw - 1, x0 + 1);
    const y1 = Math.min(gh - 1, y0 + 1);
    const fx = gx - x0;
    const fy = gy - y0;
    for (let c = 0; c < 3; c++) {
      const a = smooth[(y0 * gw + x0) * 3 + c];
      const b = smooth[(y0 * gw + x1) * 3 + c];
      const d = smooth[(y1 * gw + x0) * 3 + c];
      const e = smooth[(y1 * gw + x1) * 3 + c];
      out[c] = Math.max(1, (a * (1 - fx) + b * fx) * (1 - fy) + (d * (1 - fx) + e * fx) * fy);
    }
  };
}

/** Papel parejo y blanco, conservando los colores (sellos, firmas en azul). */
function documentColor(src: Pixels): Pixels {
  const { data, width, height } = src;
  const paper = paperColor(src);
  const bg = new Float32Array(3);
  const out = new Uint8ClampedArray(data.length);
  const black = 0.1;
  const white = 0.9;
  const saturation = 1.25;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if ((x & 3) === 0) paper(x, y, bg); // el papel cambia despacio: se calcula cada 4 píxeles
      const i = (y * width + x) * 4;
      let r = data[i] / bg[0];
      let g = data[i + 1] / bg[1];
      let b = data[i + 2] / bg[2];
      r = (r - black) / (white - black);
      g = (g - black) / (white - black);
      b = (b - black) / (white - black);
      const l = lum(r, g, b);
      r = l + (r - l) * saturation;
      g = l + (g - l) * saturation;
      b = l + (b - l) * saturation;
      out[i] = r * 255;
      out[i + 1] = g * 255;
      out[i + 2] = b * 255;
      out[i + 3] = 255;
    }
  }
  return { data: out, width, height };
}

function toGray(src: Pixels): Pixels {
  const { data, width, height } = src;
  const out = new Uint8ClampedArray(data.length);
  for (let i = 0; i < data.length; i += 4) {
    const l = lum(data[i], data[i + 1], data[i + 2]);
    out[i] = out[i + 1] = out[i + 2] = l;
    out[i + 3] = 255;
  }
  return { data: out, width, height };
}

/**
 * Blanco y negro tipo escáner con umbral adaptativo (método de Bradley):
 * un píxel es negro si es claramente más oscuro que el promedio de su
 * alrededor. Se aplica sobre la foto con el papel ya emparejado.
 */
function blackAndWhite(src: Pixels): Pixels {
  const { width, height } = src;
  const gray = toGray(documentColor(src)).data;
  const integral = new Uint32Array((width + 1) * (height + 1));
  for (let y = 0; y < height; y++) {
    let row = 0;
    for (let x = 0; x < width; x++) {
      row += gray[(y * width + x) * 4];
      integral[(y + 1) * (width + 1) + x + 1] = integral[y * (width + 1) + x + 1] + row;
    }
  }
  const half = Math.max(7, Math.round(Math.max(width, height) / 60));
  const t = 0.15;
  const out = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - half);
    const y1 = Math.min(height, y + half + 1);
    for (let x = 0; x < width; x++) {
      const x0 = Math.max(0, x - half);
      const x1 = Math.min(width, x + half + 1);
      const count = (x1 - x0) * (y1 - y0);
      const sum =
        integral[y1 * (width + 1) + x1] - integral[y0 * (width + 1) + x1] -
        integral[y1 * (width + 1) + x0] + integral[y0 * (width + 1) + x0];
      const i = (y * width + x) * 4;
      const v = gray[i];
      // Muy oscuro: negro siempre (rellena letras gruesas). Medio claro: blanco
      // siempre, aunque esté junto al borde de una sombra (la tinta, con el
      // papel ya emparejado, queda bastante más oscura que eso).
      const dark = v < 90 || (v < 150 && v * count < sum * (1 - t));
      const c = dark ? 0 : 255;
      out[i] = out[i + 1] = out[i + 2] = c;
      out[i + 3] = 255;
    }
  }
  return { data: out, width, height };
}

export function applyFilter(src: Pixels, filter: ScanFilter): Pixels {
  switch (filter) {
    case 'color':
      return documentColor(src);
    case 'gray':
      return toGray(documentColor(src));
    case 'bw':
      return blackAndWhite(src);
    default:
      return src;
  }
}

/** Todo el proceso: perspectiva → giro → filtro. */
export function processScan(src: Pixels, settings: ScanSettings, maxSide: number): Pixels {
  const warped = warp(src, settings.corners, maxSide);
  const turned = rotate(warped, settings.quarter * 90 + settings.angle);
  return applyFilter(turned, settings.filter);
}

// --- Detección automática de la hoja -------------------------------------

/** Reduce la imagen (promediando) para que su lado mayor mida como mucho `maxSide`. */
function shrinkGray(src: Pixels, maxSide: number): { gray: Float32Array; width: number; height: number } {
  const scale = Math.min(1, maxSide / Math.max(src.width, src.height));
  const width = Math.max(1, Math.round(src.width * scale));
  const height = Math.max(1, Math.round(src.height * scale));
  const gray = new Float32Array(width * height);
  const count = new Float32Array(width * height);
  for (let y = 0; y < src.height; y++) {
    const Y = Math.min(height - 1, Math.floor(y * scale));
    for (let x = 0; x < src.width; x++) {
      const X = Math.min(width - 1, Math.floor(x * scale));
      const i = (y * src.width + x) * 4;
      gray[Y * width + X] += lum(src.data[i], src.data[i + 1], src.data[i + 2]);
      count[Y * width + X]++;
    }
  }
  for (let i = 0; i < gray.length; i++) gray[i] /= count[i] || 1;
  return { gray, width, height };
}

function otsu(values: Float32Array): { threshold: number; separation: number } {
  const hist = new Float64Array(256);
  for (const v of values) hist[Math.max(0, Math.min(255, v | 0))]++;
  const total = values.length;
  let sumAll = 0;
  for (let i = 0; i < 256; i++) sumAll += i * hist[i];
  let sumB = 0;
  let wB = 0;
  let best = -1;
  let threshold = 128;
  let separation = 0;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sumAll - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > best) {
      best = between;
      threshold = t;
      separation = mF - mB;
    }
  }
  return { threshold, separation };
}

function convexHull(points: Point[]): Point[] {
  const pts = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  if (pts.length < 3) return pts;
  const cross = (o: Point, a: Point, b: Point) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower: Point[] = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: Point[] = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

const triArea = (a: Point, b: Point, c: Point) => Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)) / 2;

/** De los puntos del contorno, los 4 que encierran el cuadrilátero más grande. */
function largestQuad(hull: Point[]): Point[] {
  const n = hull.length;
  if (n <= 4) return hull;
  let best = -1;
  let result = hull.slice(0, 4);
  for (let i = 0; i < n; i++) {
    for (let k = i + 2; k < n; k++) {
      let bestJ = -1;
      let areaJ = -1;
      for (let j = i + 1; j < k; j++) {
        const a = triArea(hull[i], hull[j], hull[k]);
        if (a > areaJ) { areaJ = a; bestJ = j; }
      }
      let bestL = -1;
      let areaL = -1;
      for (let l = k + 1; l < n + i; l++) {
        const a = triArea(hull[i], hull[k], hull[l % n]);
        if (a > areaL) { areaL = a; bestL = l % n; }
      }
      if (bestJ < 0 || bestL < 0) continue;
      if (areaJ + areaL > best) {
        best = areaJ + areaL;
        result = [hull[i], hull[bestJ], hull[k], hull[bestL]];
      }
    }
  }
  return result;
}

/** Ordena 4 puntos como superior izquierda, superior derecha, inferior derecha, inferior izquierda. */
export function orderCorners(points: Point[]): Quad {
  const cx = points.reduce((s, p) => s + p.x, 0) / points.length;
  const cy = points.reduce((s, p) => s + p.y, 0) / points.length;
  // Sentido de las agujas del reloj en pantalla (Y hacia abajo), empezando arriba a la izquierda.
  const sorted = [...points].sort((a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx));
  let start = 0;
  for (let i = 1; i < 4; i++) {
    if (sorted[i].x + sorted[i].y < sorted[start].x + sorted[start].y) start = i;
  }
  return [0, 1, 2, 3].map((k) => sorted[(start + k) % 4]) as Quad;
}

/**
 * Busca la hoja en la foto: la zona clara más grande (el papel suele ser más
 * claro que la mesa). Devuelve sus 4 esquinas en fracciones, o null si no
 * la encuentra con seguridad (entonces se usa la foto completa).
 */
export function detectDocument(src: Pixels): Quad | null {
  const { gray: raw, width, height } = shrinkGray(src, 500);
  // Suavizado 5 × 5 para que la letra y el ruido no corten la hoja.
  const gray = new Float32Array(raw.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let s = 0;
      let n = 0;
      for (let dy = -2; dy <= 2; dy++) {
        const Y = y + dy;
        if (Y < 0 || Y >= height) continue;
        for (let dx = -2; dx <= 2; dx++) {
          const X = x + dx;
          if (X < 0 || X >= width) continue;
          s += raw[Y * width + X];
          n++;
        }
      }
      gray[y * width + x] = s / n;
    }
  }
  const { threshold, separation } = otsu(gray);
  if (separation < 30) return null; // la hoja casi no se distingue del fondo

  return quadFromMask((i) => gray[i] > threshold, width, height);
}

/**
 * De una máscara (true = parece documento), la zona conectada más grande y sus
 * 4 esquinas en fracciones; null si no parece un documento.
 */
function quadFromMask(inside: (index: number) => boolean, width: number, height: number, minFraction = 0.15, insetPx = 1.2): Quad | null {
  const total = width * height;
  // Zona conectada más grande (vecinos en 4 direcciones).
  const label = new Int32Array(total).fill(-1);
  const stack = new Int32Array(total);
  let bestLabel = -1;
  let bestSize = 0;
  let current = 0;
  for (let start = 0; start < total; start++) {
    if (label[start] !== -1 || !inside(start)) continue;
    let top = 0;
    stack[top++] = start;
    label[start] = current;
    let size = 0;
    while (top > 0) {
      const p = stack[--top];
      size++;
      const x = p % width;
      const y = (p - x) / width;
      const neighbors = [x > 0 ? p - 1 : -1, x < width - 1 ? p + 1 : -1, y > 0 ? p - width : -1, y < height - 1 ? p + width : -1];
      for (const q of neighbors) {
        if (q >= 0 && label[q] === -1 && inside(q)) {
          label[q] = current;
          stack[top++] = q;
        }
      }
    }
    if (size > bestSize) {
      bestSize = size;
      bestLabel = current;
    }
    current++;
  }
  if (bestLabel < 0) return null;

  // Bordes izquierdo y derecho de la zona en cada fila → contorno convexo.
  const edge: Point[] = [];
  for (let y = 0; y < height; y++) {
    let minX = -1;
    let maxX = -1;
    for (let x = 0; x < width; x++) {
      if (label[y * width + x] === bestLabel) {
        if (minX < 0) minX = x;
        maxX = x;
      }
    }
    if (minX >= 0) {
      edge.push({ x: minX, y: y }, { x: minX, y: y + 1 });
      edge.push({ x: maxX + 1, y: y }, { x: maxX + 1, y: y + 1 });
    }
  }
  const hull = convexHull(edge);
  if (hull.length < 4) return null;
  const quad = largestQuad(hull);
  // Hoja que toca el borde de la foto en 3 o 4 esquinas: o ya ocupa toda la
  // foto, o lo encontrado es una sombra o un reflejo. Se usa la foto completa.
  const onBorder = quad.filter((p) => p.x <= 1 || p.y <= 1 || p.x >= width - 1 || p.y >= height - 1).length;
  if (onBorder >= 3) return null;
  const area = triArea(quad[0], quad[1], quad[2]) + triArea(quad[0], quad[2], quad[3]);
  const fraction = area / (width * height);
  // Muy chica: probablemente no es la hoja. Casi toda la foto: la hoja ya ocupa todo.
  if (fraction < minFraction || fraction > 0.97) return null;
  // Se entra un poco (medio píxel de la copia reducida, unos 4 de la foto)
  // hacia el centro, para que no quede una línea de la mesa en el borde.
  const cx = quad.reduce((sum, p) => sum + p.x, 0) / 4;
  const cy = quad.reduce((sum, p) => sum + p.y, 0) / 4;
  const inset = (p: Point) => {
    const d = Math.hypot(p.x - cx, p.y - cy) || 1;
    return { x: (p.x + ((cx - p.x) / d) * insetPx) / width, y: (p.y + ((cy - p.y) / d) * insetPx) / height };
  };
  const corners = orderCorners(quad.map(inset));
  return isConvex(corners) ? corners : null;
}

/**
 * Busca una tarjeta (cédula, licencia…) en la foto. A diferencia de una hoja,
 * una tarjeta puede tener franjas oscuras o de colores, así que no se busca
 * "lo más claro" sino "lo que no se parece a la mesa": el color de la mesa se
 * mide en el borde de la foto, y es documento todo lo que se aparta de él.
 * Si no lo encuentra así, prueba como si fuera una hoja.
 */
export function detectCard(src: Pixels): Quad | null {
  const maxSide = 500;
  const scale = Math.min(1, maxSide / Math.max(src.width, src.height));
  const width = Math.max(1, Math.round(src.width * scale));
  const height = Math.max(1, Math.round(src.height * scale));
  // Copia reducida a color (promediando).
  const rgb = new Float32Array(width * height * 3);
  const count = new Float32Array(width * height);
  for (let y = 0; y < src.height; y++) {
    const Y = Math.min(height - 1, Math.floor(y * scale));
    for (let x = 0; x < src.width; x++) {
      const X = Math.min(width - 1, Math.floor(x * scale));
      const i = (y * src.width + x) * 4;
      const o = (Y * width + X) * 3;
      rgb[o] += src.data[i];
      rgb[o + 1] += src.data[i + 1];
      rgb[o + 2] += src.data[i + 2];
      count[Y * width + X]++;
    }
  }
  for (let i = 0; i < count.length; i++) {
    const n = count[i] || 1;
    rgb[i * 3] /= n;
    rgb[i * 3 + 1] /= n;
    rgb[i * 3 + 2] /= n;
  }

  // Color de la mesa: promedio y dispersión de una franja en el borde de la foto.
  const ring = Math.max(2, Math.round(Math.min(width, height) * 0.04));
  const mean = [0, 0, 0];
  const sq = [0, 0, 0];
  let n = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (x >= ring && x < width - ring && y >= ring && y < height - ring) continue;
      const o = (y * width + x) * 3;
      for (let c = 0; c < 3; c++) {
        mean[c] += rgb[o + c];
        sq[c] += rgb[o + c] * rgb[o + c];
      }
      n++;
    }
  }
  const spread = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    mean[c] /= n;
    spread[c] = Math.sqrt(Math.max(0, sq[c] / n - mean[c] * mean[c]));
  }

  // Distancia de cada punto al color de la mesa (medida en "dispersiones"),
  // suavizada 5 × 5 para que el ruido y la letra no corten la tarjeta.
  const distance = new Float32Array(width * height);
  for (let i = 0; i < distance.length; i++) {
    let d = 0;
    for (let c = 0; c < 3; c++) {
      const z = (rgb[i * 3 + c] - mean[c]) / (spread[c] + 10);
      d += z * z;
    }
    distance[i] = Math.sqrt(d);
  }
  const smooth = new Float32Array(distance.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let sum = 0;
      let k = 0;
      for (let dy = -2; dy <= 2; dy++) {
        const Y = y + dy;
        if (Y < 0 || Y >= height) continue;
        for (let dx = -2; dx <= 2; dx++) {
          const X = x + dx;
          if (X < 0 || X >= width) continue;
          sum += distance[Y * width + X];
          k++;
        }
      }
      smooth[y * width + x] = sum / k;
    }
  }
  // El suavizado agranda la zona unos 2 px: las esquinas se entran un poco más que en una hoja.
  return quadFromMask((i) => smooth[i] > 3, width, height, 0.03, 2.6) ?? detectDocument(src);
}
