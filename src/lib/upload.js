import { getStorage, downloadBase64 } from '../services/storage';
import { isDirectUploadConfigured, getAccessToken, hasAccess } from '../services/storage/driveDirect';
import { buildFileName, buildFolderPath } from './naming';

// ---------------------------------------------------------------------------
// Upload/download plumbing. Everything routes through the StorageProvider, so
// no component ever knows whether it is talking to Drive, a DMS, or IndexedDB.
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// What this backend can actually carry.
//
// Measured against the live Apps Script deployment, upload time by file size:
//
//   100KB 4.2s · 500KB 5.1s · 1MB 5.4s · 2MB 6.9s
//   5MB 13.8s · 10MB 18.7s · 25MB 35.2s · 50MB — abandoned after 4 minutes
//
// So roughly 1.4 seconds per megabyte, and a wall not far above 25MB. The route
// is: read the whole file into memory, base64 it (+33%), and POST it in ONE
// request to Apps Script. A 500MB report becomes a 660MB string in the browser
// and a single request no Apps Script deployment will accept.
//
// Warning up front beats failing after twenty minutes. Carrying files of that
// size needs a different route entirely — the browser uploading straight to
// Drive with a resumable session — which is an architecture change, not a
// setting.
// ---------------------------------------------------------------------------

/** Above this, say it will be slow. */
const WARN_BYTES = 30 * 1024 * 1024;
/** Above this, nothing measured has ever completed. */
const REFUSE_BYTES = 100 * 1024 * 1024;

const mb = (b) => (b / 1048576).toFixed(0);

/** @returns {null | {level:'warn'|'refuse', en:string, zh:string}} */
export function checkUploadSize(file) {
  if (!file || file.size < WARN_BYTES) return null;
  const size = mb(file.size);
  if (file.size >= REFUSE_BYTES) {
    return {
      level: 'refuse',
      en: `${size}MB is too large for this backend to accept — uploads above about 25MB have not completed in testing. Split the document, or ask for the direct-to-Drive upload route.`,
      zh: `${size}MB 超出目前後端可承載的範圍：測試中超過約 25MB 便無法完成。請將文件分拆，或改用直接上傳至 Drive 的方式。`,
    };
  }
  return {
    level: 'warn',
    en: `${size}MB will take roughly ${Math.ceil((file.size / 1048576) * 1.4)} seconds and may not complete — this backend is reliable to about 25MB.`,
    zh: `${size}MB 預計需時約 ${Math.ceil((file.size / 1048576) * 1.4)} 秒，並有可能無法完成；此後端可靠上限約為 25MB。`,
  };
}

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
 * Name the file by convention, resolve its Drive folder, and upload it.
 * @param {string} block  'draft' | 'submission' — picks the Draft* vs Sub* folder.
 * @returns {Promise<{fileName:string, fileUrl:string, originalName:string}>}
 */
export async function uploadDocument({ file, project, pkg, submission, stage, docType, version, block, onProgress }) {
  // The size gate describes the Apps Script pipe, not Drive. Once the browser
  // uploads straight to Drive in chunks there is no whole-file-in-memory step
  // and no single giant request, so the limit simply does not apply.
  const storage = getStorage();
  // A provider can say it has no size ceiling (Nextcloud); otherwise the old rule applies.
  if (storage.limitsUploadSize ?? !isDirectUploadConfigured()) {
    const size = checkUploadSize(file);
    if (size?.level === 'refuse') throw new Error(size.en);
  }
  // Ask Google for the token FIRST, before reading anything or building any
  // paths. The consent popup may only open while the browser still considers
  // itself inside the click that started this — a couple of awaits beforehand
  // and it is blocked as an unsolicited popup, which is exactly what happened.
  if ((storage.needsGoogleSignIn ?? isDirectUploadConfigured()) && !hasAccess()) await getAccessToken();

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
  // The FILE goes to the provider, not its base64. Only the Apps Script path
  // needs the whole thing encoded in memory, and it is the one that has to pay
  // for that — the direct route streams the file in chunks.
  const { fileUrl } = await storage.uploadDocument({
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
  // A provider that can stream the file to disk itself (Nextcloud) skips the base64 copy.
  if (await getStorage().saveDocument?.(ref, fallbackName)) return;
  const { base64, fileName, mimeType } = await getStorage().fetchDocument(ref);
  downloadBase64(base64, fileName || fallbackName, mimeType);
}
