import * as store from './store.js';
import { state } from './store.js';
import { hooks } from './hooks.js';
import { confirmDialog, dialog, h, toast } from './ui.js';
import { captureDialog } from './capture.js';
import { recordDialog } from './record.js';
import { buildVisitZip } from './export.js';
import { APP_VERSION } from './manifest.js';
import { download, fmtBytes, fmtDateTime, fmtDur } from './util.js';
import { clearAll, requestPersistence, storageInfo } from './db.js';

/* --------------------------------------------------------------- visitas */

export function openNewVisitDialog() {
  const today = new Date();
  const suggested = `Visita ${String(today.getDate()).padStart(2, '0')}/${String(today.getMonth() + 1).padStart(2, '0')}`;
  const input = h('input', {
    class: 'input',
    value: suggested,
    maxlength: '80',
    title: 'Nombre para identificar la visita en el móvil y en el ZIP',
  });
  const form = h(
    'form',
    { class: 'form', onsubmit: (event) => event.preventDefault() },
    h('label', { class: 'field' }, h('span', {}, 'Nombre de la visita'), input),
    h('p', { class: 'muted' }, 'Puedes dejar el nombre propuesto y cambiarlo más adelante desde el menú de la visita.'),
  );

  let sheet;
  input.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    sheet?.dialog.querySelector('.sheet-foot .btn.primary')?.click();
  });

  sheet = dialog({
    title: 'Nueva visita',
    content: form,
    actions: [
      { label: 'Cancelar', kind: 'ghost' },
      {
        label: 'Crear visita',
        kind: 'primary',
        onClick: async () => {
          const name = input.value.trim();
          if (!name) {
            toast('Escribe un nombre para la visita');
            input.focus();
            return false;
          }
          const visit = await store.createVisit(name);
          hooks.renderHome();
          setTimeout(() => hooks.openVisitById(visit.id), 60);
        },
      },
    ],
  });
  setTimeout(() => {
    input.focus();
    input.select();
  }, 150);
  return sheet;
}

function openRenameDialog() {
  if (!state.visit) return;
  const input = h('input', { class: 'input', value: state.visit.name, maxlength: '80', title: 'Nombre de la visita' });
  dialog({
    title: 'Renombrar visita',
    content: h('label', { class: 'field' }, h('span', {}, 'Nombre'), input),
    actions: [
      { label: 'Cancelar', kind: 'ghost' },
      {
        label: 'Guardar',
        kind: 'primary',
        onClick: async () => {
          const name = input.value.trim();
          if (!name) {
            toast('El nombre no puede quedar vacío');
            return false;
          }
          await store.renameVisit(name);
          hooks.setTitle(name);
          hooks.renderHome();
          toast('Nombre guardado', { kind: 'ok' });
        },
      },
    ],
  });
  setTimeout(() => input.select(), 150);
}

export function openVisitMenu() {
  let sheet;
  const item = (label, description, run, kind = '') =>
    h(
      'button',
      {
        class: `menu-item ${kind}`.trim(),
        type: 'button',
        title: description,
        onclick: () => {
          sheet.close(null);
          setTimeout(run, 20);
        },
      },
      h('strong', {}, label),
      h('span', { class: 'muted' }, description),
    );

  sheet = dialog({
    title: state.visit?.name || 'Visita',
    content: h(
      'div',
      { class: 'menu' },
      item('Exportar ZIP', 'Fotos, vídeos, audios, manifest.json y LEEME para el PC', () => openExportDialog()),
      item('Renombrar visita', 'Cambiar el nombre de la visita', () => openRenameDialog()),
      item('Ajustes', 'Calidad de foto y vídeo, GPS y almacenamiento', () => openSettingsDialog()),
      item('Ir al inicio', 'Volver a la lista de visitas', () => hooks.goHome()),
      item(
        'Borrar esta visita',
        'Elimina sus fotos, vídeos y audios del móvil (no se puede deshacer)',
        async () => {
          const ok = await confirmDialog(
            `Se borrarán del móvil ${store.describeItems(state.photos)} y ${state.audios.length} audios de «${state.visit?.name}». Exporta antes si los necesitas.`,
            { okLabel: 'Borrar visita' },
          );
          if (!ok) return;
          await store.deleteVisit(state.visit?.id);
          hooks.goHome();
          toast('Visita borrada');
        },
        'danger',
      ),
    ),
    actions: [{ label: 'Cerrar', kind: 'ghost' }],
  });
  return sheet;
}

