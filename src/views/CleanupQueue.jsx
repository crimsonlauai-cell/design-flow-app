import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Trash2, RotateCcw, Download, ShieldAlert, Loader2, ExternalLink } from 'lucide-react';
import { fetchProjects } from '../lib/projects';
import { useStore, submissionKeyOf } from '../store/useStore';
import { ROLES } from '../models/schema';
import { downloadDocument } from '../lib/upload';
import { Badge, Button, EmptyState, GlassCard } from '../components/ui';

// ---------------------------------------------------------------------------
// Admin-only Cleanup Queue. A UI "Delete" only FLAGS a record (it vanishes from
// the submission views); here an Admin reviews every flagged record across all
// submissions and either Restores it or Purges it (removes the app record —
// the Drive file itself is never auto-deleted, only linked for manual cleanup).
// ---------------------------------------------------------------------------

function describe(r) {
  const t = (r.content || '').trim();
  switch (r.type) {
    case 'version':
      return `${r.docType}${r.version ? ' ' + r.version : ''} — ${r.fileName}`;
    case 'incoming':
      return `Incoming (${r.provider}) — ${r.fileName}`;
    case 'comment':
      return `Comment · ${r.source} — ${t.slice(0, 70)}${t.length > 70 ? '…' : ''}`;
    case 'reply':
      return `Reply — ${t.slice(0, 70)}${t.length > 70 ? '…' : ''}`;
    default:
      return `${r.type} — ${r.fileName || r.id}`;
  }
}

export default function CleanupQueue() {
  const role = useStore((s) => s.role);
  const loadPackages = useStore((s) => s.loadPackages);
  const loadSubmission = useStore((s) => s.loadSubmission);
  const submissions = useStore((s) => s.submissions);
  const projectPackages = useStore((s) => s.projectPackages);
  const restoreRecord = useStore((s) => s.restoreRecord);
  const deleteRecord = useStore((s) => s.deleteRecord);
  const confirm = useStore((s) => s.confirm);

  const [scanning, setScanning] = useState(false);
  const [projects, setProjects] = useState([]);

  const isAdmin = role === ROLES.ADMIN;

  // Walk every project → package → submission so the queue reflects the whole
  // system, not just what happens to be loaded this session.
  const scan = async () => {
    setScanning(true);
    try {
      // Every project marked to show, whatever its status: a completed project
      // can still hold files awaiting cleanup.
      const list = await fetchProjects({ show: 1 });
      setProjects(list);
      for (const project of list) {
        const doc = await loadPackages(project.id);
        const subsByPkg = doc?.submissions || {};
        for (const packageId of Object.keys(subsByPkg)) {
          for (const sub of subsByPkg[packageId]) {
            await loadSubmission(project.id, packageId, sub.id);
          }
        }
      }
    } finally {
      setScanning(false);
    }
  };

  useEffect(() => {
    if (isAdmin) scan();
    // eslint-disable-line react-hooks/exhaustive-deps
  }, [isAdmin]);

  // Flatten all flagged records, carrying their location for restore/purge and
  // a human label for the project / package / submission.
  const flagged = useMemo(() => {
    const rows = [];
    for (const project of projects) {
      const doc = projectPackages[project.id] || {};
      const subsByPkg = doc.submissions || {};
      const retiredByPkg = doc.retired || {};
      // Deleted submissions are walked too. Their files are still in Drive, and
      // this queue is the only thing that points at them — leaving them out
      // would make deleting a submission a way to strand documents silently.
      const packageIds = new Set([...Object.keys(subsByPkg), ...Object.keys(retiredByPkg)]);
      for (const packageId of packageIds) {
        const live = (subsByPkg[packageId] || []).map((sub) => ({ sub, retired: false }));
        const dead = (retiredByPkg[packageId] || []).map((sub) => ({ sub, retired: true }));
        for (const { sub, retired } of [...live, ...dead]) {
          const key = submissionKeyOf(project.id, packageId, sub.id);
          const state = submissions[key];
          if (!state) continue;
          for (const r of state.records || []) {
            if (r.flaggedForCleanup) {
              rows.push({
                record: r,
                projectId: project.id,
                packageId,
                submissionId: sub.id,
                pkgName: packageId,
                subName: retired ? `${sub.name} (deleted)` : sub.name,
                retired,
              });
            }
          }
        }
      }
    }
    return rows.sort((a, b) => +new Date(b.record.flaggedAt || 0) - +new Date(a.record.flaggedAt || 0));
  }, [projects, submissions, projectPackages]);

  if (!isAdmin) {
    return (
      <GlassCard title="Cleanup Queue" icon={ShieldAlert}>
        <EmptyState icon={ShieldAlert} title="Access restricted" hint="Only a System Admin can review the cleanup queue." />
      </GlassCard>
    );
  }

  const purge = async (row) => {
    const ok = await confirm({
      title: 'Purge record',
      message: `Permanently remove this record? "${describe(row.record)}". The Drive file (if any) is NOT deleted — remove it manually via the link.`,
      confirmLabel: 'Purge',
    });
    if (!ok) return;
    await deleteRecord(row.projectId, row.packageId, row.submissionId, row.record.id);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-800">
            <Trash2 className="h-6 w-6 text-brand" />
            Cleanup Queue
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Records flagged for deletion across all submissions. Restore to undo, or Purge to remove the app record.
          </p>
        </div>
        <Button variant="secondary" icon={scanning ? Loader2 : RotateCcw} disabled={scanning} onClick={scan}>
          {scanning ? 'Scanning…' : 'Rescan'}
        </Button>
      </div>

      <GlassCard title={`Flagged records`} actions={<Badge tone={flagged.length ? 'amber' : 'slate'}>{flagged.length}</Badge>}>
        {flagged.length === 0 ? (
          <EmptyState icon={Trash2} title={scanning ? 'Scanning submissions…' : 'Nothing flagged for cleanup.'} />
        ) : (
          <ul className="space-y-2">
            {flagged.map((row) => {
              const r = row.record;
              return (
                <li key={r.id} className="rounded-lg bg-white/70 px-4 py-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-800">{describe(r)}</p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        <Link to={`/project/${row.projectId}/package/${row.packageId}/submission/${row.submissionId}`} className="text-brand hover:underline">
                          {row.projectId} · {row.pkgName} · {row.subName}
                        </Link>
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-500">
                        Flagged by {r.flaggedBy || '—'}
                        {r.flaggedAt && ` on ${new Date(r.flaggedAt).toLocaleString('en-GB')}`} · by author {r.author}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {r.fileUrl && r.fileUrl !== '#' && (
                        <>
                          <button
                            onClick={() => downloadDocument(r.fileUrl, r.fileName)}
                            className="rounded-lg p-1.5 text-slate-500 transition hover:bg-brand-light hover:text-brand"
                            title="Download"
                          >
                            <Download className="h-4 w-4" />
                          </button>
                          <a
                            href={r.fileUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="rounded-lg p-1.5 text-slate-500 transition hover:bg-brand-light hover:text-brand"
                            title="Open the stored file (to delete manually)"
                          >
                            <ExternalLink className="h-4 w-4" />
                          </a>
                        </>
                      )}
                      <Button size="sm" variant="secondary" icon={RotateCcw} onClick={() => restoreRecord(row.projectId, row.packageId, row.submissionId, r.id)}>
                        Restore
                      </Button>
                      <Button size="sm" variant="danger" icon={Trash2} onClick={() => purge(row)}>
                        Purge
                      </Button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </GlassCard>
    </div>
  );
}
