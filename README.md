# Fotos de obra

Aplicación web progresiva (PWA) pensada para usarse en teléfonos Android durante visitas de obra. Permite organizar visitas, capturar fotografías o importarlas desde la galería, grabar notas de audio y vincularlas en una relación muchos a muchos con una o varias fotos, almacenando todo de forma local en el dispositivo y exportando cada visita en un paquete ZIP listo para descargar y procesar en el PC.

## Características principales

- **Funcionamiento local y sin conexión**: los recursos de la aplicación se cachean mediante un *Service Worker* (`sw.js`, estrategia caché primero y actualización en segundo plano) y los datos de visitas, fotos, audios y vínculos se guardan en `IndexedDB` (`fotos-obra`).
- **Organización por visitas**: pantalla de inicio para crear, abrir y gestionar visitas de obra, con indicador de estado de exportación (`Sin exportar`, `Exportada`, `Cambios sin exportar`).
- **Captura e importación de fotos**:
  - Visor integrado con soporte para linterna y zoom (cuando el hardware y el navegador lo permiten).
  - Agrupación automática en la selección para disparos en ráfaga (ventana de 15 segundos).
  - Importación múltiple de imágenes desde la galería del dispositivo.
  - Compresión JPEG configurable (por defecto máximo `2560 px` y calidad `0.88`).
- **Grabación de audio y vínculos muchos a muchos**:
  - Grabación desde el navegador (Opus/WebM u otros formatos soportados como OGG, M4A, MP3 o WAV) con medidor de nivel y duración.
  - Una foto puede tener múltiples audios asociados y un mismo audio puede vincularse a varias fotos.
- **Geolocalización y notas**: registro opcional de coordenadas GPS (latitud, longitud, precisión en metros y marca temporal) y notas de texto por visita, foto y audio.
- **Exportación a ZIP sin dependencias externas**: generación en memoria mediante `ZipWriter` (método *store*, sin recompresión innecesaria de JPEG/Opus) con nombres de archivo secuenciales (`IMG_0001.jpg`, `AUD_0001.webm`), un `manifest.json` (`fotos-visita-obra/v1`) y un fichero `LEEME.txt`.

## Estructura del proyecto

- `index.html`, `manifest.json`, `sw.js`: punto de entrada, manifiesto PWA y *Service Worker*.
- `src/`: código fuente de la aplicación en módulos ES sin paso de compilación:
  - `app.js`, `views.js`, `ui.js`, `hooks.js`, `styles.css`: interfaz, pantallas y flujos de usuario.
  - `camera.js`, `capture.js`, `audio.js`, `record.js`, `geo.js`: acceso a cámara, captura, grabación de audio y geolocalización.
  - `db.js`, `store.js`: persistencia local en `IndexedDB` y estado en memoria.
  - `zip.js`, `manifest.js`, `export.js`, `util.js`: empaquetado ZIP y generación del manifiesto de exportación.
  - `assets/`: iconos de la PWA (`192x192`, `512x512`, *maskable* y `apple-touch-icon`).
- `tests/`: pruebas unitarias de manifiesto y ZIP (`manifest.test.mjs`, `zip.test.mjs`), prueba *smoke* (`smoke.mjs`) y verificación de diseño (`layout.mjs`).
- `tools/make_icons.py`: script en Python (`Pillow`) para regenerar los iconos PNG de la PWA.

## Desarrollo y pruebas locales

La aplicación no requiere compilación; basta con servir los archivos estáticos en local (para pruebas con cámara o *Service Worker* en móvil se requiere HTTPS o `localhost`):

```bash
npm run serve
```

Esto inicia un servidor HTTP en el puerto `8765` (`python -m http.server 8765`).

Para ejecutar las pruebas unitarias de generación de manifiesto y ZIP:

```bash
npm test
```

Para ejecutar la prueba *smoke* con Playwright:

```bash
npm run test:smoke
```

## Regeneración de iconos

Si se modifican los iconos en `tools/make_icons.py`, se pueden regenerar usando `uv`:

```powershell
uv venv
uv pip install pillow
.venv\Scripts\python tools\make_icons.py
```

## Formato de exportación

Al exportar una visita se descarga un archivo `<nombre-visita>-<fecha>.zip` con el siguiente contenido:

- `IMG_0001.jpg`, `IMG_0002.jpg`, …: fotografías ordenadas por secuencia de captura.
- `AUD_0001.webm`, `AUD_0002.webm`, …: grabaciones de audio (la extensión se ajusta al tipo MIME real).
- `manifest.json`: esquema `fotos-visita-obra/v1` con metadatos de la visita, listado de fotos (dimensiones, fecha UTC, GPS y nota), listado de audios (duración, MIME y nota) y tabla `links` (`{ "photoId", "audioId" }`).
- `LEEME.txt`: resumen legible del paquete exportado y ejemplo de lectura en Python.
