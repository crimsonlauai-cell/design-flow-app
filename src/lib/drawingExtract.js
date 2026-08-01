import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.mjs?url';
import { generate, parseJson, modelAvailable } from './localModel';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

// ---------------------------------------------------------------------------
// Read a drawings PDF and pull the title-block fields the Outgoing Register
// needs — one PDF page = one drawing.
//
// CAD drawings are usually exported as VECTOR PDFs, so the title block is real
// text: reading that text layer is instant, free and exact. But a sheet that
// came back from site as a SCAN has no text layer at all, and then the only way
// in is to look at the image — see the vision fallback further down.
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
async function readPageText(page, n) {
  // getViewport applies the page's /Rotate, which getTextContent does not.
  const viewport = page.getViewport({ scale: 1 });
  const lines = toLines(itemsOf(await page.getTextContent(), viewport));
  const labels = findLabels(lines);
  const row = { page: n };
  for (const [label, key] of Object.entries(WANTED)) {
    row[key] = valueFor(label, labels, lines) || '';
  }
  // A revision box is legitimately blank on a first issue; the register writes
  // "-" for that case.
  if (!row.revision) row.revision = '-';
  // Anything missing a number or title needs a human before it is saved.
  row.needsReview = !row.drawingNo || !row.drawingTitle;
  return row;
}

