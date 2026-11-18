// Escanear con cámara: fotos del documento con la cámara (en vivo o la del
// sistema) → Mejorar fotos → PDF. Las fotos solo existen en la memoria del
// navegador; la cámara se apaga al terminar o al salir de la herramienta.
//
// La cámara en vivo (getUserMedia) solo la permiten los navegadores en
// páginas https o abiertas desde el propio equipo (localhost). Si no se
// puede, queda el botón que abre la cámara del celular.

import { h, icon, notice } from '../../ui/dom';
import { icons } from '../../ui/icons';
import { createProgress } from '../../ui/progress';
import { createScanWorkspace } from '../scan-enhance/workspace';

/** ImageCapture (Chrome y Edge) toma la foto con toda la resolución del sensor. */
interface ImageCaptureLike {
  takePhoto(): Promise<Blob>;
}
declare const ImageCapture: { new (track: MediaStreamTrack): ImageCaptureLike } | undefined;

function today(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** Mensaje amable según el error del navegador al pedir la cámara. */
function cameraError(error: unknown): string {
  const name = error instanceof DOMException ? error.name : '';
  switch (name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'No se dio permiso para usar la cámara. Puedes permitirlo en el candado o ícono de cámara junto a la dirección de la página, o usar el botón "Tomar o elegir una foto".';
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'No se encontró una cámara en este equipo. Usa el botón "Tomar o elegir una foto".';
    case 'NotReadableError':
    case 'AbortError':
      return 'La cámara está ocupada por otra aplicación (por ejemplo, una videollamada). Ciérrala y vuelve a intentarlo.';
    default:
      return 'No se pudo abrir la cámara. Usa el botón "Tomar o elegir una foto".';
  }
}

export function mountCameraScan(root: HTMLElement): () => void {
  const messages = h('div', { class: 'messages' });
  const progress = createProgress();
  const liveSupported = window.isSecureContext && !!navigator.mediaDevices?.getUserMedia;

  let stream: MediaStream | null = null;
  let devices: MediaDeviceInfo[] = [];
  let deviceIndex = -1;
  let taken = 0;
  let closed = false;

  // --- Cámara del sistema (también sirve para elegir fotos guardadas) ---
  const systemInput = h('input', {
    class: 'visually-hidden',
    attrs: { type: 'file', accept: 'image/*', capture: 'environment', tabindex: '-1', 'aria-hidden': 'true' },
  });
  systemInput.addEventListener('change', () => {
    const files = Array.from(systemInput.files ?? []);
    systemInput.value = '';
    if (files.length) void workspace.addFiles(files);
  });
  const systemButton = (label: string) =>
    h('button', { class: 'btn btn-ghost', attrs: { type: 'button' }, on: { click: () => systemInput.click() } },
      icon(icons.image), label);

  // --- Pantalla inicial ---
  const openButton = h('button', { class: 'btn btn-primary btn-large', attrs: { type: 'button' } },
    icon(icons.camera), 'Abrir la cámara');
  openButton.hidden = !liveSupported;
  const start = h('section', { class: 'panel camera-start' },
    icon(icons.camera, 'dropzone-icon'),
    h('p', { class: 'dropzone-title', text: 'Toma fotos de tu documento, una por página' }),
    h('div', { class: 'actions camera-start-actions' }, openButton, systemButton('Tomar o elegir una foto')),
    liveSupported
      ? h('p', { class: 'hint', text: 'Pon la hoja sobre una mesa oscura, con buena luz y sin sombras. Después podrás ajustar los bordes y el filtro de cada foto.' })
      : notice('info', 'La cámara en vivo solo funciona cuando la app se abre desde una dirección https o desde este mismo computador (localhost). Usa "Tomar o elegir una foto": en el celular abre su cámara.'),
    h('p', { class: 'hint', text: 'La cámara solo se usa mientras esta pantalla está abierta. Las fotos quedan en la memoria del navegador y se borran al salir.' }),
  );

  // --- Cámara en vivo ---
  const video = h('video', { class: 'camera-video', attrs: { playsinline: '', muted: '', autoplay: '', 'aria-label': 'Imagen de la cámara' } });
  video.muted = true;
  video.playsInline = true;
  const frame = h('div', { class: 'camera-frame' }, video, h('div', { class: 'camera-guides', attrs: { 'aria-hidden': 'true' } }));
  const counter = h('p', { class: 'camera-count', attrs: { role: 'status' } });
  const shutter = h('button', {
    class: 'camera-shutter',
    title: 'Tomar foto',
    attrs: { type: 'button', 'aria-label': 'Tomar foto' },
  }, h('span', { class: 'camera-shutter-dot' }));
  const switchButton = h('button', { class: 'btn btn-ghost', attrs: { type: 'button' } }, icon(icons.switchCamera), 'Cambiar de cámara');
  switchButton.hidden = true;
  const doneButton = h('button', { class: 'btn btn-primary', attrs: { type: 'button' } }, icon(icons.check), 'Listo');
  const live = h('section', { class: 'panel camera-live' },
    frame,
    counter,
    h('div', { class: 'camera-controls' }, h('div', {}, switchButton), shutter, h('div', {}, doneButton)),
    h('p', { class: 'hint', text: 'Encuadra la hoja completa y toca el botón redondo. Toma todas las páginas y luego toca "Listo".' }),
  );
  live.hidden = true;

  // --- Revisión y PDF ---
  const moreButton = h('button', { class: 'btn btn-ghost', attrs: { type: 'button' } }, icon(icons.camera), 'Tomar más fotos');
  const workspace = createScanWorkspace({
    messages,
    progress,
    defaultFilter: 'color',
    suffix: 'escaneo',
    fileBase: () => `escaneo_${today()}`,
    extraActions: [moreButton],
    onCountChange: (count) => {
      paintCounter();
      // Mientras la cámara está abierta, la revisión espera a "Listo".
      if (stream) workspace.element.hidden = true;
      else start.hidden = count > 0;
    },
  });

  root.append(messages, start, live, workspace.element, progress.element, systemInput);

  function paintCounter(): void {
    const count = workspace.count;
    counter.textContent = count === 0
      ? 'Todavía no has tomado fotos.'
      : `${count} ${count === 1 ? 'foto lista' : 'fotos listas'}${taken > count ? ' (procesando…)' : ''}`;
    doneButton.disabled = false;
  }

  function stopCamera(): void {
    for (const track of stream?.getTracks() ?? []) track.stop();
    stream = null;
    video.srcObject = null;
  }

  function showLive(on: boolean): void {
    live.hidden = !on;
    start.hidden = on || workspace.count > 0;
    workspace.element.hidden = on || workspace.count === 0;
  }

  async function openCamera(deviceId?: string): Promise<void> {
    if (!liveSupported) {
      systemInput.click();
      return;
    }
    messages.replaceChildren();
    openButton.disabled = true;
    moreButton.disabled = true;
    stopCamera();
    try {
      const video_: MediaTrackConstraints = deviceId
        ? { deviceId: { exact: deviceId } }
        : { facingMode: { ideal: 'environment' } };
      // Se pide buena resolución para que la letra se lea bien.
      const next = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { ...video_, width: { ideal: 3840 }, height: { ideal: 2160 } },
      });
      if (closed) {
        for (const track of next.getTracks()) track.stop();
        return;
      }
      stream = next;
      video.srcObject = next;
      await video.play().catch(() => {});
      const track = next.getVideoTracks()[0];
      track.addEventListener('ended', () => {
        if (stream !== next) return;
        stopCamera();
        showLive(false);
        messages.replaceChildren(notice('warn', 'La cámara se desconectó. Puedes volver a abrirla.'));
      });
      showLive(true);
      paintCounter();
      // Después del permiso ya se conocen todas las cámaras del equipo.
      devices = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
      const current = track.getSettings().deviceId;
      deviceIndex = devices.findIndex((d) => d.deviceId === current);
      switchButton.hidden = devices.length < 2;
      shutter.focus();
    } catch (error) {
      stopCamera();
      showLive(false);
      messages.replaceChildren(notice('error', cameraError(error)));
    } finally {
      openButton.disabled = false;
      moreButton.disabled = false;
    }
  }

  /**
   * Toma la foto. Devuelve la foto, o una función que la termina de preparar
   * (así el botón se libera apenas se copia la imagen del video).
   */
  async function capture(): Promise<Blob | (() => Promise<Blob | null>) | null> {
    const track = stream?.getVideoTracks()[0];
    if (!track) return null;
    if (typeof ImageCapture !== 'undefined') {
      try {
        const photo = await new ImageCapture(track).takePhoto();
        if (photo.size > 0) return photo;
      } catch {
        /* algunas cámaras no lo permiten: se usa la imagen del video */
      }
    }
    if (!video.videoWidth) return null;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext('2d')!.drawImage(video, 0, 0);
    return async () => {
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.92));
      canvas.width = canvas.height = 0;
      return blob;
    };
  }

  /** Foto que se está tomando: "Listo" la espera antes de apagar la cámara. */
  let pendingCapture: Promise<unknown> = Promise.resolve();

  shutter.addEventListener('click', async () => {
    shutter.disabled = true;
    frame.classList.remove('is-flash');
    void frame.offsetWidth; // reinicia la animación
    frame.classList.add('is-flash');
    let result: Awaited<ReturnType<typeof capture>> = null;
    try {
      const work = capture();
      pendingCapture = work.catch(() => null);
      result = await work;
    } finally {
      shutter.disabled = false;
    }
    if (!result) {
      messages.replaceChildren(notice('error', 'No se pudo tomar la foto. Intenta de nuevo.'));
      return;
    }
    taken++;
    const number = taken;
    paintCounter();
    const blob = typeof result === 'function' ? await result() : result;
    if (!blob) {
      taken--;
      paintCounter();
      messages.replaceChildren(notice('error', 'No se pudo guardar la foto. Intenta de nuevo.'));
      return;
    }
    const file = new File([blob], `foto_${number}.jpg`, { type: blob.type || 'image/jpeg' });
    void workspace.addFiles([file]).then(paintCounter);
  });

  switchButton.addEventListener('click', () => {
    if (devices.length < 2) return;
    deviceIndex = (deviceIndex + 1) % devices.length;
    void openCamera(devices[deviceIndex].deviceId);
  });

  doneButton.addEventListener('click', async () => {
    doneButton.disabled = true;
    // Si se toca "Listo" justo después del botón redondo, primero se termina esa foto.
    await pendingCapture;
    doneButton.disabled = false;
    if (closed) return;
    stopCamera();
    showLive(false);
  });

  openButton.addEventListener('click', () => void openCamera());
  moreButton.addEventListener('click', () => void openCamera(devices[deviceIndex]?.deviceId));

  showLive(false);

  return () => {
    closed = true;
    stopCamera();
    workspace.destroy();
  };
}
