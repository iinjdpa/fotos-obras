/**
 * Control de la cámara trasera con getUserMedia y captura a JPEG.
 * La captura se hace dibujando el fotograma en un canvas: es el método más
 * fiable en Android Chrome y permite controlar resolución y calidad.
 */

const THUMB_PX = 480;

export const VIDEO_PROFILES = {
  360: { label: '360p', longPx: 640, shortPx: 360, videoBitsPerSecond: 450_000, fps: 24 },
  480: { label: '480p', longPx: 854, shortPx: 480, videoBitsPerSecond: 700_000, fps: 24 },
  720: { label: '720p', longPx: 1280, shortPx: 720, videoBitsPerSecond: 1_200_000, fps: 24 },
};

export function getVideoProfile(res = 480) {
  return VIDEO_PROFILES[Number(res)] || VIDEO_PROFILES[480];
}

function canvasToBlob(canvas, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('No se pudo codificar la imagen'))), 'image/jpeg', quality);
  });
}

/** Genera una miniatura JPEG ligera para tiras y cuadrículas (fotos o vídeos). */
export async function thumbFrom(source, srcW, srcH) {
  if (!srcW || !srcH) throw new Error('El medio no tiene dimensiones');
  const thumbScale = Math.min(1, THUMB_PX / Math.max(srcW, srcH));
  const tw = Math.max(1, Math.round(srcW * thumbScale));
  const th = Math.max(1, Math.round(srcH * thumbScale));
  const thumbCanvas = document.createElement('canvas');
  thumbCanvas.width = tw;
  thumbCanvas.height = th;
  const ctx = thumbCanvas.getContext('2d', { alpha: false });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, tw, th);
  const thumb = await canvasToBlob(thumbCanvas, 0.72);
  return { thumb, w: srcW, h: srcH };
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
  const { thumb } = await thumbFrom(canvas, w, h);

  return { blob, thumb, w, h };
}

function videoConstraints(mode = 'photo', videoRes = 480) {
  if (mode === 'video') {
    const profile = getVideoProfile(videoRes);
    return {
      facingMode: { ideal: 'environment' },
      width: { ideal: profile.longPx },
      height: { ideal: profile.shortPx },
      frameRate: { ideal: profile.fps, max: 30 },
    };
  }
  return {
    facingMode: { ideal: 'environment' },
    width: { ideal: 3840 },
    height: { ideal: 2160 },
  };
}

export class Camera {
  constructor(video) {
    this.video = video;
    this.stream = null;
    this.track = null;
    this.mode = 'photo';
    this.videoRes = 480;
  }

  get active() {
    return Boolean(this.stream);
  }

  async start({ mode = this.mode, videoRes = this.videoRes } = {}) {
    this.mode = mode;
    this.videoRes = videoRes;
    this.stop();
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Este navegador no permite usar la cámara (hace falta HTTPS).');
    }
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: videoConstraints(this.mode, this.videoRes),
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

  /**
   * Ajusta la resolución de la cámara al alternar entre modo Foto (alta) y
   * modo Vídeo (baja resolución para paquetes compactos). Intenta aplicar
   * restricciones en caliente para no apagar la linterna ni el zoom, y reabre
   * el flujo solo si el controlador mantiene una resolución inadecuada.
   */
  async configure({ mode = this.mode, videoRes = this.videoRes } = {}) {
    this.mode = mode;
    this.videoRes = videoRes;
    if (!this.active || !this.track) return this.capabilities();

    const portrait = this.video.videoWidth > 0 && this.video.videoHeight > this.video.videoWidth;
    const profile = getVideoProfile(this.videoRes);
    const targetLong = this.mode === 'video' ? profile.longPx : 3840;
    const targetShort = this.mode === 'video' ? profile.shortPx : 2160;
    const constraints = {
      width: { ideal: portrait ? targetShort : targetLong },
      height: { ideal: portrait ? targetLong : targetShort },
      ...(this.mode === 'video' ? { frameRate: { ideal: profile.fps, max: 30 } } : { frameRate: { ideal: 30 } }),
    };

    let applied = false;
    if (typeof this.track.applyConstraints === 'function') {
      try {
        await this.track.applyConstraints(constraints);
        await new Promise((resolve) => setTimeout(resolve, 90));
        applied = true;
      } catch {
        applied = false;
      }
    }

    const currentLong = Math.max(this.video.videoWidth || 0, this.video.videoHeight || 0);
    const hasHardwareWidth = Boolean(this.track.getCapabilities?.()?.width);
    const mismatch =
      hasHardwareWidth &&
      ((this.mode === 'video' && currentLong > profile.longPx * 1.35) ||
        (this.mode === 'photo' && currentLong > 0 && currentLong < 1400));

    if (!applied && hasHardwareWidth) return this.start({ mode: this.mode, videoRes: this.videoRes });
    if (mismatch) return this.start({ mode: this.mode, videoRes: this.videoRes });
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