/* ----------------------------------------------------------------- fotos y vídeos */

function openGallery() {
  const body = h('div', { class: 'grid' });
  const sheet = dialog({ title: 'Fotos de la visita', className: 'wide', content: body, actions: [{ label: 'Cerrar', kind: 'ghost' }] });

  const paint = () => {
    const hasVideos = state.photos.some((p) => store.isVideo(p));
    const headTitle = hasVideos ? 'Fotos y vídeos de la visita' : 'Fotos de la visita';
    sheet.dialog.querySelector('.sheet-head h2').textContent = `${headTitle} (${state.photos.length})`;
    body.replaceChildren();
    if (!state.photos.length) {
      body.append(h('p', { class: 'empty' }, 'Todavía no hay fotos ni vídeos en esta visita.'));
      return;
    }
    state.photos.forEach((photo, index) => {
      const audioCount = store.audiosOfPhoto(photo.id).length;
      const video = store.isVideo(photo);
      const kindLabel = video ? `Vídeo ${index + 1} (${fmtDur(photo.durationMs)})` : `Foto ${index + 1}`;
      body.append(
        h(
          'button',
          {
            class: 'tile',
            type: 'button',
            title: `${kindLabel}${audioCount ? ` · ${audioCount} audio(s)` : ' · sin audio'}`,
            onclick: () => openPhotoDetail(photo.id, paint),
          },
          h('img', { src: store.photoUrl(photo.id, true), alt: '', loading: 'lazy' }),
          h('span', { class: 'n' }, String(index + 1)),
          video ? h('span', { class: 'vid-badge' }, `▶ ${fmtDur(photo.durationMs)}`) : null,
          audioCount ? h('span', { class: 'cnt' }, `🎙 ${audioCount}`) : null,
        ),
      );
    });
  };

  paint();
  return sheet;
}

