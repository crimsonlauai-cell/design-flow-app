import axios from 'axios';
import { StorageProvider } from './StorageProvider';

// ---------------------------------------------------------------------------
// GoogleDriveProvider — dev backend via a Google Apps Script Web App.
// Uses the proven patterns from the legacy project: text/plain POST to dodge
// the CORS preflight, base64 up, base64-blob down, and getOrCreateFolder path
// building on the GAS side.
// ---------------------------------------------------------------------------

// POST as text/plain so the browser skips the OPTIONS preflight GAS can't answer.
function postGAS(url, data) {
  return axios.post(url, JSON.stringify(data), {
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
  });
}

export class GoogleDriveProvider extends StorageProvider {
  constructor({ apiUrl, rootFolderId }) {
    super();
    this.apiUrl = apiUrl;
    this.rootFolderId = rootFolderId || '';
  }

  get name() {
    return 'Google Drive';
  }

  get isRemote() {
    return true;
  }

  async uploadDocument({ base64, fileName, mimeType, folderPath = [] }) {
    const res = await postGAS(this.apiUrl, {
      type: 'upload',
      rootFolderId: this.rootFolderId,
      folderPath, // GAS getOrCreateFolder walks this under the root
      fileName,
      mimeType,
      fileBase64: base64,
    });
    if (res.data?.status === 'success' && res.data.fileUrl) {
      return { fileUrl: res.data.fileUrl, fileId: res.data.fileId };
    }
    throw new Error(res.data?.message || 'Drive upload failed');
  }

  async fetchDocument(ref) {
    // ref may be a full Drive URL or a bare id.
    const idMatch = ref.match(/\/d\/([a-zA-Z0-9_-]+)/);
    const fileId = idMatch ? idMatch[1] : ref;
    const res = await axios.get(this.apiUrl, { params: { action: 'getFile', fileId } });
    if (res.data?.status === 'success') {
      return {
        base64: res.data.base64Content,
        fileName: res.data.fileName,
        mimeType: res.data.mimeType,
      };
    }
    throw new Error(res.data?.message || 'Drive fetch failed');
  }

  async saveState(key, stateData) {
    const res = await postGAS(this.apiUrl, { action: 'saveState', key, stateData });
    if (res.data?.status === 'success') return res.data;
    throw new Error(res.data?.message || 'saveState failed');
  }

  async loadState(key) {
    const res = await axios.get(this.apiUrl, { params: { action: 'getState', key } });
    if (res.data?.status === 'success' && res.data.stateData) return res.data.stateData;
    return null;
  }
}
