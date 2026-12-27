import { useState } from 'react';
import { Flag, CheckCircle2, Lock } from 'lucide-react';
import {
  APPROVAL_STATUSES,
  STAGES,
  STAGE_META,
  createApprovalRecord,
  createCompletionRecord,
} from '../models/schema';
import { useStore } from '../store/useStore';
import { can, ACTIONS } from '../lib/permissions';
import { approvalProgress, slipLabel } from '../lib/targets';
import { isStageComplete } from '../lib/stageMachine';
import { todayISO } from '../lib/dates';
import { Badge, Button, GlassCard, Input, Select, TextArea } from './ui';

// ---------------------------------------------------------------------------
// The completion node — the only way a Stage closes and the next one opens.
// Closing a Stage means recording a real date, so the gate and the audit entry
// are the same action.
//
// Stage 3 is special: it closes on an Approval, and only a positive outcome
// ("Approved…") completes the package. A disapproval is recorded but leaves the
// stage open for another cycle.
// ---------------------------------------------------------------------------

export default function StageCompletion({ project, pkg, submission, stage, state, onCompleted }) {
  const role = useStore((s) => s.role);
  const currentUser = useStore((s) => s.currentUser);
  const recordCompletion = useStore((s) => s.recordCompletion);
  const appendRecord = useStore((s) => s.appendRecord);
  const pushNotification = useStore((s) => s.pushNotification);

  const [date, setDate] = useState(todayISO());
  const [note, setNote] = useState('');
  const [status, setStatus] = useState(APPROVAL_STATUSES[0]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const meta = STAGE_META[stage];
  const complete = isStageComplete(state, stage);
  const allowed = can(role, ACTIONS.RECORD_COMPLETION, { stage });
  const isApprovalStage = stage === STAGES.AUTHORITY;

  // Only the approval is measured against a target. Stages 1 and 2 close on a
  // real date that is recorded and left alone — being issued to the consultant
  // is a fact, not a promise anyone made.
  const approval = isApprovalStage ? approvalProgress(submission, state) : null;

  const completedRecord = (state?.records || []).find(
    (r) => (r.type === 'completion' || r.type === 'approval') && r.stage === stage
  );

  const submit = async () => {
    if (!date) return;
    setBusy(true);
    setError('');
    try {
      if (isApprovalStage) {
        const record = createApprovalRecord({
          author: currentUser,
          role,
          status,
          date,
          conditions: note,
        });
        // Only a positive outcome closes the package.
        if (status.startsWith('Approved')) {
          await recordCompletion(project.id, pkg.id, submission.id, stage, record);
          pushNotification({ kind: 'system', title: 'Package approved', body: `${status} on ${date}` });
          onCompleted?.(stage, date);
        } else {
          await appendRecord(project.id, pkg.id, submission.id, record);
          pushNotification({ kind: 'system', title: `Authority outcome: ${status}`, body: `Recorded ${date}` });
        }
      } else {
        const record = createCompletionRecord({ author: currentUser, role, stage, date, note });
        await recordCompletion(project.id, pkg.id, submission.id, stage, record);
        pushNotification({
          kind: 'system',
          title: `${meta.title} completed`,
          body: `${meta.completionLabel}: ${date}`,
        });
        onCompleted?.(stage, date);
      }
      setNote('');
    } catch (e) {
      setError(e?.message || 'Not saved. Try again. · 未能儲存，請再試。');
    } finally {
      setBusy(false);
    }
  };

  if (complete) {
    return (
      <GlassCard title="Stage Completed" icon={CheckCircle2}>
        <div className="flex flex-wrap items-center gap-3 rounded-xl bg-emerald-50/80 p-4">
          <CheckCircle2 className="h-6 w-6 shrink-0 text-status-green" />
          <div>
            <p className="text-sm font-bold text-slate-800">
              {meta.completionLabel}: {state.completion[stage]}
            </p>
            {completedRecord && (
              <p className="mt-0.5 text-xs text-slate-500">
                Recorded by {completedRecord.author} ({completedRecord.role}) on{' '}
                {new Date(completedRecord.timestamp).toLocaleString('en-GB')}
                {completedRecord.status ? ` · ${completedRecord.status}` : ''}
              </p>
            )}
            {approval?.target && (
              <p className="mt-0.5 text-xs text-slate-500">
                Target approval {approval.target}
                {approval.slipDays !== null && (
                  <span
                    className={
                      approval.slipDays > 0
                        ? 'font-semibold text-status-red'
                        : 'font-semibold text-status-green'
                    }
                  >
                    {' · '}
                    {slipLabel(approval.slipDays)}
                  </span>
                )}
                {approval.missed && (
                  <span className="font-semibold text-status-red">
                    {' · '}not met ({approval.outcome})
                  </span>
                )}
              </p>
            )}
          </div>
          <Badge tone="green">Locked</Badge>
        </div>
      </GlassCard>
    );
  }

  return (
    <GlassCard
      title="Complete This Stage"
      subtitle={`Recording this date closes ${meta.title} and unlocks the next stage.`}
      icon={Flag}
      // Stage 2's date starts the statutory clock, which is a different warning.
      help={stage === STAGES.SUBMISSION ? 'stage2Complete' : 'stage1Complete'}
    >
      {!allowed ? (
        <div className="flex items-center gap-3 rounded-xl bg-slate-50/80 p-4">
          <Lock className="h-5 w-5 text-slate-500" />
          <p className="text-sm text-slate-500">Your role cannot record the completion date for this stage.</p>
        </div>
      ) : (
        <>
          {approval?.target && (
            <p className="mb-4 rounded-lg bg-brand-light/60 px-3 py-2 text-xs text-slate-600">
              Target approval: <strong className="text-slate-800">{approval.target}</strong>
              {approval.daysLeft !== null && (
                <span className={approval.daysLeft < 0 ? 'font-semibold text-status-red' : ''}>
                  {' · '}
                  {approval.daysLeft < 0
                    ? `${-approval.daysLeft} day${approval.daysLeft === -1 ? '' : 's'} overdue`
                    : `${approval.daysLeft} day${approval.daysLeft === 1 ? '' : 's'} left`}
                </span>
              )}
            </p>
          )}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input
              label={meta.completionLabel}
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
            {isApprovalStage && (
              <Select
                label="Approval status"
                options={APPROVAL_STATUSES}
                value={status}
                onChange={(e) => setStatus(e.target.value)}
              />
            )}
          </div>
          <TextArea
            className="mt-3"
            label={isApprovalStage ? 'Conditions / remarks' : 'Note (optional)'}
            rows={2}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <div className="mt-4 flex justify-end">
            <Button variant="success" icon={Flag} disabled={!date || busy} onClick={submit}>
              {busy ? 'Recording…' : isApprovalStage ? 'Record Approval' : 'Record & Complete Stage'}
            </Button>
          </div>
          {error && <p role="alert" className="mt-2 text-right text-xs text-status-red">{error}</p>}
        </>
      )}
    </GlassCard>
  );
}
