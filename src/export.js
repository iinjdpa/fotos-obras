import { ZipWriter } from './zip.js';
import { buildManifest, exportBaseName, namesFor } from './manifest.js';
import { fmtBytes, fmtDateTime } from './util.js';

function buildReadme({ visit, photos, audios, links }) {
  const lines = [
    `Paquete de la visita de obra «${visit.name}»`,
    `Generado: ${fmtDateTime(new Date().toISOString())}`,
    '',
    'Contenido del ZIP',
    '-----------------',
    `IMG_0001.jpg … IMG_${String(photos.length).padStart(4, '0')}.jpg  fotos en orden de captura`,
    `AUD_0001.webm … AUD_${String(audios.length).padStart(4, '0')}.webm  audios (Opus/WebM)`,
    'manifest.json   estructura completa: fechas, GPS, notas y relaciones imagen↔audio',
    '',
    `Totales: ${photos.length} fotos, ${audios.length} audios, ${links.length} vínculos.`,
    `Peso de los medios: ${fmtBytes(photos.reduce((n, p) => n + (p.bytes || 0), 0) + audios.reduce((n, a) => n + (a.bytes || 0), 0))}.`,
    '',
    'Relaciones imagen↔audio',
    '-----------------------',
    'Cada elemento de "links" del manifest.json une una foto con un audio:',
    '{ "photoId": "p...", "audioId": "a..." }',
    'Una foto puede tener varios audios y un audio puede estar vinculado a varias fotos.',
    'Para localizar los ficheros, usa "photos[].id → file" y "audios[].id → file".',
    '',
    'Metadatos',
    '---------',
    '- photos[].takenAt / audios[].startedAt: fecha y hora ISO 8601 (UTC).',
    '- photos[].gps: latitud, longitud, precisión en metros y hora del último fix.',
    '- photos[].note / audios[].note: notas escritas en el móvil.',
    '- audios[].durationMs: duración de la grabación en milisegundos.',
    '',
    'Conversión de audio en el PC (opcional)',
    '---------------------------------------',
    'ffmpeg -i AUD_0001.webm AUD_0001.wav',
    '',
    'Ejemplo rápido en Python',
    '------------------------',
    'import json, pathlib',
    'root = pathlib.Path(".")',
    'data = json.loads((root / "manifest.json").read_text(encoding="utf-8"))',
    'names = {p["id"]: p["file"] for p in data["photos"]}',
    'for link in data["links"]:',
    '    print(names[link["photoId"]], "<-", link["audioId"])',
  ];
  return lines.join('\n');
}

/**
 * Construye el ZIP completo en memoria.
 * Devuelve { blob, filename, manifest }.
 */
export async function buildVisitZip({ visit, photos, audios, links, onProgress = () => {} }) {
  const names = namesFor(photos, audios);
  const zip = new ZipWriter();
  const total = photos.length + audios.length + 2;
  let done = 0;
  const step = (label) => {
    done += 1;
    onProgress({ done, total, label });
  };

  for (const photo of photos) {
    const name = names.photos.get(photo.id);
    await zip.add(name, photo.blob);
    step(name);
  }
  for (const audio of audios) {
    const name = names.audios.get(audio.id);
    await zip.add(name, audio.blob);
    step(name);
  }

  const exportedAt = new Date().toISOString();
  const manifest = buildManifest({ visit, photos, audios, links, names, exportedAt });
  await zip.add('manifest.json', JSON.stringify(manifest, null, 2));
  step('manifest.json');
  await zip.add('LEEME.txt', buildReadme({ visit, photos, audios, links }));
  step('LEEME.txt');

  const blob = zip.build();
  return { blob, filename: `${exportBaseName(visit, new Date(exportedAt))}.zip`, manifest };
}
