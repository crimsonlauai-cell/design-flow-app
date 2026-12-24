import { PACKAGE_TYPES } from './schema';

// ---------------------------------------------------------------------------
// The Outgoing Register, modelled on the controlled Excel workbook
// (Resource/Audit Doc/Outgoing Register …xlsx) and on how it has actually been
// filled in by hand across ~8 issues per package.
//
// The workbook is a MATRIX, not a flat list:
//   • one COLUMN per outgoing issue, carrying its Issue No. and Year/Month/Day
//   • one ROW per report / drawing
//   • each cell = the revision that row went out at in that issue
//
// Rules read off the hand-filled sheets, which this module reproduces:
//   1. A cell is filled ONLY for drawings actually in that issue. Blank means
//      the drawing was not part of that submission — FD-03 runs A·BCD·EF, with
//      gaps at F2 and F6.
//   2. The letter is whatever the drawing's own title block says. It is NEVER
//      computed: FD-02 goes A, B, … D, skipping C, because revision C never
//      went out. Deriving the next letter would silently invent history.
//   3. "-" means the drawing carries no revision letter at all — a brand-new
//      sheet (FD-08A at F1) or a tender-base set (every TB-* row).
//   4. Rows are ordered naturally by drawing number, with the whole TB-* tender
//      base series kept together after the live drawings.
//   5. The Report sheet does not accumulate revisions: every submission adds one
//      new row, numbered <ProjectNo>-<pkg abbrev>-<NN>.
//
// A sheet's issue number is NOT the submission's version number — both look
// like R1/F1 but they are independent sequences.
// ---------------------------------------------------------------------------

export const REPORT_SHEET = 'report';

/** Issue-number prefix per sheet, taken verbatim from the sample workbook. */
export const ISSUE_PREFIX = {
  [REPORT_SHEET]: 'R',
  Foundation: 'F',
  'Pile Cap': 'PC',
  ELS: 'E',
  'Steel Platform': 'S',
  'Contractor Shed': 'CS',
  Hoarding: 'H',
  Others: 'O',
};

/** Abbreviation used in Report reference numbers, e.g. P4013-FD-01. */
export const PACKAGE_ABBREV = {
  Foundation: 'FD',
  'Pile Cap': 'PC',
  ELS: 'ELS',
  'Steel Platform': 'TSP',
  'Contractor Shed': 'CS',
  Hoarding: 'HD',
  Others: 'OTH',
};

/**
 * Report titles as written by hand, minus the trailing "(<submission name>)"
 * which is appended from the submission itself.
 */
export const REPORT_TITLE_BASE = {
  Foundation: 'Design Submission of Foundation Works (LDBP)',
  'Pile Cap': 'Design Submission of Pile Cap Construction',
  ELS: 'Design Report for Proposed ELS Work',
  'Steel Platform': 'Structural Design Report for Temporary Steel Platform',
  'Contractor Shed': 'Design Submission of Contractor Shed',
  Hoarding: 'Design Submission of Hoarding Works',
};

export function sheetTitle(sheetKey, packageName) {
  if (sheetKey === REPORT_SHEET) return 'OUTGOING REPORT REGISTER';
  return `OUTGOING DRAWING REGISTER (${(packageName || sheetKey).toUpperCase()})`;
}

export function prefixFor(sheetKey) {
  return ISSUE_PREFIX[sheetKey] || ISSUE_PREFIX.Others;
}

export function abbrevFor(sheetKey, packageName) {
  if (PACKAGE_ABBREV[sheetKey]) return PACKAGE_ABBREV[sheetKey];
  // Custom 'Others' package: initials of its name, e.g. "Temporary Access Road" → TAR.
  const initials = String(packageName || sheetKey)
    .split(/\s+/)
    .map((w) => w[0])
    .join('')
    .toUpperCase();
  return initials.slice(0, 4) || 'OTH';
}

/** The report title for a submission, matching the hand-written convention. */
export function reportTitleFor(sheetKey, packageName, submissionName) {
  const base = REPORT_TITLE_BASE[sheetKey] || `Design Submission of ${packageName || sheetKey}`;
  return submissionName ? `${base} (${submissionName})` : base;
}

let seq = 0;
const mkId = (p) => {
  seq += 1;
  return `${p}-${Date.now().toString(36)}-${seq}`;
};

export const emptySheet = () => ({ issues: [], rows: [] });

export function emptyRegister() {
  const sheets = { [REPORT_SHEET]: emptySheet() };
  PACKAGE_TYPES.forEach((t) => {
    sheets[t] = emptySheet();
  });
  return { sheets };
}

/** Tolerate a partially-saved doc so a new package type never reads as broken. */
export function normalizeRegister(saved) {
  const base = emptyRegister();
  if (!saved || !saved.sheets) return base;
  Object.keys(base.sheets).forEach((k) => {
    const s = saved.sheets[k];
    if (s) base.sheets[k] = { ...emptySheet(), ...s };
  });
  Object.entries(saved.sheets).forEach(([k, s]) => {
    if (!base.sheets[k]) base.sheets[k] = { ...emptySheet(), ...s };
  });
  return { ...saved, sheets: base.sheets };
}

