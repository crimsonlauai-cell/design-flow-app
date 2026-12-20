// ---------------------------------------------------------------------------
// One drawing, one file (SCL, 2026-12-21).
//
// An issued or approved drawing set is a single PDF of many sheets. To open or
// share ONE drawing, each register row gets its own one-page PDF, cut from the
// set at the page the drawing reader found it on, and stored beside the set:
//
//   …/<the set's folder>/Register F3/P4013_FD-01_Rev E_(F3).pdf
//   …/<the set's folder>/Register Approved 2026-03-15/P4013_FD-01_Rev E_(Approved 2026-03-15).pdf
//
// Drawings only — reports, letters and incoming material are never split.
// Splitting happens when the register is SAVED, never before (save gate).
// ---------------------------------------------------------------------------

import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream, decodePDFRawStream } from 'pdf-lib';
import { getStorage } from '../services/storage';

/** The folder segments a stored file sits in, from its API fileUrl. */
export function folderOfFileUrl(fileUrl) {
  try {
    const path = JSON.parse(new URL(fileUrl, window.location.origin).searchParams.get('path') || '[]');
    return path.slice(0, -1);
  } catch {
    return [];
  }
}

/** Characters a file name cannot carry (FD/01 → FD-01). */
const safe = (s) =>
  String(s || '')
    .replace(/[\\/:*?"<>|]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * P4013_FD-01_Rev E_(F3).pdf — or, with no revision letter ("-"),
 * P4013_FD-08A_(F1).pdf.
 */
export function singleDrawingName({ projectId, drawingNo, revision, tag }) {
  const rev = String(revision || '').trim();
  const revPart = rev && rev !== '-' ? `_Rev ${safe(rev)}` : '';
  return `${safe(projectId)}_${safe(drawingNo)}${revPart}_(${safe(tag)}).pdf`;
}

/** The page's content stream(s), decoded to text. */
function contentText(doc, page) {
  const contents = page.node.Contents();
  if (!contents) return '';
  const parts = contents instanceof PDFArray ? contents.asArray().map((r) => doc.context.lookup(r)) : [contents];
  const dec = new TextDecoder('latin1');
  return parts
    .map((st) => {
      try {
        return st instanceof PDFRawStream ? dec.decode(decodePDFRawStream(st).decode()) : dec.decode(st.getContents());
      } catch {
        return '';
      }
    })
    .join('\n');
}

/**
 * Give the page its own resource dictionary holding ONLY the images, forms
 * and fonts its content stream actually uses.
 *
 * CAD plotters often hang every sheet's images off ONE resource dictionary
 * shared by all pages. Copied as it is, each "one-page" PDF carried the whole
 * set — the first P4013 run cut 15 MB single drawings from a 15 MB, 14-page set.
 * Only this page's own dictionary is replaced; the shared one is untouched.
 */
function pruneResources(doc, page) {
  const res = page.node.Resources();
  if (!(res instanceof PDFDict)) return;
  const text = contentText(doc, page);
  const names = (re) => new Set([...text.matchAll(re)].map((m) => m[1]));
  const keep = {
    XObject: names(/\/([^\s/<>[\]()]+)\s+Do\b/g), // /Im3 Do
    Font: names(/\/([^\s/<>[\]()]+)\s+[-\d.]+\s+Tf\b/g), // /F1 12 Tf
  };
  const own = res.clone();
  for (const [kind, names] of Object.entries(keep)) {
    const dict = res.lookupMaybe(PDFName.of(kind), PDFDict);
    if (!dict) continue;
    const slim = doc.context.obj({});
    for (const [key, value] of dict.entries()) {
      if (names.has(key.decodeText())) slim.set(key, value);
    }
    own.set(PDFName.of(kind), slim);
  }
  page.node.set(PDFName.of('Resources'), own);
}

/**
 * Take off what points at OTHER pages of the set: link annotations (whose
 * /Dest names another page) and article beads. Copying follows every
 * reference, so one link to page 2 drags in page 2 and everything on it —
 * on the P4013 sets this, not the images, is what made every single drawing
 * as big as the whole set. Plotter-made sheet-to-sheet links are of no use
 * in a one-page PDF.
 */
function dropCrossPageLinks(page) {
  page.node.delete(PDFName.of('Annots'));
  page.node.delete(PDFName.of('B'));
}

/** Open a drawing set for extractPage. */
export const loadDrawingSet = (bytes) => PDFDocument.load(bytes, { ignoreEncryption: true });

/** One page (1-based) of a PDF, as a new one-page PDF. */
export async function extractPage(source, pageNumber) {
  const n = Number(pageNumber);
  if (!(n >= 1) || n > source.getPageCount()) throw new Error(`Page ${pageNumber} is not in the drawing set`);
  const sourcePage = source.getPage(n - 1);
  pruneResources(source, sourcePage);
  dropCrossPageLinks(sourcePage);
  const out = await PDFDocument.create();
  const [page] = await out.copyPages(source, [n - 1]);
  out.addPage(page);
  return out.save();
}

/**
 * Cut and upload one PDF per drawing.
 *
 * @param {object} o
 * @param {Uint8Array} o.bytes        the whole drawing set
 * @param {string} o.setFileUrl       where the set is stored (its folder is reused)
 * @param {string} o.projectId
 * @param {string} o.tag              "F3" or "Approved 2026-03-15" — folder and name suffix
 * @param {Array<{drawingNo, revision, page}>} o.entries  rows without a page are skipped
 * @param {(done:number,total:number)=>void} [o.onProgress]
 * @returns {Promise<{files: Map<string,{fileUrl,fileName,page}>, uploaded: string[]}>}
 *   files keyed by drawing number; `uploaded` lists every fileUrl made, so a
 *   caller whose later save fails can take them all back.
 * @throws after deleting whatever it had already uploaded
 */
export async function splitDrawingSet({ bytes, setFileUrl, projectId, tag, entries, onProgress }) {
  const todo = entries.filter((e) => e.drawingNo && Number(e.page) >= 1);
  const files = new Map();
  const uploaded = [];
  if (!todo.length) return { files, uploaded };

  const source = await loadDrawingSet(bytes);
  const folderPath = [...folderOfFileUrl(setFileUrl), safe(`Register ${tag}`)];
  const storage = getStorage();
  const used = new Set();

  try {
    for (let i = 0; i < todo.length; i += 1) {
      const e = todo[i];
      // eslint-disable-next-line no-await-in-loop
      const page = await extractPage(source, e.page);
      let fileName = singleDrawingName({ projectId, drawingNo: e.drawingNo, revision: e.revision, tag });
      // Two rows naming the same drawing in one set: keep both, distinctly.
      for (let k = 2; used.has(fileName); k += 1) fileName = fileName.replace(/(\(\d+\))?\.pdf$/, `(${k}).pdf`);
      used.add(fileName);
      // eslint-disable-next-line no-await-in-loop
      const { fileUrl } = await storage.uploadDocument({
        file: new File([page], fileName, { type: 'application/pdf' }),
        fileName,
        mimeType: 'application/pdf',
        folderPath,
      });
      uploaded.push(fileUrl);
      files.set(e.drawingNo, { fileUrl, fileName, page: Number(e.page) });
      onProgress?.(i + 1, todo.length);
    }
  } catch (err) {
    await Promise.all(uploaded.map((u) => storage.deleteDocument(u).catch(() => {})));
    throw new Error(`Could not split the drawing set: ${err.message}`);
  }
  return { files, uploaded };
}

/** Every single-drawing file a register points at (row.files of every sheet). */
export function singleDrawingUrls(register) {
  const urls = new Set();
  for (const sheet of Object.values(register?.sheets || {})) {
    for (const row of sheet?.rows || []) {
      for (const f of Object.values(row.files || {})) if (f?.fileUrl) urls.add(f.fileUrl);
    }
  }
  return urls;
}

/** Delete the single-drawing files `before` had and `after` no longer has. */
export async function deleteOrphanedSingles(before, after) {
  const keep = singleDrawingUrls(after);
  const gone = [...singleDrawingUrls(before)].filter((u) => !keep.has(u));
  await Promise.all(gone.map((u) => getStorage().deleteDocument(u).catch(() => {})));
  return gone.length;
}
