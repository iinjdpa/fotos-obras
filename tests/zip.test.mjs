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

const blob = zip.build();
const buffer = Buffer.from(await blob.arrayBuffer());
writeFileSync(new URL('prueba.zip', outDir), buffer);

const expected = crc32(new TextEncoder().encode('Hola, mundo'));
console.log(`ZIP generado: ${buffer.length} bytes; crc32("Hola, mundo")=${expected.toString(16)}`);
