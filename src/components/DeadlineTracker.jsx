import { useMemo, useState } from 'react';
import { CalendarClock, AlertTriangle, History, PencilLine, CheckCircle2 } from 'lucide-react';
import { RECORD_TYPES, createDeadlineChangeRecord, slaMonthsFor } from '../models/schema';
import { useStore } from '../store/useStore';
import { can, ACTIONS } from '../lib/permissions';
import { countdownLabel, slaStatus, WARNING_DAYS } from '../lib/sla';
import { submissionStatus } from '../lib/submissionStatus';
import { lastSubmittedDate } from '../lib/stageMachine';
import { Badge, Button, GlassCard, Input, Modal, TextArea } from './ui';

// ---------------------------------------------------------------------------
// Statutory deadline countdown + the 防呆 gate on changing it.
//
// The deadline may be moved for force majeure, but ONLY with a written reason:
// the Save button stays disabled until a reason is typed, and every change is
// appended to the record stream permanently. There is no silent edit path.
// ---------------------------------------------------------------------------

const TONE = { ok: 'green', warning: 'amber', overdue: 'red', none: 'slate' };

function ChangeDeadlineModal({ open, onClose, currentDeadline, onSave }) {
  const [newDeadline, setNewDeadline] = useState(currentDeadline || '');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  const valid = newDeadline && reason.trim().length > 0 && newDeadline !== currentDeadline;

  const save = async () => {
    if (!valid) return;
    setBusy(true);
    try {
      await onSave(newDeadline, reason.trim());
      setReason('');
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      title="Change Statutory Deadline"
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="danger" disabled={!valid || busy} onClick={save}>
            {busy ? 'Saving…' : 'Confirm Change'}
          </Button>
        </>
      }
    >
      <div className="mb-4 flex gap-3 rounded-lg border border-amber-200 bg-amber-50/80 p-3">
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
        <p className="text-xs leading-relaxed text-amber-800">
          This is a statutory date. A written reason is <strong>mandatory</strong> and will be recorded permanently
          in the audit trail against your name.
        </p>
      </div>

      <Input
        label="Current deadline"
        type="date"
        value={currentDeadline || ''}
        disabled
        className="mb-4 opacity-70"
      />
      <Input
        label="New deadline"
        type="date"
        value={newDeadline}
        onChange={(e) => setNewDeadline(e.target.value)}
        className="mb-4"
      />
      <TextArea
        label="Reason for change (required)"
        rows={3}
        placeholder="e.g. BD granted an extension following the typhoon signal 8 suspension…"
        value={reason}
        onChange={(e) => setReason(e.target.value)}
      />
      {!reason.trim() && (
        <p className="mt-2 text-xs text-status-red">A reason must be provided before the change can be saved.</p>
      )}
    </Modal>
  );
}

