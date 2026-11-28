import {
  addAudio,
  addPhoto,
  closeVisit,
  linkMany,
  listVisits,
  openVisit,
  photoUrl,
  state,
} from './store.js';
import { Camera, jpegFrom } from './camera.js';
import { Recorder } from './audio.js';
import { Geo } from './geo.js';
import { h, toast } from './ui.js';
import { hooks } from './hooks.js';
import * as views from './views.js';
import { fmtDateTime, fmtDur, vibrate } from './util.js';
import { requestPersistence } from './db.js';

const el = (id) => document.getElementById(id);

const ui = {
  title: el('appTitle'),
  back: el('btnBack'),
  settingsBtn: el('btnSettings'),
  gps: el('gpsChip'),
  home: el('screenHome'),
  visit: el('screenVisit'),
  visitList: el('visitList'),
  homeEmpty: el('homeEmpty'),
  newVisit: el('btnNewVisit'),
  viewfinder: el('viewfinder'),
  cam: el('cam'),
  camMsg: el('camMsg'),
  camMsgText: el('camMsgText'),
  camRetry: el('btnCamRetry'),
  camImport: el('btnCamImport'),
  selChip: el('selChip'),
  torch: el('btnTorch'),
  zoom: el('zoom'),
  recBar: el('recBar'),
  recTime: el('recTime'),
  recLevel: el('recLevel'),
  recStop: el('btnRecStop'),
  recCancel: el('btnRecCancel'),
  shutter: el('btnShutter'),
  record: el('btnRecord'),
  recLabel: el('recLabel'),
  importBtn: el('btnImport'),
  fileImport: el('fileImport'),
  strip: el('strip'),
  stripInfo: el('stripInfo'),
  clearSel: el('btnClearSel'),
  gallery: el('btnGallery'),
  audios: el('btnAudios'),
  menu: el('btnMenu'),
  nPhotos: el('nPhotos'),
  nAudios: el('nAudios'),
};

const camera = new Camera(ui.cam);
const recorder = new Recorder();
const geo = new Geo();

let cameraReady = false;
let flashEl = null;
let wakeLock = null;
let recTimer = 0;
let recStartedAt = 0;
let recTargets = [];
let lastCaptureAt = 0;
let lastRecordAt = 0;

/** Ventana durante la que los disparos seguidos se agrupan en la selección. */
const BURST_GAP_MS = 15000;

/* ------------------------------------------------------------------ hooks */

hooks.renderHome = renderHome;
hooks.refreshVisit = () => {
  renderStrip();
  updateCounts();
  updateSelectionUI();
};
hooks.goHome = () => {
  if (history.state?.visit) history.back();
  else leaveVisit();
};
hooks.openVisitById = (id) => enterVisit(id);
hooks.setTitle = (name) => {
  ui.title.textContent = name;
  ui.title.title = name;
};
hooks.pauseCamera = () => {
  camera.stop();
  cameraReady = false;
};
hooks.resumeCamera = () => {
  if (state.visit) startCamera();
};
hooks.freshGps = () => (state.settings.gps ? geo.fresh() : null);
hooks.onSettingsChanged = () => {
  syncGeo();
  updateGpsChip();
};

/* ------------------------------------------------------------------ inicio */

async function renderHome() {
  ui.visitList.replaceChildren();
  ui.homeEmpty.hidden = state.visits.length > 0;
  for (const visit of state.visits) {
    const pending = Boolean(visit.exportedAt) && Boolean(visit.updatedAt) && visit.updatedAt > visit.exportedAt;
    const exported = Boolean(visit.exportedAt) && !pending;
    const badgeLabel = pending ? 'Cambios sin exportar' : exported ? 'Exportada' : 'Sin exportar';
    const badgeTitle = pending
      ? `Exportada el ${fmtDateTime(visit.exportedAt)}, pero hay cambios posteriores`
      : exported
        ? `Exportada el ${fmtDateTime(visit.exportedAt)}`
        : 'Aún no se ha exportado al PC';
    ui.visitList.append(
      h(
        'button',
        { class: 'card', type: 'button', title: `Abrir la visita «${visit.name}»`, onclick: () => enterVisit(visit.id) },
        h(
          'div',
          { class: 'card-main' },
          h('strong', {}, visit.name),
          h('span', { class: 'muted' }, fmtDateTime(visit.createdAt)),
        ),
        h('span', { class: exported ? 'badge ok' : 'badge warn', title: badgeTitle }, badgeLabel),
      ),
    );
  }
  ui.title.textContent = 'Fotos de obra';
  ui.title.title = 'Fotos de obra';
}

/* ------------------------------------------------------------------ visita */

