import { useEffect, useRef, useState, lazy, Suspense } from 'react';
import { useParams, Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Lock,
  CheckCircle2,
  ChevronRight,
  Circle,
  ShieldAlert,
  X,
  Plus,
  Pencil,
  Send,
  ClipboardList,
  Sparkles,
} from 'lucide-react';
import clsx from 'clsx';
import { STAGES, STAGE_META, STAGE_ORDER, AUTHORITIES } from '../models/schema';
import { getProjectById } from '../data/mockProjects';
import { useStore, submissionKeyOf } from '../store/useStore';
import { isStageUnlocked, currentStageOf, lastSubmittedDate, stageStatus } from '../lib/stageMachine';
import { submissionStatus } from '../lib/submissionStatus';
import { computeStatutoryDeadline } from '../lib/sla';
import { can, ACTIONS } from '../lib/permissions';
import IncomingMaterials from '../components/IncomingMaterials';
import VersionedUpload from '../components/VersionedUpload';
import IssuedVersionsPanel from '../components/IssuedVersionsPanel';
import CommentThread from '../components/CommentThread';
import DeadlineTracker from '../components/DeadlineTracker';
import StageCompletion from '../components/StageCompletion';
import AuthorityOutcome from '../components/AuthorityOutcome';
import AuditReminder from '../components/AuditReminder';
// Loaded on open. Same reason as the Approval Register: it reads uploaded PDFs,
// so it drags pdf.js in with it.
const OutgoingIssueModal = lazy(() => import('../components/OutgoingIssueModal'));
import { hasChecklist } from '../models/checklist';
import { hasDesignChange } from '../models/designChange';
import { Badge, Button, GlassCard, Input } from '../components/ui';

const AUTHORITY_OTHERS = 'Others';

// ---------------------------------------------------------------------------
// The per-Submission workspace: three sequential Stages as tabs. A locked stage
// cannot be opened at all — the gate is enforced here, not merely styled.
// ---------------------------------------------------------------------------

/**
 * The three stages are strictly sequential, so they are drawn as a stepper
 * rather than three equal tabs: a connector line carries the eye forward and
 * fills in as each stage completes, which says "where am I in this process"
 * at a glance — the question tabs alone leave unanswered.
 */
function StageTabs({ state, active, onSelect }) {
  return (
    <div className="glass-panel flex flex-col gap-1 p-2 sm:flex-row sm:items-stretch">
      {STAGE_ORDER.map((s, i) => {
        const meta = STAGE_META[s];
        const st = stageStatus(state, s);
        const locked = st === 'locked';
        const done = st === 'complete';
        const Icon = done ? CheckCircle2 : locked ? Lock : Circle;
        const prevDone = i > 0 && stageStatus(state, STAGE_ORDER[i - 1]) === 'complete';
        return (
          <div key={s} className="flex flex-1 items-stretch">
            {/* Connector: solid once the stage before it is finished. */}
            {i > 0 && (
              <span aria-hidden className="hidden shrink-0 items-center px-1 sm:flex">
                <span
                  className={clsx(
                    'h-0.5 w-4 rounded-full transition-colors duration-300',
                    prevDone ? 'bg-status-green' : 'bg-slate-300'
                  )}
                />
              </span>
            )}
            <button
              disabled={locked}
              onClick={() => onSelect(s)}
              aria-current={active === s ? 'step' : undefined}
              className={clsx(
                'flex flex-1 items-center gap-3 rounded-xl px-4 py-3 text-left transition duration-200',
                active === s && 'bg-brand text-white shadow-glass',
                active !== s && !locked && 'hover:bg-white/70',
                active !== s && done && 'bg-emerald-50/60',
                locked && 'cursor-not-allowed opacity-60'
              )}
            >
              <span
                className={clsx(
                  'flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition',
                  active === s
                    ? 'bg-white/20 text-white'
                    : done
                      ? 'bg-status-green text-white'
                      : locked
                        ? 'bg-slate-200 text-slate-500'
                        : 'bg-brand-light text-brand'
                )}
              >
                <Icon className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <div
                  className={clsx(
                    'text-[10px] font-semibold uppercase tracking-[0.08em]',
                    active === s ? 'text-blue-100' : 'text-slate-500'
                  )}
                >
                  Stage {s}
                </div>
                <div className={clsx('text-sm font-bold leading-tight', active === s ? 'text-white' : 'text-slate-800')}>
                  {meta.title}
                </div>
                <div className={clsx('truncate text-xs', active === s ? 'text-blue-100' : 'text-slate-500')}>
                  {locked ? 'Complete the previous stage' : done ? 'Completed' : meta.subtitle}
                </div>
              </div>
            </button>
          </div>
        );
      })}
    </div>
  );
}