export function nextIssueNo(sheet, sheetKey) {
  const prefix = prefixFor(sheetKey);
  const used = (sheet?.issues || [])
    .map((i) => parseInt(String(i.no).replace(/^\D+/, ''), 10))
    .filter((n) => !Number.isNaN(n));
  return `${prefix}${(used.length ? Math.max(...used) : 0) + 1}`;
}

/** Split an ISO date into the Year/Month/Day header rows the workbook uses. */
export function splitIssueDate(iso) {
  const [y, m, d] = String(iso || '').split('-');
  if (!y) return { year: '', month: '', day: '' };
  return { year: y.slice(2), month: String(Number(m)), day: String(Number(d)) };
}

/** `file` links the issue column to the drawings PDF it was read from. */
export function makeIssue({ no, date, source, file }) {
  return {
    id: mkId('iss'),
    no,
    date: date || '',
    ...splitIssueDate(date),
    source: source || null,
    fileUrl: file?.fileUrl || '',
    fileName: file?.fileName || '',
  };
}

/**
 * A drawing row. `files[issueId]` is that drawing's own one-page PDF in that
 * issue ({ fileUrl, fileName, page }), cut from the issued set (lib/drawingSplit).
 * A row added by hand, or a drawing the reader found no page for, has none.
 */
export function makeDrawingRow({ drawingNo, drawingTitle }) {
  return { id: mkId('row'), drawingNo: drawingNo || '', title: drawingTitle || '', cells: {}, files: {} };
}

export function makeReportRow({ refNo, title }) {
  return { id: mkId('row'), refNo: refNo || '', title: title || '', cells: {} };
}

// ----- Row identity & ordering ---------------------------------------------

const norm = (s) => String(s || '').replace(/[\s-]/g, '').toUpperCase();

const isTenderBase = (no) => /^TB[\s-]/i.test(String(no || '').trim());

/**
 * Natural comparison so FD-2 < FD-10 and FD-08 < FD-08A, matching the hand-kept
 * row order rather than a plain string sort.
 */
function naturalCompare(a, b) {
  const chunk = (s) => String(s || '').match(/\d+|\D+/g) || [];
  const A = chunk(a);
  const B = chunk(b);
  for (let i = 0; i < Math.max(A.length, B.length); i += 1) {
    const x = A[i];
    const y = B[i];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    const nx = parseInt(x, 10);
    const ny = parseInt(y, 10);
    if (!Number.isNaN(nx) && !Number.isNaN(ny)) {
      if (nx !== ny) return nx - ny;
    } else if (x !== y) {
      return x.toUpperCase() < y.toUpperCase() ? -1 : 1;
    }
  }
  return 0;
}

/** Live drawings first in natural order, then the tender-base series together. */
export function sortDrawingRows(rows) {
  return [...rows].sort((a, b) => {
    const ta = isTenderBase(a.drawingNo);
    const tb = isTenderBase(b.drawingNo);
    if (ta !== tb) return ta ? 1 : -1;
    return naturalCompare(a.drawingNo, b.drawingNo);
  });
}

/**
 * Match an incoming drawing to an existing row. Sheets in the wild are not
 * consistent about the hyphen — the real P4013 set writes both "FD02" and
 * "FD-03" — so identity ignores hyphens and case.
 */
export function findRow(sheet, drawingNo) {
  const key = norm(drawingNo);
  if (!key) return null;
  return (sheet.rows || []).find((r) => norm(r.drawingNo) === key) || null;
}

/** Next Report reference number for a package, e.g. P4013-FD-03. */
export function nextReportRefNo(reportSheet, projectId, abbrev) {
  const re = new RegExp(`^${projectId}-${abbrev}-(\\d+)$`, 'i');
  const used = (reportSheet?.rows || [])
    .map((r) => (String(r.refNo || '').match(re) || [])[1])
    .filter(Boolean)
    .map(Number);
  const n = (used.length ? Math.max(...used) : 0) + 1;
  return `${projectId}-${abbrev}-${String(n).padStart(2, '0')}`;
}

// ----- Applying an issue ----------------------------------------------------

/**
 * Apply one issue to a drawings sheet: add the issue column, then write each
 * drawing's revision into its row, creating rows new to the register. Existing
 * titles are left alone — the register's title is the controlled one.
 * Pure: returns a new sheet.
 * @param {Array<{drawingNo:string, drawingTitle:string, revision:string}>} entries
 */
/**
 * Undo one issue: drop its column and every revision recorded under it.
 *
 * A row left with no revisions at all is dropped too — a drawing only ever
 * appeared in the register because some issue sent it out, so once that issue
 * is gone the row is asserting nothing.
 */
export function removeIssue(sheet, issueId) {
  if (!sheet) return sheet;
  return {
    ...sheet,
    issues: (sheet.issues || []).filter((i) => i.id !== issueId),
    rows: (sheet.rows || [])
      .map((r) => {
        const cells = { ...r.cells };
        delete cells[issueId];
        const files = { ...(r.files || {}) };
        delete files[issueId]; // the file itself goes when the register is saved
        return { ...r, cells, files };
      })
      .filter((r) => Object.keys(r.cells).length > 0),
  };
}

