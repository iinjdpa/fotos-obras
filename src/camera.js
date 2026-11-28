/**
 * Control de la cámara trasera con getUserMedia y captura a JPEG.
 * La captura se hace dibujando el fotograma en un canvas: es el método más
 * fiable en Android Chrome y permite controlar resolución y calidad.
 */

const THUMB_PX = 480;

function canvasToBlob(canvas, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('No se pudo codificar la imagen'))), 'image/jpeg', quality);
  });
}

/**
 * Convierte cualquier fuente dibujable (vídeo, ImageBitmap, img) a JPEG
 * redimensionado, con miniatura aparte.
 */
export async function jpegFrom(source, srcW, srcH, { maxPx = 2560, quality = 0.88 } = {}) {
  if (!srcW || !srcH) throw new Error('La imagen no tiene dimensiones');
  const scale = maxPx > 0 ? Math.min(1, maxPx / Math.max(srcW, srcH)) : 1;
  const w = Math.max(1, Math.round(srcW * scale));
  const h = Math.max(1, Math.round(srcH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { alpha: false });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, w, h);
  const blob = await canvasToBlob(canvas, quality);

  const thumbScale = Math.min(1, THUMB_PX / Math.max(w, h));
  const tw = Math.max(1, Math.round(w * thumbScale));
  const th = Math.max(1, Math.round(h * thumbScale));
  const thumbCanvas = document.createElement('canvas');
  thumbCanvas.width = tw;
  thumbCanvas.height = th;
  thumbCanvas.getContext('2d', { alpha: false }).drawImage(canvas, 0, 0, tw, th);
  const thumb = await canvasToBlob(thumbCanvas, 0.72);

  return { blob, thumb, w, h };
}

export class Camera {
  constructor(video) {
    this.video = video;
    this.stream = null;
    this.track = null;
  }

  get active() {
    return Boolean(this.stream);
  }

  async start() {
    this.stop();
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Este navegador no permite usar la cámara (hace falta HTTPS).');
    }
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: { ideal: 'environment' },
        width: { ideal: 3840 },
        height: { ideal: 2160 },
      },
    });
    this.track = this.stream.getVideoTracks()[0] || null;
    this.video.srcObject = this.stream;
    try {
      await this.video.play();
    } catch {
      /* el autoplay puede requerir un toque; el vídeo sigue en el DOM */
    }
    await this.waitReady();
    return this.capabilities();
  }

  capabilities() {
    const caps = this.track?.getCapabilities?.() || {};
    return { torch: Boolean(caps.torch), zoom: caps.zoom || null };
  }

  async waitReady(timeout = 4000) {
    const start = Date.now();
    while (this.video.videoWidth === 0 && Date.now() - start < timeout) {
      await new Promise((resolve) => setTimeout(resolve, 60));
    }
    return this.video.videoWidth > 0;
  }

  async setTorch(on) {
    if (!this.track) return false;
    try {
      await this.track.applyConstraints({ advanced: [{ torch: Boolean(on) }] });
      return true;
    } catch {
      return false;
    }
  }

  async setZoom(value) {
    if (!this.track) return false;
    try {
      await this.track.applyConstraints({ advanced: [{ zoom: Number(value) }] });
      return true;
    } catch {
      return false;
    }
  }

  async capture({ maxPx = 2560, quality = 0.88 } = {}) {
    const video = this.video;
    if (!video.videoWidth) throw new Error('La cámara aún no está lista');
    return jpegFrom(video, video.videoWidth, video.videoHeight, { maxPx, quality });
  }

  stop() {
    if (this.stream) {
      for (const track of this.stream.getTracks()) track.stop();
    }
    this.stream = null;
    this.track = null;
    if (this.video) this.video.srcObject = null;
  }
}
