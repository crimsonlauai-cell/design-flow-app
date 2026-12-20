import { StorageProvider } from './StorageProvider';

// ---------------------------------------------------------------------------
// LocalProvider — offline / no-backend fallback. Files go to IndexedDB, state
// documents go to localStorage. Lets the whole app run before the GAS URL and
// Drive root ID are configured, then swaps out transparently.
// ---------------------------------------------------------------------------

const DB_NAME = 'DesignFlowDB';
const STORE = 'files';
const STATE_PREFIX = 'design_flow_state_';

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = (e) => resolve(e.target.result);
    req.onerror = (e) => reject(e.target.error);
  });
}

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = (e) => resolve(String(e.target.result).split(',')[1]);
    r.onerror = () => reject(r.error || new Error('File read failed'));
    r.readAsDataURL(file);
  });
}

export class LocalProvider extends StorageProvider {
  get name() {
    return 'Local';
  }

  get isRemote() {
    return false;
  }

  async uploadDocument({ file, base64, fileName, mimeType, folderPath = [], onProgress }) {
    // The provider now receives the File and encodes it itself; `base64` stays
    // accepted so nothing that still passes it breaks.
    if (!base64 && file) base64 = await fileToBase64(file);
    onProgress?.(100, 1); // local writes are instant; report done so callers behave alike
    const db = await openDB();
    const id = `local://${folderPath.join('/')}/${Date.now()}_${fileName}`;
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put({ id, base64, mimeType, fileName });
      tx.oncomplete = () => resolve();
      tx.onerror = (e) => reject(e.target.error);
    });
    return { fileUrl: id, fileId: id };
  }

  async fetchDocument(ref) {
    const db = await openDB();
    const rec = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly');
      const r = tx.objectStore(STORE).get(ref);
      r.onsuccess = () => resolve(r.result);
      r.onerror = (e) => reject(e.target.error);
    });
    if (!rec) throw new Error('Local file record not found');
    return { base64: rec.base64, fileName: rec.fileName, mimeType: rec.mimeType };
  }

  async saveState(key, stateData) {
    try {
      localStorage.setItem(STATE_PREFIX + key, JSON.stringify(stateData));
    } catch (e) {
      // Quota exceeded — strip inline base64 blobs and retry.
      const stripped = JSON.parse(JSON.stringify(stateData));
      if (Array.isArray(stripped.records)) {
        stripped.records = stripped.records.map((r) => {
          const copy = { ...r };
          if (copy.fileUrl && copy.fileUrl.startsWith('data:')) copy.fileUrl = '#';
          return copy;
        });
      }
      localStorage.setItem(STATE_PREFIX + key, JSON.stringify(stripped));
    }
    return { status: 'success' };
  }

  /** Batch read, for API parity with the remote provider. IndexedDB is local,
   * so there is nothing to save by batching — the loop is the honest
   * implementation, not a placeholder. */
  async loadStates(keys) {
    const out = {};
    await Promise.all(
      [...new Set(keys.filter(Boolean))].map(async (k) => {
        const v = await this.loadState(k);
        if (v != null) out[k] = v;
      })
    );
    return out;
  }

  async deleteDocument(ref) {
    if (!String(ref || '').startsWith('local://')) return;
    const db = await openDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).delete(ref);
      tx.oncomplete = () => resolve();
      tx.onerror = (e) => reject(e.target.error);
    });
  }

  async deleteState(key) {
    localStorage.removeItem(STATE_PREFIX + key);
  }

  async loadState(key) {
    const raw = localStorage.getItem(STATE_PREFIX + key);
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }
}