function AuthoritySelector({ project, pkg, submission, state }) {
  const role = useStore((s) => s.role);
  const setAuthorities = useStore((s) => s.setAuthorities);
  const confirm = useStore((s) => s.confirm);
  const saved = state?.authorities || [];
  const confirmedAt = state?.authoritiesConfirmedAt;
  const confirmedBy = state?.authoritiesConfirmedBy;
  const allowed = can(role, ACTIONS.MANAGE, { stage: STAGES.AUTHORITY });

  const [buffer, setBuffer] = useState(saved);
  const [othersText, setOthersText] = useState('');
  const [editing, setEditing] = useState(saved.length === 0);

  // Re-sync the working set when the confirmed value loads/changes.
  useEffect(() => {
    setBuffer(state?.authorities || []);
    setEditing((state?.authorities || []).length === 0);
  }, [confirmedAt]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = (a) => setBuffer((b) => (b.includes(a) ? b.filter((x) => x !== a) : [...b, a]));
  const addOther = () => {
    const v = othersText.trim();
    if (v && !buffer.includes(v)) setBuffer((b) => [...b, v]);
    setOthersText('');
  };
  const removeChip = (a) => setBuffer((b) => b.filter((x) => x !== a));

  const commit = async () => {
    if (!buffer.length) return;
    const ok = await confirm({
      title: 'Confirm submitting authorities',
      message: `Confirm that ${buffer.join(', ')} ${buffer.length > 1 ? 'are' : 'is'} reviewing this submission?`,
      confirmLabel: 'Confirm',
    });
    if (!ok) return;
    await setAuthorities(project.id, pkg.id, submission.id, buffer);
    setEditing(false);
  };

  // ----- Confirmed (read-only) view --------------------------------------
  if (!editing) {
    return (
      <GlassCard
        title="Submitting Authorities"
        help="submittingAuthorities"
        subtitle="The statutory bodies confirmed to be reviewing this submission."
        icon={ShieldAlert}
        actions={
          allowed && (
            <Button size="sm" variant="secondary" icon={Pencil} onClick={() => setEditing(true)}>
              Edit
            </Button>
          )
        }
      >
        <div className="flex flex-wrap gap-2">
          {saved.map((a) => (
            <Badge key={a} tone="blue">
              {a}
            </Badge>
          ))}
        </div>
        {confirmedAt && (
          <p className="mt-3 text-[11px] text-slate-500">
            Confirmed by {confirmedBy || '—'} on {new Date(confirmedAt).toLocaleString('en-GB')}
          </p>
        )}
      </GlassCard>
    );
  }

  // ----- Edit / select view ----------------------------------------------
  return (
    <GlassCard
      title="Submitting Authorities"
      help="submittingAuthorities"
      subtitle="Select the statutory bodies, then confirm which are reviewing this submission."
      icon={ShieldAlert}
    >
      <div className="flex flex-wrap gap-2">
        {AUTHORITIES.map((a) => (
          <button
            key={a}
            disabled={!allowed}
            onClick={() => toggle(a)}
            className={clsx(
              'rounded-lg px-4 py-2 text-sm font-bold transition disabled:cursor-not-allowed',
              buffer.includes(a) ? 'bg-brand text-white shadow-sm' : 'bg-white/70 text-slate-600 hover:bg-white'
            )}
          >
            {a}
          </button>
        ))}
      </div>

      {allowed && (
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <Input
            label={`${AUTHORITY_OTHERS} (free text)`}
            placeholder="e.g. WSD"
            value={othersText}
            onChange={(e) => setOthersText(e.target.value)}
            className="min-w-[12rem]"
          />
          <Button size="sm" variant="secondary" icon={Plus} disabled={!othersText.trim()} onClick={addOther}>
            Add
          </Button>
        </div>
      )}

      {buffer.length > 0 && (
        <div className="mt-4 flex flex-wrap gap-2">
          {buffer.map((a) => (
            <span
              key={a}
              className="inline-flex items-center gap-1.5 rounded-full bg-brand-light px-3 py-1 text-xs font-semibold text-brand"
            >
              {a}
              {allowed && (
                <button onClick={() => removeChip(a)} className="text-brand/60 hover:text-status-red" title="Remove">
                  <X className="h-3 w-3" />
                </button>
              )}
            </span>
          ))}
        </div>
      )}

      {allowed && (
        <div className="mt-5 flex justify-end gap-2 border-t border-white/60 pt-4">
          {saved.length > 0 && (
            <Button variant="secondary" onClick={() => { setBuffer(saved); setEditing(false); }}>
              Cancel
            </Button>
          )}
          <Button icon={CheckCircle2} disabled={!buffer.length} onClick={commit}>
            Confirm Authorities
          </Button>
        </div>
      )}
      {!allowed && buffer.length === 0 && (
        <p className="mt-3 text-xs text-slate-500">No authority confirmed yet.</p>
      )}
    </GlassCard>
  );
}

/**
 * One page per submission. Without the key, going straight from one submission
 * to another kept the first one's open stage and its chosen, unsaved files.
 */
export default function SubmissionView() {
  const { projectId, packageId, submissionId } = useParams();
  return <SubmissionPage key={submissionKeyOf(projectId, packageId, submissionId)} />;
}

function SubmissionPage() {
  const { projectId, packageId, submissionId } = useParams();
  const project = getProjectById(projectId);

  const navigate = useNavigate();
  const role = useStore((s) => s.role);
  const pushNotification = useStore((s) => s.pushNotification);
  const loadSubmission = useStore((s) => s.loadSubmission);
  const loadPackages = useStore((s) => s.loadPackages);
  const setDeadline = useStore((s) => s.setDeadline);
  const state = useStore((s) => s.submissions[submissionKeyOf(projectId, packageId, submissionId)]);
  const unreadable = useStore((s) => s.unreadableSubmissions[submissionKeyOf(projectId, packageId, submissionId)]);
  const doc = useStore((s) => s.projectPackages[projectId]);
  const [activeStage, setActiveStage] = useState(null);
  // Opened when Stage 2 closes: the package has gone out, so the Outgoing
  // Register is offered for review before anything is written to it.
  const [outgoingOpen, setOutgoingOpen] = useState(false);

  const pkg = doc?.packages?.find((p) => p.id === packageId);
  const submissionMeta = doc?.submissions?.[packageId]?.find((x) => x.id === submissionId);

  useEffect(() => {
    loadSubmission(projectId, packageId, submissionId);
    loadPackages(projectId);
  }, [projectId, packageId, submissionId, loadSubmission, loadPackages]);

  // Open on the earliest incomplete stage once state arrives — or on the comment
  // a Dashboard timeline link points at.
  const [params] = useSearchParams();
  const wantComment = params.get('comment');
  useEffect(() => {
    if (!state || activeStage !== null) return;
    const target = wantComment && state.records?.find((r) => r.id === wantComment);
    setActiveStage(target?.stage || currentStageOf(state));
  }, [state, activeStage, wantComment]);
  const scrolledTo = useRef(null);
  useEffect(() => {
    if (!wantComment || scrolledTo.current === wantComment) return;
    const el = document.getElementById(`comment-${wantComment}`);
    if (!el) return;
    scrolledTo.current = wantComment;
    el.scrollIntoView({ block: 'start' });
  });

  if (!project) {
    return <p className="text-sm text-slate-500">Project not found.</p>;
  }
  // The packages doc is loaded async and carries the package plus the
  // submission's target dates and Major Amendment flag, so wait for it rather
  // than rendering against a guess.
  if (!doc || !state || activeStage === null) {
    return <p className="text-sm text-slate-500">Loading submission…</p>;
  }
  if (!pkg || !submissionMeta) {
    return (
      <div className="py-16 text-center">
        <p className="text-sm font-semibold text-slate-600">Submission not found.</p>
        <Link to={`/project/${projectId}`} className="mt-2 inline-block text-sm text-brand hover:underline">
          Back to {projectId}
        </Link>
      </div>
    );
  }

  const submission = submissionMeta;
  // Named by its outcome: a disapproval must not read as a green "Completed".
  const status = submissionStatus(state, unreadable);
  // Records flagged for cleanup by the old soft-delete (before 2026-12-18) stay
  // hidden; deletes are permanent now, so nothing new is flagged. One filter keeps
  // every downstream component (and all derived version/comment lists) consistent.
  const records = (state.records || []).filter((r) => !r.flaggedForCleanup);

  // Recording the Stage 2 completion date starts the statutory clock.
  const handleCompleted = async (stage, date) => {
    if (stage === STAGES.SUBMISSION) {
      const due = computeStatutoryDeadline(date, submission);
      await setDeadline(projectId, packageId, submissionId, due, null);
      // Closing Stage 2 IS the outgoing event the register exists to record.
      // The dialog explains the AI reading and waits for Start (SCL, 2026-12-23).
      setOutgoingOpen(true);
    }
    const next = STAGE_ORDER[STAGE_ORDER.indexOf(stage) + 1];
    if (next) setActiveStage(next);
  };

  // The checklist is a full ISO 9001 page rather than a modal, so this hands off
  // to the audit workspace with the right package and submission already open.
  const openChecklist = () => {
    pushNotification({
      kind: 'system',
      title: 'Generating checklist',
      body: `${pkg.name} · ${submission.name} — opening the BD design-submission checklist.`,
    });
    navigate(
      `/project/${projectId}/audit?doc=checklist&pkg=${encodeURIComponent(pkg.type)}&sub=${encodeURIComponent(
        submission.id
      )}`
    );
  };

  // The Design Quality Plan's Design Change page — why this submission happened.
  const openDesignChange = () => {
    pushNotification({
      kind: 'system',
      title: 'Generating Design Change page',
      body: `${pkg.name} · ${submission.name} — pre-filling from the Stage 1 incoming materials.`,
    });
    navigate(
      `/project/${projectId}/audit?doc=dqp&pkg=${encodeURIComponent(`dc:${pkg.type}:${submission.id}`)}&sub=${encodeURIComponent(
        submission.id
      )}`
    );
  };

  return (
    <div className="space-y-6">
      <nav className="flex items-center gap-2 text-sm text-slate-500">
        <Link to="/" className="hover:text-brand">
          Dashboard
        </Link>
        <ChevronRight className="h-4 w-4" />
        <Link to={`/project/${project.id}`} className="hover:text-brand">
          {project.id}
        </Link>
        <ChevronRight className="h-4 w-4" />
        <span className="font-medium text-slate-800">
          {pkg.name} · {submission.name}
        </span>
      </nav>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold capitalize text-slate-800">{submission.name}</h1>
          <p className="mt-1 text-sm text-slate-500">
            {project.name} · {pkg.name}
          </p>
        </div>
        <Badge tone={status.tone}>{status.label}</Badge>
      </div>

      {unreadable && (
        <p role="alert" className="rounded-xl border border-red-300 bg-red-50 p-4 text-sm text-status-red">
          This submission could not be read, so what is below may be incomplete and nothing can be saved. Reload the
          page. · 未能讀取此 submission，以下內容可能不完整，亦不能儲存，請重新載入頁面。
        </p>
      )}

      <StageTabs state={state} active={activeStage} onSelect={setActiveStage} />

      {!isStageUnlocked(state, activeStage) ? (
        <GlassCard title="Stage Locked" icon={Lock} help="stageGating">
          <p className="text-sm text-slate-500">Complete the previous stage before opening this one.</p>
        </GlassCard>
      ) : (
        <div className="space-y-6">
          {activeStage === STAGES.DESIGN && (
            <>
              <IncomingMaterials
                project={project}
                pkg={pkg}
                submission={submission}
                stage={STAGES.DESIGN}
                records={records}
              />
              <VersionedUpload
                project={project}
                pkg={pkg}
                submission={submission}
                stage={STAGES.DESIGN}
                records={records}
                title="Draft Design"
                help="draftDesign"
                subtitle="Internal draft for review (Stage1_Draft* on Nextcloud). Report and Drawings upload separately."
                versionPrefix="D"
                versionStart={0}
                block="draft"
                dateLabel="Draft date"
              />
              <CommentThread
                project={project}
                pkg={pkg}
                submission={submission}
                stage={STAGES.DESIGN}
                records={records}
                title="Internal Review"
                help="internalReview"
                subtitle="QS, Tender, Procurement, Site Team and Management comment here; the Design Team replies. Cycles until resolved."
              />
              <VersionedUpload
                project={project}
                pkg={pkg}
                submission={submission}
                stage={STAGES.DESIGN}
                records={records}
                title="Submission Design"
                help="submissionDesign"
                subtitle="The issue that goes out to the consultant (Stage1_Sub* on Nextcloud). Internal Review may still cycle against it."
                versionPrefix="SD"
                versionStart={1}
                block="submission"
                dateLabel="Submit date"
              />
            </>
          )}

          {activeStage === STAGES.SUBMISSION && (
            <>
              <IssuedVersionsPanel
                records={records}
                stage={STAGES.DESIGN}
                title="Issued to Consultant"
                subtitle={
                  state.completion?.[1]
                    ? `The version sent out on ${state.completion[1]}, at Stage 1 completion.`
                    : 'The latest Submission Design version from Stage 1.'
                }
                badge="First External Issue"
                help="issuedToConsultant"
                reportLabel="Submission Report"
                drawingsLabel="Submission Drawings"
                emptyText="No Submission Design version was uploaded before Stage 1 closed."
              />
              <CommentThread
                project={project}
                pkg={pkg}
                submission={submission}
                stage={STAGES.SUBMISSION}
                records={records}
                withChannel
                title="External Review"
                help="externalReview"
                subtitle="Consultant / Main Con / MTR / ICE / Client comments collected by the Design Team, with replies."
              />
              <VersionedUpload
                project={project}
                pkg={pkg}
                submission={submission}
                stage={STAGES.SUBMISSION}
                records={records}
                title="Reviewed Submission"
                help="reviewedSubmission"
                subtitle="Revised issue after consultant comments. Report and Drawings upload separately."
                versionPrefix="R"
                versionStart={1}
                dateLabel="Submit date"
              />
              {/* Re-open the register for this issue — for when it was skipped
                  at completion, or the issued drawings were revised since. */}
              {state.completion?.[STAGES.SUBMISSION] && can(role, ACTIONS.MANAGE) && (
                <GlassCard
                  title="Outgoing Register"
                  help="outgoingRegister"
                  subtitle="This package went out at Stage 2 completion. Record that issue in the ISO 9001 Outgoing Register."
                  icon={Send}
                  actions={
                    <div className="flex flex-wrap items-center gap-2">
                      {/* The checklist is filled at the same moment, but it is a
                          separate ISO 9001 document with its own page. */}
                      {hasDesignChange(pkg.type) && (
                        <Button size="sm" variant="secondary" icon={Sparkles} onClick={openDesignChange}>
                          Design Change
                        </Button>
                      )}
                      {hasChecklist(pkg.type) && (
                        <Button size="sm" variant="secondary" icon={ClipboardList} onClick={openChecklist}>
                          Fill Checklist
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="secondary"
                        icon={Send}
                        onClick={() => setOutgoingOpen(true)}
                      >
                        Update Register
                      </Button>
                    </div>
                  }
                >
                  <p className="text-xs text-slate-500">
                    Drawing No., title and revision are read from the issued drawings PDF; the issue date is copied
                    from the issued version's own date.
                    {hasChecklist(pkg.type) && (
                      <>
                        {' '}
                        The BD design-submission checklist for {pkg.name} is filled per submission — the second and
                        later submissions start from the last saved one.
                      </>
                    )}
                  </p>
                </GlassCard>
              )}
            </>
          )}

          {activeStage === STAGES.AUTHORITY && (
            <>
              <AuditReminder project={project} pkg={pkg} submission={submission} state={state} />
              <IssuedVersionsPanel
                records={records}
                stage={STAGES.SUBMISSION}
                title="Submitted to Authority"
                subtitle={
                  state.completion?.[2]
                    ? `The Reviewed Submission submitted to the authority on ${lastSubmittedDate(state)}.`
                    : 'The latest Reviewed Submission from Stage 2.'
                }
                badge={status.done ? undefined : 'Under Authority Review'}
                help="submittedToAuthority"
                reportLabel="Reviewed Report"
                drawingsLabel="Reviewed Drawings"
                emptyText="No Reviewed Submission version was uploaded before Stage 2 closed."
              />
              <DeadlineTracker project={project} pkg={pkg} submission={submission} state={state} />
              <AuthoritySelector project={project} pkg={pkg} submission={submission} state={state} />
              <CommentThread
                project={project}
                pkg={pkg}
                submission={submission}
                stage={STAGES.AUTHORITY}
                records={records}
                title="Authority Comments"
                help="authorityComments"
                subtitle="Comments from the statutory authorities, uploaded by the Design Team, with replies."
              />
              <VersionedUpload
                project={project}
                pkg={pkg}
                submission={submission}
                stage={STAGES.AUTHORITY}
                records={records}
                title="Final Submission"
                help="finalSubmission"
                subtitle="Final issue resolving authority comments. Report and Drawings upload separately."
                versionPrefix="F"
                versionStart={1}
                dateLabel="Submit date"
              />
              <AuthorityOutcome
                project={project}
                pkg={pkg}
                submission={submission}
                state={state}
                onCompleted={handleCompleted}
              />
            </>
          )}

          {/* Stage 1 & 2 close with a simple date node; Stage 3 uses the outcome machine above. */}
          {activeStage !== STAGES.AUTHORITY && (
            <StageCompletion
              project={project}
              pkg={pkg}
              submission={submission}
              stage={activeStage}
              state={state}
              onCompleted={handleCompleted}
            />
          )}
        </div>
      )}

      {outgoingOpen && (
        <Suspense fallback={null}>
        <OutgoingIssueModal
          project={project}
          pkg={pkg}
          submission={submission}
          records={records}
          onClose={() => setOutgoingOpen(false)}
        />
        </Suspense>
      )}
    </div>
  );
}
