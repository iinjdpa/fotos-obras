/**
 * Diagnóstico de geometría del layout en tamaños de móvil.
 * Uso: node tests/layout.mjs
 */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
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
  '.json': 'application/json',
};

const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url, 'http://localhost');
    let filePath = path.join(root, decodeURIComponent(url.pathname));
    if (filePath.endsWith(path.sep)) filePath = path.join(filePath, 'index.html');
    const data = await readFile(filePath);
    response.writeHead(200, { 'content-type': MIME[path.extname(filePath)] || 'application/octet-stream' });
    response.end(data);
  } catch {
    response.writeHead(404).end('no encontrado');
  }
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;

const browser = await chromium.launch({
  executablePath: EDGE,
  headless: true,
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
});

try {
  for (const viewport of [
    { width: 360, height: 740 },
    { width: 412, height: 915 },
  ]) {
    const context = await browser.newContext({ viewport, deviceScaleFactor: 1 });
    const page = await context.newPage();
    await page.goto(`http://127.0.0.1:${port}/index.html`);
    await page.waitForSelector('#screenHome:not([hidden])');
    const home = await page.evaluate(() => {
      const box = (selector) => {
        const el = document.querySelector(selector);
        const rect = el.getBoundingClientRect();
        return { top: Math.round(rect.top), bottom: Math.round(rect.bottom), height: Math.round(rect.height) };
      };
      const screen = document.querySelector('#screenHome');
      return {
        innerHeight: window.innerHeight,
        screen: box('#screenHome'),
        scrollHeight: screen.scrollHeight,
        clientHeight: screen.clientHeight,
        button: box('#btnNewVisit'),
        paddingBottom: getComputedStyle(screen).paddingBottom,
      };
    });
    console.log(`home ${viewport.width}x${viewport.height}`, JSON.stringify(home));
    await page.click('#btnNewVisit');
    await page.fill('dialog[open] input.input', 'Medir');
    await page.click('dialog[open] button:has-text("Crear visita")');
    await page.waitForSelector('#screenVisit:not([hidden])');
    await page.waitForTimeout(800);

    const data = await page.evaluate(() => {
      const rect = (selector) => {
        const el = document.querySelector(selector);
        if (!el) return null;
        const box = el.getBoundingClientRect();
        return { top: Math.round(box.top), bottom: Math.round(box.bottom), height: Math.round(box.height) };
      };
      const probe = document.createElement('div');
      probe.style.cssText = 'position:absolute;width:1px;height:env(safe-area-inset-bottom, 0px)';
      const probeMax = document.createElement('div');
      probeMax.style.cssText = 'position:absolute;width:1px;height:env(safe-area-max-inset-bottom, 0px)';
      document.body.append(probe, probeMax);
      const insetBottom = probe.getBoundingClientRect().height;
      const insetMaxBottom = probeMax.getBoundingClientRect().height;
      probe.remove();
      probeMax.remove();
      return {
        innerHeight: window.innerHeight,
        bodyHeight: Math.round(document.body.getBoundingClientRect().height),
        bodyScroll: document.body.scrollHeight,
        docScroll: document.documentElement.scrollHeight,
        scrollingElement: document.scrollingElement?.tagName,
        insetBottom,
        insetMaxBottom,
        appbar: rect('#appbar'),
        viewfinder: rect('#viewfinder'),
        captureRow: rect('#captureRow'),
        strip: rect('#strip'),
        nav: rect('.visit-nav'),
        screen: rect('#screenVisit'),
      };
    });
    console.log(`viewport ${viewport.width}x${viewport.height}`, JSON.stringify(data, null, 2));
    await page.screenshot({ path: path.join(root, 'tests', 'out', `layout-${viewport.width}x${viewport.height}.png`) });
    await context.close();
  }
} finally {
  await browser.close();
  server.close();
}
