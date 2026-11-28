/**
 * Capa mínima sobre IndexedDB.
 * Tablas: visits, photos, audios, links (enlaces muchos-a-muchos foto↔audio).
 */
const DB_NAME = 'fotos-obra';
const DB_VERSION = 1;

let dbPromise = null;

export function openDb() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('visits')) {
          const s = db.createObjectStore('visits', { keyPath: 'id' });
          s.createIndex('createdAt', 'createdAt');
        }
        if (!db.objectStoreNames.contains('photos')) {
          const s = db.createObjectStore('photos', { keyPath: 'id' });
          s.createIndex('visitId', 'visitId');
        }
        if (!db.objectStoreNames.contains('audios')) {
          const s = db.createObjectStore('audios', { keyPath: 'id' });
          s.createIndex('visitId', 'visitId');
        }
        if (!db.objectStoreNames.contains('links')) {
          const s = db.createObjectStore('links', { keyPath: 'id' });
          s.createIndex('visitId', 'visitId');
          s.createIndex('photoId', 'photoId');
          s.createIndex('audioId', 'audioId');
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

function wrapReq(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function wrapTx(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Transacción abortada'));
  });
}

export async function get(store, key) {
  const db = await openDb();
  const tx = db.transaction(store, 'readonly');
  return wrapReq(tx.objectStore(store).get(key));
}

export async function all(store) {
  const db = await openDb();
  const tx = db.transaction(store, 'readonly');
  return wrapReq(tx.objectStore(store).getAll());
}

export async function byIndex(store, index, key) {
  const db = await openDb();
  const tx = db.transaction(store, 'readonly');
  return wrapReq(tx.objectStore(store).index(index).getAll(key));
}

export async function put(store, value) {
  const db = await openDb();
  const tx = db.transaction(store, 'readwrite');
  tx.objectStore(store).put(value);
  await wrapTx(tx);
  return value;
}

export async function del(store, key) {
  const db = await openDb();
  const tx = db.transaction(store, 'readwrite');
  tx.objectStore(store).delete(key);
  await wrapTx(tx);
}

export async function deleteVisitData(visitId) {
  const db = await openDb();
  const tx = db.transaction(['visits', 'photos', 'audios', 'links'], 'readwrite');
  tx.objectStore('visits').delete(visitId);
  for (const [store, index] of [['photos', 'visitId'], ['audios', 'visitId'], ['links', 'visitId']]) {
    const keysReq = tx.objectStore(store).index(index).getAllKeys(visitId);
    keysReq.onsuccess = () => {
      for (const key of keysReq.result) tx.objectStore(store).delete(key);
    };
  }
  await wrapTx(tx);
}

export async function clearAll() {
  const db = await openDb();
  const tx = db.transaction(['visits', 'photos', 'audios', 'links'], 'readwrite');
  for (const store of ['visits', 'photos', 'audios', 'links']) tx.objectStore(store).clear();
  await wrapTx(tx);
}

export async function requestPersistence() {
  try {
    if (!navigator.storage?.persist) return 'unsupported';
    const already = await navigator.storage.persisted?.();
    if (already) return 'granted';
    return (await navigator.storage.persist()) ? 'granted' : 'denied';
  } catch {
    return 'error';
  }
}

export async function storageInfo() {
  try {
    const est = await navigator.storage?.estimate?.();
    return {
      usage: est?.usage ?? 0,
      quota: est?.quota ?? 0,
      persisted: (await navigator.storage?.persisted?.()) ?? false,
    };
  } catch {
    return { usage: 0, quota: 0, persisted: false };
  }
}
