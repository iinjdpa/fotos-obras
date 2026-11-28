import { pad, slug } from './util.js';

export const SCHEMA = 'fotos-visita-obra/v1';
export const APP_VERSION = '0.1.0';

/** Extensión coherente con el MIME real de la grabación. */
export function audioExt(mime = '') {
  const m = String(mime).toLowerCase();
  if (m.includes('ogg')) return 'ogg';
  if (m.includes('mp4') || m.includes('aac') || m.includes('m4a')) return 'm4a';
  if (m.includes('mpeg')) return 'mp3';
  if (m.includes('wav')) return 'wav';
  return 'webm';
}

/**
 * Nombres de fichero estables y legibles para el PC.
 * Se ordenan por `seq` (orden de captura), no por id.
 */
export function namesFor(photos, audios) {
  const photoNames = new Map();
  photos.forEach((photo, i) => photoNames.set(photo.id, `IMG_${pad(i + 1, 4)}.jpg`));
  const audioNames = new Map();
  audios.forEach((audio, i) => audioNames.set(audio.id, `AUD_${pad(i + 1, 4)}.${audioExt(audio.mime)}`));
  return { photos: photoNames, audios: audioNames };
}

export function exportBaseName(visit, when = new Date()) {
  const stamp = `${when.getFullYear()}-${pad(when.getMonth() + 1)}-${pad(when.getDate())}_${pad(when.getHours())}${pad(when.getMinutes())}`;
  const name = slug(visit?.name || 'visita').slice(0, 48).replace(/-+$/g, '') || 'visita';
  return `${name}-${stamp}`;
}

export function buildManifest({ visit, photos, audios, links, names, exportedAt, appVersion = APP_VERSION }) {
  const photoIds = new Set(photos.map((p) => p.id));
  const audioIds = new Set(audios.map((a) => a.id));

  const validLinks = links.filter((link) => photoIds.has(link.photoId) && audioIds.has(link.audioId));

  return {
    schema: SCHEMA,
    appVersion,
    exportedAt,
    visit: {
      id: visit.id,
      name: visit.name,
      createdAt: visit.createdAt,
      updatedAt: visit.updatedAt || visit.createdAt,
      exportedAt: visit.exportedAt || null,
      notes: visit.notes || '',
    },
    counts: { photos: photos.length, audios: audios.length, links: validLinks.length },
    photos: photos.map((photo) => ({
      id: photo.id,
      seq: photo.seq,
      file: names.photos.get(photo.id),
      takenAt: photo.takenAt,
      width: photo.w,
      height: photo.h,
      bytes: photo.bytes,
      gps: photo.gps
        ? {
            lat: photo.gps.lat,
            lng: photo.gps.lng,
            accuracyM: photo.gps.acc ?? null,
            at: photo.gps.at || null,
          }
        : null,
      note: photo.note || '',
    })),
    audios: audios.map((audio) => ({
      id: audio.id,
      seq: audio.seq,
      file: names.audios.get(audio.id),
      startedAt: audio.startedAt,
      durationMs: audio.durationMs,
      bytes: audio.bytes,
      mime: audio.mime,
      note: audio.note || '',
    })),
    links: validLinks.map((link) => ({ photoId: link.photoId, audioId: link.audioId })),
  };
}
