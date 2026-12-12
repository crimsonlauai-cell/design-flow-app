import { GoogleDriveProvider } from './GoogleDriveProvider';
import { LocalProvider } from './LocalProvider';
import { NextcloudProvider } from './NextcloudProvider';

// ---------------------------------------------------------------------------
// Storage factory. Selects the remote Drive provider when a GAS URL is
// configured, otherwise falls back to Local. A single instance is shared app-
// wide so the rest of the code never touches provider construction.
// ---------------------------------------------------------------------------

function isConfigured(url) {
  return !!url && !url.includes('YOUR_DEPLOYMENT_ID');
}

let _provider = null;

export function getStorage() {
  if (_provider) return _provider;

  const apiUrl = import.meta.env.VITE_GAS_API_URL;
  const rootFolderId = import.meta.env.VITE_DRIVE_ROOT_FOLDER_ID;

  // VITE_FILE_STORAGE=nextcloud sends new files to Nextcloud. Records that still
  // point at Google Drive keep opening, so nothing has to be migrated.
  const Remote = import.meta.env.VITE_FILE_STORAGE === 'nextcloud' ? NextcloudProvider : GoogleDriveProvider;

  _provider = isConfigured(apiUrl) ? new Remote({ apiUrl, rootFolderId }) : new LocalProvider();

  return _provider;
}

export function isLocalMode() {
  return !getStorage().isRemote;
}

/** Decode base64 content to raw bytes, for readers that parse in the browser. */
export function base64ToBytes(base64) {
  const bytes = atob(base64);
  const arr = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) arr[i] = bytes.charCodeAt(i);
  return arr;
}

// Convert base64 content into a browser download, provider-agnostic.
export function downloadBase64(base64, fileName, mimeType) {
  const arr = base64ToBytes(base64);
  const blob = new Blob([arr], { type: mimeType || 'application/octet-stream' });
  const blobUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = blobUrl;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(blobUrl);
}

export { StorageProvider } from './StorageProvider';