async function enterVisit(id) {
  try {
    await openVisit(id);
  } catch (error) {
    toast(`No se pudo abrir la visita: ${error.message}`, { kind: 'error' });
    return;
  }
  state.selected.clear();
  ui.home.hidden = true;
  ui.visit.hidden = false;
  ui.back.hidden = false;
  hooks.setTitle(state.visit.name);
  renderStrip();
  updateCounts();
  updateSelectionUI();
  updateGpsChip();
  syncGeo();
  await startCamera();
  try {
    history.pushState({ visit: id }, '', `#v=${encodeURIComponent(id)}`);
  } catch {
    /* sin historial disponible */
  }
}

function leaveVisit() {
  if (recorder.active) recorder.cancel();
  stopRecUI();
  camera.stop();
  cameraReady = false;
  geo.stop();
  closeVisit();
  ui.visit.hidden = true;
  ui.home.hidden = false;
  ui.back.hidden = true;
  ui.gps.hidden = true;
  renderHome();
  try {
    history.replaceState(null, '', location.pathname + location.search);
  } catch {
    /* sin historial */
  }
}

function syncGeo() {
  if (!state.visit) return;
  if (state.settings.gps) {
    if (geo.watchId === null) geo.start();
  } else {
    geo.stop();
  }
}

/* --------------------------------------------------------------- cámara */

function cameraErrorMessage(error) {
  if (!window.isSecureContext) return 'La cámara necesita HTTPS. Abre la app desde GitHub Pages o desde localhost.';
  switch (error?.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'Permiso de cámara denegado. Actívalo en los ajustes del navegador para esta web.';
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'No se ha encontrado ninguna cámara disponible.';
    case 'NotReadableError':
      return 'La cámara está siendo usada por otra aplicación.';
    default:
      return error?.message || 'No se pudo abrir la cámara.';
  }
}

async function startCamera() {
  if (!state.visit) return;
  ui.camMsg.hidden = true;
  try {
    const caps = await camera.start();
    cameraReady = true;
    ui.torch.hidden = !caps.torch;
    ui.torch.classList.remove('on');
    const zoomWrap = ui.zoom.closest('.zoom-wrap');
    if (caps.zoom) {
      const zoom = Array.isArray(caps.zoom) ? { min: caps.zoom[0], max: caps.zoom[1], step: caps.zoom[2] || 0.1 } : caps.zoom;
      ui.zoom.min = String(zoom.min ?? 1);
      ui.zoom.max = String(zoom.max ?? 1);
      ui.zoom.step = String(zoom.step ?? 0.1);
      ui.zoom.value = String(zoom.min ?? 1);
      if (zoomWrap) zoomWrap.hidden = false;
    } else if (zoomWrap) {
      zoomWrap.hidden = true;
    }
  } catch (error) {
    cameraReady = false;
    ui.camMsg.hidden = false;
    ui.camMsgText.textContent = cameraErrorMessage(error);
    ui.torch.hidden = true;
    const zoomWrap = ui.zoom.closest('.zoom-wrap');
    if (zoomWrap) zoomWrap.hidden = true;
  }
}

function flash() {
  if (!flashEl) return;
  flashEl.classList.add('on');
  requestAnimationFrame(() => {
    requestAnimationFrame(() => flashEl.classList.remove('on'));
  });
}

async function capture() {
  if (!cameraReady) {
    toast('La cámara no está lista', { kind: 'error' });
    return;
  }
  ui.shutter.disabled = true;
  try {
    const shot = await camera.capture({ maxPx: state.settings.maxPx, quality: state.settings.quality });
    const now = Date.now();
    if (now - Math.max(lastCaptureAt, lastRecordAt) > BURST_GAP_MS) state.selected.clear();
    const photo = await addPhoto({
      ...shot,
      takenAt: new Date().toISOString(),
      gps: hooks.freshGps(),
    });
    state.selected.add(photo.id);
    lastCaptureAt = now;
    flash();
    vibrate(18);
    renderStrip();
    updateCounts();
    updateSelectionUI();
  } catch (error) {
    toast(`No se pudo guardar la foto: ${error.message}`, { kind: 'error' });
  } finally {
    ui.shutter.disabled = false;
  }
}

function photoUrlForStrip(id) {
  return photoUrl(id, true);
}

/* ------------------------------------------------------------- selección */

function toggleSelect(photoId) {
  if (state.selected.has(photoId)) state.selected.delete(photoId);
  else state.selected.add(photoId);
  vibrate(8);
  renderStrip();
  updateSelectionUI();
}

