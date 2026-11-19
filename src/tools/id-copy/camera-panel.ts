// Cámara en vivo para "Copia de cédula": un marco con la forma del documento
// ayuda a encuadrarlo. Toma una cara y pasa sola a la siguiente; se apaga al
// terminar, al cancelar o al salir de la herramienta.

import { cameraErrorMessage, capturePhoto, listCameras, openStream, stopStream } from '../../lib/camera';
import { h, icon, notice } from '../../ui/dom';
import { icons } from '../../ui/icons';

export interface CameraPanel {
  element: HTMLElement;
  /** Abre la cámara con un título ("Foto del frente…"). */
  open(title: string): Promise<boolean>;
  setTitle(title: string): void;
  /** Apaga la cámara (y avisa con onClose). */
  close(): void;
  /** Apaga la cámara al salir de la herramienta, sin avisar. */
  destroy(): void;
  readonly isOpen: boolean;
}

export interface CameraPanelOptions {
  messages: HTMLElement;
  /** Nombre del botón alternativo, para los mensajes de error. */
  fallbackLabel: string;
  /** Se tomó una foto. */
  onPhoto: (file: File) => void;
  /** Se cerró la cámara (al terminar o con "Cancelar"). */
  onClose: () => void;
}

export function createCameraPanel(options: CameraPanelOptions): CameraPanel {
  let stream: MediaStream | null = null;
  let devices: MediaDeviceInfo[] = [];
  let deviceIndex = -1;
  let taken = 0;
  let destroyed = false;

  const title = h('h2', { class: 'panel-title id-camera-title', attrs: { 'aria-live': 'polite' } });
  const video = h('video', { class: 'camera-video', attrs: { playsinline: '', muted: '', autoplay: '', 'aria-label': 'Imagen de la cámara' } });
  video.muted = true;
  video.playsInline = true;
  const frame = h('div', { class: 'camera-frame' }, video, h('div', { class: 'id-guide', attrs: { 'aria-hidden': 'true' } }));
  const shutter = h('button', {
    class: 'camera-shutter',
    title: 'Tomar foto',
    attrs: { type: 'button', 'aria-label': 'Tomar foto' },
  }, h('span', { class: 'camera-shutter-dot' }));
  const switchButton = h('button', { class: 'btn btn-ghost', attrs: { type: 'button' } }, icon(icons.switchCamera), 'Cambiar de cámara');
  switchButton.hidden = true;
  const cancelButton = h('button', { class: 'btn btn-ghost', attrs: { type: 'button' } }, icon(icons.close), 'Cerrar');
  const element = h('section', { class: 'panel camera-live id-camera' },
    title,
    frame,
    h('div', { class: 'camera-controls' }, h('div', {}, switchButton), shutter, h('div', {}, cancelButton)),
    h('p', { class: 'hint', text: 'Pon el documento sobre una superficie oscura, con buena luz y sin reflejos, y encájalo en el recuadro. Después podrás ajustar las esquinas.' }),
  );
  element.hidden = true;

  function stop(): void {
    stopStream(stream);
    stream = null;
    video.srcObject = null;
  }

  async function start(deviceId?: string): Promise<boolean> {
    stop();
    try {
      const next = await openStream(deviceId);
      if (destroyed || element.hidden) {
        stopStream(next);
        return false;
      }
      stream = next;
      video.srcObject = next;
      await video.play().catch(() => {});
      const track = next.getVideoTracks()[0];
      track.addEventListener('ended', () => {
        if (stream !== next) return;
        close();
        options.messages.replaceChildren(notice('warn', 'La cámara se desconectó. Puedes volver a abrirla.'));
      });
      devices = await listCameras();
      const current = track.getSettings().deviceId;
      deviceIndex = devices.findIndex((d) => d.deviceId === current);
      switchButton.hidden = devices.length < 2;
      shutter.focus();
      return true;
    } catch (error) {
      close();
      options.messages.replaceChildren(notice('error', cameraErrorMessage(error, options.fallbackLabel)));
      return false;
    }
  }

  function close(): void {
    const wasOpen = !element.hidden;
    stop();
    element.hidden = true;
    if (wasOpen) options.onClose();
  }

  shutter.addEventListener('click', async () => {
    shutter.disabled = true;
    frame.classList.remove('is-flash');
    void frame.offsetWidth; // reinicia la animación
    frame.classList.add('is-flash');
    try {
      const result = await capturePhoto(stream, video);
      const blob = typeof result === 'function' ? await result() : result;
      if (!blob) {
        options.messages.replaceChildren(notice('error', 'No se pudo tomar la foto. Intenta de nuevo.'));
        return;
      }
      taken++;
      options.onPhoto(new File([blob], `foto_${taken}.jpg`, { type: blob.type || 'image/jpeg' }));
    } finally {
      shutter.disabled = false;
    }
  });

  switchButton.addEventListener('click', () => {
    if (devices.length < 2) return;
    deviceIndex = (deviceIndex + 1) % devices.length;
    void start(devices[deviceIndex].deviceId);
  });
  cancelButton.addEventListener('click', close);

  return {
    element,
    async open(text) {
      options.messages.replaceChildren();
      title.textContent = text;
      element.hidden = false;
      element.scrollIntoView({ block: 'nearest' });
      return start(devices[deviceIndex]?.deviceId);
    },
    setTitle(text) {
      title.textContent = text;
    },
    close,
    destroy() {
      destroyed = true;
      stop();
      element.hidden = true;
    },
    get isOpen() {
      return !element.hidden;
    },
  };
}
