import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.mjs?url';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

// ---------------------------------------------------------------------------
// Read a drawings PDF and pull the title-block fields the Outgoing Register
// needs — one PDF page = one drawing.
//
// CAD drawings are exported as VECTOR PDFs, so the title block is real text.
// Reading that text layer is instant, free and exact, which beats a vision
// model on every axis — measured on the real P4013 R1 set, the text layer got
// 6/6 sheets right while the local 12B vision model got 3/6. So the text layer
// is tried first and vision is only the fallback for image-only/scanned PDFs
// (see visionExtract).
//
// Coordinates are normalised into VIEWPORT space before anything is measured.
// Raw `getTextContent()` transforms are in PDF user space and ignore the page's
// /Rotate, so a sheet saved rotated (page 12 of the real ELS 4th Amendment set
// is /Rotate 270) reports its title-block labels side by side instead of
// stacked, and every value lookup misses. Running each item through the
// viewport transform makes all pages agree. In viewport space the origin is
// top-left and y grows DOWNWARD, so "below a label" means a LARGER y.
// ---------------------------------------------------------------------------

// The title block's labels, ordered top-to-bottom as they physically appear.
// Each value sits between its own label and the next label down the column.
const LABEL_ORDER = ['Project:', 'Drawing Type:', 'Drawing Title:', 'Drawing Number:', 'Revision Number:'];

const WANTED = {
  'Drawing Title:': 'drawingTitle',
  'Drawing Number:': 'drawingNo',
  'Revision Number:': 'revision',
};

/** How far right of a label's left edge its value may still sit. */
const COLUMN_WIDTH = 300;
/** Fallback box height for the last label, which has no "next label" below it. */
const LAST_BOX_HEIGHT = 70;
/** Two items within this many points of each other count as the same line. */
const LINE_TOLERANCE = 4;

function itemsOf(textContent, viewport) {
  const seen = new Set();
  const items = [];
  for (const it of textContent.items) {
    const str = (it.str || '').trim();
    if (!str) continue;
    // Map into viewport space so a rotated page reads like an upright one.
    const t = viewport ? pdfjs.Util.transform(viewport.transform, it.transform) : it.transform;
    const x = t[4];
    const y = t[5];
    // CAD exports frequently stamp the same string twice at the same spot,
    // which would otherwise read back as "FFDD--0044" once merged.
    const key = `${str}|${Math.round(x)}|${Math.round(y)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    items.push({ str, x, y, w: it.width || 0 });
  }
  return items;
}

/** Group items into visual lines (same y), each sorted left-to-right, top-down. */
function toLines(items) {
  const lines = [];
  for (const it of [...items].sort((a, b) => a.y - b.y)) {
    const line = lines.find((l) => Math.abs(l.y - it.y) < LINE_TOLERANCE);
    if (line) line.items.push(it);
    else lines.push({ y: it.y, items: [it] });
  }
  lines.forEach((l) => l.items.sort((a, b) => a.x - b.x));
  return lines;
}

const lineText = (line) => line.items.map((i) => i.str).join(' ');

/**
 * Locate each title-block label. A label may arrive as one text run or be split
 * across runs, so match against the whole joined line.
 * @returns {Object} label -> { x, y }
 */
function findLabels(lines) {
  const pos = {};
  for (const label of LABEL_ORDER) {
    for (const line of lines) {
      const text = lineText(line);
      if (!text.includes(label)) continue;
      // Anchor on the run that starts the label so x is the column's left edge.
      const head = label.split(' ')[0];
      const anchor = line.items.find((i) => i.str.startsWith(head)) || line.items[0];
      pos[label] = { x: anchor.x, y: line.y };
      break;
    }
  }
  return pos;
}

/** Pull one label's value: every line inside its box, joined top-to-bottom. */
function valueFor(label, labels, lines) {
  const self = labels[label];
  if (!self) return null;

  // The box ends at the next label below this one in the same column — which in
  // viewport space is the nearest one with a LARGER y.
  const below = LABEL_ORDER.slice(LABEL_ORDER.indexOf(label) + 1)
    .map((l) => labels[l])
    .filter((p) => p && p.y > self.y && Math.abs(p.x - self.x) < 30)
    .map((p) => p.y);
  const floor = below.length ? Math.min(...below) : self.y + LAST_BOX_HEIGHT;

  const text = lines
    .filter((l) => l.y > self.y + LINE_TOLERANCE && l.y < floor - LINE_TOLERANCE)
    .map((l) => ({
      y: l.y,
      text: l.items
        .filter((i) => i.x > self.x - 12 && i.x < self.x + COLUMN_WIDTH)
        .map((i) => i.str)
        .join(' '),
    }))
    .filter((l) => l.text.trim())
    .sort((a, b) => a.y - b.y)
    .map((l) => l.text.trim())
    .join(' ');

  return text.trim() || null;
}

/**
 * Extract one row per page from a drawings PDF.
 * @param {Uint8Array|ArrayBuffer} data  Raw PDF bytes.
 * @returns {Promise<Array<{page:number, drawingNo:string, drawingTitle:string, revision:string, needsReview:boolean}>>}
 */
export async function extractDrawings(data) {
  const pdf = await pdfjs.getDocument({ data, isEvalSupported: false }).promise;
  const rows = [];
  try {
    for (let n = 1; n <= pdf.numPages; n += 1) {
      const page = await pdf.getPage(n);
      // getViewport applies the page's /Rotate, which getTextContent does not.
      const viewport = page.getViewport({ scale: 1 });
      const lines = toLines(itemsOf(await page.getTextContent(), viewport));
      const labels = findLabels(lines);
      const row = { page: n };
      for (const [label, key] of Object.entries(WANTED)) {
        row[key] = valueFor(label, labels, lines) || '';
      }
      // A revision box is legitimately blank on a first issue; the register
      // writes "-" for that case.
      if (!row.revision) row.revision = '-';
      // Anything missing a number or title needs a human before it is saved.
      row.needsReview = !row.drawingNo || !row.drawingTitle;
      rows.push(row);
    }
  } finally {
    pdf.destroy();
  }
  return rows;
}

/** True when the PDF carries no usable text layer, so vision is required. */
export function needsVision(rows) {
  return rows.length > 0 && rows.every((r) => !r.drawingNo && !r.drawingTitle);
}

export const __test = { toLines, findLabels, valueFor, itemsOf };
