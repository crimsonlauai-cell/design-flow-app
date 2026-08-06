import { RECORD_TYPES } from './schema';

// ---------------------------------------------------------------------------
// Design Quality Plan, Design Change page — "Page 2 / 3 / 4" in the workbook,
// one printed page per PACKAGE but repeated once per SUBMISSION (Page 2, 2A,
// 2B, 2tb…). It answers WHY a submission happened: what changed, and what
// instruction or incoming material drove it.
//
// Only Foundation, Pile Cap and ELS have one, matching the workbook's three
// sections. Everything auto-fills that can:
//   • the change rows seed from that submission's Stage 1 incoming materials,
//     each keeping a link to the actual file
//   • the drawings / calculation issue numbers resolve against the Outgoing
//     Register, and link to the issued files
//
// The workbook's "Internal Approval (Design Output)" stamp-off block is
// deliberately NOT modelled — SCL confirmed 2026-07-25 it is obsolete.
// ---------------------------------------------------------------------------

/**
 * Section letter and title per package, verbatim from the workbook.
 *
 * The workbook's fixed page numbers (Foundation = "Page 2 of 4") are NOT kept:
 * they only worked when each package had exactly one sheet. A project with
 * several Foundation amendments would print several "Page 2 of 4", which is
 * meaningless. The section letter identifies the package; the page number is
 * computed when the document is assembled — see assemblePlan().
 */
export const DESIGN_CHANGE_SECTIONS = {
  Foundation: { letter: 'A', title: 'Piling' },
  'Pile Cap': { letter: 'B', title: 'Pile Cap' },
  ELS: { letter: 'C', title: 'ELS' },
};

/** "Design Verification and Review" items — each is a Yes / No answer. */
export const VERIFICATION_ITEMS = {
  Foundation: [
    'Site investigation report review',
    'Site environmental evaluation review',
    'Applicable statutory and regulatory review',
    'Approx. founding level review',
    'Design and execute piling to foundation review',
    'Design calculation comply to specifications',
    'Cost estimating review',
    'Design drawing review',
  ],
  'Pile Cap': [
    'Site investigation report review',
    'Site environmental evaluation review',
    'Applicable statutory and regulatory review',
    'Approx. formation level review',
    'Pile head details review',
    'Design calculation comply to specifications',
    'Cost estimating review',
    'Design drawing review',
  ],
  ELS: [
    'Site Investigation Report Review',
    'Site Environmental Evaluation Review',
    'Applicable statutory and regulatory review',
    'Site Excavation Monitoring',
    'Design and execute planking / sheet pile review',
    'Design calculation comply to specifications',
    'Cost estimating review',
    'Design drawing review',
    'Construction procedure review',
  ],
};

export const DESIGN_CHANGE_PACKAGES = Object.keys(DESIGN_CHANGE_SECTIONS);

export function hasDesignChange(pkgType) {
  return DESIGN_CHANGE_PACKAGES.includes(pkgType);
}

/**
 * The Design Quality Plan as it will actually print, in order:
 *   Cover · Scope of Design · one Design Change sheet per submission
 * Page numbers are assigned here, so "Page 3 of 7" is true no matter how many
 * amendments a package has.
 *
 * @param {Array} packages    the project's packages
 * @param {Object} submissions  packageId -> submission[]
 * @returns {Array<{key,kind,label,pkg,submission,pageNo,pageTotal}>}
 */
export function assemblePlan(packages = [], submissions = {}) {
  const sheets = [
    { key: 'cover', kind: 'cover', label: 'Cover' },
    { key: 'scope', kind: 'scope', label: 'Scope of Design' },
  ];
  // Section order (A, B, C) rather than however the packages were added.
  const ordered = DESIGN_CHANGE_PACKAGES.map((t) => packages.find((p) => p.type === t)).filter(Boolean);
  ordered.forEach((pkg) => {
    (submissions[pkg.id] || []).forEach((sub) => {
      sheets.push({
        key: `dc:${pkg.type}:${sub.id}`,
        kind: 'change',
        label: `${DESIGN_CHANGE_SECTIONS[pkg.type].letter} · ${pkg.name} — ${sub.name}`,
        pkg,
        submission: sub,
      });
    });
  });
  return sheets.map((s, i) => ({ ...s, pageNo: i + 1, pageTotal: sheets.length }));
}

let seq = 0;
const mkId = (p) => {
  seq += 1;
  return `${p}-${Date.now().toString(36)}-${seq}`;
};