export async function extractDrawings(data) {
  const pdf = await pdfjs.getDocument({ data, isEvalSupported: false }).promise;
  const rows = [];
  try {
    for (let n = 1; n <= pdf.numPages; n += 1) {
      rows.push(await readPageText(await pdf.getPage(n), n));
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

// ---------------------------------------------------------------------------
// VISION FALLBACK — for scanned sheets, where there is no text layer at all.
//
// Measured on the real P4013 Foundation set, rasterised to imitate a scan:
//
//   whole sheet, 1400px wide ......... 3/9 fields
//   whole sheet, 2000px wide ......... 2/9
//   right-hand column ................ 5/9
//   right-hand column, lower half ... 32/33   <- what we actually send
//
// The lesson is that the crop, not the model, decides the outcome: an A1 sheet
// scaled to fit the model's input turns the title block into a smudge. The
// earlier finding that "the text layer beat the vision model 6/6 vs 3/6" was
// really a measurement of sending the whole sheet.
//
// WHERE the title block sits is not fixed. Usually it is a vertical strip down
// the right edge; on some landscape sheets it runs along the bottom instead.
// So the regions below are tried in order until one yields a plausible answer,
// and the region that worked is remembered for the remaining pages — a drawing
// set shares one template, so page 2 onwards normally costs a single call.
//
// WHICH WAY UP is not fixed either, and consecutive pages of one set can differ
// (SCL, 2026-08-01). Left uncorrected the damage is not a blank row: a sheet
// turned 90 or 180 makes the model refuse, and at 270 it answered
// "BD 34080822". So each angle is tried in turn as well, ordered by a cheap
// orientation hint. Measured on a four-page scan turned 0/90/180/270: all four
// pages located the block, upright pages read perfectly (3/3 agreement) while
// the two turned pages misread the sheet number and lost the revision —
// flagged, as designed, by a 2/3 agreement and the review marker. Sideways
// scans are therefore usable but genuinely less reliable, which is one more
// reason no vision row is ever presented as settled.
//
// Two things this deliberately does NOT do:
//
//   * Trust the model's own "found" flag on its own. Asked about a crop with no
//     title block in it, it sometimes invents a well-formed one ("TYP. 10",
//     "S-102"). Every answer therefore has to pass `plausibleNo`, and even that
//     is not proof.
//   * Present vision output as settled. Sampling the same legible crop three
//     times returned three different sheet numbers on one page (FD-08 / 0D-08 /
//     DF-08), so every vision-derived row is marked `needsReview` and carries
//     its agreement count. A fabricated drawing number must never reach an
//     ISO 9001 register unchallenged.
// ---------------------------------------------------------------------------

const REGIONS = [
  // [x0, y0, x1, y1] as fractions of the page.
  { name: 'right-lower', box: [0.68, 0.45, 1.0, 1.0] },
  { name: 'right-full', box: [0.7, 0.0, 1.0, 1.0] },
  { name: 'bottom-strip', box: [0.0, 0.8, 1.0, 1.0] },
  { name: 'bottom-right-wide', box: [0.4, 0.68, 1.0, 1.0] },
];

/** Render widths used across samples — a second opinion at a different scale. */
const SAMPLE_WIDTHS = [1400, 1200, 1700];

const VISION_PROMPT = `This image is part of a construction drawing sheet.
If it contains the drawing's TITLE BLOCK (the boxed panel listing Drawing Number, Drawing Title and Revision), read it.
Reply ONLY as JSON: {"found":true,"drawingNo":"","drawingTitle":"","revision":""}
If there is NO title block in this image, reply exactly: {"found":false}
Do not guess. No explanation, JSON only.`;

/**
 * Cheap gate against a confidently-wrong answer. A real sheet number has no
 * spaces and carries a digit; "TYP. 10" and "" — both observed inventions —
 * fail on that alone.
 */
function plausibleNo(s) {
  const v = String(s || '').trim();
  return v.length >= 2 && v.length <= 20 && !/\s/.test(v) && /\d/.test(v);
}

/**
 * Get the page as ONE bitmap that every candidate region and every re-sample
 * can then be cropped out of cheaply.
 *
 * A scanned page IS a single image, so the fast path lifts that image straight
 * out of the PDF instead of asking pdf.js to paint the page again. Measured on
 * a 150dpi A1 scan: pulling the embedded bitmap took 0.6s at its native
 * 4967x3509, while rendering the same page to a 4200px canvas had not finished
 * after 100 seconds. The first implementation did the latter — once per crop —
 * and was unusable.
 *
 * The slow path stays for a page that has neither text nor a single dominant
 * image (rare: a vector drawing with the title block converted to outlines).
 */
async function pageRaster(page) {
  try {
    const ops = await page.getOperatorList();
    let best = null;
    for (let i = 0; i < ops.fnArray.length; i += 1) {
      if (ops.fnArray[i] !== pdfjs.OPS.paintImageXObject) continue;
      const name = ops.argsArray[i][0];
      // eslint-disable-next-line no-await-in-loop
      const img = await new Promise((res) => {
        try {
          page.objs.get(name, res);
        } catch {
          res(null);
        }
      });
      const source = img?.bitmap;
      if (!source) continue;
      // A scan is occasionally split into strips; the title block lives on the
      // biggest piece, and picking the largest is the safest single guess.
      if (!best || img.width * img.height > best.width * best.height) {
        best = { source, width: img.width, height: img.height };
      }
    }
    if (best) return { ...best, release: () => {} };
  } catch {
    // Fall through to rasterising.
  }

  const base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: Math.min(2600, base.width * 2) / base.width });
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  const ctx = canvas.getContext('2d');
  // Keep transparent areas white rather than black.
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport }).promise;
  return {
    source: canvas,
    width: canvas.width,
    height: canvas.height,
    release: () => {
      canvas.width = canvas.height = 0;
    },
  };
}

/**
 * Where a region of the UPRIGHT sheet sits in a raster that still needs turning
 * `deg` clockwise to become upright. Lets us crop the small area and rotate
 * only that, instead of rotating a 17-megapixel page bitmap four times.
 */
function sourceBox(box, deg) {
  const [u0, v0, u1, v1] = box;
  switch (((deg % 360) + 360) % 360) {
    case 90:
      return [v0, 1 - u1, v1, 1 - u0];
    case 180:
      return [1 - u1, 1 - v1, 1 - u0, 1 - v0];
    case 270:
      return [1 - v1, u0, 1 - v0, u1];
    default:
      return box;
  }
}

/**
 * Cut one region out of the page bitmap and hand it over upright.
 *
 * Sheets are scanned at any angle, and consecutive pages of one set can differ
 * (SCL, 2026-08-01). Measured: with the sheet turned 90 or 180 the model simply
 * refuses, and at 270 it invented "BD 34080822" — so orientation is not
 * cosmetic, it decides whether the answer is right, absent, or fiction.
 */
