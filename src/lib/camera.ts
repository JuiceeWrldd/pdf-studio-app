// Cámara en vivo (getUserMedia), compartida por "Escanear con cámara" y
// "Copia de cédula". Las fotos solo existen en la memoria del navegador; quien
// abre la cámara debe apagarla (stopStream) al terminar o al salir.
//
// Los navegadores solo permiten la cámara en vivo en páginas https o abiertas
// desde el propio equipo (localhost). Si no se puede, cada herramienta ofrece
// la cámara del sistema (un <input type="file" capture>).

/** ImageCapture (Chrome y Edge) toma la foto con toda la resolución del sensor. */
interface ImageCaptureLike {
  takePhoto(): Promise<Blob>;
}
declare const ImageCapture: { new (track: MediaStreamTrack): ImageCaptureLike } | undefined;

export function liveCameraSupported(): boolean {
  return window.isSecureContext && !!navigator.mediaDevices?.getUserMedia;
}

/**
 * Mensaje amable según el error del navegador al pedir la cámara.
 * `fallback` es el nombre del botón alternativo de la herramienta.
 */
export function cameraErrorMessage(error: unknown, fallback: string): string {
  const name = error instanceof DOMException ? error.name : '';
  switch (name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return `No se dio permiso para usar la cámara. Puedes permitirlo en el candado o ícono de cámara junto a la dirección de la página, o usar el botón "${fallback}".`;
    case 'NotFoundError':
    case 'OverconstrainedError':
      return `No se encontró una cámara en este equipo. Usa el botón "${fallback}".`;
    case 'NotReadableError':
    case 'AbortError':
      return 'La cámara está ocupada por otra aplicación (por ejemplo, una videollamada). Ciérrala y vuelve a intentarlo.';
    default:
      return `No se pudo abrir la cámara. Usa el botón "${fallback}".`;
  }
}

/** Abre la cámara trasera (o la indicada), con buena resolución para que la letra se lea bien. */
export function openStream(deviceId?: string): Promise<MediaStream> {
  const video: MediaTrackConstraints = deviceId
    ? { deviceId: { exact: deviceId } }
    : { facingMode: { ideal: 'environment' } };
  return navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { ...video, width: { ideal: 3840 }, height: { ideal: 2160 } },
  });
}

export function stopStream(stream: MediaStream | null | undefined): void {
  for (const track of stream?.getTracks() ?? []) track.stop();
}

/** Cámaras del equipo (después del permiso ya se conocen todas). */
export async function listCameras(): Promise<MediaDeviceInfo[]> {
  return (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
}

/**
 * Toma la foto. Devuelve la foto, o una función que la termina de preparar
 * (así el botón se libera apenas se copia la imagen del video).
 */
export async function capturePhoto(
  stream: MediaStream | null,
  video: HTMLVideoElement,
): Promise<Blob | (() => Promise<Blob | null>) | null> {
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
