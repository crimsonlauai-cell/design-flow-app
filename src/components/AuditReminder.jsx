import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Check } from 'lucide-react';
import { useStore } from '../store/useStore';
import { auditDocsOf, auditDue, auditStatusOf, preparedGap } from '../lib/auditStatus';
import { canSeeAuditReminder } from '../lib/permissions';
import HelpTip from './HelpTip';

/** Each required document with a link: a tick when prepared, else what is missing. */
export function AuditDocLinks({ docs }) {
  return (
    <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
      {docs.map((d) => {
        const gap = preparedGap(d);
        return (
          <Link key={d.key} to={d.href} className="inline-flex items-center gap-1 py-1 text-xs text-brand hover:underline">
            {!gap && <Check className="h-3.5 w-3.5 text-emerald-700" role="img" aria-label="Prepared By signed:" />}
            {d.label}
            {gap && <span className="font-semibold text-amber-700">— {gap}</span>}
          </Link>
        );
      })}
    </span>
  );
}

/** Stage 3 notice: the submission is with the authority but its audit is not done. */
export default function AuditReminder({ project, pkg, submission, state }) {
  const role = useStore((s) => s.role);
  const loadAuditDocs = useStore((s) => s.loadAuditDocs);
  const loaded = useStore((s) => !!s.auditLoaded[project.id]);
  const auditDocs = useStore((s) => s.auditDocs);
  const show = canSeeAuditReminder(role) && auditDue(state);

  useEffect(() => {
    if (show) loadAuditDocs([project.id]);
  }, [show, project.id, loadAuditDocs]);

  if (!show || !loaded) return null;
  const status = auditStatusOf({ project, pkg, submission, docs: auditDocsOf(auditDocs, project.id) });
  if (status.prepared) return null;

  return (
    <div className="flex gap-3 rounded-xl border border-amber-200 bg-amber-50/80 p-4">
      <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
      <div className="space-y-2 text-xs leading-relaxed text-amber-900">
        <p className="flex items-center gap-1 font-semibold">
          ISO 9001 audit documents not completed · ISO 審核文件未完成
          <HelpTip topic="auditSignoff" />
        </p>
        <AuditDocLinks docs={status.docs} />
      </div>
    </div>
  );
}
