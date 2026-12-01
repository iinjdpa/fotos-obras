import { Camera } from './camera.js';
import { VideoRecorder } from './video.js';
import { dialog, h, toast } from './ui.js';
import { fmtDur } from './util.js';

/**
 * Diálogo para volver a disparar una foto o regrabar un vídeo (sustitución
 * conservando notas y vínculos de audio).
 */
export function captureDialog({
  mode = 'photo',
  maxPx = 2560,
  quality = 0.88,
  videoRes = 480,
  videoMaxSec = 60,
  videoAudio = true,
  title,
} = {}) {
  const isVid = mode === 'video';
  const dialogTitle = title || (isVid ? 'Grabar vídeo' : 'Disparar foto');
  const video = h('video', { class: 'inline-cam', playsinline: true, muted: true, autoplay: true });
  const message = h('p', { class: 'cam-overlay-msg', hidden: true }, '');
  const body = h('div', { class: 'capture-wrap' }, video, message);

  let camera = null;
  let videoRec = null;
  let timer = 0;
  let startedAt = 0;
  const maxMs = videoMaxSec > 0 ? videoMaxSec * 1000 : 0;

  const timeChip = isVid ? h('span', { class: 'chip', style: { position: 'absolute', top: '10px', left: '10px' }, hidden: true }, '0:00') : null;
  if (timeChip) body.append(timeChip);

  const stopTimer = () => {
    if (timer) clearInterval(timer);
    timer = 0;
  };

  let sheet;
  const finishVideo = async () => {
    stopTimer();
    const res = await videoRec?.stop();
    if (!res || !res.bytes) {
      toast('El vídeo es demasiado corto o ha quedado vacío', { kind: 'error' });
      return false;
    }
    return res;
  };

  sheet = dialog({
    title: dialogTitle,
    className: 'wide',
    content: body,
    actions: [
      {
        label: 'Cancelar',
        kind: 'ghost',
        onClick: async () => {
          stopTimer();
          await videoRec?.cancel();
          return null;
        },
      },
      {
        label: isVid ? 'Iniciar grabación' : 'Disparar',
        kind: 'primary',
        onClick: async (dlg) => {
          const primaryBtn = dlg.querySelector('.sheet-foot .btn.primary');
          if (!isVid) {
            try {
              return await camera.capture({ maxPx, quality });
            } catch (error) {
              toast(error.message || 'No se pudo disparar', { kind: 'error' });
              return false;
            }
          }

          if (!videoRec) videoRec = new VideoRecorder();
          if (!videoRec.active) {
            try {
              const { micFallback } = await videoRec.start(camera, {
                videoRes,
                withAudio: videoAudio,
                maxDurationMs: maxMs,
                onMaxReached: async () => {
                  toast('Duración máxima alcanzada: guardando vídeo');
                  const saved = await finishVideo();
                  if (saved) sheet.close(saved);
                },
              });
              if (micFallback) toast('Sin acceso al micrófono: grabando vídeo sin sonido');
              startedAt = Date.now();
              if (timeChip) {
                timeChip.hidden = false;
                timeChip.textContent = maxMs ? `● 0:00 / ${fmtDur(maxMs)}` : '● 0:00';
              }
              timer = setInterval(() => {
                const elapsed = fmtDur(Date.now() - startedAt);
                if (timeChip) timeChip.textContent = maxMs ? `● ${elapsed} / ${fmtDur(maxMs)}` : `● ${elapsed}`;
              }, 200);
              if (primaryBtn) primaryBtn.textContent = 'Parar y guardar';
              return false;
            } catch (error) {
              toast(error.message || 'No se pudo iniciar el vídeo', { kind: 'error' });
              return false;
            }
          }

          return finishVideo();
        },
      },
    ],
    onClose: () => {
      stopTimer();
      videoRec?.cancel();
      camera?.stop();
    },
  });

  camera = new Camera(video);
  camera.start({ mode: isVid ? 'video' : 'photo', videoRes }).catch((error) => {
    message.hidden = false;
    message.textContent = error.message || 'No se pudo abrir la cámara';
  });

  return sheet.done;
}
