/**
 * Grabación de vídeo compacto con MediaRecorder sobre el visor activo.
 * Prioriza MP4 (H.264/AAC, soportado en Chrome Android ≥126) por su
 * compatibilidad directa en el PC, con respaldo automático a WebM (VP9/VP8).
 */
import { getVideoProfile, thumbFrom } from './camera.js';

const VIDEO_AUDIO_CANDIDATES = [
  'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
  'video/mp4;codecs=avc1,mp4a.40.2',
  'video/mp4',
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
];

const VIDEO_SILENT_CANDIDATES = [
  'video/mp4;codecs=avc1.42E01E',
  'video/mp4;codecs=avc1',
  'video/mp4',
  'video/webm;codecs=vp9',
  'video/webm;codecs=vp8',
  'video/webm',
];

export function pickVideoMime(withAudio = true) {
  if (typeof MediaRecorder === 'undefined') return '';
  const list = withAudio ? VIDEO_AUDIO_CANDIDATES : VIDEO_SILENT_CANDIDATES;
  return list.find((type) => MediaRecorder.isTypeSupported(type)) || '';
}

export class VideoRecorder {
  constructor() {
    this.mr = null;
    this.chunks = [];
    this.audioStream = null;
    this.mime = '';
    this.startedAt = 0;
    this.raf = 0;
    this.ac = null;
    this.maxTimer = 0;
    this.meta = null;
  }

  get active() {
    return Boolean(this.mr) && this.mr.state === 'recording';
  }

  async start(camera, { videoRes = 480, withAudio = true, maxDurationMs = 60000, onLevel = null, onMaxReached = null } = {}) {
    if (this.active) return { micFallback: false };
    if (typeof MediaRecorder === 'undefined') throw new Error('MediaRecorder no está disponible en este navegador.');
    if (!camera?.active || !camera.video?.videoWidth) throw new Error('La cámara aún no está lista.');

    const videoTracks = camera.stream?.getVideoTracks?.() || [];
    if (!videoTracks.length) throw new Error('No hay pista de vídeo disponible.');

    const initialThumb = await thumbFrom(camera.video, camera.video.videoWidth, camera.video.videoHeight);

    let micFallback = false;
    if (withAudio && navigator.mediaDevices?.getUserMedia) {
      try {
        this.audioStream = await navigator.mediaDevices.getUserMedia({
          audio: {
            channelCount: { ideal: 1 },
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
      } catch {
        this.audioStream = null;
        micFallback = true;
      }
    }

    const audioTracks = this.audioStream ? this.audioStream.getAudioTracks() : [];
    const hasAudio = audioTracks.length > 0;
    const recStream = new MediaStream([...videoTracks, ...audioTracks]);
    const profile = getVideoProfile(videoRes);
    const mime = pickVideoMime(hasAudio);

    const baseOpts = { videoBitsPerSecond: profile.videoBitsPerSecond };
    if (hasAudio) baseOpts.audioBitsPerSecond = 64000;

    try {
      this.mr = new MediaRecorder(recStream, mime ? { ...baseOpts, mimeType: mime } : baseOpts);
    } catch {
      try {
        this.mr = new MediaRecorder(recStream, baseOpts);
      } catch {
        this.mr = new MediaRecorder(recStream);
      }
    }

    this.mime = this.mr.mimeType || mime || 'video/webm';
    this.chunks = [];
    this.meta = { ...initialThumb, hasAudio };
    this.mr.ondataavailable = (event) => {
      if (event.data && event.data.size > 0) this.chunks.push(event.data);
    };

    this.mr.start(1000);
    this.startedAt = Date.now();

    if (hasAudio && onLevel && this.audioStream) this.setupLevel(this.audioStream, onLevel);
    if (maxDurationMs && maxDurationMs > 0 && onMaxReached) {
      this.maxTimer = setTimeout(() => {
        if (this.active) onMaxReached();
      }, maxDurationMs);
    }

    return { micFallback, hasAudio };
  }

  setupLevel(stream, onLevel) {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      this.ac = new Ctx();
      const source = this.ac.createMediaStreamSource(stream);
      const analyser = this.ac.createAnalyser();
      analyser.fftSize = 512;
      source.connect(analyser);
      const buffer = new Uint8Array(analyser.fftSize);
      const tick = () => {
        analyser.getByteTimeDomainData(buffer);
        let sum = 0;
        for (let i = 0; i < buffer.length; i++) {
          const x = (buffer[i] - 128) / 128;
          sum += x * x;
        }
        onLevel?.(Math.min(1, Math.sqrt(sum / buffer.length) * 4));
        this.raf = requestAnimationFrame(tick);
      };
      tick();
    } catch {
      /* sin medidor de nivel, la grabación sigue */
    }
  }

  stop() {
    return new Promise((resolve) => {
      const recorder = this.mr;
      if (!recorder || recorder.state === 'inactive') {
        this.cleanup();
        resolve(null);
        return;
      }
      const finish = () => {
        const baseMime = String(this.mime || 'video/webm').split(';')[0];
        const blob = new Blob(this.chunks, { type: baseMime });
        const durationMs = Math.max(0, Date.now() - this.startedAt);
        const takenAt = new Date(this.startedAt).toISOString();
        const meta = this.meta || { thumb: null, w: 0, h: 0 };
        const mime = this.mime;
        this.chunks = [];
        this.mr = null;
        this.meta = null;
        this.cleanup();
        resolve({
          kind: 'video',
          blob,
          thumb: meta.thumb,
          w: meta.w,
          h: meta.h,
          mime,
          durationMs,
          takenAt,
          bytes: blob.size,
        });
      };
      recorder.onstop = finish;
      try {
        recorder.stop();
      } catch {
        finish();
      }
    });
  }

  async cancel() {
    const recorder = this.mr;
    if (recorder && recorder.state !== 'inactive') {
      recorder.onstop = null;
      try {
        recorder.stop();
      } catch {
        /* ya parado */
      }
    }
    this.chunks = [];
    this.mr = null;
    this.meta = null;
    this.cleanup();
  }

  cleanup() {
    if (this.maxTimer) clearTimeout(this.maxTimer);
    this.maxTimer = 0;
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    if (this.ac) {
      this.ac.close().catch(() => {});
      this.ac = null;
    }
    if (this.audioStream) {
      for (const track of this.audioStream.getTracks()) track.stop();
      this.audioStream = null;
    }
  }
}