export const emptyDesignChanges = () => ({ sheets: {} });

export function normalizeDesignChanges(saved) {
  if (!saved || typeof saved !== 'object') return emptyDesignChanges();
  return { ...saved, sheets: saved.sheets || {} };
}

export function getSheet(doc, pkgType, submissionId) {
  return doc?.sheets?.[pkgType]?.[submissionId] || null;
}

export function putSheet(doc, pkgType, submissionId, sheet) {
  const base = normalizeDesignChanges(doc);
  const { seededFrom, ...clean } = sheet; // eslint-disable-line no-unused-vars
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

/** Discard one submission's sheet so it rebuilds from the incoming materials. */
export function dropSheet(doc, pkgType, submissionId) {
  const base = normalizeDesignChanges(doc);
  const forType = { ...(base.sheets[pkgType] || {}) };
  delete forType[submissionId];
  return { ...base, sheets: { ...base.sheets, [pkgType]: forType } };
}

export const makeChangeRow = ({ description = '', reference = '', incoming = null } = {}) => ({
  id: mkId('chg'),
  description,
  reference,
  // Identifies WHICH material produced this row, so re-reading replaces it
  // rather than appending a second copy.
  incomingId: incoming?.id || null,
  // Keeps the row pointing at the real incoming file so Reference can open it.
  incomingRef: incoming ? { fileUrl: incoming.fileUrl, fileName: incoming.fileName } : null,
});

/**
 * The Stage 1 incoming materials for a submission — the instructions and source
 * documents that caused this submission to exist. These become the seed rows.
 */
export function incomingOf(records) {
  return (records || [])
    .filter((r) => r.type === RECORD_TYPES.INCOMING)
    .slice()
    .sort((a, b) => String(a.receivedDate || '').localeCompare(String(b.receivedDate || '')));
}

/** How an incoming material reads in the Reference / Instruction column. */
export function referenceLabel(rec) {
  return [rec.provider, rec.receivedDate].filter(Boolean).join(' · ');
}

/**
 * Find this submission's issue in an Outgoing Register sheet, so the page can
 * quote the issue number AND link to the file it was generated from.
 * @param {Object} sheet  a register sheet ({issues:[…]}), drawings or report
 */
export function issueForSubmission(sheet, packageId, submissionId) {
  return (
    (sheet?.issues || []).find(
      (i) => i.source?.submissionId === submissionId && i.source?.packageId === packageId
    ) || null
  );
}

/**
 * Build the working sheet. Already-saved sheets come back untouched; a new one
 * starts EMPTY.
 *
 * The incoming materials are deliberately NOT pulled in here (SCL, 2026-07-25):
 * reading them means opening and summarising real files, which is slow and
 * costs a model call, so it happens only when the user asks for it via the
 * "Read materials with AI" action.
 */
export function buildSheet(doc, { pkgType, submissionId, submissionName, date, signatories }) {
  const existing = getSheet(doc, pkgType, submissionId);
  if (existing) return existing;

  return {
    header: { revision: '-', date: date || '', submissionLabel: `${pkgType} (${submissionName})` },
    rows: [makeChangeRow()],
    verification: {}, // itemIndex -> 'yes' | 'no'
    remarks: '',
    // The three signatories follow from the project, so they are filled in
    // rather than retyped on every submission.
    signoff: {
      preparedBy: signatories?.preparedBy || '',
      reviewedBy: signatories?.checkedBy || '',
      approvedBy: signatories?.approvedBy || '',
      preparedDate: date || '',
      reviewedDate: date || '',
      approvedDate: date || '',
    },
  };
}

/**
 * Merge analysed materials into the existing rows. Idempotent: a row is keyed by
 * the material it came from, so reading twice restates those rows instead of
 * duplicating them, and anything typed by hand is left alone.
 */
export function mergeMaterialRows(rows, results) {
  const fresh = results.map((res) =>
    makeChangeRow({
      description: res.summary || '',
      reference: referenceLabel(res.record),
      incoming: res.record,
    })
  );
  const freshIds = new Set(fresh.map((r) => r.incomingId).filter(Boolean));
  const kept = (rows || []).filter((r) => {
    if (r.incomingId) return !freshIds.has(r.incomingId); // superseded by this read
    if (r.incomingRef) return false; // legacy auto row with no id — drop it
    return r.description.trim() || r.reference.trim(); // hand-typed content
  });
  return [...fresh, ...kept];
}