function renderStrip() {
  ui.strip.replaceChildren();
  if (!state.photos.length) {
    ui.strip.append(h('span', { class: 'muted small' }, 'Las fotos que hagas aparecerán aquí.'));
    return;
  }
  const photos = [...state.photos].reverse();
  for (const photo of photos) {
    const position = state.photos.indexOf(photo) + 1;
    const selected = state.selected.has(photo.id);
    ui.strip.append(
      h(
        'button',
        {
          class: `thumb${selected ? ' selected' : ''}`,
          type: 'button',
          title: selected
            ? `Foto ${position}: pulsar para quitarla de la selección`
            : `Foto ${position}: pulsar para añadirla a la selección`,
          onclick: () => toggleSelect(photo.id),
        },
        h('img', { src: photoUrlForStrip(photo.id), alt: '' }),
        h('span', { class: 'check' }, selected ? '✓' : ''),
      ),
    );
  }
}

function updateSelectionUI() {
  const count = state.selected.size;
  ui.selChip.textContent = count ? `${count} foto${count > 1 ? 's' : ''} seleccionada${count > 1 ? 's' : ''}` : 'Sin selección';
  ui.selChip.classList.toggle('selected', count > 0);
  ui.selChip.title = count
    ? 'El próximo audio se vinculará a estas fotos'
    : 'Sin fotos seleccionadas: el próximo audio quedará sin vincular';
  ui.stripInfo.textContent = count
    ? `${count} foto${count > 1 ? 's' : ''} · el próximo audio se vinculará a ellas`
    : 'Sin fotos seleccionadas';
  ui.clearSel.hidden = count === 0;
  ui.recLabel.textContent = count ? `Grabar →${count}` : 'Grabar';
}

function updateCounts() {
  ui.nPhotos.textContent = String(state.photos.length);
  ui.nAudios.textContent = String(state.audios.length);
}

/* ------------------------------------------------------------------ grabación */

async function acquireWakeLock() {
  try {
    wakeLock = await navigator.wakeLock?.request('screen');
  } catch {
    wakeLock = null;
  }
}

function releaseWakeLock() {
  try {
    wakeLock?.release?.();
  } catch {
    /* nada que liberar */
  }
  wakeLock = null;
}

async function startRecording() {
  if (recorder.active) return;
  recTargets = [...state.selected];
  try {
    await recorder.start({
      onLevel: (value) => {
        ui.recLevel.style.width = `${Math.round(value * 100)}%`;
      },
    });
  } catch (error) {
    toast(`No se pudo iniciar la grabación: ${error.message}`, { kind: 'error' });
    return;
  }
  ui.recBar.hidden = false;
  ui.record.disabled = true;
  recStartedAt = Date.now();
  ui.recTime.textContent = '0:00';
  recTimer = setInterval(() => {
    ui.recTime.textContent = fmtDur(Date.now() - recStartedAt);
  }, 200);
  acquireWakeLock();
  vibrate(25);
}

function stopRecUI() {
  if (recTimer) clearInterval(recTimer);
  recTimer = 0;
  ui.recBar.hidden = true;
  ui.record.disabled = false;
  ui.recLevel.style.width = '0%';
  releaseWakeLock();
}

async function stopRecording({ save = true } = {}) {
  if (!recorder.active) {
    stopRecUI();
    return;
  }
  const result = await recorder.stop();
  stopRecUI();
  if (!save || !result) return;
  if (!result.bytes) {
    toast('La grabación ha quedado vacía', { kind: 'error' });
    return;
  }

  const audio = await addAudio(result);
  if (recTargets.length) await linkMany(recTargets, [audio.id]);
  lastRecordAt = Date.now();
  const linked = recTargets.length;
  updateCounts();

  toast(
    linked
      ? `Audio guardado (${fmtDur(result.durationMs)}) vinculado a ${linked} foto${linked > 1 ? 's' : ''}`
      : `Audio guardado (${fmtDur(result.durationMs)}) sin vincular`,
    {
      kind: 'ok',
      action: linked ? null : { label: 'Vincular', run: () => views.openAudiosList() },
    },
  );
  vibrate(20);
}

/* ----------------------------------------------------------------- importar */

async function importFiles(fileList) {
  const files = [...fileList].filter((file) => file.type.startsWith('image/'));
  if (!files.length) {
    toast('No se ha encontrado ninguna imagen válida');
    return;
  }
  const pending = toast(`Importando ${files.length} foto${files.length > 1 ? 's' : ''}…`, { timeout: 120000 });
  let ok = 0;
  for (const file of files) {    try {
      const bitmap = await createImageBitmap(file);
      const shot = await jpegFrom(bitmap, bitmap.width, bitmap.height, {
        maxPx: state.settings.maxPx,
        quality: state.settings.quality,
      });
      bitmap.close?.();
      const stamp = file.lastModified && file.lastModified > 0 ? file.lastModified : Date.now();
      const now = Date.now();
      if (now - Math.max(lastCaptureAt, lastRecordAt) > BURST_GAP_MS) state.selected.clear();
      const photo = await addPhoto({ ...shot, takenAt: new Date(stamp).toISOString(), gps: null });
      state.selected.add(photo.id);
      lastCaptureAt = now;
      ok += 1;
    } catch (error) {
      console.error('Importación fallida', file.name, error);
    }
  }
  renderStrip();
  updateCounts();
  updateSelectionUI();
  pending?.close?.();
  toast(ok ? `${ok} foto${ok > 1 ? 's' : ''} importada${ok > 1 ? 's' : ''}` : 'No se pudo importar ninguna foto', {
    kind: ok ? 'ok' : 'error',
  });
}