export function openPhotoDetail(photoId, onChange = () => {}) {
  const sheet = dialog({ title: 'Detalle', className: 'wide', content: '', actions: [{ label: 'Cerrar', kind: 'ghost' }] });

  const paint = () => {
    const index = state.photos.findIndex((photo) => photo.id === photoId);
    const photo = state.photos[index];
    if (!photo) {
      sheet.close(null);
      onChange();
      return;
    }
    const video = store.isVideo(photo);
    const kindCap = video ? 'Vídeo' : 'Foto';
    const kindLow = video ? 'vídeo' : 'foto';
    sheet.dialog.querySelector('.sheet-head h2').textContent = `${kindCap} ${index + 1} de ${state.photos.length}`;

    const audios = store.audiosOfPhoto(photoId);
    const note = h(
      'textarea',
      { class: 'input', rows: '2', placeholder: `Nota de ${video ? 'este vídeo' : 'esta foto'} (se exporta en manifest.json)` },
      photo.note || '',
    );

    const mediaEl = video
      ? h('video', {
          class: 'photo-full',
          controls: true,
          playsinline: true,
          preload: 'metadata',
          poster: store.photoUrl(photoId, true),
          src: store.photoUrl(photoId),
          title: `Reproducir vídeo ${index + 1}`,
        })
      : h('img', {
          class: 'photo-full',
          src: store.photoUrl(photoId),
          alt: 'Foto de la visita',
          title: `Foto ${index + 1} de la visita`,
        });

    const content = h(
      'div',
      { class: 'detail' },
      mediaEl,
      h(
        'div',
        { class: 'meta' },
        h('span', {}, `${kindCap} ${index + 1} · ${fmtDateTime(photo.takenAt)}`),
        h('span', {}, `${photo.w}×${photo.h}${video ? ` · ${fmtDur(photo.durationMs)}` : ''} · ${fmtBytes(photo.bytes)}`),
        photo.gps
          ? h(
              'a',
              {
                href: `https://www.google.com/maps?q=${photo.gps.lat},${photo.gps.lng}`,
                target: '_blank',
                rel: 'noopener',
                title: 'Abrir esta ubicación en Google Maps',
              },
              `GPS ±${Math.round(photo.gps.acc ?? 0)} m`,
            )
          : h('span', { class: 'muted' }, 'Sin GPS'),
      ),
      h('label', { class: 'field' }, h('span', {}, 'Nota'), note),
      h(
        'div',
        { class: 'row' },
        h(
          'button',
          {
            class: 'btn',
            type: 'button',
            title: `Guardar esta nota en ${video ? 'el vídeo' : 'la foto'}`,
            onclick: async () => {
              await store.updatePhoto(photoId, { note: note.value.trim() });
              toast('Nota guardada', { kind: 'ok' });
              onChange();
            },
          },
          'Guardar nota',
        ),
      ),
      h('h3', {}, `Audios vinculados (${audios.length})`),
      audios.length
        ? h('div', { class: 'audio-list' }, ...audios.map((audio) => audioCard(audio, { photoId, onChange: paint })))
        : h('p', { class: 'muted' }, `Ningún audio vinculado a ${video ? 'este vídeo' : 'esta foto'}.`),
      h(
        'div',
        { class: 'row wrap' },
        h(
          'button',
          {
            class: 'btn',
            type: 'button',
            title: 'Vincular audios ya grabados en esta visita',
            onclick: () => linkAudiosToPhoto(photoId, paint),
          },
          '+ Vincular audio',
        ),
        h(
          'button',
          {
            class: 'btn',
            type: 'button',
            title: `Volver a ${video ? 'grabar el vídeo' : 'disparar la foto'} conservando sus audios y su nota`,
            onclick: () => replacePhotoFlow(photoId, paint),
          },
          `Sustituir ${kindLow}`,
        ),
        h(
          'button',
          {
            class: 'btn danger',
            type: 'button',
            title: `Borrar ${video ? 'el vídeo' : 'la foto'}; sus audios se conservan sin vínculo`,
            onclick: async () => {
              const ok = await confirmDialog(
                `¿Borrar ${video ? 'este vídeo' : 'esta foto'}? Los audios no se borran, solo pierden este vínculo.`,
                { okLabel: `Borrar ${kindLow}` },
              );
              if (!ok) return;
              await store.deletePhoto(photoId);
              toast(`${kindCap} ${video ? 'borrado' : 'borrada'}`);
              onChange();
              hooks.refreshVisit();
              sheet.close(null);
            },
          },
          `Borrar ${kindLow}`,
        ),
      ),
    );

    sheet.body.replaceChildren(content);
  };

  paint();
  return sheet;
}

async function replacePhotoFlow(photoId, after) {
  const current = state.photos.find((p) => p.id === photoId);
  const video = store.isVideo(current);
  hooks.pauseCamera();
  let shot = null;
  try {
    shot = await captureDialog({
      mode: video ? 'video' : 'photo',
      maxPx: state.settings.maxPx,
      quality: state.settings.quality,
      videoRes: state.settings.videoRes,
      videoMaxSec: state.settings.videoMaxSec,
      videoAudio: state.settings.videoAudio,
      title: video ? 'Sustituir vídeo' : 'Sustituir foto',
    });
  } finally {
    hooks.resumeCamera();
  }
  if (!shot) return;
  await store.replacePhoto(photoId, { ...shot, takenAt: new Date().toISOString(), gps: hooks.freshGps() });
  toast(`${video ? 'Vídeo sustituido' : 'Foto sustituida'}; sus audios se mantienen`, { kind: 'ok' });
  after?.();
  hooks.refreshVisit();
}

/* ---------------------------------------------------------------- audios */

function audioPlayer(audio) {
  return h('audio', {
    controls: true,
    preload: 'metadata',
    src: store.audioUrl(audio.id),
    title: `Audio del ${fmtDateTime(audio.startedAt)}`,
  });
}

