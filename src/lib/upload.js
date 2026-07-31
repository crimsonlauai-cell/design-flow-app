import { getStorage, downloadBase64 } from '../services/storage';
import { buildFileName, buildFolderPath } from './naming';

// ---------------------------------------------------------------------------
// Upload/download plumbing. Everything routes through the StorageProvider, so
// no component ever knows whether it is talking to Drive, a DMS, or IndexedDB.
// ---------------------------------------------------------------------------

export function readFileAsBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => resolve(String(e.target.result).split(',')[1]);
    reader.onerror = () => reject(reader.error || new Error('File read failed'));
    reader.readAsDataURL(file);
  });
}

/**
 * Name the file by convention, resolve its Drive folder, and upload it.
 * @param {string} block  'draft' | 'submission' — picks the Draft* vs Sub* folder.
 * @returns {Promise<{fileName:string, fileUrl:string, originalName:string}>}
 */
export async function uploadDocument({ file, project, pkg, submission, stage, docType, version, block }) {
  const base64 = await readFileAsBase64(file);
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
  const { fileUrl } = await getStorage().uploadDocument({
    base64,
    fileName,
    mimeType: file.type || 'application/octet-stream',
    folderPath,
  });
  return { fileName, fileUrl, originalName: file.name };
}

/** Pull a stored document back down as a browser download. */
export async function downloadDocument(ref, fallbackName) {
  const { base64, fileName, mimeType } = await getStorage().fetchDocument(ref);
  downloadBase64(base64, fileName || fallbackName, mimeType);
}
