import { useCallback, useEffect, useRef, useState, lazy, Suspense } from 'react';
import clsx from 'clsx';
import {
  Gavel,
  UploadCloud,
  Loader2,
  Flag,
  CheckCircle2,
  RotateCcw,
  XCircle,
  FileText,
  PenLine,
  Mail,
  Save,
  X,
  Stamp,
  } from 'lucide-react';
import {
  RECORD_TYPES,
  DOC_TYPES,
  AUTHORITY_OUTCOMES,
  createOutcomeRecord,
  createResubmissionRecord,
  createCompletionRecord,
  createVersionRecord,
} from '../models/schema';
import { useStore } from '../store/useStore';
import { uploadDocument } from '../lib/upload';
import { can, ACTIONS, canChangeRecord } from '../lib/permissions';
import { approvalProgress, slipLabel } from '../lib/targets';
import { computeStatutoryDeadline } from '../lib/sla';
import { todayISO } from '../lib/dates';
import { Badge, Button, EmptyState, GlassCard, Input, Select, TextArea } from './ui';
import RecordActions from './RecordActions';
import UploadProgress from './UploadProgress';
import VersionedUpload from './VersionedUpload';
import FileActions from './FileActions';
// Loaded only when opened. It pulls in pdf.js to read the uploaded PDFs, which
// is the single largest thing in the build — no reason every visitor downloads
// it before they have opened anything.
const ApprovalRegisterModal = lazy(() => import('./ApprovalRegisterModal'));
import { RECORDED_OUTCOMES } from '../models/approvalRegister';

// ---------------------------------------------------------------------------
// Stage 3 outcome state machine. Flow:
//   Awaiting decision → record Authority Decision (Approval / Disapproval /
//   Withdraw / Withdraw and Resubmit) → outcome-specific documents →
//   complete (Approval / End) OR resubmit (resets the wait, keeps history).
//
// "Current" outcome = the latest outcome recorded AFTER the latest resubmission,
// so a resubmission cleanly reopens the wait while all history is retained.
// ---------------------------------------------------------------------------

function currentOutcome(records) {
  const latestResub = records
    .filter((r) => r.type === RECORD_TYPES.RESUBMISSION)
    .reduce((m, r) => Math.max(m, +new Date(r.timestamp)), 0);
  return (
    records
      .filter((r) => r.type === RECORD_TYPES.OUTCOME && +new Date(r.timestamp) > latestResub)
      .sort((a, b) => +new Date(b.timestamp) - +new Date(a.timestamp))[0] || null
  );
}

const outcomeTone = {
  Approval: 'green',
  Disapproval: 'red',
  Withdraw: 'amber',
  'Withdraw and Resubmit': 'amber',
};

const SAVE_FIRST =
  'A chosen file is not saved yet. Save it or remove it first. · 有檔案未儲存，請先儲存或移除。';

const failText = (e) => e?.message || 'Not saved. Try again. · 未能儲存，請再試。';

/** Why the button beside it is off, or what went wrong. */
function ActionNote({ error, pending }) {
  if (error) return <p role="alert" className="mt-2 text-right text-xs text-status-red">{error}</p>;
  if (pending) return <p className="mt-2 text-right text-xs text-amber-700">{SAVE_FIRST}</p>;
  return null;
}

/**
 * Decisions that a re-submission has since superseded. They no longer drive the
 * stage, but they happened, so they stay on the page.
 */
