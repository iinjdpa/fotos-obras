/**
 * Grabación de audio con MediaRecorder.
 * Se pide Opus a 64 kbps mono: calidad de voz más que suficiente y ficheros
 * pequeños. Si el navegador no soporta ninguno de los tipos preferidos, se
 * deja elegir al sistema.
 */

const CANDIDATES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'];

export function pickMime() {
  if (typeof MediaRecorder === 'undefined') return '';
  return CANDIDATES.find((type) => MediaRecorder.isTypeSupported(type)) || '';
}

export class Recorder {
  constructor() {
    this.mr = null;
    this.chunks = [];
    this.stream = null;
    this.mime = '';
    this.startedAt = 0;
    this.raf = 0;
    this.ac = null;
  }

  get active() {
    return Boolean(this.mr) && this.mr.state === 'recording';
  }

  async start({ onLevel } = {}) {
    if (this.active) return;
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('Este navegador no permite grabar audio (hace falta HTTPS).');
    if (typeof MediaRecorder === 'undefined') throw new Error('MediaRecorder no está disponible');

    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: { ideal: 1 },
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });

    const mime = pickMime();
    const options = { audioBitsPerSecond: 64000 };
    if (mime) options.mimeType = mime;

    try {
      this.mr = new MediaRecorder(this.stream, options);
    } catch {
      this.mr = new MediaRecorder(this.stream);
    }
    this.mime = this.mr.mimeType || mime || 'audio/webm';
    this.chunks = [];
    this.mr.ondataavailable = (event) => {
      if (event.data && event.data.size > 0) this.chunks.push(event.data);
    };
    this.mr.start(1000);
    this.startedAt = Date.now();
    this.setupLevel(onLevel);
  }

  setupLevel(onLevel) {
    if (!onLevel) return;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      this.ac = new Ctx();
      const source = this.ac.createMediaStreamSource(this.stream);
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
      /* sin medidor, la grabación sigue */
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
        const baseMime = String(this.mime || 'audio/webm').split(';')[0];
        const blob = new Blob(this.chunks, { type: baseMime });
        const durationMs = Date.now() - this.startedAt;
        const startedAt = new Date(this.startedAt).toISOString();
        this.chunks = [];
        this.mr = null;
        this.cleanup();
        resolve({ blob, mime: this.mime, durationMs, startedAt, bytes: blob.size });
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
        /* ya estaba parado */
      }
    }
    this.chunks = [];
    this.mr = null;
    this.cleanup();
  }

  cleanup() {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    if (this.ac) {
      this.ac.close().catch(() => {});
      this.ac = null;
    }
    if (this.stream) {
      for (const track of this.stream.getTracks()) track.stop();
      this.stream = null;
    }
  }
}