function cropToBase64(raster, box, targetWidth, deg = 0) {
  const src = sourceBox(box, deg);
  const sx = Math.round(src[0] * raster.width);
  const sy = Math.round(src[1] * raster.height);
  const sw = Math.round((src[2] - src[0]) * raster.width);
  const sh = Math.round((src[3] - src[1]) * raster.height);

  const turned = deg === 90 || deg === 270;
  // After turning, the crop's width comes from sh.
  const outW = turned ? sh : sw;
  const outH = turned ? sw : sh;
  // Cap BOTH sides. A vision model bills by area, so a tall strip left
  // unconstrained on its long edge costs several times what the same title
  // block costs when it is the right way up — the difference between a few
  // seconds a page and a minute.
  const scale = Math.min(1, targetWidth / outW, (targetWidth * 1.4) / outH);

  const out = document.createElement('canvas');
  out.width = Math.round((turned ? sh : sw) * scale);
  out.height = Math.round((turned ? sw : sh) * scale);
  const ctx = out.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, out.width, out.height);

  ctx.translate(out.width / 2, out.height / 2);
  ctx.rotate((deg * Math.PI) / 180);
  const dw = sw * scale;
  const dh = sh * scale;
  ctx.drawImage(raster.source, sx, sy, sw, sh, -dw / 2, -dh / 2, dw, dh);

  // JPEG keeps the payload small; the title block is line art on white and
  // survives it, and a multi-megabyte base64 PNG per call is not worth it.
  const b64 = out.toDataURL('image/jpeg', 0.92).split(',')[1];
  out.width = out.height = 0;
  return b64;
}

const ORIENT_PROMPT = `This is a scanned engineering drawing sheet. It may have been scanned sideways or upside down.
Look at the printed TEXT on the sheet.
How many degrees CLOCKWISE must this image be rotated for the text to read normally, left to right?
Reply ONLY as JSON: {"rotate":0} or {"rotate":90} or {"rotate":180} or {"rotate":270}
No explanation, JSON only.`;

/**
 * A HINT at the page's orientation, never a decision.
 *
 * Measured 7/12 across three sheets at four angles: an upright sheet it calls
 * upright every time, but it tends to answer "90" for anything sideways and
 * often reads an upside-down sheet as upright. So the answer only reorders the
 * angles we try — the read and the plausibility gate still decide.
 */
async function orientationHint(raster, signal) {
  try {
    const image = cropToBase64(raster, [0, 0, 1, 1], 800, 0);
    const d = parseJson(await generate({
      prompt: ORIENT_PROMPT,
      images: [image],
      options: { num_predict: 30 },
      signal,
    }));
    const r = Number(d?.rotate);
    return [0, 90, 180, 270].includes(r) ? r : null;
  } catch {
    return null;
  }
}

/** Angles to try, most promising first. */
function angleOrder(hint, pdfRotate, remembered) {
  const order = [];
  const add = (a) => {
    const n = ((a % 360) + 360) % 360;
    if (!order.includes(n)) order.push(n);
  };
  if (remembered != null) add(remembered);
  // We take the page's embedded bitmap, which is in UNROTATED page space, while
  // /Rotate is what a viewer would apply clockwise to display it upright — so
  // the correction is +/Rotate, not its complement. (Getting this backwards is
  // easy: an early test scored the model wrong for answers that were right.)
  if (pdfRotate) add(pdfRotate);
  if (hint != null) {
    add(hint);
    // It confuses 90 with 270, and upside-down with upright — so pair each
    // guess with the angle it is most often mistaken for.
    add((hint + 180) % 360);
  }
  [0, 90, 180, 270].forEach(add);
  return order;
}

async function askRegion(raster, box, width, deg, signal) {
  const image = cropToBase64(raster, box, width, deg);
  const raw = await generate({
    prompt: VISION_PROMPT,
    images: [image],
    options: { num_predict: 150, temperature: 0.4 },
    signal,
  });
  const d = parseJson(raw);
  if (!d || d.found !== true) return null;
  const answer = {
    drawingNo: String(d.drawingNo || '').trim(),
    drawingTitle: String(d.drawingTitle || '').trim(),
    revision: String(d.revision || '').trim(),
  };
  if (!plausibleNo(answer.drawingNo) || !answer.drawingTitle) return null;
  return answer;
}

