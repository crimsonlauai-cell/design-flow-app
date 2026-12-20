import { PACKAGE_TYPES, DOC_TYPES } from './schema';
import { splitIssueDate, sortDrawingRows, findRow, makeDrawingRow } from './outgoingRegister';

// ---------------------------------------------------------------------------
// The Approval Register: what the authority decided, per package, per submission.
//
// Same matrix shape as the Outgoing Register — one COLUMN per decision, one ROW
// per drawing, the revision in each cell — and the same accumulation rules (a
// cell is filled only for drawings actually in that decision; the letter is
// copied from the sheet, never computed). See models/outgoingRegister.
//
// Three deliberate differences:
//   1. No Report sheet. An approval covers drawings and letters, not reports.
//   2. Two FIXED rows sit ABOVE the drawing rows — Approval Letter and
//      Disapproval Letter — held outside `rows` so they can never be deleted or
//      reordered.
//   3. Every cell that stands for a file carries that file's link, so the record
//      opens the actual letter or drawing set.
// ---------------------------------------------------------------------------

/** The two fixed rows, in the order they must appear. */
export const LETTER_ROWS = [
  { key: 'approvalLetter', label: 'Approval Letter', docType: DOC_TYPES.APPROVAL_LETTER },
  { key: 'disapprovalLetter', label: 'Disapproval Letter', docType: DOC_TYPES.DISAPPROVAL_LETTER },
];

/** Only these outcomes are recorded; a withdrawal is not an authority decision. */
export const RECORDED_OUTCOMES = ['Approved', 'Disapproval'];

export const OUTCOME_LETTER = {
  Approved: 'approvalLetter',
  Disapproval: 'disapprovalLetter',
};

export function sheetTitle(packageName) {
  return `APPROVAL RECORD (${String(packageName || '').toUpperCase()})`;
}

let seq = 0;
const mkId = (p) => {
  seq += 1;
  return `${p}-${Date.now().toString(36)}-${seq}`;
};

export const emptySheet = () => ({ issues: [], letters: {}, rows: [] });

export function emptyRecord() {
  const sheets = {};
  PACKAGE_TYPES.forEach((t) => {
    sheets[t] = emptySheet();
  });
  return { sheets };
}

/**
 * Decisions recorded before the AR-nn scheme carry a register-style number
 * (F1, E1…). Renumber them on load so a sheet never mixes the two conventions.
 */
function migrateDecisionNos(sheet) {
  let n = 0;
  return {
    ...sheet,
    issues: (sheet.issues || []).map((i) => {
      n += 1;
      return /^AR-\d+$/i.test(String(i.no))
        ? i
        : { ...i, no: `${DECISION_PREFIX}-${String(n).padStart(2, '0')}` };
    }),
  };
}

/** Tolerate a partially-saved doc so a new package never reads as broken. */
export function normalizeRecord(saved) {
  const base = emptyRecord();
  if (!saved || !saved.sheets) return base;
  Object.keys(base.sheets).forEach((k) => {
    if (saved.sheets[k]) base.sheets[k] = migrateDecisionNos({ ...emptySheet(), ...saved.sheets[k] });
  });
  Object.entries(saved.sheets).forEach(([k, s]) => {
    if (!base.sheets[k]) base.sheets[k] = migrateDecisionNos({ ...emptySheet(), ...s });
  });
  return { ...saved, sheets: base.sheets };
}

/**
 * Decision numbers are AR-01, AR-02 … deliberately unlike the Outgoing
 * Register's F1 / E1 / R1: the two documents sat side by side using the same
 * shape of number, which read as if they referred to the same issue. "AR" says
 * Approval Register at a glance and can never be mistaken for a register issue.
 */
export const DECISION_PREFIX = 'AR';

export function nextIssueNo(sheet) {
  const used = (sheet?.issues || [])
    .map((i) => (String(i.no).match(/^AR-(\d+)$/i) || [])[1])
    .filter(Boolean)
    .map(Number);
  const n = (used.length ? Math.max(...used) : 0) + 1;
  return `${DECISION_PREFIX}-${String(n).padStart(2, '0')}`;
}