function audioCard(audio, { photoId = null, onChange = () => {} } = {}) {
  const index = state.audios.indexOf(audio) + 1;
  const photos = store.photosOfAudio(audio.id);

  const meta = h(
    'div',
    { class: 'meta' },
    h('strong', {}, `Audio ${index}`),
    h('span', {}, fmtDateTime(audio.startedAt)),
    h('span', {}, fmtDur(audio.durationMs)),
    h('span', {}, fmtBytes(audio.bytes)),
  );

  const thumbs = photos.length
    ? h(
        'div',
        { class: 'audio-thumbs' },
        ...photos.map((photo) => {
          const position = state.photos.findIndex((p) => p.id === photo.id) + 1;
          const video = store.isVideo(photo);
          const kindName = video ? 'el vídeo' : 'la foto';
          return h(
            'span',
            { class: 'audio-thumb-item' },
            h('img', {
              src: store.photoUrl(photo.id, true),
              alt: `${video ? 'Vídeo' : 'Foto'} ${position}`,
              title: `Abrir ${kindName} ${position}`,
              onclick: () => openPhotoDetail(photo.id, onChange),
            }),
            video ? h('span', { class: 'vid-mark' }, '▶') : null,
          );
        }),
      )
    : h('span', { class: 'muted' }, 'Sin elementos vinculados');

  if (photoId) {
    const targetItem = state.photos.find((p) => p.id === photoId);
    const targetVideo = store.isVideo(targetItem);
    return h(
      'article',
      { class: 'audio-row' },
      meta,
      audioPlayer(audio),
      h(
        'div',
        { class: 'actions' },
        h(
          'button',
          {
            class: 'btn danger',
            type: 'button',
            title: `Quitar el vínculo entre este audio y ${targetVideo ? 'el vídeo' : 'la foto'}`,
            onclick: async () => {
              await store.removeLink(photoId, audio.id);
              toast('Vínculo eliminado');
              onChange();
            },
          },
          `Desvincular de ${targetVideo ? 'este vídeo' : 'esta foto'}`,
        ),
      ),
    );
  }

  return h(
    'article',
    { class: 'audio-row' },
    meta,
    audioPlayer(audio),
    thumbs,
    h(
      'div',
      { class: 'actions' },
      h(
        'button',
        {
          class: 'btn',
          type: 'button',
          title: 'Vincular este audio a más fotos o vídeos',
          onclick: () => linkPhotosToAudio(audio.id, onChange),
        },
        '+ Fotos',
      ),
      h(
        'button',
        { class: 'btn', type: 'button', title: 'Volver a grabar este audio conservando sus vínculos', onclick: () => replaceAudioFlow(audio.id, onChange) },
        'Regrabar',
      ),
      h(
        'button',
        { class: 'btn', type: 'button', title: 'Escribir una nota para este audio', onclick: () => openAudioNoteDialog(audio.id, onChange) },
        'Nota',
      ),
      h(
        'button',
        {
          class: 'btn danger',
          type: 'button',
          title: 'Borrar el audio; las fotos se conservan',
          onclick: async () => {
            const ok = await confirmDialog('¿Borrar este audio? Sus fotos no se borran, solo pierden el vínculo.', { okLabel: 'Borrar audio' });
            if (!ok) return;
            await store.deleteAudio(audio.id);
            toast('Audio borrado');
            onChange();
            hooks.refreshVisit();
          },
        },
        'Borrar',
      ),
    ),
  );
}

async function replaceAudioFlow(audioId, after) {
  const result = await recordDialog({ title: 'Regrabar audio' });
  if (!result) return;
  await store.replaceAudio(audioId, result);
  toast('Audio sustituido; sus vínculos se mantienen', { kind: 'ok' });
  after?.();
  hooks.refreshVisit();
}

function openAudioNoteDialog(audioId, after) {
  const audio = state.audios.find((a) => a.id === audioId);
  if (!audio) return;
  const note = h('textarea', { class: 'input', rows: '3', placeholder: 'Nota de este audio (se exporta en manifest.json)' }, audio.note || '');
  const sheet = dialog({
    title: `Nota del audio ${state.audios.indexOf(audio) + 1}`,
    content: note,
    actions: [
      { label: 'Cancelar', kind: 'ghost' },
      {
        label: 'Guardar',
        kind: 'primary',
        onClick: async () => {
          await store.updateAudio(audioId, { note: note.value.trim() });
          toast('Nota guardada', { kind: 'ok' });
          after?.();
        },
      },
    ],
  });
  setTimeout(() => note.focus(), 150);
  return sheet;
}

