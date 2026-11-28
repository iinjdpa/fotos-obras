import { Camera } from './camera.js';
import { dialog, h, toast } from './ui.js';

/** Diálogo para volver a disparar una foto (sustitución). */
export function captureDialog({ maxPx = 2560, quality = 0.88, title = 'Disparar foto' } = {}) {
  const video = h('video', { class: 'inline-cam', playsinline: true, muted: true, autoplay: true });
  const message = h('p', { class: 'cam-overlay-msg', hidden: true }, '');
  const body = h('div', { class: 'capture-wrap' }, video, message);
  let camera = null;

  const sheet = dialog({
    title,
    className: 'wide',
    content: body,
    actions: [
      { label: 'Cancelar', kind: 'ghost' },
      {
        label: 'Disparar',
        kind: 'primary',
        onClick: async () => {
          try {
            return await camera.capture({ maxPx, quality });
          } catch (error) {
            toast(error.message || 'No se pudo disparar', { kind: 'error' });
            return false;
          }
        },
      },
    ],
    onClose: () => camera?.stop(),
  });

  camera = new Camera(video);
  camera.start().catch((error) => {
    message.hidden = false;
    message.textContent = error.message || 'No se pudo abrir la cámara';
  });

  return sheet.done;
}
