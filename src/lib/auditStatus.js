import { STAGES } from '../models/schema';
import { hasChecklist, getSheet as getChecklist } from '../models/checklist';
import { hasDesignChange, getSheet as getDesignChange } from '../models/designChange';
import { REPORT_SHEET, issuesForSubmission } from '../models/outgoingRegister';
import { SLOTS, fingerprint, slotStates } from './signing';
import { submissionStatus } from './submissionStatus';

// ---------------------------------------------------------------------------
// Has a submission's ISO audit paperwork been done? (SCL, 2026-12-25)
//
//   prepared  every required document signed by the Design In-charge
//             → the reminder goes away
//   complete  every required document signed by all three
//             → the project may be marked completed
//
// Foundation, Pile Cap and ELS need three documents. Every other package has no
// Checklist and no Design Change sheet, so it needs only the Outgoing Register.
// ---------------------------------------------------------------------------

export const AUDIT_DOC_KEYS = ['checklist', 'designchange', 'outgoing'];

/** One project's three documents, out of the store's flat map. */
export const auditDocsOf = (auditDocs, projectId) =>
  Object.fromEntries(AUDIT_DOC_KEYS.map((d) => [d, auditDocs[`${projectId}/audit/${d}`]]));

// ----- What each signature vouches for --------------------------------------
// The printed names and dates are left out: they are the sign-off itself.

const texts = (o) => Object.entries(o || {}).filter(([, v]) => String(v ?? '').trim()).sort();

export function checklistFingerprint(sheet) {
  if (!sheet) return '';
  return fingerprint([
    texts(sheet.header),
    Object.keys(sheet.ticks || {}).filter((k) => sheet.ticks[k]).sort(),
    texts(sheet.texts),
  ]);
}

export function designChangeFingerprint(sheet) {
  if (!sheet) return '';
  return fingerprint([
    texts(sheet.header),
    (sheet.rows || []).map((r) => [r.description || '', r.reference || '', r.incomingRef?.fileUrl || '']),
    texts(sheet.verification),
    sheet.remarks || '',
  ]);
}

const issueContent = (sheet, issue) => [
  issue.no,
  issue.year || '',
  issue.month || '',
  issue.day || '',
  issue.fileUrl || '',
  (sheet.rows || [])
    .filter((r) => r.cells?.[issue.id])
    .map((r) => [r.drawingNo || r.refNo || '', r.title || '', r.cells[issue.id]])
    .sort((a, b) => String(a).localeCompare(String(b))),
];

const reportIssuesOf = (register, source) =>
  source ? issuesForSubmission(register?.sheets?.[REPORT_SHEET], source.packageId, source.submissionId) : [];

/**
 * A drawing issue is signed together with the same submission's report issues:
 * they are one sending-out, and signing F2 and R2 apart would double the work.
 */
export function issueFingerprint(register, sheetKey, issue) {
  const sheet = register?.sheets?.[sheetKey];
  if (!sheet || !issue) return '';
  const reports =
    sheetKey === REPORT_SHEET
      ? []
      : reportIssuesOf(register, issue.source).map((i) => issueContent(register.sheets[REPORT_SHEET], i));
  return fingerprint([issueContent(sheet, issue), reports]);
}

/** The issues that carry a submission's signatures: drawings, else the report. */
export function signableIssues(register, pkg, submissionId) {
  const key = register?.sheets?.[pkg.type] ? pkg.type : pkg.id;
  const drawings = issuesForSubmission(register?.sheets?.[key], pkg.id, submissionId);
  if (drawings.length) return drawings.map((issue) => ({ sheetKey: key, issue }));
  return issuesForSubmission(register?.sheets?.[REPORT_SHEET], pkg.id, submissionId).map((issue) => ({
    sheetKey: REPORT_SHEET,
    issue,
  }));
}

/** On the Report sheet: the drawing issue that signs for this report issue. */
export function coveringIssue(register, issue) {
  const { packageId, submissionId } = issue.source || {};
  if (!submissionId) return null;
  for (const [key, sheet] of Object.entries(register?.sheets || {})) {
    if (key === REPORT_SHEET) continue;
    const hit = issuesForSubmission(sheet, packageId, submissionId);
    if (hit.length) return hit[hit.length - 1];
  }
  return null;
}

// ----- Status ---------------------------------------------------------------

const link = (project, doc, page, sub) =>
  `/project/${project.id}/audit?doc=${doc}&pkg=${encodeURIComponent(page)}&sub=${encodeURIComponent(sub)}`;