export function openAudiosList() {
  const sheet = dialog({ title: 'Audios', className: 'wide', content: '', actions: [{ label: 'Cerrar', kind: 'ghost' }] });

  const paint = () => {
    sheet.dialog.querySelector('.sheet-head h2').textContent = `Audios de la visita (${state.audios.length})`;
    if (!state.audios.length) {
      sheet.body.replaceChildren(h('p', { class: 'empty' }, 'Todavía no hay audios. Usa el botón «Grabar» de la cámara.'));
      return;
    }
    sheet.body.replaceChildren(...state.audios.map((audio) => audioCard(audio, { onChange: paint })));
  };

  paint();
  return sheet;
}

function linkAudiosToPhoto(photoId, after) {
  const linked = new Set(store.linkedAudioIds(photoId));
  const candidates = state.audios.filter((audio) => !linked.has(audio.id));
  if (!candidates.length) {
    toast('No hay otros audios en esta visita');
    return;
  }
  const chosen = new Set();
  const body = h(
    'div',
    { class: 'pick-list' },
    ...candidates.map((audio) =>
      h(
        'label',
        { class: 'pick-row', title: `Vincular el audio ${state.audios.indexOf(audio) + 1}` },
        h('input', {
          type: 'checkbox',
          onchange: (event) => (event.target.checked ? chosen.add(audio.id) : chosen.delete(audio.id)),
        }),
        h('span', { class: 'pick-title' }, `Audio ${state.audios.indexOf(audio) + 1}`),
        h('span', { class: 'muted' }, `${fmtDateTime(audio.startedAt)} · ${fmtDur(audio.durationMs)}`),
      ),
    ),
  );
  dialog({
    title: 'Vincular audios',
    content: body,
    actions: [
      { label: 'Cancelar', kind: 'ghost' },
      {
        label: 'Vincular',
        kind: 'primary',
        onClick: async () => {
          if (!chosen.size) {
            toast('Marca al menos un audio');
            return false;
          }
          await store.linkMany([photoId], [...chosen]);
          toast(`${chosen.size} audio(s) vinculado(s)`, { kind: 'ok' });
          after?.();
          hooks.refreshVisit();
        },
      },
    ],
  });
}

function linkPhotosToAudio(audioId, after) {
  const linked = new Set(store.linkedPhotoIds(audioId));
  const candidates = state.photos.filter((photo) => !linked.has(photo.id));
  if (!candidates.length) {
    toast('No quedan fotos ni vídeos por vincular');
    return;
  }
  const chosen = new Set();
  const grid = h('div', { class: 'grid' });
  for (const photo of candidates) {
    const position = state.photos.indexOf(photo) + 1;
    const video = store.isVideo(photo);
    const tile = h(
      'button',
      {
        class: 'tile',
        type: 'button',
        title: `Vincular el audio ${video ? 'al vídeo' : 'a la foto'} ${position}`,
        onclick: () => {
          if (chosen.has(photo.id)) {
            chosen.delete(photo.id);
            tile.classList.remove('selected');
          } else {
            chosen.add(photo.id);
            tile.classList.add('selected');
          }
        },
      },
      h('img', { src: store.photoUrl(photo.id, true), alt: '', loading: 'lazy' }),
      h('span', { class: 'n' }, String(position)),
      video ? h('span', { class: 'vid-badge' }, `▶ ${fmtDur(photo.durationMs)}`) : null,
    );
    grid.append(tile);
  }
  dialog({
    title: 'Vincular fotos o vídeos',
    className: 'wide',
    content: grid,
    actions: [
      { label: 'Cancelar', kind: 'ghost' },
      {
        label: 'Vincular',
        kind: 'primary',
        onClick: async () => {
          if (!chosen.size) {
            toast('Marca al menos un elemento');
            return false;
          }
          await store.linkMany([...chosen], [audioId]);
          const chosenItems = state.photos.filter((p) => chosen.has(p.id));
          toast(`${store.describeItems(chosenItems)} vinculado(s)`, { kind: 'ok' });
          after?.();
          hooks.refreshVisit();
        },
      },
    ],
  });
}

