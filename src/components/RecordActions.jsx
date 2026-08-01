import { Pencil, Trash2 } from 'lucide-react';
import { useStore } from '../store/useStore';
import HelpTip from './HelpTip';

// ---------------------------------------------------------------------------
// Edit / Delete controls for a single record. Rendered only when the current
// user owns the record (ownership is decided by the caller). Delete routes
// through the global confirm dialog, so nothing is removed on a single click.
// ---------------------------------------------------------------------------

export default function RecordActions({ onEdit, onDelete, confirmMessage, size = 'sm' }) {
  const confirm = useStore((s) => s.confirm);
  const iconCls = size === 'sm' ? 'h-3.5 w-3.5' : 'h-4 w-4';

  const askDelete = async () => {
    const ok = await confirm({
      title: 'Delete entry',
      message: confirmMessage || 'Delete this entry? This cannot be undone.',
      confirmLabel: 'Delete',
    });
    if (ok) onDelete();
  };

  return (
    <div className="flex shrink-0 items-center gap-0.5">
      {onEdit && (
        <button
          onClick={onEdit}
          className="rounded p-1.5 text-slate-500 transition hover:bg-brand-light hover:text-brand"
          title="Edit" aria-label="Edit"
        >
          <Pencil className={iconCls} />
        </button>
      )}
      <button
        onClick={askDelete}
        className="rounded p-1.5 text-slate-500 transition hover:bg-red-50 hover:text-status-red"
        title="Delete" aria-label="Delete"
      >
        <Trash2 className={iconCls} />
      </button>
      {/* These controls appear only on your OWN entries, and deleting does not
          erase the file — both surprise people, so explain them here. */}
      <HelpTip topic="deleteBehaviour" />
    </div>
  );
}
