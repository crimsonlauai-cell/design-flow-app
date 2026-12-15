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

/** Pull a stored document back down as a browser download. */
export async function downloadDocument(ref, fallbackName) {
  const { base64, fileName, mimeType } = await getStorage().fetchDocument(ref);
  downloadBase64(base64, fileName || fallbackName, mimeType);
}