/* --------------------------------------------------------------- exportar */

export function openExportDialog() {
  const photos = state.photos;
  const videos = photos.filter((p) => store.isVideo(p));
  const onlyPhotos = photos.filter((p) => !store.isVideo(p));
  const audios = state.audios;
  const bytes = store.totalBytes();
  let result = null;

  const progress = h('progress', { max: '100', value: '0', hidden: true });
  const status = h('p', { class: 'muted', hidden: true }, '');
  const resultBox = h('div', { class: 'result', hidden: true });

  const downloadBtn = h(
    'button',
    {
      class: 'btn primary',
      type: 'button',
      disabled: true,
      title: 'Guardar el ZIP en la carpeta de descargas del móvil',
      onclick: () => {
        if (!result) return;
        download(result.blob, result.filename);
        toast('Descarga iniciada', { kind: 'ok' });
      },
    },
    'Descargar ZIP',
  );

  const shareBtn = h(
    'button',
    {
      class: 'btn',
      type: 'button',
      disabled: true,
      title: 'Intentar compartir el ZIP; si Android no lo permite, se descargará',
      onclick: () => {
        if (result) shareZip(result);
      },
    },
    'Compartir',
  );

  /**
   * Android rechaza los ZIP en la hoja de compartir (NotAllowedError). Se
   * intenta, y si falla se descarga el fichero y se explica el motivo.
   */
  async function shareZip(current) {
    const fallback = (message) => {
      if (message) toast(message, { kind: 'error', timeout: 6500 });
      download(current.blob, current.filename);
    };

    if (typeof navigator.share !== 'function') {
      fallback('Este navegador no permite compartir ficheros. Se ha descargado el ZIP.');
      return;
    }

    let file;
    try {
      file = new File([current.blob], current.filename, { type: 'application/zip' });
    } catch {
      fallback('No se pudo preparar el ZIP para compartir. Se ha descargado.');
      return;
    }

    let canShare = true;
    try {
      canShare = typeof navigator.canShare !== 'function' || navigator.canShare({ files: [file] });
    } catch {
      canShare = false;
    }
    if (!canShare) {
      fallback('Android no permite compartir archivos ZIP. Se ha descargado en Descargas.');
      return;
    }

    try {
      await navigator.share({ files: [file], title: state.visit?.name || 'Visita de obra' });
      toast('ZIP preparado para compartir', { kind: 'ok' });
    } catch (error) {
      if (error?.name === 'AbortError') return;
      const reason = error?.name ? ` (${error.name})` : '';
      fallback(`El móvil no ha permitido compartir el ZIP${reason}. Se ha descargado en Descargas.`);
    }
  }

  const exportBtn = h(
    'button',
    {
      class: 'btn primary wide',
      type: 'button',
      title: 'Generar el paquete con fotos, vídeos, audios y manifest.json',
      onclick: startExport,
    },
    'Exportar ZIP',
  );

  const summary = h(
    'div',
    { class: 'summary' },
    h('div', {}, h('strong', {}, String(onlyPhotos.length)), h('span', {}, 'fotos')),
    h('div', {}, h('strong', {}, String(videos.length)), h('span', {}, 'vídeos')),
    h('div', {}, h('strong', {}, String(audios.length)), h('span', {}, `audios (${state.links.length} vínculos)`)),
    h('div', {}, h('strong', {}, fmtBytes(bytes)), h('span', {}, 'medios en bruto')),
  );

  const sheet = dialog({
    title: 'Exportar visita',
    content: h(
      'div',
      { class: 'stack' },
      summary,
      h(
        'p',
        { class: 'muted' },
        'El ZIP contiene IMG_xxxx.jpg, VID_xxxx.mp4/webm, AUD_xxxx.webm, manifest.json con todas las relaciones, GPS y notas, y un LEEME.txt que explica la estructura.',
      ),
      exportBtn,
      progress,
      status,
      resultBox,
      h('div', { class: 'row' }, downloadBtn, shareBtn),
      h(
        'p',
        { class: 'muted small' },
        'En Android el selector del sistema puede rechazar los ZIP. «Descargar» funciona siempre y luego puedes compartir el fichero desde Archivos o subirlo a Drive.',
      ),
    ),
    actions: [{ label: 'Cerrar', kind: 'ghost' }],
  });

  async function startExport() {
    if (exportBtn.disabled) return;
    exportBtn.disabled = true;
    progress.hidden = false;
    status.hidden = false;
    status.textContent = 'Preparando el ZIP…';
    try {
      result = await buildVisitZip({
        visit: state.visit,
        photos: state.photos,
        audios: state.audios,
        links: state.links,
        onProgress: ({ done, total, label }) => {
          progress.max = total;
          progress.value = done;
          status.textContent = `${done}/${total} · ${label}`;
        },
      });
      await store.markExported();
      hooks.renderHome();
      resultBox.hidden = false;
      resultBox.replaceChildren(
        h('p', { class: 'file-name' }, result.filename),
        h('p', { class: 'muted' }, `${fmtBytes(result.blob.size)} · listo para el PC`),
      );
      downloadBtn.disabled = false;
      shareBtn.disabled = false;
      status.textContent = 'Exportación preparada. Descárgala o compártela.';
      toast('ZIP generado', { kind: 'ok' });      exportBtn.textContent = 'Volver a generar';
    } catch (error) {
      status.textContent = 'Error al exportar.';
      toast(`No se pudo exportar: ${error.message}`, { kind: 'error' });
    } finally {
      exportBtn.disabled = false;
    }
  }

  return sheet;
}

