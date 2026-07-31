// ---------------------------------------------------------------------------
// Who signs an audit document. The three roles are fixed by the company's
// structure, not chosen per document, so every audit page derives them from the
// project rather than asking the user to retype the same names.
//
//   Prepared by  the project's own design lead   (project.keyPersons.design)
//   Checked by   the Design Manager              (one person, company-wide)
//   Approved by  the Director & General Manager  (differs by subsidiary)
// ---------------------------------------------------------------------------

/** One Design Manager across every project and subsidiary. */
export const DESIGN_MANAGER = 'Lau Shing Chi (Crimson)';

/** Director & General Manager per subsidiary, keyed by a word in its name. */
const DIRECTOR_BY_COMPANY = [
  [/kin\s*wing/i, 'Wai Hon Man'],
  [/dril\s*tech/i, 'Lam Hoi Fan (James)'],
];

/**
 * The Director & GM for a project: its own recorded director if set, otherwise
 * derived from the subsidiary so a newly added project is right by default.
 */
export function directorFor(project) {
  if (project?.director) return project.director;
  const company = project?.companyNameEnglish || '';
  const hit = DIRECTOR_BY_COMPANY.find(([re]) => re.test(company));
  return hit ? hit[1] : '';
}

export const SIGNATORY_TITLES = {
  prepared: 'Sr. Design Engineer/Design Engineer',
  checked: 'Design Manager',
  approved: 'Director & General Manager',
};

/**
 * @returns {{preparedBy, checkedBy, approvedBy}} names for a project's audit docs
 */
export function signatoriesFor(project) {
  return {
    preparedBy: project?.keyPersons?.design || '',
    checkedBy: DESIGN_MANAGER,
    approvedBy: directorFor(project),
  };
}

/**
 * Fill in any signatory left blank, without touching one already written.
 *
 * Sheets saved before the names were derived from the project still hold empty
 * strings, and those sheets are never rebuilt — so backfilling on load is the
 * only way they ever get filled. A name the user typed always wins.
 *
 * @param {Object} block   e.g. { preparedBy, reviewedBy, approvedBy }
 * @param {Object} names   from signatoriesFor()
 * @param {string} checkedKey  'reviewedBy' or 'checkedBy', per document
 * @returns {{block: Object, changed: boolean}}
 */
export function backfillSignatories(block, names, checkedKey = 'checkedBy') {
  const wanted = {
    preparedBy: names.preparedBy,
    [checkedKey]: names.checkedBy,
    approvedBy: names.approvedBy,
  };
  let changed = false;
  const next = { ...block };
  Object.entries(wanted).forEach(([k, v]) => {
    if (v && !String(next[k] || '').trim()) {
      next[k] = v;
      changed = true;
    }
  });
  return { block: next, changed };
}
