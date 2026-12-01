import * as db from './db.js';
import { uid } from './util.js';

const SETTINGS_KEY = 'fotos-obra.settings.v1';
export const DEFAULT_SETTINGS = {
  maxPx: 2560,
  quality: 0.88,
  gps: true,
  videoRes: 480,
  videoMaxSec: 60,
  videoAudio: true,
};

function readSettings() {
  try {
    const raw = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
    return { ...DEFAULT_SETTINGS, ...raw };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export const state = {
  visits: [],
  visit: null,
  photos: [],
  audios: [],
  links: [],
  selected: new Set(),
  settings: readSettings(),
};

export function saveSettings(patch) {
  state.settings = { ...state.settings, ...patch };
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
  } catch {
    /* modo privado o almacenamiento lleno: la app funciona igual */
  }
  return state.settings;
}

export async function listVisits() {
  const rows = await db.all('visits');
  state.visits = rows.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  return state.visits;
}

export async function createVisit(name) {
  const clean = String(name || '').trim() || 'Visita sin nombre';
  const visit = {
    id: uid('v'),
    name: clean,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    exportedAt: null,
    notes: '',
  };
  await db.put('visits', visit);
  await listVisits();
  return visit;
}

export async function openVisit(id) {
  const visit = await db.get('visits', id);
  if (!visit) throw new Error('Visita no encontrada');
  const [photos, audios, links] = await Promise.all([
    db.byIndex('photos', 'visitId', id),
    db.byIndex('audios', 'visitId', id),
    db.byIndex('links', 'visitId', id),
  ]);
  state.visit = visit;
  state.photos = photos.sort((a, b) => a.seq - b.seq);
  state.audios = audios.sort((a, b) => a.seq - b.seq);
  state.links = links;
  state.selected.clear();
  return visit;
}

export function closeVisit() {
  state.visit = null;
  state.photos = [];
  state.audios = [];
  state.links = [];
  state.selected.clear();
  revokeUrls();
}

export async function renameVisit(name) {
  if (!state.visit) return;
  state.visit.name = String(name || '').trim() || state.visit.name;
  await db.put('visits', state.visit);
  await listVisits();
}

export async function deleteVisit(id) {
  const target = id || state.visit?.id;
  if (!target) return;
  await db.deleteVisitData(target);
  state.visits = state.visits.filter((v) => v.id !== target);
  if (state.visit?.id === target) closeVisit();
}

const nextSeq = (rows) => rows.reduce((max, row) => Math.max(max, row.seq || 0), 0) + 1;

async function touchVisit() {
  if (!state.visit) return;
  state.visit.updatedAt = new Date().toISOString();
  await db.put('visits', state.visit);
}

export const isVideo = (item) => item?.kind === 'video';

export function describeItems(items = []) {
  let photos = 0;
  let videos = 0;
  for (const item of items) {
    if (isVideo(item)) videos += 1;
    else photos += 1;
  }
  if (photos && videos) {
    return `${photos} foto${photos > 1 ? 's' : ''} y ${videos} vídeo${videos > 1 ? 's' : ''}`;
  }
  if (videos) return `${videos} vídeo${videos > 1 ? 's' : ''}`;
  return `${photos} foto${photos !== 1 ? 's' : ''}`;
}

export async function addPhoto({ blob, thumb, w, h, takenAt, gps, kind = 'photo', mime = '', durationMs = 0 }) {
  if (!state.visit) throw new Error('No hay visita abierta');
  const video = kind === 'video';
  const photo = {
    id: uid('p'),
    visitId: state.visit.id,
    seq: nextSeq(state.photos),
    kind: video ? 'video' : 'photo',
    mime: mime || blob.type || (video ? 'video/mp4' : 'image/jpeg'),
    durationMs: video ? Math.max(0, Math.round(durationMs || 0)) : 0,
    takenAt: takenAt || new Date().toISOString(),
    blob,
    thumb,
    w,
    h,
    bytes: blob.size,
    gps: gps || null,
    note: '',
  };
  await db.put('photos', photo);
  state.photos.push(photo);
  await touchVisit();
  return photo;
}

export async function replacePhoto(id, { blob, thumb, w, h, takenAt, gps, kind, mime, durationMs }) {
  const photo = state.photos.find((p) => p.id === id);
  if (!photo) throw new Error('Elemento no encontrado');
  const nextKind = kind || photo.kind || 'photo';
  const video = nextKind === 'video';
  Object.assign(photo, {
    kind: video ? 'video' : 'photo',
    mime: mime || blob.type || (video ? 'video/mp4' : 'image/jpeg'),
    durationMs: video ? Math.max(0, Math.round(durationMs || 0)) : 0,
    blob,
    thumb,
    w,
    h,
    takenAt: takenAt || new Date().toISOString(),
    gps: gps || photo.gps || null,
    bytes: blob.size,
  });
  revokeUrl(id);
  await db.put('photos', photo);
  await touchVisit();
  return photo;
}

export async function updatePhoto(id, patch) {
  const photo = state.photos.find((p) => p.id === id);
  if (!photo) return null;
  Object.assign(photo, patch);
  await db.put('photos', photo);
  await touchVisit();
  return photo;
}

export async function addAudio({ blob, mime, durationMs, startedAt }) {
  if (!state.visit) throw new Error('No hay visita abierta');
  const audio = {
    id: uid('a'),
    visitId: state.visit.id,
    seq: nextSeq(state.audios),
    startedAt: startedAt || new Date().toISOString(),
    durationMs: Math.max(0, Math.round(durationMs || 0)),
    blob,
    mime: mime || blob.type || 'audio/webm',
    bytes: blob.size,
    note: '',
  };
  await db.put('audios', audio);
  state.audios.push(audio);
  await touchVisit();
  return audio;
}

export async function replaceAudio(id, { blob, mime, durationMs, startedAt }) {
  const audio = state.audios.find((a) => a.id === id);
  if (!audio) throw new Error('Audio no encontrado');
  Object.assign(audio, {
    blob,
    mime: mime || blob.type || audio.mime,
    durationMs: Math.max(0, Math.round(durationMs || 0)),
    startedAt: startedAt || new Date().toISOString(),
    bytes: blob.size,
  });
  revokeUrl(id);
  await db.put('audios', audio);
  await touchVisit();
  return audio;
}

export async function updateAudio(id, patch) {
  const audio = state.audios.find((a) => a.id === id);
  if (!audio) return null;
  Object.assign(audio, patch);
  await db.put('audios', audio);
  await touchVisit();
  return audio;
}

export async function addLink(photoId, audioId) {
  const existing = state.links.find((l) => l.photoId === photoId && l.audioId === audioId);
  if (existing) return existing;
  const link = {
    id: `${photoId}|${audioId}`,
    visitId: state.visit?.id || '',
    photoId,
    audioId,
    createdAt: new Date().toISOString(),
  };
  await db.put('links', link);
  state.links.push(link);
  return link;
}

export async function removeLink(photoId, audioId) {
  const link = state.links.find((l) => l.photoId === photoId && l.audioId === audioId);
  if (!link) return;
  await db.del('links', link.id);
  state.links = state.links.filter((l) => l !== link);
}

export async function linkMany(photoIds, audioIds) {
  for (const photoId of photoIds) {
    for (const audioId of audioIds) await addLink(photoId, audioId);
  }
}

export async function deletePhoto(id) {
  const links = state.links.filter((l) => l.photoId === id);
  for (const link of links) await db.del('links', link.id);
  await db.del('photos', id);
  state.links = state.links.filter((l) => l.photoId !== id);
  state.photos = state.photos.filter((p) => p.id !== id);
  state.selected.delete(id);
  revokeUrl(id);
  await touchVisit();
}

export async function deleteAudio(id) {
  const links = state.links.filter((l) => l.audioId === id);
  for (const link of links) await db.del('links', link.id);
  await db.del('audios', id);
  state.links = state.links.filter((l) => l.audioId !== id);
  state.audios = state.audios.filter((a) => a.id !== id);
  revokeUrl(id);
  await touchVisit();
}

export async function markExported() {
  if (!state.visit) return;
  state.visit.exportedAt = new Date().toISOString();
  await db.put('visits', state.visit);
  await listVisits();
}

/* ------------------------- vistas de conveniencia ------------------------ */

export const audiosOfPhoto = (photoId) =>
  state.links
    .filter((l) => l.photoId === photoId)
    .map((l) => state.audios.find((a) => a.id === l.audioId))
    .filter(Boolean);

export const photosOfAudio = (audioId) =>
  state.links
    .filter((l) => l.audioId === audioId)
    .map((l) => state.photos.find((p) => p.id === l.photoId))
    .filter(Boolean);

export const linkedAudioIds = (photoId) =>
  state.links.filter((l) => l.photoId === photoId).map((l) => l.audioId);

export const linkedPhotoIds = (audioId) =>
  state.links.filter((l) => l.audioId === audioId).map((l) => l.photoId);

export function totalBytes() {
  return (
    state.photos.reduce((n, p) => n + (p.bytes || 0), 0) +
    state.audios.reduce((n, a) => n + (a.bytes || 0), 0)
  );
}

/* --------------------------- URLs de objetos ----------------------------- */

const urls = new Map();

export function photoUrl(id, thumb = false) {
  const photo = state.photos.find((p) => p.id === id);
  if (!photo) return '';
  const key = `${id}${thumb ? ':t' : ''}`;
  if (!urls.has(key)) {
    urls.set(key, URL.createObjectURL(thumb ? photo.thumb || photo.blob : photo.blob));
  }
  return urls.get(key);
}

export function audioUrl(id) {
  const audio = state.audios.find((a) => a.id === id);
  if (!audio) return '';
  const key = `${id}:a`;
  if (!urls.has(key)) urls.set(key, URL.createObjectURL(audio.blob));
  return urls.get(key);
}

export function revokeUrl(id) {
  for (const key of [`${id}`, `${id}:t`, `${id}:a`]) {
    if (urls.has(key)) {
      URL.revokeObjectURL(urls.get(key));
      urls.delete(key);
    }
  }
}

export function revokeUrls() {
  for (const url of urls.values()) URL.revokeObjectURL(url);
  urls.clear();
}
