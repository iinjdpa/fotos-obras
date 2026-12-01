/**
 * Prueba de humo con Edge headless (playwright-core, sin descargar navegadores).
 * Arranca un servidor estático, crea una visita, importa una foto, exporta el
 * ZIP, lo descarga y comprueba que la app vuelve al inicio sin errores.
 *
 * Uso: node tests/smoke.mjs
 * Requisito: npm install --no-save playwright-core
 */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EDGE = process.env.EDGE_PATH || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
  '.json': 'application/json',
};

const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url, 'http://localhost');
    let filePath = path.join(root, decodeURIComponent(url.pathname));
    if (filePath.endsWith(path.sep)) filePath = path.join(filePath, 'index.html');
    if (!filePath.startsWith(root)) {
      response.writeHead(403).end();
      return;
    }
    const data = await readFile(filePath);
    response.writeHead(200, { 'content-type': MIME[path.extname(filePath)] || 'application/octet-stream' });
    response.end(data);
  } catch {
    response.writeHead(404).end('no encontrado');
  }
});

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

const browser = await chromium.launch({
  executablePath: EDGE,
  headless: true,
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
});
const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 412, height: 915 }, deviceScaleFactor: 1 });
await context.addInitScript(() => {
  try {
    Object.defineProperty(Navigator.prototype, 'canShare', { configurable: true, value: () => true });
    Object.defineProperty(Navigator.prototype, 'share', {
      configurable: true,
      value: async () => {
        const error = new Error('Compartir ZIP bloqueado por el sistema');
        error.name = 'NotAllowedError';
        throw error;
      },
    });
  } catch {
    /* si no se puede simular, la prueba sigue con el comportamiento real */
  }

  // Cámara simulada en retrato (720x1280): reproduce el flujo real de Android,
  // que era el que estiraba el visor y empujaba los controles fuera de pantalla.
  try {
    const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (constraints = {}) => {
      if (!constraints.video) return original(constraints);
      const canvas = document.createElement('canvas');
      canvas.width = 480;
      canvas.height = 854;
      const ctx = canvas.getContext('2d');
      let tick = 0;
      const paintFrame = () => {
        tick += 1;
        ctx.fillStyle = '#14352a';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = '#2fbf86';
        ctx.beginPath();
        ctx.arc(240 + Math.sin(tick * 0.3) * 40, 427, 140, 0, Math.PI * 2);
        ctx.fill();
      };
      paintFrame();
      const stream = canvas.captureStream(24);
      const interval = setInterval(() => {
        if (stream.getVideoTracks().every((t) => t.readyState === 'ended')) {
          clearInterval(interval);
          return;
        }
        paintFrame();
      }, 60);
      return stream;
    };
  } catch {
    /* sin cámara simulada */
  }
});
const page = await context.newPage();
const errors = [];
page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
page.on('console', (message) => {
  if (message.type() === 'error') errors.push(`console: ${message.text()}`);
});

