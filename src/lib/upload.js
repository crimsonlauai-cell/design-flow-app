import { getStorage, downloadBase64 } from '../services/storage';
import { buildFileName, buildFolderPath } from './naming';

// ---------------------------------------------------------------------------
// Upload/download plumbing. Everything routes through the StorageProvider, so
// no component ever knows whether it is talking to the API (Nextcloud) or IndexedDB.
// ---------------------------------------------------------------------------

export function readFileAsBase64(file, onProgress) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    // Reading a large file is itself slow enough to look like a hang, so it
    // gets its own phase rather than being invisible before the bar appears.
    if (onProgress) reader.onprogress = (e) => {
      if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100));
    };
    reader.onload = (e) => resolve(String(e.target.result).split(',')[1]);
    reader.onerror = () => reject(reader.error || new Error('File read failed'));
    reader.readAsDataURL(file);
  });
}

/**
 * Name the file by convention, resolve its folder, and upload it.
 * @param {string} block  'draft' | 'submission' — picks the Draft* vs Sub* folder.
 * @returns {Promise<{fileName:string, fileUrl:string, originalName:string}>}
 */
export async function uploadDocument({ file, project, pkg, submission, stage, docType, version, block, onProgress }) {
  const fileName = buildFileName({
    project,
    pkg,
    submission,
    stage,
    docType,
    version,
    originalName: file.name,
  });
  const folderPath = buildFolderPath({ project, pkg, submission, stage, docType, block });
  // The FILE goes to the provider, not its base64: the API streams it straight
  // through to Nextcloud, so no file size has to fit in memory.
  const { fileUrl } = await getStorage().uploadDocument({
    file,
    fileName,
    mimeType: file.type || 'application/octet-stream',
    folderPath,
    onProgress: (pct, attempt, waitSecs, phase) =>
      onProgress?.({ phase: phase || (waitSecs ? 'waiting' : 'uploading'), pct, attempt, waitSecs }),
  });
  return { fileName, fileUrl, originalName: file.name };
}

/** True for files a browser tab can show itself (PDF). */
export function canPreview(fileName) {
  return /\.pdf$/i.test(String(fileName || '').split('?')[0]);
}

const isStoredFile = (ref) => String(ref).startsWith('/designapi/files?');

/**
 * Open a stored document for READING. A PDF opens in a new tab through our
 * own page (views/PdfTab), which shows the download's progress and then hands
 * over to the browser's viewer. Opened directly, a 30 MB scanned set showed
 * blank white pages until it had all arrived, and was taken for an empty file.
 * Anything a tab cannot show (Word, Excel, …) is downloaded instead.
 */
export function openDocument(ref, fileName) {
  if (!ref) return undefined;
  if (/^https?:\/\//i.test(ref)) {
    window.open(ref, '_blank', 'noopener');
    return undefined;
  }
  if (isStoredFile(ref) && canPreview(fileName || ref)) {
    // Some phones have no built-in PDF viewer to embed; let them handle the file.
    const url = navigator.pdfViewerEnabled === false
      ? ref
      : `${window.location.pathname}#/open?${new URLSearchParams({ file: ref, name: fileName || '' })}`;
    window.open(url, '_blank', 'noopener');
    return undefined;
  }
  return downloadDocument(ref, fileName);
}

/**
 * Pull a stored document back down as a browser download. `saveAs` names the
 * downloaded file — an email attachment goes back out under the name its
 * sender gave it, not the house-convention name it is stored under.
 */
export async function downloadDocument(ref, fallbackName, { saveAs } = {}) {
  const { base64, fileName, mimeType } = await getStorage().fetchDocument(ref);
  downloadBase64(base64, saveAs || fileName || fallbackName, mimeType);
}
