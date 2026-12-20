import { AlertTriangle, HelpCircle } from 'lucide-react';
import { useStore } from '../store/useStore';
import { Modal, Button } from './ui';

// ---------------------------------------------------------------------------
// Single global confirmation dialog. Mounted once (in MainLayout); any code can
// `await confirm({...})` and this resolves it. Every destructive action routes
// through here so nothing is deleted on a single click.
// ---------------------------------------------------------------------------

export default function ConfirmHost() {
  const cs = useStore((s) => s.confirmState);
  const closeConfirm = useStore((s) => s.closeConfirm);
  if (!cs) return null;

  // A neutral question must not wear the destructive dialog's red warning.
  const asking = cs.tone === 'question';
  const Icon = asking ? HelpCircle : AlertTriangle;

  return (
    <Modal
      open
      title={cs.title}
      onClose={() => closeConfirm(false)}
      width="max-w-md"
      footer={
        <>
          <Button variant="secondary" onClick={() => closeConfirm(false)}>
            Cancel
          </Button>
          {cs.thirdLabel && (
            <Button variant="ghost" onClick={() => closeConfirm('third')}>
              {cs.thirdLabel}
            </Button>
          )}
          <Button variant={cs.thirdLabel || asking ? 'primary' : 'danger'} onClick={() => closeConfirm(true)}>
            {cs.confirmLabel}
          </Button>
        </>
      }
    >
      <div className="flex gap-3">
        <span
          className={
            asking
              ? 'flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-light text-brand'
              : 'flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-red-50 text-status-red'
          }
        >
          <Icon className="h-5 w-5" />
        </span>
        <p className="whitespace-pre-line text-sm leading-relaxed text-slate-700">{cs.message}</p>
      </div>
    </Modal>
  );
}
