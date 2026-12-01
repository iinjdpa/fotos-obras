import assert from 'node:assert/strict';
import { audioExt, buildManifest, exportBaseName, namesFor, SCHEMA, videoExt } from '../src/manifest.js';

const visit = {
  id: 'v1',
  name: 'Obra Norte · Fachada',
  createdAt: '2026-11-28T08:00:00.000Z',
  updatedAt: '2026-11-28T10:30:00.000Z',
  exportedAt: null,
};

const photos = [
  {
    id: 'p1',
    seq: 1,
    takenAt: '2026-11-28T10:00:00.000Z',
    w: 2560,
    h: 1920,
    bytes: 1000,
    gps: { lat: 39.1, lng: -3.2, acc: 12, at: '2026-11-28T09:59:50.000Z' },
    note: 'Grieta en el zócalo',
  },
  {
    id: 'p2',
    seq: 2,
    kind: 'video',
    mime: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    durationMs: 8400,
    takenAt: '2026-11-28T10:03:00.000Z',
    w: 480,
    h: 854,
    bytes: 980000,
    gps: null,
    note: 'Goteo activo en bajante',
  },
  {
    id: 'p3',
    seq: 3,
    takenAt: '2026-11-28T10:05:00.000Z',
    w: 2560,
    h: 1920,
    bytes: 900,
    gps: null,
    note: '',
  },
];

const audios = [
  {
    id: 'a1',
    seq: 1,
    startedAt: '2026-11-28T10:01:00.000Z',
    durationMs: 12000,
    bytes: 500,
    mime: 'audio/webm;codecs=opus',
    note: 'Explicación del encargado',
  },
];

const names = namesFor(photos, audios);
assert.equal(names.photos.get('p1'), 'IMG_0001.jpg');
assert.equal(names.photos.get('p2'), 'VID_0001.mp4');
assert.equal(names.photos.get('p3'), 'IMG_0002.jpg');
assert.equal(names.audios.get('a1'), 'AUD_0001.webm');

const manifest = buildManifest({
  visit,
  photos,
  audios,
  links: [
    { photoId: 'p1', audioId: 'a1' },
    { photoId: 'p2', audioId: 'a1' },
    { photoId: 'p9', audioId: 'a1' },
    { photoId: 'p1', audioId: 'a9' },
  ],
  names,
  exportedAt: '2026-11-28T11:00:00.000Z',
});

assert.equal(manifest.schema, SCHEMA);
assert.equal(manifest.links.length, 2, 'los vínculos huérfanos deben descartarse');
assert.equal(manifest.counts.photos, 2);
assert.equal(manifest.counts.videos, 1);
assert.equal(manifest.counts.links, 2);
assert.equal(manifest.photos[0].kind, 'photo');
assert.equal(manifest.photos[0].gps.accuracyM, 12);
assert.equal(manifest.photos[0].file, 'IMG_0001.jpg');
assert.equal(manifest.photos[1].kind, 'video');
assert.equal(manifest.photos[1].file, 'VID_0001.mp4');
assert.equal(manifest.photos[1].durationMs, 8400);
assert.equal(manifest.photos[2].file, 'IMG_0002.jpg');
assert.equal(manifest.audios[0].file, 'AUD_0001.webm');

assert.equal(audioExt('audio/webm;codecs=opus'), 'webm');
assert.equal(audioExt('audio/ogg;codecs=opus'), 'ogg');
assert.equal(audioExt('audio/mp4'), 'm4a');
assert.equal(videoExt('video/mp4;codecs=avc1.42E01E,mp4a.40.2'), 'mp4');
assert.equal(videoExt('video/webm;codecs=vp9,opus'), 'webm');

assert.equal(exportBaseName({ name: 'Obra Norte · Fachada' }, new Date(2026, 10, 28, 17, 5)), 'obra-norte-fachada-2026-11-28_1705');
assert.equal(exportBaseName({ name: '¡¡¡' }, new Date(2026, 0, 2, 9, 4)), 'visita-2026-01-02_0904');

console.log('Manifest y nombres de fichero: OK');