/**
 * Read one page's title block by sight. Samples the same region up to three
 * times at different render widths and takes the majority.
 * @returns {Promise<null|{drawingNo,drawingTitle,revision,region,agreement,samples}>}
 */
async function visionReadPage(page, { preferredRegion, preferredAngle, samples = 3, signal } = {}) {
  const regions = preferredRegion
    ? [preferredRegion, ...REGIONS.filter((r) => r.name !== preferredRegion.name)]
    : REGIONS;

  const raster = await pageRaster(page);
  try {
    const hint = await orientationHint(raster, signal);
    // page.rotate is what the PDF itself declares; a scan usually declares 0
    // and is turned anyway, which is why it is only one input among three.
    const angles = angleOrder(hint, page.rotate, preferredAngle);

    // Taking the first plausible answer is NOT good enough. Measured: a sheet
    // scanned 90 degrees over was read at angle 0 as "F103" — sideways text the
    // model half-recognised, plausible enough to pass the gate, so the search
    // stopped before ever trying the right way up. The remembered-angle
    // shortcut made it worse by putting the previous page's angle first, which
    // is exactly the case of pages that differ.
    //
    // So only a UNANIMOUS reading ends the search; anything less is kept as a
    // candidate while the other angles are tried, and the best agreement wins.
    let best = null;
    for (const deg of angles) {
      const hit = await voteOverRegions(raster, regions, samples, deg, signal);
      if (!hit) continue;
      if (hit.agreement === hit.samples) return { ...hit, angle: deg };
      if (!best || hit.agreement > best.agreement) best = { ...hit, angle: deg };
    }
    return best;
  } finally {
    raster.release();
  }
}

const LOCATE_PROMPT = `Does this image contain a construction drawing's TITLE BLOCK — a boxed panel of labelled fields such as Drawing Number, Drawing Title, Revision — with the text the right way up and readable?
Reply ONLY {"found":true} or {"found":false}. No explanation.`;

/** Width for the locate pass. Small on purpose: it only has to spot a panel. */
const LOCATE_WIDTH = 700;

/**
 * Cheap yes/no: is the title block in this crop, this way up?
 *
 * Searching with the full read cost 4.2s a call, and with four angles times
 * four regions that is over a minute per page before a single value is read.
 * Locating first at 700px and only then reading at full width keeps the common
 * case to a few seconds.
 */
async function locateRegion(raster, box, deg, signal) {
  try {
    const d = parseJson(await generate({
      prompt: LOCATE_PROMPT,
      images: [cropToBase64(raster, box, LOCATE_WIDTH, deg)],
      options: { num_predict: 20 },
      signal,
    }));
    return d?.found === true;
  } catch {
    return false;
  }
}

async function voteOverRegions(raster, ordered, samples, deg, signal) {
  for (const region of ordered) {
    // Locate cheaply, then read properly — and still throw the reading away if
    // it does not pass the plausibility gate.
    if (!(await locateRegion(raster, region.box, deg, signal))) continue;

    const first = await askRegion(raster, region.box, SAMPLE_WIDTHS[0], deg, signal);
    if (!first) continue; // looked right, read wrong — move on

    const votes = [first];
    for (let i = 1; i < samples; i += 1) {
      const next = await askRegion(
        raster, region.box, SAMPLE_WIDTHS[i % SAMPLE_WIDTHS.length], deg, signal
      );
      if (next) votes.push(next);
    }

    const tally = new Map();
    for (const v of votes) {
      const key = `${v.drawingNo} ${v.drawingTitle}`;
      tally.set(key, [(tally.get(key)?.[0] || 0) + 1, v]);
    }
    const [count, winner] = [...tally.values()].sort((a, b) => b[0] - a[0])[0];
    return { ...winner, region, agreement: count, samples: votes.length };
  }
  return null;
}

