import { STAGE_META } from '../models/schema';
import { nowCompact } from './dates';

// ---------------------------------------------------------------------------
// Drive folder paths & file naming — the single source of truth for how
// documents are organised and named. Keeping this here means the convention
// can be audited and evolved in one place (and reused by the DMS provider).
//
// Folder layout (agreed with SCL, mirrors the hand-built Drive folders):
//
//   <Drive root = "Doc">/
//     └─ <ProjectCode>/            e.g. P4010B
//          ├─ Stage1_DesignMaterials
//          ├─ Stage1_DraftReport      ← draft block
//          ├─ Stage1_DraftDrawing     ← draft block
//          ├─ Stage1_SubReport        ← submission block
//          ├─ Stage1_SubDrawing       ← submission block
//          └─ Stage1_Comment          (comments AND replies)
//
// Stage 2 / Stage 3 leaves follow the identical pattern and are auto-created
// on first upload. The tree stops at project level by design, so Package and
// Submission identity must be carried by the FILE NAME — see buildFileName.
// ---------------------------------------------------------------------------

// Slugify into a folder/name-friendly token, e.g. "1st Submission" -> "1st-Submission".
function slug(s) {
  return String(s || '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[^\w-]/g, '');
}

// Short token used inside file names, e.g. "1st Submission" -> "1stSub".
// A repeat attempt at the same number must NOT collapse onto the same token, or
// two different submissions produce identical file names — hence the -a2 suffix.
function subToken(name) {
  const n = String(name || '').toLowerCase();
  const att = n.match(/\((\d+)(?:st|nd|rd|th)\s*attempt\)/);
  const suffix = att && att[1] !== '1' ? `a${att[1]}` : '';
  if (/1st\s*submission/.test(n)) return `1stSub${suffix}`;
  const amd = n.match(/(\d+)(?:st|nd|rd|th)\s*amendment/);
  if (amd) return `Amd${amd[1]}${suffix}`;
  return slug(name);
}

/**
 * The leaf folder for a document within a stage.
 * @param {number} stage
 * @param {string} docType  RPT | DWG | INC | CMT | RPLY | APV
 * @param {string} block    'draft' | 'submission' — only meaningful for RPT/DWG
 */
export function leafFolder(stage, docType, block = 'submission') {
  const p = `Stage${stage}`;
  switch (docType) {
    case 'INC':
      return `${p}_DesignMaterials`;
    // Replies live with the comments they answer — one conversation, one folder.
    case 'CMT':
    case 'RPLY':
      return `${p}_Comment`;
    case 'APV':
      return `${p}_Approval`;
    case 'APVL':
      return `${p}_ApprovalLetter`;
    case 'APVD':
      return `${p}_ApprovedDrawings`;
    case 'DISL':
      return `${p}_DisapprovalLetter`;
    case 'WCOM':
      return `${p}_WithdrawComm`;
    case 'RPT':
      return block === 'draft' ? `${p}_DraftReport` : `${p}_SubReport`;
    case 'DWG':
      return block === 'draft' ? `${p}_DraftDrawing` : `${p}_SubDrawing`;
    default:
      return `${p}_Other`;
  }
}

// Human-readable folder name for a submission, e.g. "Foundation 1st Submission".
// Kept readable (spaces intact) since people browse these in Drive; only path-
// breaking characters are stripped.
function submissionFolderName(pkg, submission) {
  const clean = (s) => String(s || '').replace(/[\\/]+/g, '-').trim();
  return `${clean(pkg?.name)} ${clean(submission?.name)}`.trim();
}

/**
 * Build the ordered folder path under the Drive root. The tree is
 * Project / Package+Submission / leaf, so every submission gets its own folder
 * and its stage documents never mix with another submission's.
 * @returns {string[]} e.g. ['P4010B', 'Foundation 1st Submission', 'Stage1_SubReport']
 */
export function buildFolderPath({ project, pkg, submission, stage, docType, block }) {
  return [project.id, submissionFolderName(pkg, submission), leafFolder(stage, docType, block)];
}

/**
 * Build a conventional file name. Because the folder tree stops at project
 * level, the name is what distinguishes package / submission / version, so
 * every part matters for traceability.
 *
 * Format: {ProjectNo}_{Package}_{SubType}_{Stage}_{DocType}_{Ver}_{YYYYMMDD-HHmmss}.ext
 * e.g. P4010B_Foundation_1stSub_S1_RPT_D2_20260717-093015.pdf
 */
// The stamp is only unique to the second, which was fine while a person picked
// one file at a time. A batch upload sends several within the same second and
// they came out with identical names — indistinguishable in Drive and in every
// register that lists them. Names handed out in the same second get -2, -3, …
let lastStamp = '';
let stampSeq = 0;
function uniqueStamp() {
  const stamp = nowCompact();
  if (stamp === lastStamp) {
    stampSeq += 1;
    return `${stamp}-${stampSeq}`;
  }
  lastStamp = stamp;
  stampSeq = 1;
  return stamp;
}

export function buildFileName({ project, pkg, submission, stage, docType, version, originalName }) {
  const ext = (originalName.match(/\.([^.]+)$/) || [, 'pdf'])[1];
  const parts = [
    project.id, // Project
    slug(pkg.name), // Submission Package
    subToken(submission.name),
    `S${STAGE_META[stage]?.id ?? stage}`, // Stage
    docType,
    version || 'v1',
    uniqueStamp(), // date + time, disambiguated within the same second
  ];
  return `${parts.join('_')}.${ext}`;
}
