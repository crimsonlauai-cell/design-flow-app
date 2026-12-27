import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.mjs?url';
import { generate, parseJson, modelAvailable } from './aiModel';
import { pageRaster, cropToBase64 } from './pdfImage';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

// ---------------------------------------------------------------------------
// Read a design report's COVER — page 1 — so the Outgoing Register can carry
// the reference number and title the document actually bears, instead of one
// derived from a naming convention that may not match what was issued.
//
// A cover is laid out in two ways at once, and the parser has to handle both:
//
//   * By SIZE. The site address is the largest text on the page; the report
//     title is the next size down; the amendment sits under it in parentheses.
//     Nothing labels them, so they are found by typography, not by keyword.
//   * By LABEL. "Date:", "Ref no.", "BD Ref. no." put their value on the line
//     BELOW; "Prepared by :", "Checked by :", "Approved by :" put it to the
//     RIGHT on the same line. Both forms appear on the same real cover.
//
// Unlike an A1 drawing, an A4 cover survives being sent to the model whole, so
// the scanned-cover fallback needs no crop search.
// ---------------------------------------------------------------------------

const LABELS = [
  [/^date\b/i, 'date'],
  [/^ref\.?\s*no\b/i, 'refNo'],
  // The in-house cover (P4143A) writes both of these in full, value on the same line.
  [/^report\s*ref(?:erence|\.)?\s*no\b/i, 'refNo'],
  [/^project\s*ref(?:erence|\.)?\s*no\b/i, 'projectRefNo'],
  [/^bd\s*ref\.?\s*no\b/i, 'bdRefNo'],
  [/^prepared\s*by\b/i, 'preparedBy'],
  [/^checked\s*by\b/i, 'checkedBy'],
  [/^(approved|endorsed)\s*by\b/i, 'approvedBy'],
];

/**
 * How close two items must be vertically to count as one line. Scaled by font
 * size because a SUPERSCRIPT sits above its baseline — with a flat 3pt, the
 * "st" of "1st Amendment" became its own line and the amendment read
 * "1 Amendment".
 */
const lineTolerance = (size) => Math.max(3, size * 0.5);
/** How far below a label its value may sit. */
const VALUE_DROP = 30;
/** How far a value may drift sideways and still belong to the label's column. */
const COLUMN_DRIFT = 40;

function linesOf(textContent, viewport) {
  const items = [];
  for (const it of textContent.items) {
    const str = (it.str || '').trim();
    if (!str) continue;
    const t = pdfjs.Util.transform(viewport.transform, it.transform);
    // Font size survives the transform as the vertical scale.
    const size = Math.hypot(t[2], t[3]);
    items.push({ str, x: t[4], y: t[5], w: it.width || 0, size });
  }

  const lines = [];
  for (const it of items.sort((a, b) => a.y - b.y)) {
    const line = lines.find((l) => Math.abs(l.y - it.y) < lineTolerance(Math.max(l.size, it.size)));
    if (line) {
      line.items.push(it);
      line.size = Math.max(line.size, it.size);
    } else {
      lines.push({ y: it.y, size: it.size, items: [it] });
    }
  }
  for (const l of lines) {
    l.items.sort((a, b) => a.x - b.x);
    // Superscripts run straight on ("1" + "st"); a real gap gets a space.
    l.text = l.items
      .reduce((acc, i, n) => {
        const prev = l.items[n - 1];
        const joined = prev && i.x - (prev.x + prev.w) < 1.5;
        return acc + (n === 0 || joined ? '' : ' ') + i.str;
      }, '')
      .replace(/\s+/g, ' ')
      .trim();
    l.x = l.items[0].x;
  }
  return lines.filter((l) => l.text);
}

/**
 * Value for one label: whatever follows it on the same line, else the line
 * below IN THE SAME COLUMN.
 *
 * The column part matters. A cover puts "BD Ref. no." on the left and
 * "Approved by : Ronnie TSE" on the right at the same height, so taking the
 * whole line below read the BD reference as
 * "BD 2-3/4157/75/2(S) Approved by : Ronnie TSE".
 */
function valueFor(line, label, lines, labelX) {
  const after = line.items.filter((i) => i.x > labelX + 1);
  const right = after
    .filter((i) => !label.test(i.str))
    .map((i) => i.str)
    .join(' ')
    .replace(/^[:\-\s]+/, '')
    .trim();
  // Only text in this label's own column counts as its value. The label's own
  // item is included: Word often writes "Report Reference No. P4143A-FD-01" as
  // a single run, so the value is inside it rather than beside it.
  const rightSameField = line.items
    .filter((i) => i.x >= labelX && i.x < labelX + 260)
    .map((i) => i.str)
    .join(' ')
    .replace(new RegExp(label.source, 'i'), '')
    .replace(/^[:.\-\s]+/, '')
    .trim();
  if (rightSameField) return rightSameField;
  if (right && after.length === 1) return right;

  const below = lines
    .filter((l) => l.y > line.y + 1 && l.y < line.y + VALUE_DROP)
    .sort((a, b) => a.y - b.y)
    .map((l) => l.items.filter((i) => Math.abs(i.x - labelX) < COLUMN_DRIFT))
    .find((cells) => cells.length);
  return below ? below.map((i) => i.str).join(' ').replace(/^[:\-\s]+/, '').trim() : '';
}

const LOT_LINE = /^(?:N\.?\s?K\.?\s?I\.?\s?L|K\.?\s?I\.?\s?L|I\.?\s?L|D\.?\s?D|S\.?\s?T\.?\s?T\.?\s?L)\.?\s*(?:No\.?\s*)?\d/i;
const MONTH_LINE = /^(?:\d{1,2}[\s-]+)?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[\s,.-]+\d{4}$/i;

