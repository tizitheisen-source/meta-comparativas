// Zero-dependency IndexedDB key-value store for large persistent datasets
// (Base compartida, OSFA, DADSE, COTIZADOR, Marcas, equivalencias y reglas).
// Evita el límite de ~5 MB de localStorage y evita pérdidas silenciosas al recargar o republicar.

const DB_NAME = 'meta_comparativas_db';
const DB_VERSION = 1;
const STORE_NAME = 'kv';

let dbPromise: Promise<IDBDatabase | null> | null = null;
let writeQueue: Promise<void> = Promise.resolve();

function isIndexedDbAvailable(): boolean {
  return typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined';
}

function openDatabase(): Promise<IDBDatabase | null> {
  if (!isIndexedDbAvailable()) return Promise.resolve(null);
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const request = window.indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };

      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        resolve(db);
      };

      request.onerror = () => {
        console.error('[persistentStore] No se pudo abrir IndexedDB:', request.error);
        resolve(null);
      };

      request.onblocked = () => {
        console.warn('[persistentStore] Apertura de IndexedDB bloqueada por otra pestaña.');
      };
    } catch (err) {
      console.error('[persistentStore] Error abriendo IndexedDB:', err);
      resolve(null);
    }
  });

  return dbPromise;
}

export async function idbGet<T>(key: string): Promise<T | undefined> {
  const db = await openDatabase();
  if (!db) return undefined;

  return new Promise<T | undefined>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(key);
      req.onsuccess = () => resolve(req.result as T | undefined);
      req.onerror = () => {
        console.error(`[persistentStore] Error leyendo "${key}":`, req.error);
        resolve(undefined);
      };
    } catch (err) {
      console.error(`[persistentStore] Excepción leyendo "${key}":`, err);
      resolve(undefined);
    }
  });
}

export async function idbGetMany(keys: string[]): Promise<Record<string, unknown>> {
  const db = await openDatabase();
  if (!db || keys.length === 0) return {};

  return new Promise<Record<string, unknown>>((resolve) => {
    const out: Record<string, unknown> = {};
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      for (const key of keys) {
        const req = store.get(key);
        req.onsuccess = () => {
          if (req.result !== undefined) {
            out[key] = req.result;
          }
        };
        req.onerror = () => {
          console.error(`[persistentStore] Error leyendo "${key}":`, req.error);
        };
      }
      tx.oncomplete = () => resolve(out);
      tx.onerror = () => resolve(out);
      tx.onabort = () => resolve(out);
    } catch (err) {
      console.error('[persistentStore] Excepción en lectura múltiple:', err);
      resolve(out);
    }
  });
}

function enqueueWrite(fn: () => Promise<void>): Promise<void> {
  writeQueue = writeQueue.then(fn, fn).catch((err) => {
    console.error('[persistentStore] Error en cola de escritura:', err);
  });
  return writeQueue;
}

export function idbSetMany(entries: Array<[string, unknown]>): Promise<void> {
  return enqueueWrite(async () => {
    const db = await openDatabase();
    if (!db || entries.length === 0) return;

    await new Promise<void>((resolve, reject) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        for (const [key, value] of entries) {
          store.put(value, key);
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => {
          console.error('[persistentStore] Error en transacción de escritura:', tx.error);
          reject(tx.error);
        };
        tx.onabort = () => {
          console.error('[persistentStore] Transacción de escritura abortada:', tx.error);
          reject(tx.error);
        };
      } catch (err) {
        console.error('[persistentStore] Excepción guardando datos:', err);
        reject(err);
      }
    });
  });
}

export function idbSet(key: string, value: unknown): Promise<void> {
  return idbSetMany([[key, value]]);
}

export function idbDelete(key: string): Promise<void> {
  return enqueueWrite(async () => {
    const db = await openDatabase();
    if (!db) return;

    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).delete(key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      } catch {
        resolve();
      }
    });
  });
}

export async function requestPersistentStorage(): Promise<void> {
  try {
    if (
      typeof navigator !== 'undefined' &&
      navigator.storage &&
      typeof navigator.storage.persist === 'function'
    ) {
      const already = await navigator.storage.persisted?.();
      if (!already) {
        await navigator.storage.persist();
      }
    }
  } catch {
    // Best-effort; ignore if unsupported by browser context
  }
}

export function flushPersistentWrites(): Promise<void> {
  return writeQueue;
}
