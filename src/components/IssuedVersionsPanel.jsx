import { FileText, PenLine, Send } from 'lucide-react';
import { DOC_TYPES } from '../models/schema';
import { versionsOf } from './VersionedUpload';
import { canPreview } from '../lib/upload';
import FileActions from './FileActions';
import { Badge, GlassCard } from './ui';

// ---------------------------------------------------------------------------
// Shows the exact Report + Drawings issued from a completed stage — the version
// that moved forward. Reused at:
//   Stage 2 top: the Submission Design issued to the consultant (Stage 1 close).
//   Stage 3 top: the Reviewed Submission submitted to the authority (Stage 2 close).
// The previous stage locks on completion, so its latest submission-block version
// IS the issued version — derived here, never stored, so it cannot drift.
// ---------------------------------------------------------------------------

function IssuedRow({ icon: Icon, label, record, emptyText }) {
  return (
    <div className="flex items-center justify-between rounded-lg bg-white/70 px-3 py-2.5">
      <div className="flex min-w-0 items-center gap-2.5">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-light text-brand">
          <Icon className="h-4 w-4" />
        </span>
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-sm font-semibold text-slate-800">{label}</span>
            {record && <Badge tone="blue">{record.version}</Badge>}
          </div>
          <span className="block truncate text-xs text-slate-500">
            {record ? record.fileName : emptyText}
          </span>
        </div>
      </div>
      {record && (
        <div className="flex shrink-0 items-center gap-1">
        <FileActions fileUrl={record.fileUrl} fileName={record.fileName} />
        </div>
      )}
    </div>
  );
}

export default function IssuedVersionsPanel({
  records,
  stage,
  title,
  subtitle,
  badge,
  reportLabel = 'Report',
  drawingsLabel = 'Drawings',
  emptyText = 'No version was uploaded before the stage closed.',
  help,
}) {
  const report = versionsOf(records, stage, DOC_TYPES.REPORT, 'submission')[0];
  const drawing = versionsOf(records, stage, DOC_TYPES.DRAWINGS, 'submission')[0];

  return (
    <GlassCard
      title={title}
      subtitle={subtitle}
      icon={Send}
      help={help}
      actions={badge && <Badge tone="green">{badge}</Badge>}
    >
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <IssuedRow icon={FileText} label={reportLabel} record={report} emptyText={emptyText} />
        <IssuedRow icon={PenLine} label={drawingsLabel} record={drawing} emptyText={emptyText} />
      </div>
    </GlassCard>
  );
}