/**
 * Page numbers, headers and footers are also text. Anything in the top or
 * bottom margin is ignored so a stray "1" cannot be mistaken for a heading.
 */
const inBody = (l, h) => l.y > h * 0.06 && l.y < h * 0.9;

function parseCover(lines, pageHeight) {
  const out = {
    site: '', title: '', submission: '',
    date: '', refNo: '', bdRefNo: '', projectRefNo: '',
    preparedBy: '', checkedBy: '', approvedBy: '',
  };

  const body = lines.filter((l) => inBody(l, pageHeight));

  // --- labelled fields -----------------------------------------------------
  // Scan ITEMS, not whole lines: one visual line can carry two fields side by
  // side, and anchoring on the line's start missed "Approved by :" entirely
  // because the BD reference sat to its left.
  const labelYs = [];
  for (const line of body) {
    for (let i = 0; i < line.items.length; i += 1) {
      const span = line.items.slice(i, i + 3).map((it) => it.str).join(' ');
      for (const [pattern, key] of LABELS) {
        if (out[key] || !pattern.test(span)) continue;
        out[key] = valueFor(line, pattern, body, line.items[i].x);
        labelYs.push(line.y);
        break;
      }
    }
  }
  // Everything above the first label is the heading area.
  const headingFloor = labelYs.length ? Math.min(...labelYs) : pageHeight;
  const heading = body.filter((l) => l.y < headingFloor - 3);

  if (heading.length) {
    // Largest type on the page = the site. Take the whole run at that size.
    const maxSize = Math.max(...heading.map((l) => l.size));
    const siteLines = heading.filter((l) => l.size >= maxSize - 0.6);
    out.site = siteLines.map((l) => l.text).join(' ').replace(/\s+,/g, ',').trim();

    // The title block is what follows the site, above the labels.
    const afterSite = Math.max(...siteLines.map((l) => l.y));
    const titleLines = heading.filter((l) => l.y > afterSite + 3);
    const parts = [];
    for (const l of titleLines) {
      const m = l.text.match(/^\((.+)\)$/);
      // "(1st Amendment)" on its own line names the submission, not the title.
      const issued = l.text.match(ISSUE_LINE);
      if (m) out.submission = m[1].trim();
      // "2026-11-24 (Rev.1)" is the issue, not part of the title.
      else if (issued) {
        out.date ||= issued[1];
        out.revision = issued[2] || '';
      }
      // The lot number closes the address block, so what came before it is the
      // client and the site — not the title. A big logo ("WSP") otherwise
      // passes for the site and pushes the whole address into the title.
      else if (LOT_LINE.test(l.text)) out.site = [out.site, ...parts.splice(0), l.text].join(' ').trim();
      // A bare "NOV-2026" is a date.
      else if (!MONTH_LINE.test(l.text)) parts.push(l.text.replace(/\s*[-–—]$/, ''));
    }
    out.title = parts.join(' — ').trim();
  }
  return out;
}

/** A date alone on its line, with or without the revision it carries. */
const ISSUE_LINE = /^(\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[/.]\d{1,2}[/.]\d{4})\s*(?:\(?\s*Rev(?:ision)?\.?\s*([A-Z0-9]{1,3})\s*\)?)?$/i;

const COVER_PROMPT = `This is the cover page of an engineering design report.
Read it and reply ONLY as JSON with these keys, using "" for anything not present:
{"site":"","title":"","submission":"","date":"","refNo":"","bdRefNo":"","preparedBy":"","checkedBy":"","approvedBy":""}
site = the project or building address. title = the report's title, without the amendment.
submission = the amendment or submission wording, e.g. "1st Amendment".
refNo = the report's own reference number. bdRefNo = the Buildings Department reference.
No explanation, JSON only.`;

async function visionCover(page, signal) {
  // Same rule as the drawing reader: take the image the PDF already holds
  // rather than repainting the page. Repainting a scanned page here hung for
  // over a minute — the identical trap, hit a second time in a second file.
  const raster = await pageRaster(page);
  let image;
  try {
    image = cropToBase64(raster, [0, 0, 1, 1], 1600, 0);
  } finally {
    raster.release();
  }

  const d = parseJson(await generate({
    prompt: COVER_PROMPT,
    images: [image],
    options: { num_predict: 300 },
    signal,
  }));
  if (!d) return null;
  const pick = (k) => String(d[k] || '').trim();
  return {
    site: pick('site'), title: pick('title'), submission: pick('submission'),
    date: pick('date'), refNo: pick('refNo'), bdRefNo: pick('bdRefNo'),
    preparedBy: pick('preparedBy'), checkedBy: pick('checkedBy'), approvedBy: pick('approvedBy'),
  };
}

/**
 * @param {Uint8Array|ArrayBuffer} data  the report PDF
 * @returns {Promise<{cover:Object|null, source:'text'|'vision'|null, modelMissing:boolean}>}
 */
export async function extractReportCover(data, { signal } = {}) {
  const pdf = await pdfjs.getDocument({ data, isEvalSupported: false }).promise;
  try {
    const page = await pdf.getPage(1);
    const viewport = page.getViewport({ scale: 1 });
    const lines = linesOf(await page.getTextContent(), viewport);

    if (lines.length > 3) {
      const cover = parseCover(lines, viewport.height);
      // A cover with neither a reference nor a title was not really read.
      if (cover.refNo || cover.title) return { cover, source: 'text', modelMissing: false };
    }

    if (!(await modelAvailable())) return { cover: null, source: null, modelMissing: true };
    const cover = await visionCover(page, signal);
    return { cover, source: cover ? 'vision' : null, modelMissing: false };
  } finally {
    pdf.destroy();
  }
}

export const __test = { parseCover, linesOf };