/**
 * One decision column. `file` is the approved-drawings set the revisions were
 * read from, so the Issue No. can open it.
 */
export function makeIssue({ no, date, outcome, source, file }) {
  return {
    id: mkId('apv'),
    no,
    date: date || '',
    ...splitIssueDate(date),
    outcome: outcome || '',
    source: source || null,
    fileUrl: file?.fileUrl || '',
    fileName: file?.fileName || '',
  };
}

/**
 * Apply one authority decision to a package sheet.
 * @param {Object}   opts
 * @param {string}   opts.outcome  'Approved' | 'Disapproval'
 * @param {Object}   opts.letter   { fileUrl, fileName, date } — the decision letter
 * @param {Object}   opts.file     { fileUrl, fileName } — approved drawings set
 * @param {Array}    opts.entries  [{ drawingNo, drawingTitle, revision }]
 * @returns {Object} a new sheet — pure, never mutates
 */
export function applyDecision(sheet, sheetKey, { date, outcome, source, file, letter, entries = [] }) {
  const base = sheet || emptySheet();

  // One submission gets ONE decision. The record is generated again every time
  // an outcome document is saved — the letter and the stamped drawings usually
  // arrive separately — so re-running it must UPDATE that submission's column,
  // never append a second identical one.
  const existing = source?.submissionId
    ? (base.issues || []).find(
        (i) => i.source?.submissionId === source.submissionId && i.source?.packageId === source.packageId
      )
    : null;

  const issue = existing
    ? { ...existing, ...makeIssue({ no: existing.no, date, outcome, source, file }), id: existing.id }
    : makeIssue({ no: nextIssueNo(base), date, outcome, source, file });

  let rows = [...(base.rows || [])];

  // Re-running a decision restates it, so clear this column before rewriting it —
  // otherwise a drawing dropped from a corrected set would linger.
  if (existing) {
    rows = rows
      .map((r) => {
        const cells = { ...r.cells };
        delete cells[issue.id];
        const files = { ...(r.files || {}) };
        delete files[issue.id];
        return { ...r, cells, files };
      })
      .filter((r) => Object.keys(r.cells).length > 0);
  }

  entries.forEach((e) => {
    const rev = (e.revision || '').trim() || '-';
    const row = findRow({ rows }, e.drawingNo);
    // `file`: this drawing's own one-page PDF cut from the approved set.
    if (row) {
      rows[rows.indexOf(row)] = {
        ...row,
        cells: { ...row.cells, [issue.id]: rev },
        files: { ...(row.files || {}), ...(e.file ? { [issue.id]: e.file } : {}) },
      };
    } else {
      const made = makeDrawingRow({ drawingNo: e.drawingNo, drawingTitle: e.drawingTitle });
      made.cells[issue.id] = rev;
      if (e.file) made.files[issue.id] = e.file;
      rows.push(made);
    }
  });
  rows = sortDrawingRows(rows);

  // Mark the letter row that matches this outcome, carrying its file link.
  const letters = { ...(base.letters || {}) };
  const letterKey = OUTCOME_LETTER[outcome];
  if (letterKey) {
    letters[letterKey] = {
      ...(letters[letterKey] || {}),
      [issue.id]: {
        mark: letter?.mark || '✓',
        date: letter?.date || date || '',
        fileUrl: letter?.fileUrl || '',
        fileName: letter?.fileName || '',
      },
    };
  }

  const issues = existing
    ? (base.issues || []).map((i) => (i.id === issue.id ? issue : i))
    : [...(base.issues || []), issue];

  return { ...base, issues, letters, rows };
}

/** Remove a decision column and everything that referenced it. */
export function removeIssue(sheet, issueId) {
  const letters = {};
  Object.entries(sheet.letters || {}).forEach(([k, byIssue]) => {
    const rest = { ...byIssue };
    delete rest[issueId];
    letters[k] = rest;
  });
  return {
    ...sheet,
    issues: (sheet.issues || []).filter((i) => i.id !== issueId),
    letters,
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