/**
 * One drawing set uses one title-block template, so a sheet number that does
 * not share the majority prefix is far more likely to be a misread than a real
 * outlier — `0D-08` among ten `FD-nn` was exactly that. Flag, never rewrite:
 * guessing a correction would be the same mistake in the other direction.
 */
function flagPrefixOutliers(rows) {
  const prefixOf = (s) => (String(s || '').match(/^[A-Za-z]+/) || [''])[0].toUpperCase();
  const counts = new Map();
  for (const r of rows) {
    const p = prefixOf(r.drawingNo);
    if (p) counts.set(p, (counts.get(p) || 0) + 1);
  }
  if (counts.size < 2) return;
  const [dominant, n] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  if (n < 2) return;
  for (const r of rows) {
    const p = prefixOf(r.drawingNo);
    if (p && p !== dominant) {
      r.needsReview = true;
      r.reviewReason = `Sheet number starts "${p}" while the rest of the set uses "${dominant}"`;
    }
  }
}

/**
 * Extract one row per page, reading the text layer first and falling back to
 * the model only for pages that have none (scans).
 *
 * @param {Uint8Array|ArrayBuffer} data
 * @param {{onProgress?:(msg:string)=>void, vision?:boolean, signal?:AbortSignal}} opts
 * @returns {Promise<{rows:Array, usedVision:boolean, modelMissing:boolean}>}
 */
export async function extractDrawingsSmart(data, { onProgress, vision = true, signal } = {}) {
  // ONE document for both passes. pdf.js transfers the buffer to its worker and
  // DETACHES it, so opening a second document from the same bytes throws
  // "ArrayBuffer is already detached" — which is exactly what a scanned PDF hit.
  const pdf = await pdfjs.getDocument({ data, isEvalSupported: false }).promise;
  const rows = [];
  let preferredRegion = null;
  // Sheets in one set usually share a template AND a scanning angle, so trying
  // last page's winner first normally collapses the search to a single call —
  // but SCL warns consecutive pages can differ, so it is a hint, not a lock.
  let preferredAngle = null;
  let usedVision = false;
  let modelMissing = false;

  try {
    for (let n = 1; n <= pdf.numPages; n += 1) {
      rows.push(await readPageText(await pdf.getPage(n), n));
    }

    const blank = rows.filter((r) => !r.drawingNo && !r.drawingTitle);
    if (!vision || !blank.length) {
      flagPrefixOutliers(rows);
      return { rows, usedVision: false, modelMissing: false };
    }

    if (!(await modelAvailable())) {
      return { rows, usedVision: false, modelMissing: true };
    }
    usedVision = true;

    for (let i = 0; i < blank.length; i += 1) {
      const row = blank[i];
      onProgress?.(`Reading sheet ${i + 1} of ${blank.length} by sight — page ${row.page}`);
      const page = await pdf.getPage(row.page);
      let hit = null;
      try {
        hit = await visionReadPage(page, { preferredRegion, preferredAngle, signal });
      } catch (e) {
        row.reviewReason = `Could not be read: ${e.message}`;
      }
      if (hit) {
        preferredRegion = hit.region;
        preferredAngle = hit.angle;
        row.drawingNo = hit.drawingNo;
        row.drawingTitle = hit.drawingTitle;
        row.revision = hit.revision || '-';
        row.source = 'vision';
        row.angle = hit.angle;
        row.agreement = `${hit.agreement}/${hit.samples}`;
        // Read by sight, so a human confirms before this reaches a register.
        row.needsReview = true;
        row.reviewReason =
          hit.agreement === hit.samples
            ? 'Read from the image — please confirm against the sheet'
            : `Read from the image, and the reading was unstable (${hit.agreement}/${hit.samples}) — check carefully`;
      } else {
        row.needsReview = true;
        row.reviewReason = row.reviewReason || 'No title block could be found on this page';
      }
    }
  } finally {
    pdf.destroy();
  }

  flagPrefixOutliers(rows);
  return { rows, usedVision, modelMissing };
}

export const __test = { toLines, findLabels, valueFor, itemsOf, plausibleNo, flagPrefixOutliers, REGIONS };
