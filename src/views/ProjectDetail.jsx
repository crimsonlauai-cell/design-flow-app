import { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import {
  Layers,
  Plus,
  ChevronRight,
  FileClock,
  MapPin,
  AlertCircle,
  Pencil,
  Trash2,
  CalendarRange,
  FileCheck2,
} from 'lucide-react';
import { getProjectById } from '../data/mockProjects';
import { useStore, submissionKeyOf } from '../store/useStore';
import { getStorage } from '../services/storage';
import { can, ACTIONS } from '../lib/permissions';
import clsx from 'clsx';
import { submissionStatus } from '../lib/submissionStatus';
import { stageStatus } from '../lib/stageMachine';
import { daysRemaining } from '../lib/sla';
import { todayISO } from '../lib/dates';
import ProjectCompletion from '../components/ProjectCompletion';
import ApprovalRegisterPanel from '../components/ApprovalRegisterPanel';
import { PACKAGE_TYPES, OTHERS_PACKAGE, TARGET_DATES, STAGE_ORDER } from '../models/schema';
import { Badge, Button, EmptyState, GlassCard, Input, Modal, Select } from '../components/ui';

// Submission naming follows the statutory convention; "Major Amendment" is a
// flag rather than a name because it changes the SLA window, not the label.
//
// The number belongs to the BUILDING's history with the authority, not to ours —
// taking over a job part-way means our first submission may already be the 2nd
// Amendment, so the list never assumes a starting point (see ADR 0001).
const SUBMISSION_TYPES = [
  '1st Submission',
  '1st Amendment',
  '2nd Amendment',
  '3rd Amendment',
  '4th Amendment',
  '5th Amendment',
  '6th Amendment',
  '7th Amendment',
  '8th Amendment',
  '9th Amendment',
  '10th Amendment',
];

// The number advances only after an Approval. A Disapproval or Withdrawal is
// followed by another go at the SAME number, distinguished by its attempt —
// "5th Amendment (2nd attempt)". The name stays the unique identifier.
const ATTEMPTS = ['1st attempt', '2nd attempt', '3rd attempt', '4th attempt', '5th attempt'];

export function submissionName(type, attempt) {
  return attempt === ATTEMPTS[0] ? type : `${type} (${attempt})`;
}

/** Split a stored name back into the two controls that produced it. */
export function splitSubmissionName(name) {
  const m = String(name || '').match(/^(.*?)\s*\((\d+(?:st|nd|rd|th)\s*attempt)\)$/i);
  if (m) return { type: m[1].trim(), attempt: m[2].toLowerCase() };
  return { type: String(name || '').trim(), attempt: ATTEMPTS[0] };
}

/**
 * When work on the submission began. The timeline draws Stage 1 from here, and
 * nothing else in the system knows it (SCL, 2026-12-25).
 */
function StartDate({ value, onChange, completed, late }) {
  return (
    <div className="mb-5">
      <Input label="Start Date · 開始日期" type="date" value={value} onChange={(e) => onChange(e.target.value)} />
      <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
        The day design work began. The Dashboard timeline measures Stage 1 from it. · 設計工作開始的日期，時間軸以此計算 Stage 1。
      </p>
      {completed && value > completed && (
        <p className="mt-1 text-xs text-status-red">
          Stage 1 was completed on {completed}, so it cannot start later than that. · 不可遲於 Stage 1 完成日期。
        </p>
      )}
      {late && (
        <p className="mt-1 text-xs text-amber-700">
          This is later than the draft target. Correct it if you are entering a past case. · 遲於初稿目標日期；如屬補錄舊個案，請更正。
        </p>
      )}
    </div>
  );
}

function PackageModal({ open, onClose, onSave, existing, existingNames = [] }) {
  const [type, setType] = useState(existing?.type || PACKAGE_TYPES[0]);
  const [customName, setCustomName] = useState(existing?.type === OTHERS_PACKAGE ? existing.name : '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const isOthers = type === OTHERS_PACKAGE;
  const label = (isOthers ? customName : type).trim();

  // The store refuses a duplicate anyway, but only once Save is pressed. Say it
  // while the name is being chosen, the way the submission dialog does — a
  // button that looks live and does nothing reads as a broken app.
  const clash = existingNames.some(
    (n) => n.toLowerCase() === label.toLowerCase() && n.toLowerCase() !== existing?.name?.toLowerCase()
  );
  const valid = label.length > 0 && !clash;

  const save = async () => {
    setBusy(true);
    setError('');
    try {
      await onSave({ type, name: isOthers ? customName.trim() : type });
      onClose();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      title={existing ? 'Edit Submission Package' : 'Add Submission Package'}
      help="addPackage"
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!valid || busy} onClick={save}>
            {busy ? 'Saving…' : existing ? 'Save Changes' : 'Add Package'}
          </Button>
        </>
      }
    >
      <Select
        label="Scope of works"
        options={PACKAGE_TYPES}
        value={type}
        onChange={(e) => setType(e.target.value)}
        className="mb-4"
      />
      {isOthers && (
        <Input
          label="Specify package name"
          placeholder="e.g. Temporary Access Road"
          value={customName}
          onChange={(e) => setCustomName(e.target.value)}
        />
      )}
      {clash && (
        <p className="mt-3 text-xs text-status-red">
          “{label}” is already in this project. · 此專案已有「{label}」。
        </p>
      )}
      {error && <p className="mt-3 text-xs text-status-red">{error}</p>}
    </Modal>
  );
}

/**
 * Correcting a submission after the fact — the details people get wrong on the
 * first pass: the number, the attempt, whether it is a major amendment, the
 * target dates, the external designer.
 *
 * The submission's ID is deliberately NOT re-derived from a corrected name; see
 * updateSubmission in the store. Renaming does change where future uploads land
 * in Drive, so a submission that already has records says so.
 */
function EditSubmissionModal({ open, onClose, pkg, submission, existingNames = [], hasRecords, stage1Date, onSave }) {
  const seed = splitSubmissionName(submission.name);
  const [type, setType] = useState(
    SUBMISSION_TYPES.includes(seed.type) ? seed.type : SUBMISSION_TYPES[0]
  );
  const [attempt, setAttempt] = useState(ATTEMPTS.includes(seed.attempt) ? seed.attempt : ATTEMPTS[0]);
  const [major, setMajor] = useState(!!submission.majorAmendment);
  const [externalDesigner, setExternalDesigner] = useState(!!submission.externalDesigner);
  const [externalDesignerName, setExternalDesignerName] = useState(submission.externalDesigner || '');
  const [startDate, setStartDate] = useState(submission.startDate || '');
  const [targets, setTargets] = useState({
    targetDraftDate: submission.targetDraftDate || '',
    targetApprovalDate: submission.targetApprovalDate || '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const setTarget = (key, value) => setTargets((t) => ({ ...t, [key]: value }));
  const name = submissionName(type, attempt);
  const renamed = name !== submission.name;
  const duplicate = renamed && existingNames.includes(name);
  const allDates = TARGET_DATES.every((d) => targets[d.key]);
  // Only one ordering rule is left: you cannot plan to be approved before the
  // draft is even out.
  const outOfOrder =
    !!targets.targetDraftDate &&
    !!targets.targetApprovalDate &&
    targets.targetApprovalDate < targets.targetDraftDate;

  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      await onSave({
        name,
        majorAmendment: major,
        startDate,
        targets,
        externalDesigner: externalDesigner ? externalDesignerName.trim() : '',
      });
      onClose();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      title={`Edit Submission — ${submission.name}`}
      help="addSubmission"
      onClose={onClose}
      width="max-w-2xl"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!allDates || outOfOrder || duplicate || busy || (!!stage1Date && startDate > stage1Date)} onClick={submit}>
            {busy ? 'Saving…' : 'Save Changes'}
          </Button>
        </>
      }
    >
      <div className="mb-1 grid gap-4 sm:grid-cols-2">
        <Select
          label="Submission type"
          options={SUBMISSION_TYPES}
          value={type}
          onChange={(e) => setType(e.target.value)}
        />
        <Select
          label="Attempt"
          options={ATTEMPTS}
          value={attempt}
          onChange={(e) => setAttempt(e.target.value)}
        />
      </div>
      <p className="mb-4 text-xs text-slate-500">
        Named <strong className="text-slate-700">{name}</strong>.
      </p>
      {duplicate && (
        <p className="-mt-3 mb-4 text-xs text-status-red">
          {name} already exists in this package.
        </p>
      )}
      {renamed && hasRecords && (
        <p className="-mt-3 mb-4 rounded-lg bg-amber-50 p-3 text-xs text-amber-800">
          Renaming keeps every record and upload attached to this submission, but future uploads go
          to a Nextcloud folder named after the NEW name. Files already uploaded stay where they are.
          <br />
          更名不影響已有紀錄及檔案，惟日後上傳會存入以新名稱命名的 Nextcloud 資料夾，原有檔案位置不變。
        </p>
      )}

      <label className="mb-3 flex items-start gap-2.5 rounded-lg bg-white/60 p-3">
        <input
          type="checkbox"
          checked={major}
          onChange={(e) => setMajor(e.target.checked)}
          className="mt-0.5 h-4 w-4 rounded border-slate-300 text-brand focus:ring-brand"
        />
        <span className="text-xs leading-relaxed text-slate-600">
          <strong className="text-slate-800">Major Amendment</strong> — extends the statutory review window to 2
          months (same as a 1st Submission).
        </span>
      </label>

      <div className="mb-5 rounded-lg bg-white/60 p-3">
        <label className="flex items-start gap-2.5">
          <input
            type="checkbox"
            checked={externalDesigner}
            onChange={(e) => {
              setExternalDesigner(e.target.checked);
              if (!e.target.checked) setExternalDesignerName('');
            }}
            className="mt-0.5 h-4 w-4 rounded border-slate-300 text-brand focus:ring-brand"
          />
          <span className="text-xs leading-relaxed text-slate-600">
            <strong className="text-slate-800">External Designer Engaged</strong> — this submission uses an outside
            consultant or freelance designer.
          </span>
        </label>
        {externalDesigner && (
          <Input
            className="mt-2"
            placeholder="Name of the external designer / consultant / freelancer…"
            value={externalDesignerName}
            onChange={(e) => setExternalDesignerName(e.target.value)}
          />
        )}
      </div>

      <StartDate value={startDate} onChange={setStartDate} completed={stage1Date} />

      <div className="grid gap-4 sm:grid-cols-3">
        {TARGET_DATES.map((d) => (
          <Input
            key={d.key}
            label={d.label}
            type="date"
            value={targets[d.key]}
            onChange={(e) => setTarget(d.key, e.target.value)}
          />
        ))}
      </div>
      {outOfOrder && (
        <p className="mt-3 text-xs text-status-red">The Target Approval Date cannot be earlier than the Draft Design Completion Date. · 目標批准日期不可早於初稿目標日期。</p>
      )}
      {error && <p className="mt-3 text-xs text-status-red">{error}</p>}
    </Modal>
  );
}

