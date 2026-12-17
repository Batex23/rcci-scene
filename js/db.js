// Stockage local (IndexedDB) : projets, rapports, images.
// Tout reste dans le navigateur de l'enquêteur : aucune donnée n'est envoyée sur Internet.
const DB_NAME = 'rcci-scene';
const DB_VERSION = 2;
let dbPromise = null;

function open() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('projects')) db.createObjectStore('projects', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('reports')) db.createObjectStore('reports', { keyPath: 'projectId' });
      if (!db.objectStoreNames.contains('blobs')) db.createObjectStore('blobs', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('versions')) db.createObjectStore('versions', { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

async function tx(store, mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    let result;
    Promise.resolve(fn(s)).then(r => { result = r; });
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}
const reqP = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

export const db = {
  async get(store, key) { return tx(store, 'readonly', s => reqP(s.get(key))); },
  async put(store, value) { return tx(store, 'readwrite', s => reqP(s.put(value))); },
  async del(store, key) { return tx(store, 'readwrite', s => reqP(s.delete(key))); },
  async all(store) { return tx(store, 'readonly', s => reqP(s.getAll())); },
};

// --- Images (blobs) ---------------------------------------------------------
const urlCache = new Map();
export async function putBlob(blob, id = uid('b')) {
  await db.put('blobs', { id, blob, type: blob.type, size: blob.size });
  return id;
}
export async function getBlob(id) {
  const r = await db.get('blobs', id);
  return r ? r.blob : null;
}
export async function blobURL(id) {
  if (!id) return null;
  if (urlCache.has(id)) return urlCache.get(id);
  const b = await getBlob(id);
  if (!b) return null;
  const u = URL.createObjectURL(b);
  urlCache.set(id, u);
  return u;
}
export async function delBlob(id) {
  if (urlCache.has(id)) { URL.revokeObjectURL(urlCache.get(id)); urlCache.delete(id); }
  return db.del('blobs', id);
}

export function uid(p = 'x') {
  return p + '_' + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
}

// Réduit une image trop grande (les GPU acceptent rarement plus de 8192 px)
export async function downscaleImage(file, maxW = 8192, quality = 0.9) {
  const bmp = await createImageBitmap(file);
  if (bmp.width <= maxW) { bmp.close?.(); return file; }
  const k = maxW / bmp.width;
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close?.();
  return new Promise(res => c.toBlob(res, 'image/jpeg', quality));
}

export function dataURLtoBlob(dataURL) {
  const [head, b64] = dataURL.split(',');
  const mime = head.match(/:(.*?);/)[1];
  const bin = atob(b64);
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return new Blob([u8], { type: mime });
}

// Canal de synchronisation entre la fenêtre de modélisation et la fenêtre du rapport
export const channel = ('BroadcastChannel' in window) ? new BroadcastChannel('rcci-scene') : { postMessage() {}, addEventListener() {} };