try {
  await page.goto(`http://127.0.0.1:${port}/index.html`);
  await page.waitForSelector('#screenHome:not([hidden])');
  assert.equal(await page.locator('#homeEmpty').isVisible(), true, 'debe mostrarse el estado vacío');

  await page.click('#btnNewVisit');
  await page.fill('dialog[open] input.input', 'Prueba automatizada');
  await page.click('dialog[open] button:has-text("Crear visita")');
  await page.waitForSelector('#screenVisit:not([hidden])');
  await page.waitForFunction(() => document.querySelector('#appTitle')?.textContent === 'Prueba automatizada');
  await page.waitForTimeout(400);

  const layout = await page.evaluate(() => {
    const box = (selector) => {
      const el = document.querySelector(selector);
      const rect = el.getBoundingClientRect();
      return { top: rect.top, bottom: rect.bottom, height: rect.height };
    };
    return {
      innerHeight: window.innerHeight,
      viewfinder: box('#viewfinder'),
      capture: box('#captureRow'),
      nav: box('.visit-nav'),
    };
  });
  assert.ok(layout.nav.bottom <= layout.innerHeight + 0.5, `la barra inferior se sale de pantalla: ${layout.nav.bottom} > ${layout.innerHeight}`);
  assert.ok(layout.capture.bottom <= layout.nav.top + 0.5, 'la fila de disparo se solapa con la barra inferior');
  assert.ok(layout.viewfinder.height >= 120, `el visor se ha quedado sin altura: ${layout.viewfinder.height}`);

  await page.setInputFiles('#fileImport', { name: 'foto.png', mimeType: 'image/png', buffer: PNG });
  await page.waitForFunction(() => document.querySelector('#nPhotos')?.textContent === '1');
  assert.equal(await page.locator('#strip .thumb').count(), 1, 'la tira debe mostrar la foto importada');
  assert.match(await page.locator('#selChip').textContent(), /1 foto/, 'la foto nueva debe quedar seleccionada');
  await page.screenshot({ path: path.join(root, 'tests', 'out', 'visita.png') });

  await page.click('#btnRecord');
  await page.waitForSelector('#recBar:not([hidden])');
  await page.waitForTimeout(1400);
  await page.click('#btnRecStop');
  await page.waitForFunction(() => document.querySelector('#nAudios')?.textContent === '1');

  await page.click('#btnAudios');
  await page.waitForSelector('dialog[open] .audio-row');
  assert.equal(await page.locator('dialog[open] .audio-thumbs img').count(), 1, 'el audio debe estar vinculado a la foto');
  await page.screenshot({ path: path.join(root, 'tests', 'out', 'audios.png') });

  const topSheet = () => page.locator('dialog[open]').last();

  await topSheet().locator('button:has-text("Regrabar")').click();
  await page.waitForSelector('dialog[open] .rec-body');
  await page.waitForTimeout(900);
  await topSheet().locator('button:has-text("Parar y guardar")').click();
  await page.waitForTimeout(600);
  assert.equal(await page.locator('#nAudios').textContent(), '1', 'regrabar no debe crear un audio nuevo');
  assert.equal(await page.locator('dialog[open] .audio-thumbs img').count(), 1, 'regrabar debe conservar el vínculo');
  await topSheet().locator('.sheet-head .icon-btn').click();

  await page.click('#btnGallery');
  await page.waitForSelector('dialog[open] .grid .tile');
  await page.click('dialog[open] .grid .tile');
  await page.waitForSelector('dialog[open] .photo-full');
  await topSheet().locator('button:has-text("Sustituir foto")').click();
  await page.waitForSelector('dialog[open] .capture-wrap');
  await page.waitForTimeout(900);
  await topSheet().locator('button:has-text("Disparar")').click();
  await page.waitForTimeout(900);
  assert.equal(await page.locator('#nPhotos').textContent(), '1', 'sustituir no debe crear una foto nueva');
  await topSheet().locator('.sheet-head .icon-btn').click();
  await topSheet().locator('.sheet-head .icon-btn').click();

  // Modo vídeo: conmutar, grabar clip compacto, verificar miniatura y reproductor
  await page.click('#modeVideo');
  await page.waitForSelector('#btnShutter.video');
  await page.click('#btnShutter');
  await page.waitForSelector('#btnShutter.recording');
  await page.waitForSelector('#recBar:not([hidden])');
  await page.waitForTimeout(1300);
  await page.click('#btnShutter');
  await page.waitForFunction(() => document.querySelector('#nPhotos')?.textContent === '2');
  assert.equal(await page.locator('#strip .vid-badge').count(), 1, 'la tira debe marcar el vídeo con insignia');
  assert.equal(await page.locator('#galleryLabel').textContent(), 'Medios');

  await page.click('#btnGallery');
  await page.waitForSelector('dialog[open] .grid .tile .vid-badge');
  await page.locator('dialog[open] .grid .tile').nth(1).click();
  await page.waitForSelector('dialog[open] video.photo-full');
  await topSheet().locator('.sheet-head .icon-btn').click();
  await topSheet().locator('.sheet-head .icon-btn').click();

  await page.click('#btnMenu');
  await page.click('dialog[open] button.menu-item:has-text("Exportar ZIP")');
  await page.waitForSelector('dialog[open] .summary');
  await page.click('dialog[open] .sheet-body button:has-text("Exportar ZIP")');
  await page.waitForSelector('.file-name', { timeout: 20000 });
  const fileName = (await page.locator('.file-name').textContent()) || '';
  assert.match(fileName, /^prueba-automatizada-\d{4}-\d{2}-\d{2}_\d{4}\.zip$/);

  const outDir = path.join(root, 'tests', 'out');
  await mkdir(outDir, { recursive: true });

  // Android rechaza el ZIP al compartir: debe descargarlo como respaldo.
  const shareDownload = page.waitForEvent('download', { timeout: 15000 });
  await page.click('dialog[open] .sheet-body button:has-text("Compartir")');
  const fallback = await shareDownload;
  await fallback.saveAs(path.join(outDir, 'export-fallback.zip'));
  await page.waitForSelector('.toast:has-text("Se ha descargado")', { timeout: 8000 });

  const downloadPromise = page.waitForEvent('download');
  await page.click('dialog[open] .sheet-body button:has-text("Descargar ZIP")');
  const download = await downloadPromise;
  await download.saveAs(path.join(outDir, 'export.zip'));

  await page.click('dialog[open] .sheet-head .icon-btn');
  await page.click('#btnBack');
  await page.waitForSelector('#screenHome:not([hidden])');
  assert.equal(await page.locator('.card .badge').first().textContent(), 'Exportada');
  await page.screenshot({ path: path.join(root, 'tests', 'out', 'inicio.png') });

  if (errors.length) throw new Error(`Errores en la consola:\n${errors.join('\n')}`);

  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await page.reload();
  await page.waitForSelector('#screenHome:not([hidden])');
  await page.waitForFunction(() => Boolean(navigator.serviceWorker?.controller), null, { timeout: 15000 });
  await context.setOffline(true);
  await page.reload();
  await page.waitForSelector('#screenHome:not([hidden])', { timeout: 15000 });
  assert.equal(await page.locator('.card').count(), 1, 'la visita debe seguir visible sin red');
  await context.setOffline(false);

  console.log('Smoke OK · ZIP y arranque offline verificados');
} finally {
  await browser.close();
  server.close();
}
