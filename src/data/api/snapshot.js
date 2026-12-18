// One versioned copy of the map data on the phone (IndexedDB), so the app opens offline.
// The version is nav_settings.updated_at, which the admin's Publish button bumps. Every successful online
// load replaces the copy; offline, boot() opens from it. No large files here: the 3D models and textures
// are cached by the service worker (vite-plugin-pwa).
const DB = 'navispace', STORE = 'snapshot', KEY = 'layout';

function open() {
  return new Promise((res, rej) => {
    if (typeof indexedDB === 'undefined') { rej(new Error('no IndexedDB')); return; }
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

export async function loadSnapshot() {
  try {
    const db = await open();
    return await new Promise((res) => {
      const q = db.transaction(STORE, 'readonly').objectStore(STORE).get(KEY);
      q.onsuccess = () => res(q.result || null);
      q.onerror = () => res(null);
    });
  } catch { return null; }
}

export async function saveSnapshot(data) {
  try {
    const db = await open();
    const version = data?.settings?.updated_at || null;
    await new Promise((res) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put({ version, savedAt: new Date().toISOString(), data }, KEY);
      tx.oncomplete = res; tx.onerror = res;
    });
    // Ask the browser to keep our storage (best effort; iPhone may still clear it after weeks unused).
    navigator.storage?.persist?.().catch(() => {});
    return version;
  } catch { return null; }
}