/** Write one issue's revisions (and single-drawing files) into the rows. */
function writeDrawingEntries(rows, issueId, entries) {
  const out = [...rows];
  entries.forEach((e) => {
    const rev = (e.revision || '').trim() || '-';
    const existing = findRow({ rows: out }, e.drawingNo);
    if (existing) {
      const i = out.indexOf(existing);
      out[i] = {
        ...existing,
        cells: { ...existing.cells, [issueId]: rev },
        files: { ...(existing.files || {}), ...(e.file ? { [issueId]: e.file } : {}) },
      };
    } else {
      const row = makeDrawingRow({ drawingNo: e.drawingNo, drawingTitle: e.drawingTitle });
      row.cells[issueId] = rev;
      if (e.file) row.files[issueId] = e.file;
      out.push(row);
    }
  });
  return sortDrawingRows(out);
}

/** Clear one issue's column, dropping rows it leaves empty. */
function clearColumn(rows, issueId) {
  return (rows || [])
    .map((r) => {
      const cells = { ...r.cells };
      delete cells[issueId];
      const files = { ...(r.files || {}) };
      delete files[issueId];
      return { ...r, cells, files };
    })
    .filter((r) => Object.keys(r.cells).length > 0);
}

/**
 * Bring over the signatures stored since this copy of the register was read,
 * so saving an older copy cannot erase what somebody signed in the meantime.
 */
export function carrySignatures(local, stored) {
  const sheets = {};
  Object.entries(local.sheets || {}).forEach(([key, sheet]) => {
    const theirs = stored?.sheets?.[key]?.issues || [];
    sheets[key] = {
      ...sheet,
      issues: (sheet.issues || []).map((i) => {
        const match = theirs.find((x) => x.id === i.id);
        return match ? { ...i, signatures: match.signatures || {} } : i;
      }),
    };
  });
  return { ...local, sheets, signatureLog: stored?.signatureLog || local.signatureLog || [] };
}

export function applyIssue(sheet, sheetKey, { date, source, file, entries }) {
  const base = sheet || emptySheet();
  const issue = makeIssue({ no: nextIssueNo(base, sheetKey), date, source, file });
  const rows = writeDrawingEntries(base.rows || [], issue.id, entries);
  return { ...base, issues: [...(base.issues || []), issue], rows };
}

/**
 * The issues on a sheet that came from one submission. A submission can go
 * out more than once, so this may be several (SCL, 2026-12-23).
 */
export function issuesForSubmission(sheet, packageId, submissionId) {
  return (sheet?.issues || []).filter(
    (i) => i.source?.submissionId === submissionId && i.source?.packageId === packageId
  );
}

/**
 * Restate an existing issue instead of adding one: same column, same issue
 * number, with the new date, file and revisions. Its old single-drawing files
 * are no longer referenced and go when the register is saved.
 */
export function replaceIssue(sheet, issueId, { date, source, file, entries }) {
  const base = sheet || emptySheet();
  const old = (base.issues || []).find((i) => i.id === issueId);
  if (!old) throw new Error('The issue to overwrite is no longer in the register');
  const issue = { ...old, ...makeIssue({ no: old.no, date, source, file }), id: old.id };
  const rows = writeDrawingEntries(clearColumn(base.rows, issueId), issueId, entries);
  return { ...base, issues: base.issues.map((i) => (i.id === issueId ? issue : i)), rows };
}

/** As replaceIssue, for the Report sheet (one row per report). */
export function replaceReportIssue(sheet, issueId, { date, source, file, entries }) {
  const base = sheet || emptySheet();
  const old = (base.issues || []).find((i) => i.id === issueId);
  if (!old) throw new Error('The report issue to overwrite is no longer in the register');
  const issue = { ...old, ...makeIssue({ no: old.no, date, source, file }), id: old.id };
  const rows = clearColumn(base.rows, issueId);
  entries.forEach((e) => {
    const row = makeReportRow({ refNo: e.refNo, title: e.title });
    row.cells[issueId] = (e.revision || '').trim() || '-';
    rows.push(row);
  });
  return { ...base, issues: base.issues.map((i) => (i.id === issueId ? issue : i)), rows };
}

/**
 * The Report sheet gains one row per submission — it never accumulates
 * revisions the way a drawing does.
 */
export function applyReportIssue(sheet, { date, source, file, entries }) {
  const base = sheet || emptySheet();
  const issue = makeIssue({ no: nextIssueNo(base, REPORT_SHEET), date, source, file });
  const rows = [...(base.rows || [])];
  entries.forEach((e) => {
    const row = makeReportRow({ refNo: e.refNo, title: e.title });
    row.cells[issue.id] = (e.revision || '').trim() || '-';
    rows.push(row);
  });
  return { ...base, issues: [...(base.issues || []), issue], rows };
}
