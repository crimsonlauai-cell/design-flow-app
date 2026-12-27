import { CHECKLIST_TEMPLATES, entriesOf } from './checklistTemplates';

// ---------------------------------------------------------------------------
// BD design-submission checklists. One filled sheet per SUBMISSION, held under
// its package type — mirroring the workbook, which repeats the same page as
// "Page 2 (FD)", "(2)", "(3)"… once per submission.
//
// Only Foundation, Pile Cap and ELS have one. A submission of any other package
// gets no checklist at all.
//
// Filling rule (SCL, 2026-07-25): the FIRST checklist for a package type is
// blank and typed by hand. Every later submission of the SAME type starts as a
// copy of that type's most recently saved sheet, which the user then edits —
// in practice consecutive submissions differ only in the header, so copying is
// the honest default rather than a shortcut.
// ---------------------------------------------------------------------------

export const CHECKLIST_TYPES = Object.keys(CHECKLIST_TEMPLATES);

/** Does this package type carry a checklist at all? */
export function hasChecklist(pkgType) {
  return CHECKLIST_TYPES.includes(pkgType);
}

export const emptyChecklists = () => ({ sheets: {} });

/** Tolerate a partially-saved doc so a new package type never reads as broken. */
export function normalizeChecklists(saved) {
  if (!saved || typeof saved !== 'object') return emptyChecklists();
  return { ...saved, sheets: saved.sheets || {} };
}

const sheetsFor = (doc, pkgType) => doc?.sheets?.[pkgType] || {};

export function getSheet(doc, pkgType, submissionId) {
  return sheetsFor(doc, pkgType)[submissionId] || null;
}

/** Submissions of this type that already have a saved sheet, newest first. */
export function filledSubmissions(doc, pkgType) {
  return Object.entries(sheetsFor(doc, pkgType))
    .filter(([, s]) => s?.savedAt)
    .sort((a, b) => String(b[1].savedAt).localeCompare(String(a[1].savedAt)))
    .map(([id, s]) => ({ submissionId: id, ...s }));
}

/** The sheet a new one should be seeded from: the latest saved of the same type. */
export function previousSheet(doc, pkgType, exceptSubmissionId) {
  return filledSubmissions(doc, pkgType).find((s) => s.submissionId !== exceptSubmissionId) || null;
}

/**
 * Build the working sheet for a submission.
 *  - already saved  → that sheet, untouched
 *  - first of type  → blank, every entry unticked
 *  - later of type  → a copy of the previous sheet's answers, header reset to
 *                     this submission so the copy is never mistaken for it
 * @returns {{ ticks, texts, header, footer, copiedFrom }}
 */
export function buildSheet(doc, {
  pkgType,
  submissionId,
  submissionName,
  projectName,
  projectId,
  issueDate,
  signatories,
}) {
  const existing = getSheet(doc, pkgType, submissionId);
  if (existing) return { ...existing, copiedFrom: null };

  const prev = previousSheet(doc, pkgType, submissionId);
  const header = {
    projectName: projectName || '',
    projectId: projectId || '',
    date: issueDate || '',
    submissionLabel: `${pkgType} (${submissionName})`,
  };
  if (!prev) {
    return {
      ticks: {},
      texts: {},
      header,
      // Signatories follow from the project, so they start filled in.
      footer: {
        preparedBy: signatories?.preparedBy || '',
        checkedBy: signatories?.checkedBy || '',
        approvedBy: signatories?.approvedBy || '',
      },
      copiedFrom: null,
    };
  }
  return {
    ticks: { ...(prev.ticks || {}) },
    texts: { ...(prev.texts || {}) },
    header, // deliberately NOT copied — it names this submission
    footer: { ...(prev.footer || {}) },
    copiedFrom: { submissionId: prev.submissionId, label: prev.header?.submissionLabel || prev.submissionId },
  };
}

/** Write one submission's sheet back into the document. Pure. */
export function putSheet(doc, pkgType, submissionId, sheet) {
  const base = normalizeChecklists(doc);
  const { copiedFrom, ...clean } = sheet; // eslint-disable-line no-unused-vars
  return {
    ...base,
    sheets: {
      ...base.sheets,
      [pkgType]: {
        ...(base.sheets[pkgType] || {}),
        [submissionId]: { ...clean, savedAt: new Date().toISOString() },
      },
    },
  };
}

/**
 * Discard one submission's filled sheet so it rebuilds from the template.
 *
 * "Reset" rather than "delete": a checklist always exists for a submission that
 * warrants one, so the useful operation is to clear the answers, not to remove
 * the sheet from the world.
 */
export function dropSheet(doc, pkgType, submissionId) {
  const base = normalizeChecklists(doc);
  const forType = { ...(base.sheets[pkgType] || {}) };
  delete forType[submissionId];
  return { ...base, sheets: { ...base.sheets, [pkgType]: forType } };
}

/** How many entries are answered, for a progress read-out. */
export function completionOf(pkgType, sheet) {
  const entries = entriesOf(pkgType);
  const done = entries.filter((e) =>
    // An "Others" line has a box and a text field; either one answers it.
    !!sheet?.ticks?.[e.id] || (e.text && !!String(sheet?.texts?.[e.id] || '').trim())
  ).length;
  return { done, total: entries.length };
}