export default function DeadlineTracker({ project, pkg, submission, state }) {
  const role = useStore((s) => s.role);
  const currentUser = useStore((s) => s.currentUser);
  const setDeadline = useStore((s) => s.setDeadline);
  const pushNotification = useStore((s) => s.pushNotification);
  const [modalOpen, setModalOpen] = useState(false);

  const deadline = state?.deadline || null;
  const submittedDate = lastSubmittedDate(state) || null;
  const { status, days } = slaStatus(deadline);
  const allowEdit = can(role, ACTIONS.EDIT_DEADLINE);
  const slaMonths = slaMonthsFor(submission);

  // Once the package is completed — by ANY outcome — the statutory clock has
  // stopped. The countdown is frozen at how it landed; no live days, no warning
  // or overdue escalation, because there is nothing left to escalate.
  const settled = submissionStatus(state);
  const closedOn = settled.done ? settled.date : null;
  // ISO dates compare correctly as strings, so no date maths is needed here.
  const withinDeadline = closedOn && deadline ? closedOn <= deadline : null;

  const history = useMemo(
    () => (state?.records || []).filter((r) => r.type === RECORD_TYPES.DEADLINE_CHANGE),
    [state?.records]
  );

  const handleSave = async (newDeadline, reason) => {
    const record = createDeadlineChangeRecord({
      author: currentUser,
      role,
      previousDeadline: deadline,
      newDeadline,
      reason,
    });
    await setDeadline(project.id, pkg.id, submission.id, newDeadline, record);
    pushNotification({
      kind: 'deadline',
      title: 'Statutory deadline changed',
      body: `${deadline || '—'} → ${newDeadline}`,
    });
  };

  return (
    <GlassCard
      title="Statutory Deadline"
      help="statutoryDeadline"
      subtitle={`${slaMonths}-month review window (${slaMonths === 2 ? '1st Submission / Major Amendment' : 'standard submission'})`}
      icon={CalendarClock}
      actions={
        allowEdit &&
        deadline &&
        !settled.done && (
          <Button size="sm" variant="secondary" icon={PencilLine} onClick={() => setModalOpen(true)}>
            Change
          </Button>
        )
      }
    >
      {!deadline ? (
        <p className="rounded-lg border border-dashed border-slate-300 bg-white/40 px-4 py-6 text-center text-sm text-slate-500">
          No deadline yet — it is set automatically once the government submission date is recorded.
        </p>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="rounded-xl bg-white/70 p-4">
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">Submitted</div>
              <div className="mt-1 text-lg font-bold text-slate-800">{submittedDate || '—'}</div>
            </div>
            <div className="rounded-xl bg-white/70 p-4">
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">Due</div>
              <div className="mt-1 text-lg font-bold text-slate-800">{deadline}</div>
            </div>
            <div className="rounded-xl bg-white/70 p-4">
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                {settled.done ? 'Closed' : 'Countdown'}
              </div>
              <div className="mt-1 flex items-center gap-2">
                {settled.done ? (
                  <span className="inline-flex items-center gap-1.5 text-lg font-bold text-slate-700">
                    <CheckCircle2 className="h-4 w-4 text-status-green" />
                    {closedOn || '—'}
                  </span>
                ) : (
                  <span
                    className={`text-lg font-bold ${
                      status === 'overdue'
                        ? 'text-status-red'
                        : status === 'warning'
                          ? 'text-amber-600'
                          : 'text-status-green'
                    }`}
                  >
                    {countdownLabel(deadline)}
                  </span>
                )}
              </div>
            </div>
          </div>

          {settled.done && (
            <div className="mt-4 flex flex-wrap items-center gap-2 rounded-lg bg-emerald-50/80 p-3">
              <CheckCircle2 className="h-5 w-5 shrink-0 text-status-green" />
              <p className="text-xs text-slate-700">
                Countdown stopped — this submission was concluded on <strong>{closedOn}</strong>.
              </p>
              <Badge tone={settled.tone}>{settled.label}</Badge>
              {withinDeadline !== null && (
                <Badge tone={withinDeadline ? 'green' : 'red'}>
                  {withinDeadline ? 'Within statutory deadline' : 'After statutory deadline'}
                </Badge>
              )}
            </div>
          )}

          {!settled.done && status !== 'ok' && status !== 'none' && (
            <div
              className={`mt-4 flex items-start gap-3 rounded-lg p-3 ${
                status === 'overdue' ? 'bg-red-50 text-red-800' : 'bg-amber-50 text-amber-800'
              }`}
            >
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
              <p className="text-xs leading-relaxed">
                {status === 'overdue'
                  ? `This submission has passed its statutory deadline by ${Math.abs(days)} day(s). Escalate immediately.`
                  : `Statutory deadline is within ${WARNING_DAYS} days. Prioritise resolving outstanding authority comments.`}
              </p>
            </div>
          )}

          {history.length > 0 && (
            <div className="mt-5 border-t border-white/60 pt-4">
              <h4 className="mb-3 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-500">
                <History className="h-4 w-4" />
                Deadline change history
              </h4>
              <ul className="space-y-2">
                {history.map((h) => (
                  <li key={h.id} className="rounded-lg bg-white/70 p-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone="slate">{h.previousDeadline || '—'}</Badge>
                      <span className="text-xs text-slate-500">→</span>
                      <Badge tone="amber">{h.newDeadline}</Badge>
                      <span className="ml-auto text-[11px] text-slate-500">
                        {new Date(h.timestamp).toLocaleString('en-GB')}
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs text-slate-600">
                      <span className="font-semibold">Reason:</span> {h.reason}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      Changed by {h.author} ({h.role})
                    </p>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}

      {/* Mounted only while open so it always initialises from the live deadline. */}
      {modalOpen && (
        <ChangeDeadlineModal
          open
          onClose={() => setModalOpen(false)}
          currentDeadline={deadline}
          onSave={handleSave}
        />
      )}
    </GlassCard>
  );
}
