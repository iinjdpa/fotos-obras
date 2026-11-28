/**
 * Posición GPS con vigilancia continua mientras dura la visita.
 * Cada foto se queda con el último fix si tiene menos de dos minutos.
 */
const MAX_AGE_MS = 120000;

export class Geo {
  constructor() {
    this.fix = null;
    this.error = null;
    this.watchId = null;
    this.listeners = new Set();
  }

  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit() {
    for (const fn of this.listeners) {
      try {
        fn(this);
      } catch {
        /* un oyente roto no debe tumbar el resto */
      }
    }
  }

  start() {
    if (!navigator.geolocation) {
      this.error = 'GPS no disponible';
      this.emit();
      return;
    }
    this.stop();
    this.error = null;
    this.watchId = navigator.geolocation.watchPosition(
      (position) => {
        this.fix = {
          lat: position.coords.latitude,
          lng: position.coords.longitude,
          acc: position.coords.accuracy,
          at: new Date(position.timestamp).toISOString(),
        };
        this.error = null;
        this.emit();
      },
      (err) => {
        this.error = err.code === 1 ? 'GPS sin permiso' : 'GPS sin señal';
        this.emit();
      },
      { enableHighAccuracy: true, maximumAge: 15000, timeout: 20000 },
    );
  }

  stop() {
    if (this.watchId !== null) {
      navigator.geolocation.clearWatch(this.watchId);
      this.watchId = null;
    }
    this.emit();
  }

  /** Fix reciente o null. */
  fresh(now = Date.now()) {
    if (!this.fix) return null;
    const age = now - new Date(this.fix.at).getTime();
    return age <= MAX_AGE_MS ? this.fix : null;
  }
}