function AddSubmissionModal({ open, onClose, projectId, pkg, existingNames = [], onCreate, onArchive }) {
  const [type, setType] = useState(SUBMISSION_TYPES[0]);
  const [attempt, setAttempt] = useState(ATTEMPTS[0]);
  const [major, setMajor] = useState(false);
  const [externalDesigner, setExternalDesigner] = useState(false);
  const [externalDesignerName, setExternalDesignerName] = useState('');
  const [startDate, setStartDate] = useState(todayISO);
  const [targets, setTargets] = useState({
    targetDraftDate: '',
    targetApprovalDate: '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const setTarget = (key, value) => setTargets((t) => ({ ...t, [key]: value }));
  const allDates = TARGET_DATES.every((d) => targets[d.key]);

  const name = submissionName(type, attempt);
  const duplicate = existingNames.includes(name);

  // A submission's id — and therefore the key its whole record stream hangs
  // off — is derived from its name. So a name freed up by a deletion still has
  // the old records sitting behind it, and creating it again silently adopts
  // them: a brand new submission that opens already showing Stage 2 complete
  // with someone else's files. Ask the backend before creating, and make the
  // user say which they meant.
  const [leftover, setLeftover] = useState(null); // { count, updatedAt } | null
  const [checking, setChecking] = useState(false);
  const [reuse, setReuse] = useState(null); // 'reuse' | 'fresh' | null

  useEffect(() => {
    if (!open || duplicate || !projectId || !pkg?.id) {
      setLeftover(null);
      setReuse(null);
      return undefined;
    }
    let cancelled = false;
    setChecking(true);
    setLeftover(null);
    setReuse(null);
    // Debounced: the type and attempt selects fire together when picking a type
    // moves the attempt on, and nobody needs two round trips for one choice.
    const t = setTimeout(async () => {
      const key = submissionKeyOf(projectId, pkg.id, name.trim().replace(/\s+/g, '-'));
      try {
        const states = await getStorage().loadStates([key]);
        const found = states[key];
        if (!cancelled && found?.records?.length) {
          setLeftover({
            count: found.records.length,
            updatedAt: found.records[0]?.at || found.records[0]?.timestamp || '',
          });
        }
      } catch {
        // Could not ask. Say nothing rather than block creation on a backend
        // hiccup — the worst case is the old behaviour.
      } finally {
        if (!cancelled) setChecking(false);
      }
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [open, duplicate, projectId, pkg?.id, name]);

  // Picking a number that has already been tried moves the attempt on for you —
  // the usual reason to reuse a number is that the last one was not approved.
  const pickType = (next) => {
    setType(next);
    const free = ATTEMPTS.find((a) => !existingNames.includes(submissionName(next, a)));
    setAttempt(free || ATTEMPTS[0]);
  };

  // Dates must run in workflow order, otherwise the plan is nonsense.
  // Only one ordering rule is left: you cannot plan to be approved before the
  // draft is even out.
  const outOfOrder =
    !!targets.targetDraftDate &&
    !!targets.targetApprovalDate &&
    targets.targetApprovalDate < targets.targetDraftDate;

  const create = async () => {
    setBusy(true);
    setError('');
    try {
      // Move the old stream aside BEFORE the submission exists, so a failure
      // here leaves nothing half-made.
      if (leftover && reuse === 'fresh') {
        await onArchive(name.trim().replace(/\s+/g, '-'));
      }
      await onCreate({
        name,
        majorAmendment: major,
        startDate,
        targets,
        externalDesigner: externalDesigner ? externalDesignerName.trim() : '',
      });
      onClose();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      title={`Add Submission — ${pkg?.name || ''}`}
      help="addSubmission"
      onClose={onClose}
      width="max-w-2xl"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={!startDate || !allDates || outOfOrder || duplicate || busy || checking || (leftover && !reuse)}
            onClick={create}
          >
            {busy ? 'Creating…' : 'Create Submission'}
          </Button>
        </>
      }
    >
      <div className="mb-1 grid gap-4 sm:grid-cols-2">
        <Select
          label="Submission type"
          options={SUBMISSION_TYPES}
          value={type}
          onChange={(e) => pickType(e.target.value)}
        />
        <Select
          label="Attempt"
          options={ATTEMPTS}
          value={attempt}
          onChange={(e) => setAttempt(e.target.value)}
        />
      </div>
      <p className="mb-4 text-xs text-slate-500">
        Will be named <strong className="text-slate-700">{name}</strong>. The number advances only after an
        Approval — a disapproved or withdrawn submission comes back as another attempt at the same number.
      </p>
      {duplicate && (
        <p className="-mt-3 mb-4 text-xs text-status-red">
          {name} already exists in this package — choose another attempt.
        </p>
      )}
      {leftover && (
        <div className="-mt-3 mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3">
          <p className="text-xs leading-relaxed text-amber-900">
            <strong>{name}</strong> already has {leftover.count} record
            {leftover.count === 1 ? '' : 's'} filed against it
            {leftover.updatedAt ? ` (last ${String(leftover.updatedAt).slice(0, 10)})` : ''}, left
            behind by a submission of this name that was deleted. Say which you mean.
            <br />
            此名稱下已有 {leftover.count} 條紀錄
            {leftover.updatedAt ? `（最後 ${String(leftover.updatedAt).slice(0, 10)}）` : ''}
            ，屬於先前已刪除的同名 submission。請選擇處理方式。
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button
              size="sm"
              variant={reuse === 'reuse' ? 'primary' : 'secondary'}
              onClick={() => setReuse('reuse')}
            >
              Bring the old records back · 沿用舊紀錄
            </Button>
            <Button
              size="sm"
              variant={reuse === 'fresh' ? 'primary' : 'secondary'}
              onClick={() => setReuse('fresh')}
            >
              Start empty · 從空白開始
            </Button>
          </div>
          {reuse === 'fresh' && (
            <p className="mt-2 text-[11px] text-amber-800">
              The old records are archived, not deleted. · 舊紀錄會歸檔保留，不會刪除。
            </p>
          )}
        </div>
      )}

      <label className="mb-3 flex items-start gap-2.5 rounded-lg bg-white/60 p-3">
        <input
          type="checkbox"
          checked={major}
          onChange={(e) => setMajor(e.target.checked)}
          className="mt-0.5 h-4 w-4 rounded border-slate-300 text-brand focus:ring-brand"
        />
        <span className="text-xs leading-relaxed text-slate-600">
          <strong className="text-slate-800">Major Amendment</strong> — extends the statutory review window to 2
          months (same as a 1st Submission).
        </span>
      </label>

      <div className="mb-5 rounded-lg bg-white/60 p-3">
        <label className="flex items-start gap-2.5">
          <input
            type="checkbox"
            checked={externalDesigner}
            onChange={(e) => {
              setExternalDesigner(e.target.checked);
              if (!e.target.checked) setExternalDesignerName('');
            }}
            className="mt-0.5 h-4 w-4 rounded border-slate-300 text-brand focus:ring-brand"
          />
          <span className="text-xs leading-relaxed text-slate-600">
            <strong className="text-slate-800">External Designer Engaged</strong> — this submission uses an outside
            consultant or freelance designer. Defaults to none.
          </span>
        </label>
        {externalDesigner && (
          <Input
            className="mt-2"
            placeholder="Name of the external designer / consultant / freelancer…"
            value={externalDesignerName}
            onChange={(e) => setExternalDesignerName(e.target.value)}
          />
        )}
      </div>

      <StartDate
        value={startDate}
        onChange={setStartDate}
        late={!!targets.targetDraftDate && startDate > targets.targetDraftDate}
      />

      <div className="rounded-xl border border-white/70 bg-white/50 p-4">
        <h4 className="mb-1 flex items-center gap-1.5 text-sm font-bold text-slate-800">
          <CalendarRange className="h-4 w-4 text-brand" />
          Target Dates
        </h4>
        <p className="mb-4 text-xs text-slate-500">
          The two dates this submission is measured against. Every other date — issued to the consultant,
          submitted to the authority — is recorded as it happens, with no target attached.
        </p>
        <div className="space-y-3">
          {TARGET_DATES.map((d) => (
            <div key={d.key}>
              <Input
                label={d.label}
                type="date"
                value={targets[d.key]}
                onChange={(e) => setTarget(d.key, e.target.value)}
              />
              <p className="mt-1 text-[11px] leading-relaxed text-slate-500">{d.hint}</p>
            </div>
          ))}
        </div>
        <p className="mt-4 rounded-lg bg-brand-light/60 p-2.5 text-[11px] leading-relaxed text-slate-600">
          The Target Approval Date is <strong>your plan</strong>, and only an Approval meets it — a
          disapproval or withdrawal does not. It is not the statutory deadline, which is calculated
          separately from the <strong>actual</strong> Authority Submission date +{' '}
          {major ? '2 months (Major Amendment)' : '1 month, or 2 months for a 1st Submission / Major Amendment'},
          and which no target can move.
        </p>
      </div>

      {outOfOrder && (
        <p className="mt-3 text-xs text-status-red">
          The Target Approval Date cannot be earlier than the Draft Design Completion Date. · 目標批准日期不可早於初稿目標日期。
        </p>
      )}
      {error && <p className="mt-3 text-xs text-status-red">{error}</p>}
    </Modal>
  );
}

export default function ProjectDetail() {
  const { projectId } = useParams();
  const project = getProjectById(projectId);

  const role = useStore((s) => s.role);
  const loadedOk = useStore((st) => !!st.packagesLoaded[projectId]);
  const loadPackages = useStore((s) => s.loadPackages);
  const addPackage = useStore((s) => s.addPackage);
  const updatePackage = useStore((s) => s.updatePackage);
  const updateSubmission = useStore((s) => s.updateSubmission);
  const deleteSubmission = useStore((s) => s.deleteSubmission);
  const deletePackage = useStore((s) => s.deletePackage);
  const pushNotification = useStore((s) => s.pushNotification);
  const addSubmission = useStore((s) => s.addSubmission);
  const loadProjectSubmissionStates = useStore((s) => s.loadProjectSubmissionStates);
  const unreadableSubmissions = useStore((s) => s.unreadableSubmissions);
  const archiveSubmissionRecords = useStore((s) => s.archiveSubmissionRecords);
  const doc = useStore((s) => s.projectPackages[projectId]);
  const submissionStates = useStore((s) => s.submissions);

  const [pkgModal, setPkgModal] = useState(null); // { editing?: pkg }
  const [subModal, setSubModal] = useState(null); // pkg
  const [confirmDelete, setConfirmDelete] = useState(null); // pkg
  const [subEdit, setSubEdit] = useState(null); // { pkg, submission }
  const [subDelete, setSubDelete] = useState(null); // { pkg, submission, state }

  // Packages first, then every submission's state so each row can show where it
  // stands (in progress, or the outcome it finished on).
  useEffect(() => {
    loadPackages(projectId).then(() => loadProjectSubmissionStates(projectId));
  }, [projectId, loadPackages, loadProjectSubmissionStates]);

  if (!project) {
    return (
      <div className="py-20 text-center">
        <AlertCircle className="mx-auto mb-4 h-12 w-12 text-slate-300" />
        <h2 className="text-xl font-bold text-slate-700">Project Not Found</h2>
        <Link to="/" className="mt-2 inline-block text-brand hover:underline">
          Return to Dashboard
        </Link>
      </div>
    );
  }

  const packages = doc?.packages || [];
  const submissionsOf = (packageId) => doc?.submissions?.[packageId] || [];
  const allowManage = can(role, ACTIONS.MANAGE);
  const allowAdd = allowManage && !doc?.closed; // a completed project is reopened first

  return (
    <div className="space-y-6">
      <nav className="flex items-center gap-2 text-sm text-slate-500">
        <Link to="/" className="hover:text-brand">
          Dashboard
        </Link>
        <ChevronRight className="h-4 w-4" />
        <span className="font-medium text-slate-800">{project.id}</span>
      </nav>

      <GlassCard>
        <ProjectCompletion project={project}>
          {(completeButton) => (
            <>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <h1 className="text-2xl font-bold text-slate-800">{project.name}</h1>
                  <Badge tone={project.type === 'Tender' ? 'amber' : 'blue'}>{project.type}</Badge>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Link to={`/project/${project.id}/audit`}>
                    <Button variant="secondary" icon={FileCheck2}>
                      ISO 9001 Audit
                    </Button>
                  </Link>
                  {completeButton}
                </div>
              </div>
              <p className="max-w-3xl text-sm text-slate-600">{project.description}</p>
              <div className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-xs text-slate-500">
                <span>
                  <strong className="text-slate-700">Client:</strong> {project.client || '—'}
                </span>
                <span>
                  <strong className="text-slate-700">Consultant:</strong> {project.consultant || '—'}
                </span>
                <span>
                  <strong className="text-slate-700">Period:</strong> {project.commencementDate || '—'} →{' '}
                  {project.completionDate || '—'}
                </span>
                {project.googleMapLink && (
                  <a
                    href={project.googleMapLink}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-medium text-brand hover:underline"
                  >
                    <MapPin className="h-3.5 w-3.5" />
                    Map
                  </a>
          )}
              </div>
            </>
          )}
        </ProjectCompletion>
      </GlassCard>

      {/* Authority decisions across the whole project — sits between the project
          profile and the packages, at project level rather than inside the ISO
          9001 audit set. Collapsed by default so it stays an entry point. */}
      <ApprovalRegisterPanel project={project} packages={packages} />

      <div className="flex items-center justify-between">
        <h2 className="flex items-center gap-2 text-lg font-bold text-slate-800">
          <Layers className="h-5 w-5 text-brand" />
          Submission Packages
          {packages.length > 0 && <Badge tone="slate">{packages.length}</Badge>}
        </h2>
        {allowAdd && (
          <Button icon={Plus} onClick={() => setPkgModal({})}>
            Add Package
          </Button>
        )}
      </div>

      {/* A project that failed to load must never be mistaken for an empty one.
          That mistake is what made a live project look blank, and it is one
          click away from saving the blankness over real data. */}
      {!loadedOk ? (
        <div className="flex gap-3 rounded-xl border border-amber-200 bg-amber-50/80 p-4">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
          <div className="text-xs leading-relaxed text-amber-800">
            <p className="font-semibold">
              This project could not be loaded — what you see is NOT what is saved.
            </p>
            <p className="mt-1">
              Reload the page. Adding or changing anything is blocked until it loads, so saved work
              cannot be overwritten.
            </p>
            <p className="mt-1">
              本專案未能載入，畫面所示並非已儲存的內容。請重新載入頁面；在成功載入前，新增及修改均已停用，以免覆蓋既有資料。
            </p>
          </div>
        </div>
      ) : packages.length === 0 ? (
        <EmptyState
          icon={Layers}
          title="No submission package selected for this project."
          hint={
            allowManage
              ? 'Use “Add Package” to choose the scopes of works this project actually runs.'
              : 'The Design Team has not selected any package yet.'
          }
        />
      ) : (
        <div className="space-y-4">
          {packages.map((pkg) => {
            const subs = submissionsOf(pkg.id);
            return (
              <GlassCard key={pkg.id} className="p-0">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/60 px-6 py-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-bold tracking-tight text-slate-800">{pkg.name}</h3>
                    {pkg.type === OTHERS_PACKAGE && <Badge tone="amber">Custom</Badge>}
                    <Badge tone="slate">
                      {subs.length} submission{subs.length === 1 ? '' : 's'}
                    </Badge>
                    {/* How far this package has got, without opening it. */}
                    {(() => {
                      const done = subs.filter((x) =>
                        submissionStatus(submissionStates[submissionKeyOf(project.id, pkg.id, x.id)]).done
                      ).length;
                      return done > 0 ? <Badge tone="green">{done} concluded</Badge> : null;
                    })()}
                  </div>
                  {allowManage && (
                    <div className="flex items-center gap-2">
                      <Button size="sm" variant="ghost" icon={Pencil} onClick={() => setPkgModal({ editing: pkg })}>
                        Edit
                      </Button>
                      <Button size="sm" variant="ghost" icon={Trash2} onClick={() => setConfirmDelete(pkg)}>
                        Delete
                      </Button>
                      {allowAdd && (
                        <Button size="sm" icon={Plus} onClick={() => setSubModal(pkg)}>
                          Add Submission
                        </Button>
                      )}
                    </div>
                  )}
                </div>
                {subs.length === 0 ? (
                  <p className="px-6 py-8 text-center text-xs text-slate-500">
                    No submission started for this package yet.
                  </p>
                ) : (
                  <ul className="divide-y divide-white/60">
                    {subs.map((s, i) => {
                      const subKey = submissionKeyOf(project.id, pkg.id, s.id);
                      const state = submissionStates[subKey];
                      const st = submissionStatus(state, unreadableSubmissions[subKey]);
                      const left = state?.deadline ? daysRemaining(state.deadline) : null;
                      const late = !st.done && left !== null && left < 0;
                      const soon = !st.done && left !== null && left >= 0 && left <= 7;
                      return (
                        <li key={s.id} className="flex items-stretch">
                          {/* The actions are SIBLINGS of the link, not children: a
                              button inside an anchor is invalid markup. They were
                              first tucked into the corner as bare icons and were
                              simply not found — so they now carry their labels and
                              sit where the package row puts the same two. */}
                          <Link
                            to={`/project/${project.id}/package/${pkg.id}/submission/${s.id}`}
                            className="group flex min-w-0 flex-1 flex-wrap items-center gap-4 px-6 py-4 transition hover:bg-white/50"
                          >
                            <span className="w-6 shrink-0 text-xs font-bold tabular-nums text-slate-500">
                              {String(i + 1).padStart(2, '0')}
                            </span>
                            <span
                              className={clsx(
                                'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition',
                                st.done
                                  ? 'bg-emerald-50 text-status-green'
                                  : 'bg-brand-light text-brand group-hover:bg-brand group-hover:text-white'
                              )}
                            >
                              <FileClock className="h-5 w-5" />
                            </span>

                            <div className="min-w-[12rem] flex-1">
                              <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-800 group-hover:text-brand">
                                {s.name}
                                {s.majorAmendment && <Badge tone="amber">Major</Badge>}
                                {s.externalDesigner && <Badge tone="blue">External Designer</Badge>}
                              </p>
                              {/* Stage progress, so the row says how far along it is
                                  without being opened. */}
                              <div className="mt-1.5 flex items-center gap-1.5">
                                {STAGE_ORDER.map((n) => {
                                  const stat = stageStatus(state, n);
                                  return (
                                    <span
                                      key={n}
                                      title={`Stage ${n}: ${stat}`}
                                      className={clsx(
                                        'h-1.5 w-6 rounded-full',
                                        stat === 'complete'
                                          ? 'bg-status-green'
                                          : stat === 'active'
                                            ? 'bg-brand'
                                            : 'bg-slate-200'
                                      )}
                                    />
                                  );
                                })}
                                <span className="ml-1 text-[11px] text-slate-500">
                                  {st.done ? st.label : `Stage ${st.stage}`}
                                </span>
                              </div>
                              {s.externalDesigner && (
                                <p className="mt-1 text-[11px] text-slate-500">{s.externalDesigner}</p>
                              )}
                            </div>

                            {/* Target dates aligned as a set, not run together in prose. */}
                            <dl className="hidden shrink-0 grid-cols-[5.5rem_8rem] gap-x-3 text-center lg:grid">
                              {[
                                ['Draft', s.targetDraftDate],
                                ['Target Approval', s.targetApprovalDate],
                              ].map(([label, date]) => (
                                <div key={label}>
                                  <dt className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                                    {label}
                                  </dt>
                                  <dd className="text-xs tabular-nums text-slate-700">{date || '—'}</dd>
                                </div>
                              ))}
                            </dl>

                            <div className="ml-auto flex shrink-0 items-center gap-3">
                              {/* One width for every status, or the date columns shift from row to row. */}
                              <div className="text-right lg:w-36">
                                <Badge tone={late ? 'red' : st.tone}>{st.label}</Badge>
                                {st.done && st.date && (
                                  <p className="mt-1 text-[11px] text-slate-500">Concluded {st.date}</p>
                                )}
                                {late && (
                                  <p className="mt-1 text-[11px] font-semibold text-status-red">
                                    {Math.abs(left)} day{Math.abs(left) === 1 ? '' : 's'} overdue
                                  </p>
                                )}
                                {soon && (
                                  <p className="mt-1 text-[11px] font-semibold text-amber-600">
                                    Due in {left} day{left === 1 ? '' : 's'}
                                  </p>
                                )}
                              </div>
                              <ChevronRight className="h-5 w-5 text-slate-500 transition group-hover:translate-x-0.5 group-hover:text-brand" />
                            </div>
                          </Link>
                          {allowManage && (
                            <div className="flex shrink-0 items-center gap-1 pr-4">
                              <Button
                                size="sm"
                                variant="ghost"
                                icon={Pencil}
                                aria-label={`Edit ${s.name}`}
                                onClick={() => setSubEdit({ pkg, submission: s })}
                              >
                                Edit
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                icon={Trash2}
                                aria-label={`Delete ${s.name}`}
                                onClick={() => setSubDelete({ pkg, submission: s, state })}
                              >
                                Delete
                              </Button>
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </GlassCard>
            );
          })}
        </div>
      )}

      {pkgModal && (
        <PackageModal
          open
          existing={pkgModal.editing}
          existingNames={packages.map((p) => p.name)}
          onClose={() => setPkgModal(null)}
          onSave={(payload) =>
            pkgModal.editing
              ? updatePackage(projectId, pkgModal.editing.id, payload)
              : addPackage(projectId, payload)
          }
        />
      )}

      {subModal && (
        <AddSubmissionModal
          open
          projectId={projectId}
          pkg={subModal}
          existingNames={submissionsOf(subModal.id).map((s) => s.name)}
          onClose={() => setSubModal(null)}
          onCreate={(payload) => addSubmission(projectId, subModal.id, payload)}
          onArchive={(submissionId) =>
            archiveSubmissionRecords(projectId, subModal.id, submissionId)
          }
        />
      )}

      {subEdit && (
        <EditSubmissionModal
          open
          pkg={subEdit.pkg}
          submission={subEdit.submission}
          existingNames={submissionsOf(subEdit.pkg.id).map((s) => s.name)}
          hasRecords={
            (submissionStates[submissionKeyOf(project.id, subEdit.pkg.id, subEdit.submission.id)]?.records || [])
              .length > 0
          }
          stage1Date={
            submissionStates[submissionKeyOf(project.id, subEdit.pkg.id, subEdit.submission.id)]?.completion?.[1] || ''
          }
          onClose={() => setSubEdit(null)}
          onSave={(payload) =>
            updateSubmission(projectId, subEdit.pkg.id, subEdit.submission.id, payload)
          }
        />
      )}

      {subDelete && (
        <Modal
          open
          title="Delete Submission"
          onClose={() => setSubDelete(null)}
          footer={
            <>
              <Button variant="secondary" onClick={() => setSubDelete(null)}>
                Cancel
              </Button>
              <Button
                variant="danger"
                onClick={async () => {
                  try {
                    await deleteSubmission(projectId, subDelete.pkg.id, subDelete.submission.id);
                    setSubDelete(null);
                  } catch (e) {
                    pushNotification({ kind: 'system', title: 'Submission not fully deleted', body: e?.message || String(e) });
                  }
                }}
              >
                Delete Submission
              </Button>
            </>
          }
        >
          <p className="text-sm text-slate-700">
            Delete <strong>{subDelete.submission.name}</strong> from {subDelete.pkg.name}?
          </p>
          <p className="mt-1 text-xs text-slate-500">
            確定刪除 {subDelete.pkg.name} 的「{subDelete.submission.name}」？
          </p>
          {(subDelete.state?.records || []).length > 0 && (
            <div className="mt-3 flex gap-3 rounded-lg border border-red-200 bg-red-50/80 p-3">
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-status-red" />
              <div className="text-xs leading-relaxed text-red-800">
                <p>
                  This submission holds{' '}
                  <strong>{(subDelete.state.records || []).length} record(s)</strong>. All of them, and every
                  uploaded file, are deleted for good — from the database and from Nextcloud. This cannot be undone.
                </p>
                <p className="mt-1">
                  此 submission 尚有紀錄。所有紀錄及已上傳文件會從資料庫及 Nextcloud 永久刪除，無法復原。
                </p>
              </div>
            </div>
          )}
        </Modal>
      )}

      {confirmDelete && (
        <Modal
          open
          title="Delete Submission Package"
          onClose={() => setConfirmDelete(null)}
          footer={
            <>
              <Button variant="secondary" onClick={() => setConfirmDelete(null)}>
                Cancel
              </Button>
              <Button
                variant="danger"
                onClick={async () => {
                  try {
                    await deletePackage(projectId, confirmDelete.id);
                    setConfirmDelete(null);
                  } catch (e) {
                    pushNotification({ kind: 'system', title: 'Package not fully deleted', body: e?.message || String(e) });
                  }
                }}
              >
                Delete Package
              </Button>
            </>
          }
        >
          <p className="text-sm text-slate-700">
            Delete <strong>{confirmDelete.name}</strong> from {project.id}?
          </p>
          {submissionsOf(confirmDelete.id).length > 0 && (
            <div className="mt-3 flex gap-3 rounded-lg border border-red-200 bg-red-50/80 p-3">
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-status-red" />
              <p className="text-xs leading-relaxed text-red-800">
                This package still holds{' '}
                <strong>{submissionsOf(confirmDelete.id).length} submission(s)</strong>. Deleting it deletes all of
                them for good — every record from the database and every uploaded file from Nextcloud. This cannot
                be undone.
              </p>
            </div>
          )}
        </Modal>
      )}
    </div>
  );
}