/* -------------------------------------------------------------------- GPS */

function updateGpsChip() {
  if (!state.visit) {
    ui.gps.hidden = true;
    return;
  }
  ui.gps.hidden = false;
  if (!state.settings.gps) {
    ui.gps.className = 'chip gps off';
    ui.gps.textContent = 'GPS off';
    ui.gps.title = 'El GPS está desactivado en los ajustes';
    return;
  }
  if (geo.error) {
    ui.gps.className = 'chip gps bad';
    ui.gps.textContent = geo.error;
    ui.gps.title = 'Sin posición: las fotos se guardarán sin GPS';
    return;
  }
  const fix = geo.fix;
  if (fix) {
    ui.gps.className = `chip gps ${fix.acc <= 25 ? 'ok' : 'bad'}`;
    ui.gps.textContent = `GPS ±${Math.round(fix.acc)} m`;
    ui.gps.title = `Última posición: ${fmtDateTime(fix.at)}`;
  } else {
    ui.gps.className = 'chip gps';
    ui.gps.textContent = 'GPS…';
    ui.gps.title = 'Esperando posición del GPS';
  }
}

/* ------------------------------------------------------------------ wiring */

function wire() {
  ui.newVisit.addEventListener('click', () => views.openNewVisitDialog());
  ui.back.addEventListener('click', () => {
    if (history.state?.visit) history.back();
    else leaveVisit();
  });
  ui.settingsBtn.addEventListener('click', () => views.openSettingsDialog());
  ui.shutter.addEventListener('click', capture);
  ui.record.addEventListener('click', startRecording);
  ui.recStop.addEventListener('click', () => stopRecording({ save: true }));
  ui.recCancel.addEventListener('click', () => stopRecording({ save: false }));
  ui.importBtn.addEventListener('click', () => ui.fileImport.click());
  ui.camImport.addEventListener('click', () => ui.fileImport.click());
  ui.fileImport.addEventListener('change', async (event) => {
    const files = [...event.target.files];
    event.target.value = '';
    await importFiles(files);
  });
  ui.gallery.addEventListener('click', () => views.openGallery());
  ui.audios.addEventListener('click', () => views.openAudiosList());
  ui.menu.addEventListener('click', () => views.openVisitMenu());
  ui.clearSel.addEventListener('click', () => {
    state.selected.clear();
    renderStrip();
    updateSelectionUI();
  });
  ui.camRetry.addEventListener('click', startCamera);
  ui.torch.addEventListener('click', async () => {
    const on = !ui.torch.classList.contains('on');
    const ok = await camera.setTorch(on);
    if (ok) ui.torch.classList.toggle('on', on);
    else toast('Este dispositivo no permite controlar la linterna');
  });
  ui.zoom.addEventListener('input', () => camera.setZoom(Number(ui.zoom.value)));
  geo.onChange(updateGpsChip);

  window.addEventListener('popstate', () => {
    if (state.visit) leaveVisit();
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (camera.active) {
        camera.stop();
        cameraReady = false;
      }
    } else if (state.visit && !camera.active && !ui.visit.hidden) {
      startCamera();
    }
  });

  window.addEventListener('pagehide', () => {
    camera.stop();
    if (recorder.active) recorder.cancel();
    releaseWakeLock();
  });
}

/* --------------------------------------------------------------------- SW */

function registerWorker() {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('./sw.js').catch(() => {
    /* sin service worker la app sigue funcionando con red */
  });
}

/* ------------------------------------------------------------------ arranque */

async function boot() {
  flashEl = h('div', { class: 'flash' });
  ui.viewfinder.append(flashEl);

  try {
    await listVisits();
  } catch (error) {
    toast(`No se pudo abrir la base de datos: ${error.message}`, { kind: 'error' });
    return;
  }
  renderHome();
  wire();
  registerWorker();
  requestPersistence().catch(() => {});

  if (location.hash.startsWith('#v=')) {
    const id = decodeURIComponent(location.hash.slice(3));
    history.replaceState(null, '', location.pathname + location.search);
    enterVisit(id);
  }
}

boot();