/* --------------------------------------------------------------- ajustes */

export async function openSettingsDialog() {
  const settings = state.settings;
  const storage = await storageInfo();

  const maxSelect = h(
    'select',
    { class: 'input', title: 'Lado mayor máximo al que se redimensiona cada foto' },
    ...[
      ['1920', '1920 px · ligeras'],
      ['2560', '2560 px · recomendado'],
      ['3072', '3072 px · alta'],
      ['0', 'Original del móvil · pesadas'],
    ].map(([value, label]) => h('option', { value, selected: String(settings.maxPx) === value }, label)),
  );

  const quality = h('input', {
    type: 'range',
    min: '0.5',
    max: '0.95',
    step: '0.01',
    value: String(settings.quality),
    title: 'Calidad JPEG de las fotos guardadas',
  });
  const qualityLabel = h('span', { class: 'muted' }, `${Math.round(settings.quality * 100)} %`);

  const gpsToggle = h('input', { type: 'checkbox', checked: settings.gps, title: 'Guardar la posición GPS en cada foto y vídeo' });

  const videoResSelect = h(
    'select',
    { class: 'input', title: 'Resolución de los vídeos para mantener ligero el paquete ZIP' },
    ...[
      ['360', '360p · ultraligero (~3,5 MB/min)'],
      ['480', '480p · recomendado (~5,5 MB/min)'],
      ['720', '720p · detalle medio (~9,5 MB/min)'],
    ].map(([value, label]) => h('option', { value, selected: String(settings.videoRes) === value }, label)),
  );

  const videoMaxSelect = h(
    'select',
    { class: 'input', title: 'Parada automática al grabar un vídeo para evitar archivos excesivos' },
    ...[
      ['30', '30 segundos'],
      ['60', '60 segundos · recomendado'],
      ['120', '2 minutos'],
      ['0', 'Sin límite automático'],
    ].map(([value, label]) => h('option', { value, selected: String(settings.videoMaxSec) === value }, label)),
  );

  const videoAudioToggle = h('input', {
    type: 'checkbox',
    checked: Boolean(settings.videoAudio),
    title: 'Registrar también el micrófono durante la grabación del vídeo',
  });

  maxSelect.addEventListener('change', () => {
    store.saveSettings({ maxPx: Number(maxSelect.value) });
    hooks.onSettingsChanged();
  });
  quality.addEventListener('input', () => {
    qualityLabel.textContent = `${Math.round(Number(quality.value) * 100)} %`;
    store.saveSettings({ quality: Number(quality.value) });
    hooks.onSettingsChanged();
  });
  gpsToggle.addEventListener('change', () => {
    store.saveSettings({ gps: gpsToggle.checked });
    hooks.onSettingsChanged();
  });
  videoResSelect.addEventListener('change', () => {
    store.saveSettings({ videoRes: Number(videoResSelect.value) });
    hooks.onSettingsChanged();
  });
  videoMaxSelect.addEventListener('change', () => {
    store.saveSettings({ videoMaxSec: Number(videoMaxSelect.value) });
    hooks.onSettingsChanged();
  });
  videoAudioToggle.addEventListener('change', () => {
    store.saveSettings({ videoAudio: videoAudioToggle.checked });
    hooks.onSettingsChanged();
  });

  const persistBtn = h(
    'button',
    {
      class: 'btn',
      type: 'button',
      title: 'Pedir a Android que no borre los datos de la app por falta de espacio',
      onclick: async () => {
        const result = await requestPersistence();
        toast(
          result === 'granted' ? 'Android mantendrá los datos salvo que los borres tú' : 'Android no ha concedido la persistencia',
          { kind: result === 'granted' ? 'ok' : '' },
        );
      },
    },
    storage.persisted ? 'Persistencia concedida' : 'Pedir persistencia',
  );
  persistBtn.disabled = storage.persisted;

  const content = h(
    'div',
    { class: 'form' },
    h(
      'label',
      { class: 'field' },
      h('span', {}, 'Resolución de las fotos'),
      maxSelect,
      h('span', { class: 'muted small' }, 'Se aplica a las fotos nuevas y a las importadas.'),
    ),
    h('label', { class: 'field' }, h('span', {}, 'Calidad JPEG'), quality, qualityLabel),
    h('hr', { class: 'hr' }),
    h(
      'label',
      { class: 'field' },
      h('span', {}, 'Resolución de los vídeos'),
      videoResSelect,
      h('span', { class: 'muted small' }, 'Baja resolución para mantener compacto el paquete ZIP.'),
    ),
    h('label', { class: 'field' }, h('span', {}, 'Duración máxima por vídeo'), videoMaxSelect),
    h('label', { class: 'switch' }, h('span', {}, 'Grabar sonido integrado en el vídeo'), videoAudioToggle),
    h('hr', { class: 'hr' }),
    h('label', { class: 'switch' }, h('span', {}, 'Guardar GPS en cada foto y vídeo'), gpsToggle),
    h('hr', { class: 'hr' }),
    h(
      'div',
      { class: 'stack' },
      h('strong', {}, 'Almacenamiento del móvil'),
      h(
        'p',
        { class: 'muted' },
        `La app ocupa ${fmtBytes(storage.usage)}${storage.quota ? ` de ${fmtBytes(storage.quota)} disponibles` : ''}. Los datos son locales: expórtalos para no perderlos.`,
      ),
      persistBtn,
    ),
    h('hr', { class: 'hr' }),
    h('p', { class: 'muted small' }, `Fotos de obra · versión ${APP_VERSION} · funciona sin conexión`),
    h(
      'button',
      {
        class: 'btn danger wide',
        type: 'button',
        title: 'Borrar todas las visitas, fotos y audios del móvil',
        onclick: async () => {
          if (!(await confirmDialog('¿Borrar TODAS las visitas, fotos y audios de este móvil? No se puede deshacer.', { okLabel: 'Borrar todo' }))) return;
          if (!(await confirmDialog('Última confirmación: se perderán todos los datos no exportados.', { okLabel: 'Sí, borrar todo' }))) return;
          await clearAll();
          location.reload();
        },
      },
      'Borrar todos los datos de la app',
    ),
  );

  return dialog({ title: 'Ajustes', content, actions: [{ label: 'Cerrar', kind: 'primary' }], className: 'wide' });
}

export { openGallery };
