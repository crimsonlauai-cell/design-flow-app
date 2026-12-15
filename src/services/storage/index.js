import { ApiProvider } from './ApiProvider';
import { LocalProvider } from './LocalProvider';

// ---------------------------------------------------------------------------
// Storage factory. The Design Flow API (MySQL + Nextcloud) unless the build
// explicitly asks for browser-only Local mode (VITE_STORAGE_MODE=local). A
// single instance is shared app-wide so nothing else constructs a provider.
// ---------------------------------------------------------------------------

let _provider = null;

export function getStorage() {
  if (_provider) return _provider;
  _provider = import.meta.env.VITE_STORAGE_MODE === 'local' ? new LocalProvider() : new ApiProvider();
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