function EarlierDecisions({ records, current }) {
  const list = records
    .filter(
      (r) => (r.type === RECORD_TYPES.OUTCOME && r.id !== current?.id) || r.type === RECORD_TYPES.RESUBMISSION
    )
    .sort((a, b) => +new Date(a.timestamp) - +new Date(b.timestamp));
  if (!list.length) return null;
  return (
    <div className="mb-4 rounded-lg bg-white/60 p-3 text-xs text-slate-600">
      <p className="mb-1.5 font-semibold text-slate-700">Earlier decisions · 過往決定</p>
      <ul className="space-y-1">
        {list.map((r) => (
          <li key={r.id} className="break-words">
            <span className="tabular-nums">{r.date}</span> ·{' '}
            {r.type === RECORD_TYPES.RESUBMISSION ? 'Re-submitted to authority' : r.outcome}
            {r.note && ` — ${r.note}`} <span className="text-slate-500">({r.author})</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// Compact single-file uploader for outcome documents (letters, stamped drawings).
function OutcomeUpload({ project, pkg, submission, docType, label, icon: Icon, records, subtitle, dateLabel = 'Document date', onSaved, onPending }) {
  const role = useStore((s) => s.role);
  const currentUser = useStore((s) => s.currentUser);
  const appendRecord = useStore((s) => s.appendRecord);
  const updateRecord = useStore((s) => s.updateRecord);
  const deleteRecord = useStore((s) => s.deleteRecord);
  const inputRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [stagedFile, setStagedFile] = useState(null); // picked, not yet uploaded
  const [keyDate, setKeyDate] = useState(todayISO()); // key date for the staged upload
  const [progress, setProgress] = useState(null);
  const [editing, setEditing] = useState(null); // { id, note, keyDate }

  const docs = records.filter(
    (r) => r.type === RECORD_TYPES.VERSION && r.stage === 3 && r.docType === docType
  );
  const allowed = can(role, ACTIONS.UPLOAD, { stage: 3 });
  const pending = !!stagedFile;
  useEffect(() => {
    onPending?.(docType, pending);
    return () => onPending?.(docType, false); // the card went away, its file with it
  }, [docType, pending, onPending]);

  const save = async () => {
    if (!stagedFile) return;
    setBusy(true);
    setError('');
    try {
      const { fileName, fileUrl } = await uploadDocument({
        file: stagedFile,
        project,
        pkg,
        submission,
        stage: 3,
        docType,
        version: `n${docs.length + 1}`,
        onProgress: setProgress,
      });
      await appendRecord(
        project.id,
        pkg.id,
        submission.id,
        createVersionRecord({ author: currentUser, role, stage: 3, docType, version: '', fileName, fileUrl, block: 'outcome', keyDate })
      );
      // Keep the date just used: an approval letter and its stamped drawings
      // carry the same date, and they are uploaded one after the other.
      setStagedFile(null);
      onSaved?.();
    } catch (err) {
      setError(err.message || 'Save failed — nothing was stored.');
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  return (
    <div className="rounded-xl border border-white/70 bg-white/50 p-4">
      <div className="mb-2 flex items-center gap-2">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-light text-brand">
          <Icon className="h-4 w-4" />
        </span>
        <div>
          <div className="text-sm font-bold text-slate-800">{label}</div>
          {subtitle && <div className="text-[11px] text-slate-500">{subtitle}</div>}
        </div>
        <Badge tone="slate" className="ml-auto">
          {docs.length}
        </Badge>
      </div>
      <input
        ref={inputRef}
        type="file"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) setStagedFile(f);
        }}
      />
      {allowed && !stagedFile && (
        <Button
          variant="secondary"
          className="w-full"
          icon={UploadCloud}
          disabled={busy}
          onClick={() => inputRef.current?.click()}
        >
          Choose {label} file
        </Button>
      )}

      {/* Staged, not yet saved — nothing has been written anywhere yet. */}
      {allowed && stagedFile && (
        <div className="rounded-lg border border-dashed border-brand/50 bg-brand-light/40 p-3">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <Badge tone="amber">Not saved yet</Badge>
              <p className="mt-1 truncate text-xs font-medium text-slate-700">{stagedFile.name}</p>
            </div>
            <button
              onClick={() => setStagedFile(null)}
              disabled={busy}
              className="shrink-0 rounded p-1 text-slate-500 transition hover:text-status-red disabled:opacity-50"
              title="Remove staged file"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <Input
            label={dateLabel}
            type="date"
            className="mt-2"
            value={keyDate}
            disabled={busy}
            onChange={(e) => setKeyDate(e.target.value)}
          />
          <UploadProgress progress={progress} className="mt-3" />
          <Button
            className="mt-3 w-full"
            icon={busy ? Loader2 : Save}
            disabled={busy}
            onClick={save}
          >
            {busy ? 'Saving…' : `Save ${label}`}
          </Button>
        </div>
      )}
      {error && <p className="mt-2 text-center text-xs text-status-red">{error}</p>}
      <div className="mt-3 space-y-2">
        {docs.map((r, i) => {
          const owned = canChangeRecord(role, currentUser, r);
          const isEditing = editing?.id === r.id;
          return (
            <div key={r.id} className="rounded-lg bg-white/70 px-3 py-2">
              <div className="flex items-center justify-between">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="text-xs font-bold tabular-nums text-slate-500">
                    #{String(docs.length - i).padStart(2, '0')}
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      {r.keyDate && <Badge tone="blue">{dateLabel}: {r.keyDate}</Badge>}
                      <span className="truncate text-xs font-medium text-slate-700">{r.fileName}</span>
                    </div>
                    {r.note && !isEditing && (
                      <p className="mt-0.5 whitespace-pre-wrap break-words text-xs text-slate-600">{r.note}</p>
                    )}
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      {new Date(r.timestamp).toLocaleString('en-GB')} · {r.author}
                      {r.editedAt && ' · (edited)'}
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <FileActions fileUrl={r.fileUrl} fileName={r.fileName} />
                  {owned && (
                    <RecordActions
                      onEdit={() => setEditing({ id: r.id, note: r.note || '', keyDate: r.keyDate || '' })}
                      onDelete={() => deleteRecord(project.id, pkg.id, submission.id, r.id)}
                    />
                  )}
                </div>
              </div>
              {isEditing && (
                <div className="mt-2 space-y-2">
                  <Input
                    label={dateLabel}
                    type="date"
                    value={editing.keyDate}
                    onChange={(e) => setEditing({ ...editing, keyDate: e.target.value })}
                  />
                  <TextArea
                    rows={2}
                    placeholder="Note for this document (optional)…"
                    value={editing.note}
                    onChange={(e) => setEditing({ ...editing, note: e.target.value })}
                  />
                  <div className="flex justify-end gap-2">
                    <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>
                      Cancel
                    </Button>
                    <Button
                      size="sm"
                      icon={Save}
                      onClick={async () => {
                        await updateRecord(project.id, pkg.id, submission.id, r.id, { note: editing.note.trim(), keyDate: editing.keyDate });
                        setEditing(null);
                      }}
                    >
                      Save
                    </Button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// The resubmission sub-flow: upload a new Reviewed Submission R, then record the
// new government submission date (which resets the statutory deadline).
function ResubmitPanel({ project, pkg, submission, state, onDone, back }) {
  const role = useStore((s) => s.role);
  const currentUser = useStore((s) => s.currentUser);
  const applyResubmission = useStore((s) => s.applyResubmission);
  const pushNotification = useStore((s) => s.pushNotification);
  const [date, setDate] = useState(todayISO());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(0);
  const allowed = can(role, ACTIONS.RECORD_COMPLETION, { stage: 3 });

  const submit = async () => {
    if (!date) return;
    setBusy(true);
    setError('');
    try {
      const record = createResubmissionRecord({ author: currentUser, role, date });
      const newDeadline = computeStatutoryDeadline(date, submission);
      await applyResubmission(project.id, pkg.id, submission.id, record, newDeadline);
      pushNotification({ kind: 'system', title: 'Re-submitted to authority', body: `New submission date ${date}` });
      onDone?.();
    } catch (e) {
      setError(failText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <GlassCard
      title="Re-submit to Authority"
      help="resubmitAuthority"
      subtitle="Upload the updated Reviewed Submission, then record the new government submission date — the statutory deadline is recalculated from it."
      icon={RotateCcw}
      actions={back}
    >
      <EarlierDecisions records={state.records} />
      <VersionedUpload
        project={project}
        pkg={pkg}
        submission={submission}
        stage={2}
        records={state.records}
        title="Updated Reviewed Submission"
        subtitle="The revised R version going back to government. Report and Drawings upload separately."
        versionPrefix="R"
        versionStart={1}
        block="submission"
        dateLabel="Submit date"
        onPending={setPending}
      />
      {allowed && (
        <>
        <div className="mt-4 flex flex-wrap items-end justify-end gap-3 border-t border-white/60 pt-4">
          <Input label="New date submitted to Government" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          <Button icon={RotateCcw} disabled={!date || busy || pending > 0} onClick={submit}>
            {busy ? 'Re-submitting…' : 'Re-submit & Restart Review'}
          </Button>
        </div>
        <ActionNote error={error} pending={pending > 0} />
        </>
      )}
    </GlassCard>
  );
}

export default function AuthorityOutcome({ project, pkg, submission, state, onCompleted }) {
  const role = useStore((s) => s.role);
  const currentUser = useStore((s) => s.currentUser);
  const appendRecord = useStore((s) => s.appendRecord);
  const recordCompletion = useStore((s) => s.recordCompletion);
  const deleteRecord = useStore((s) => s.deleteRecord);
  const pushNotification = useStore((s) => s.pushNotification);
  const confirm = useStore((s) => s.confirm);

  const records = state.records || [];
  const allowed = can(role, ACTIONS.RECORD_COMPLETION, { stage: 3 });
  const complete = !!state.completion?.[3];
  const outcome = currentOutcome(records);

  const [decision, setDecision] = useState(AUTHORITY_OUTCOMES[0]);
  const [decisionDate, setDecisionDate] = useState(todayISO());
  // Follows the decision's own date until someone changes it: the day it was
  // typed in here is not the day the submission ended.
  const [pickedDate, setFinalDate] = useState(null);
  const finalDate = pickedDate ?? outcome?.date ?? todayISO();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [resubmitting, setResubmitting] = useState(false);
  const [error, setError] = useState('');
  // Which outcome documents are chosen but not saved: concluding would lose them.
  const [unsaved, setUnsaved] = useState({});
  const onPending = useCallback((docType, on) => setUnsaved((u) => (!!u[docType] === on ? u : { ...u, [docType]: on })), []);
  const pending = Object.values(unsaved).some(Boolean);
  // An Approval or a Disapproval is an authority decision, so it belongs in the
  // project's Approval Register. Opened when the submission concludes, and re-openable
  // afterwards since the letter or stamped drawings often arrive later.
  const [approvalOpen, setApprovalOpen] = useState(false);

  /**
   * Ask first, then open. The letter and the stamped drawings are saved
   * separately, so this trigger fires more than once per decision — opening
   * automatically would re-read the drawings PDF each time for nothing. The
   * user decides when the set is complete enough to generate.
   */
  const askApprovalRegister = async (status) => {
    // Only opens the dialog; the AI reads nothing until Start is pressed there,
    // where what will happen is spelled out (SCL, 2026-12-23).
    const ok = await confirm({
      title: 'Update the Approval Register?',
      message: `Saved. Open the Approval Register for ${pkg.name} · ${submission.name} (${status}) now? Nothing is read until you press Start inside — you can also do this later with "Update Approval Register".\n\n已儲存。現在開啟 Approval Register？按內裡的「開始」前不會讀取任何文件；稍後亦可按「Update Approval Register」。`,
      confirmLabel: 'Open',
      tone: 'question',
    });
    if (!ok) return;
    setApprovalOpen(true);
  };

  // ----- Submission already concluded --------------------------------------
  // Still show the outcome documents (with download/edit/delete) — concluding
  // only stops further decisions, it must not hide what was already uploaded.
  if (complete) {
    const finalRec = records.find((r) => r.type === RECORD_TYPES.COMPLETION && r.stage === 3);
    // No default: an outcome that was never recorded is unknown, not an
    // approval. See CONTEXT.md — Concluded is not Approved.
    const status = finalRec?.status || null;
    const approved = status === 'Approved';
    const target = approvalProgress(submission, state);
    // Saving a letter or a stamped drawing set is what makes the record worth
    // (re)generating, so that save is the trigger.
    const recordable = RECORDED_OUTCOMES.includes(status);
    const afterDocSave = recordable && allowed ? () => askApprovalRegister(status) : undefined;
    return (
      <GlassCard title="Submission Concluded" icon={CheckCircle2} help="submissionConcluded">
        <div
          className={clsx(
            'flex flex-wrap items-center gap-3 rounded-xl p-4',
            approved ? 'bg-emerald-50/80' : 'bg-slate-100/80'
          )}
        >
          <CheckCircle2 className={clsx('h-6 w-6 shrink-0', approved ? 'text-status-green' : 'text-slate-500')} />
          <div>
            <p className="text-sm font-bold text-slate-800">
              {status || 'Outcome not recorded'} · {state.completion[3]}
            </p>
            {finalRec && (
              <p className="mt-0.5 text-xs text-slate-500">
                Recorded by {finalRec.author} on {new Date(finalRec.timestamp).toLocaleString('en-GB')}
              </p>
            )}
            {/* The one target this submission answered to. Shown where the
                outcome is, because this is the card people actually land on
                once a submission is finished. */}
            {target?.target && (
              <p className="mt-0.5 text-xs text-slate-500">
                Target approval {target.target}
                {target.approved ? (
                  <span
                    className={
                      target.slipDays > 0
                        ? 'font-semibold text-status-red'
                        : 'font-semibold text-status-green'
                    }
                  >
                    {' · '}
                    {slipLabel(target.slipDays)}
                  </span>
                ) : (
                  <span className="font-semibold text-status-red">{' · '}not met</span>
                )}
              </p>
            )}
          </div>
          <Badge tone={approved ? 'green' : status ? 'red' : 'slate'}>{status || 'Unknown outcome'}</Badge>
        </div>

        <div className="mt-4">
          <EarlierDecisions records={records} current={outcome} />
        </div>

        <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2">
          {status === 'Approved' && (
            <>
              <OutcomeUpload
                project={project}
                pkg={pkg}
                submission={submission}
                docType={DOC_TYPES.APPROVAL_LETTER}
                label="Approval Letter"
                dateLabel="Letter date"
                icon={Mail}
                records={records}
                onSaved={afterDocSave}
              />
              <OutcomeUpload
                project={project}
                pkg={pkg}
                submission={submission}
                docType={DOC_TYPES.APPROVED_DRAWINGS}
                label="Approved Drawings"
                dateLabel="Approval date"
                subtitle="Stamped by the authority (no approved report)."
                icon={PenLine}
                records={records}
                onSaved={afterDocSave}
              />
            </>
          )}
          {status === 'Disapproval' && (
            <OutcomeUpload
              project={project}
              pkg={pkg}
              submission={submission}
              docType={DOC_TYPES.DISAPPROVAL_LETTER}
              label="Disapproval Letter"
              dateLabel="Letter date"
              icon={FileText}
              records={records}
              onSaved={afterDocSave}
            />
          )}
          {status === 'Withdraw' && (
            <OutcomeUpload
              project={project}
              pkg={pkg}
              submission={submission}
              docType={DOC_TYPES.WITHDRAW_COMM}
              label="Communication material"
              dateLabel="Date"
              subtitle="Keep any important correspondence (often no formal document)."
              icon={FileText}
              records={records}
            />
          )}
        </div>

        {recordable && allowed && (
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-white/60 pt-4">
            <p className="text-xs text-slate-500">
              This {status.toLowerCase()} belongs in the project's <strong>Approval Register</strong> — drawing numbers
              and revisions are read from the stamped drawings, and the letter is linked.
            </p>
            {/* Opens the dialog only; the AI waits for Start inside it (SCL, 2026-12-23). */}
            <Button
              size="sm"
              variant="secondary"
              icon={Stamp}
              onClick={() => setApprovalOpen(true)}
            >
              Update Approval Register
            </Button>
          </div>
        )}

        {approvalOpen && (
          <Suspense fallback={null}>
          <ApprovalRegisterModal
            project={project}
            pkg={pkg}
            submission={submission}
            records={records}
            status={status}
            date={state.completion[3]}
            onClose={() => setApprovalOpen(false)}
          />
          </Suspense>
        )}
      </GlassCard>
    );
  }

  const recordDecision = async () => {
    setBusy(true);
    setError('');
    try {
      await appendRecord(
        project.id,
        pkg.id,
        submission.id,
        createOutcomeRecord({ author: currentUser, role, outcome: decision, date: decisionDate, note })
      );
      pushNotification({ kind: 'system', title: `Authority decision: ${decision}`, body: `Received ${decisionDate}` });
      setNote('');
    } catch (e) {
      setError(failText(e));
    } finally {
      setBusy(false);
    }
  };

  const completePackage = async (status) => {
    const ok = await confirm({
      title: status === 'Approved' ? 'Conclude as Approved?' : `End this submission as ${status}?`,
      message: `${pkg.name} · ${submission.name} will be concluded on ${finalDate}. This cannot be undone here.\n\n此 submission 會於 ${finalDate} 完結，完結後不能在此還原。`,
      confirmLabel: status === 'Approved' ? 'Conclude' : 'End submission',
      tone: status === 'Approved' ? 'question' : 'danger',
    });
    if (!ok) return;
    setBusy(true);
    setError('');
    try {
      const record = createCompletionRecord({ author: currentUser, role, stage: 3, date: finalDate, status });
      await recordCompletion(project.id, pkg.id, submission.id, 3, record);
    } catch (e) {
      setError(failText(e));
      return;
    } finally {
      setBusy(false);
    }
    pushNotification({ kind: 'system', title: `Submission ${status}`, body: finalDate });
    // An authority decision (but not a withdrawal) goes into the Approval Register.
    if (RECORDED_OUTCOMES.includes(status)) askApprovalRegister(status);
    onCompleted?.(3, finalDate);
  };

  const undoDecision = async () => {
    const ok = await confirm({
      title: `Undo the ${outcome.outcome} decision?`,
      message: `The decision received ${outcome.date} is removed and the submission waits for a decision again. Files already saved stay.\n\n會移除 ${outcome.date} 收到的決定，並返回等待決定的狀態。已儲存的檔案會保留。`,
      confirmLabel: 'Undo decision',
    });
    if (!ok) return;
    setError('');
    try {
      await deleteRecord(project.id, pkg.id, submission.id, outcome.id);
      setFinalDate(null);
      setResubmitting(false);
    } catch (e) {
      setError(failText(e));
    }
  };
  const undo = allowed && outcome && (
    <Button size="sm" variant="ghost" icon={XCircle} onClick={undoDecision}>
      Undo decision
    </Button>
  );

  // ----- Resubmission sub-flow -------------------------------------------
  if (resubmitting || outcome?.outcome === 'Withdraw and Resubmit') {
    return (
      <ResubmitPanel
        project={project}
        pkg={pkg}
        submission={submission}
        state={state}
        onDone={() => setResubmitting(false)}
        back={
          outcome?.outcome === 'Withdraw and Resubmit' ? (
            undo
          ) : (
            <Button size="sm" variant="ghost" icon={X} onClick={() => setResubmitting(false)}>
              Back
            </Button>
          )
        }
      />
    );
  }

  // ----- Awaiting a decision ---------------------------------------------
  if (!outcome) {
    return (
      <GlassCard
        title="Complete This Stage — Authority Decision"
        subtitle="Record the outcome once the authority responds."
        icon={Gavel}
        help="authorityDecision"
      >
        <EarlierDecisions records={records} />
        {!allowed ? (
          <EmptyState icon={Gavel} title="Awaiting the authority's decision." />
        ) : (
          <>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Select label="Decision" options={AUTHORITY_OUTCOMES} value={decision} onChange={(e) => setDecision(e.target.value)} />
              <Input label="Date message received" type="date" value={decisionDate} onChange={(e) => setDecisionDate(e.target.value)} />
            </div>
            <TextArea className="mt-3" label="Note (optional)" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
            <div className="mt-4 flex justify-end">
              <Button icon={Flag} disabled={busy} onClick={recordDecision}>
                {busy ? 'Recording…' : 'Record Decision'}
              </Button>
            </div>
            <ActionNote error={error} />
          </>
        )}
      </GlassCard>
    );
  }

  // ----- A decision is recorded — show its documents & next step ---------
  return (
    <GlassCard
      title="Authority Decision"
      subtitle={`Received ${outcome.date}. Upload the documents that follow, then complete or resubmit.`}
      icon={Gavel}
      actions={
        <div className="flex items-center gap-2">
          <Badge tone={outcomeTone[outcome.outcome]}>{outcome.outcome}</Badge>
          {undo}
        </div>
      }
    >
      <EarlierDecisions records={records} current={outcome} />
      {outcome.note && (
        <p className="mb-4 whitespace-pre-wrap break-words text-sm text-slate-600">{outcome.note}</p>
      )}

      {outcome.outcome === 'Approval' && (
        <>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <OutcomeUpload
              project={project}
              pkg={pkg}
              submission={submission}
              docType={DOC_TYPES.APPROVAL_LETTER}
              label="Approval Letter"
              icon={Mail}
              records={records}
              onPending={onPending}
            />
            <OutcomeUpload
              project={project}
              pkg={pkg}
              submission={submission}
              docType={DOC_TYPES.APPROVED_DRAWINGS}
              label="Approved Drawings"
              subtitle="Stamped by the authority (no approved report)."
              icon={PenLine}
              records={records}
              onPending={onPending}
            />
          </div>
          {allowed && (
            <div className="mt-5 flex flex-wrap items-end justify-end gap-3 border-t border-white/60 pt-4">
              <Input label="Approval date" type="date" value={finalDate} onChange={(e) => setFinalDate(e.target.value)} />
              <Button variant="success" icon={CheckCircle2} disabled={!finalDate || busy || pending} onClick={() => completePackage('Approved')}>
                Record Approval & Conclude Submission
              </Button>
            </div>
          )}
          <ActionNote error={error} pending={pending} />
        </>
      )}

      {(outcome.outcome === 'Disapproval' || outcome.outcome === 'Withdraw') && (
        <>
          {outcome.outcome === 'Disapproval' ? (
            <OutcomeUpload
              project={project}
              pkg={pkg}
              submission={submission}
              docType={DOC_TYPES.DISAPPROVAL_LETTER}
              label="Disapproval Letter"
              dateLabel="Letter date"
              icon={FileText}
              records={records}
              onPending={onPending}
            />
          ) : (
            <OutcomeUpload
              project={project}
              pkg={pkg}
              submission={submission}
              docType={DOC_TYPES.WITHDRAW_COMM}
              label="Communication material"
              dateLabel="Date"
              subtitle="Keep any important correspondence (often no formal document)."
              icon={FileText}
              records={records}
              onPending={onPending}
            />
          )}
          {allowed && (
            <div className="mt-5 border-t border-white/60 pt-4">
              <p className="mb-3 text-xs text-slate-500">
                Re-submit an updated version to government, or end this submission here.
              </p>
              <div className="flex flex-wrap items-end justify-end gap-3">
                <Button variant="secondary" icon={RotateCcw} disabled={pending} onClick={() => setResubmitting(true)}>
                  Re-submit
                </Button>
                <div className="flex items-end gap-2">
                  <Input label="End date" type="date" value={finalDate} onChange={(e) => setFinalDate(e.target.value)} />
                  <Button variant="danger" icon={XCircle} disabled={!finalDate || busy || pending} onClick={() => completePackage(outcome.outcome)}>
                    End Submission
                  </Button>
                </div>
              </div>
              <ActionNote error={error} pending={pending} />
            </div>
          )}
        </>
      )}
    </GlassCard>
  );
}
