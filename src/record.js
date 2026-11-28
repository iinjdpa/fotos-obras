import { Recorder } from './audio.js';
import { dialog, h, toast } from './ui.js';
import { fmtDur } from './util.js';

/** Diálogo modal para regrabar un audio (sustitución). */
export function recordDialog({ title = 'Grabar audio' } = {}) {
  const timeEl = h('strong', { class: 'rec-time' }, '0:00');
  const levelEl = h('i');
  const body = h(
    'div',
    { class: 'rec-body' },
    h('div', { class: 'row' }, h('span', { class: 'rec-dot' }), timeEl, h('div', { class: 'level' }, levelEl)),
    h('p', { class: 'muted' }, 'Habla cerca del móvil. La grabación se guarda al pulsar «Parar y guardar».'),
  );

  const recorder = new Recorder();
  const sheet = dialog({
    title,
    content: body,
    actions: [
      {
        label: 'Descartar',
        kind: 'ghost',
        onClick: async () => {
          await recorder.cancel();
          return null;
        },
      },
      {
        label: 'Parar y guardar',
        kind: 'primary',
        onClick: async () => {
          const result = await recorder.stop();
          return result || null;
        },
      },
    ],
    onClose: () => {
      recorder.cancel();
    },
  });

  let started = 0;
  let timer = 0;
  const stopTimer = () => {
    if (timer) clearInterval(timer);
    timer = 0;
  };

  recorder
    .start({ onLevel: (value) => { levelEl.style.width = `${Math.round(value * 100)}%`; } })
    .then(() => {
      started = Date.now();
      timer = setInterval(() => {
        timeEl.textContent = fmtDur(Date.now() - started);
      }, 200);
    })
    .catch((error) => {
      toast(error.message || 'No se pudo iniciar la grabación', { kind: 'error' });
      sheet.close(null);
    });

  sheet.done.finally(stopTimer);
  return sheet.done;
}