const NOT_STARTED = { prepared: 'open', checked: 'open', approved: 'open' };

/** Every issue must be signed, so the weakest state speaks for the slot. */
const weakest = (list) =>
  Object.fromEntries(
    SLOTS.map((s) => {
      const states = list.map((x) => x[s]);
      return [s, states.includes('open') ? 'open' : states.includes('void') ? 'void' : 'signed'];
    })
  );

/**
 * @param {Object} docs  { checklist, designchange, outgoing } as saved
 * @returns {{ docs: Array<{key,label,filled,slots,href}>, prepared:boolean, complete:boolean }}
 */
export function auditStatusOf({ project, pkg, submission, docs = {} }) {
  const out = [];
  if (hasChecklist(pkg.type)) {
    const sheet = getChecklist(docs.checklist, pkg.type, submission.id);
    out.push({
      key: 'checklist',
      label: 'Checklist',
      filled: !!sheet,
      slots: sheet ? slotStates(sheet.signatures, checklistFingerprint(sheet)) : NOT_STARTED,
      href: link(project, 'checklist', pkg.type, submission.id),
    });
  }
  if (hasDesignChange(pkg.type)) {
    const sheet = getDesignChange(docs.designchange, pkg.type, submission.id);
    out.push({
      key: 'designchange',
      label: 'Design Quality Plan',
      filled: !!sheet,
      slots: sheet ? slotStates(sheet.signatures, designChangeFingerprint(sheet)) : NOT_STARTED,
      href: link(project, 'dqp', `dc:${pkg.type}:${submission.id}`, submission.id),
    });
  }
  const issues = signableIssues(docs.outgoing, pkg, submission.id);
  out.push({
    key: 'outgoing',
    label: 'Outgoing Register',
    filled: issues.length > 0,
    slots: issues.length
      ? weakest(issues.map(({ sheetKey, issue }) => slotStates(issue.signatures, issueFingerprint(docs.outgoing, sheetKey, issue))))
      : NOT_STARTED,
    href: link(project, 'outgoing', issues[0]?.sheetKey || pkg.type, submission.id),
  });
  return {
    docs: out,
    prepared: out.every((d) => d.slots.prepared === 'signed'),
    complete: out.every((d) => SLOTS.every((s) => d.slots[s] === 'signed')),
  };
}

/** One short phrase for what a document still needs before the reminder clears. */
export function preparedGap(doc) {
  if (doc.slots.prepared === 'signed') return null;
  if (!doc.filled) return 'not filled in';
  return doc.slots.prepared === 'void' ? 'changed — sign again' : 'not signed';
}

/** The reminder starts when the submission goes to the authority (Stage 3). */
export const auditDue = (state) => !!state?.completion?.[STAGES.SUBMISSION];

// ----- May the project be marked completed? ---------------------------------

const SLOT_SHORT = { prepared: 'Prepared', checked: 'Checked / Reviewed', approved: 'Approved' };

/**
 * Everything standing between a project and "Completed", each with a link.
 * An empty list means it may be completed.
 */
export function completionBlockers({ project, packagesDoc, states, auditDocs, keyOf }) {
  const out = [];
  let count = 0;
  (packagesDoc?.packages || []).forEach((pkg) =>
    (packagesDoc.submissions?.[pkg.id] || []).forEach((submission) => {
      count += 1;
      const title = `${pkg.name} · ${submission.name}`;
      const state = states[keyOf(project.id, pkg.id, submission.id)];
      const st = submissionStatus(state);
      if (!st.done) {
        out.push({
          id: `${pkg.id}/${submission.id}/stage`,
          title,
          text: st.stage ? `Stage ${st.stage} in progress` : st.label,
          href: `/project/${project.id}/package/${pkg.id}/submission/${submission.id}`,
        });
      }
      auditStatusOf({ project, pkg, submission, docs: auditDocs }).docs.forEach((d) => {
        const missing = SLOTS.filter((s) => d.slots[s] !== 'signed');
        if (!missing.length) return;
        out.push({
          id: `${pkg.id}/${submission.id}/${d.key}`,
          title,
          text: d.filled
            ? `${d.label}: ${missing.map((s) => SLOT_SHORT[s]).join(', ')} not signed`
            : `${d.label}: not filled in`,
          href: d.href,
        });
      });
    })
  );
  if (!count) out.push({ id: 'none', title: 'No submission yet', text: 'A project with no submission cannot be completed', href: null });
  return out;
}
