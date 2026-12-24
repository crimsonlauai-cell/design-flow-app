import { useState } from 'react';
import { Check, Loader2, PenLine, RotateCcw } from 'lucide-react';
import { useStore } from '../../store/useStore';
import { canSign, expectedSigners, samePerson, slotState, SLOT_LABELS } from '../../lib/signing';
import { Button } from '../ui';

const when = (iso) =>
  new Date(iso).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/**
 * One signature slot. Shows the signature, or the button to give it.
 *
 * @param {string} fp        fingerprint of the content as SAVED
 * @param {string} blocked   why it cannot be signed now ('' = it can)
 * @param {(slot, signature|null) => Promise} onSign   null withdraws it
 */
export default function SignSlot({ project, slot, signatures, fp, blocked, onSign, printedName, label }) {
  const role = useStore((s) => s.role);
  const name = useStore((s) => s.currentUser);
  const confirm = useStore((s) => s.confirm);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const sig = signatures?.[slot];
  const status = slotState(signatures, slot, fp);
  const expected = printedName || expectedSigners(project)[slot];
  const allowed = canSign(slot, { role, name, project });
  const slotName = label || SLOT_LABELS[slot];

  const run = async (withdraw) => {
    const other = expected && !samePerson(name, expected);
    const ok = await confirm(
      withdraw
        ? {
            title: `Withdraw the ${slotName} signature?`,
            message: `${sig.by} signed on ${when(sig.at)}. The withdrawal is kept in the signature log.\n\n簽署會被取消，並保留取消記錄。`,
            confirmLabel: 'Withdraw signature',
          }
        : {
            title: `Sign as ${slotName}?`,
            message: other
              ? `This slot belongs to ${expected}. It will be recorded as signed by ${name} on behalf of ${expected}.\n\n此欄屬於 ${expected}，系統會記錄為由 ${name} 代簽。`
              : `Signing as ${name}. The signature becomes void if this document is changed afterwards.\n\n以 ${name} 名義簽署。其後如修改內容，簽署即告失效。`,
            confirmLabel: other ? 'Sign on behalf' : 'Sign',
            tone: 'question',
          }
    );
    if (!ok) return;
    setBusy(true);
    setError('');
    try {
      await onSign(slot, !withdraw, expected);
    } catch (e) {
      setError(e?.message || 'Not saved. Try again. · 未能儲存，請再試。');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="font-sans text-[11px] leading-snug">
      {status === 'signed' && (
        <p className="text-emerald-700">
          <Check className="mr-0.5 inline h-3.5 w-3.5" />
          <strong>{sig.by}</strong>
          {sig.onBehalfOf && <> on behalf of {sig.onBehalfOf}</>}
          <br />
          <span className="text-slate-500">{when(sig.at)}</span>
          {allowed && (
            <button
              type="button"
              disabled={busy}
              onClick={() => run(true)}
              className="no-print ml-2 inline-flex min-h-[24px] items-center gap-0.5 text-slate-600 underline hover:text-status-red"
            >
              <RotateCcw className="h-3 w-3" /> Withdraw
            </button>
          )}
        </p>
      )}
      {status === 'void' && (
        <p className="no-print mb-1 text-amber-700">
          Signed by {sig.by}, but changed since. Sign again. · 內容已修改，須重新簽署。
        </p>
      )}
      {status !== 'signed' &&
        (allowed ? (
          <span className="no-print block">
            <Button size="sm" variant="secondary" icon={busy ? Loader2 : PenLine} disabled={busy || !!blocked} onClick={() => run(false)}>
              {busy ? 'Signing…' : 'Sign'}
            </Button>
            {blocked && <span className="mt-1 block text-slate-500">{blocked}</span>}
          </span>
        ) : (
          <span className="no-print text-slate-500">Not signed · 待簽</span>
        ))}
      {error && <p role="alert" className="no-print mt-1 text-red-700">{error}</p>}
    </div>
  );
}
