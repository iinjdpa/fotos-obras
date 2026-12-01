import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { ZipWriter, crc32 } from '../src/zip.js';

const outDir = new URL('./out/', import.meta.url);
mkdirSync(outDir, { recursive: true });

const zip = new ZipWriter();
await zip.add('texto.txt', 'Hola, mundo');
await zip.add('datos/manifest.json', JSON.stringify({ schema: 'prueba', n: 42 }, null, 2));

const bytes = new Uint8Array(256);
for (let i = 0; i < 256; i++) bytes[i] = i;
await zip.add('binario.bin', bytes);

// Verifica ruta streaming de Blob (usada para vídeos y fotos sin duplicar RAM)
const videoSample = new Uint8Array(100_000);
for (let i = 0; i < videoSample.length; i++) videoSample[i] = (i * 31) & 0xff;
const videoBlob = new Blob([videoSample.subarray(0, 40_000), videoSample.subarray(40_000)], { type: 'video/mp4' });
await zip.add('VID_0001.mp4', videoBlob);

assert.equal(zip.entries[3].crc, crc32(videoSample), 'el CRC por bloques del Blob debe coincidir con el CRC directo');
assert.equal(zip.entries[3].size, videoSample.length);

const blob = zip.build();
const buffer = Buffer.from(await blob.arrayBuffer());
assert.ok(buffer.length > videoSample.length + 256);
writeFileSync(new URL('prueba.zip', outDir), buffer);

const expected = crc32(new TextEncoder().encode('Hola, mundo'));
console.log(`ZIP generado: ${buffer.length} bytes; crc32("Hola, mundo")=${expected.toString(16)}`);
