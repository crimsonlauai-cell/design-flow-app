import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, ChevronDown, ChevronRight, Flag, Loader2, RotateCcw } from 'lucide-react';
import { useStore, submissionKeyOf } from '../store/useStore';
import { can, ACTIONS } from '../lib/permissions';
import { auditDocsOf, completionBlockers } from '../lib/auditStatus';
import { getProjectById } from '../data/mockProjects';
import { Button, Input, Modal } from './ui';
import HelpTip from './HelpTip';

const day = (iso) => new Date(iso).toLocaleDateString('en-GB');

/**
 * What still stands between a project and "Completed". `ready` is false while
 * anything it depends on has not been read — unread is not the same as unsigned.
 */
function readiness(s, projectId) {
  const packagesDoc = s.projectPackages[projectId];
  const keys = Object.entries(packagesDoc?.submissions || {}).flatMap(([pkgId, list]) =>
    (list || []).map((sub) => submissionKeyOf(projectId, pkgId, sub.id)),
  );
  const ready =
    !!s.packagesLoaded[projectId] &&
    !!s.auditLoaded[projectId] &&
    keys.every((k) => s.submissions[k] && !s.unreadableSubmissions[k]);
  if (!ready) return { ready, blockers: [] };
  return {
    ready,
    blockers: completionBlockers({
      project: getProjectById(projectId),
      packagesDoc,
      states: s.submissions,
      auditDocs: auditDocsOf(s.auditDocs, projectId),
      keyOf: submissionKeyOf,
    }),
  };
}

function useBlockers(projectId) {
  const projectPackages = useStore((s) => s.projectPackages);
  const packagesLoaded = useStore((s) => s.packagesLoaded);
  const auditLoaded = useStore((s) => s.auditLoaded);
  const auditDocs = useStore((s) => s.auditDocs);
  const submissions = useStore((s) => s.submissions);
  const unreadableSubmissions = useStore((s) => s.unreadableSubmissions);
  return useMemo(
    () =>
      readiness(
        { projectPackages, packagesLoaded, auditLoaded, auditDocs, submissions, unreadableSubmissions },
        projectId,
      ),
    [projectPackages, packagesLoaded, auditLoaded, auditDocs, submissions, unreadableSubmissions, projectId],
  );
}

/**
 * The project's "Completed" switch (SCL, 2026-12-25). It works only when every
 * submission has its Stage 3 outcome and every audit document is fully signed,
 * `children` receives the button, so the page can seat it beside ISO 9001 Audit;
 * what is still missing is listed underneath.
 *
 * It asks twice: once for the consequence, once for the project number.
 */
export default function ProjectCompletion({ project, children }) {
  const role = useStore((s) => s.role);
  const closed = useStore((s) => s.projectPackages[project.id]?.closed);
  const setProjectClosed = useStore((s) => s.setProjectClosed);
  const loadAuditDocs = useStore((s) => s.loadAuditDocs);
  const loadPortfolio = useStore((s) => s.loadPortfolio);
  const confirm = useStore((s) => s.confirm);
  const { ready, blockers } = useBlockers(project.id);
  const [showList, setShowList] = useState(false);
  const [step, setStep] = useState(0); // 0 closed · 1 consequence · 2 type the number
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const allowed = can(role, ACTIONS.MANAGE);

  useEffect(() => {
    loadAuditDocs([project.id]);
  }, [project.id, loadAuditDocs]);

  const close = () => {
    setStep(0);
    setTyped('');
    setError('');
  };

  const complete = async () => {
    setBusy(true);
    setError('');
    try {
      // Read everything again: somebody may have added or changed something
      // since this page was opened.
      await Promise.all([loadPortfolio([project.id]), loadAuditDocs([project.id])]);
      const now = readiness(useStore.getState(), project.id);
      if (!now.ready)
        throw new Error('The project could not be read again. Try again. · 未能重新讀取項目資料，請再試。');
      if (now.blockers.length)
        throw new Error(
          'Something changed since this page was opened, and the project is no longer ready. · 資料已有變動，項目未符合完成條件。',
        );
      await setProjectClosed(project.id, true);
      close();
    } catch (e) {
      setError(e?.message || String(e));
    } finally {
      setBusy(false);
    }
  };

  const reopen = async () => {
    const ok = await confirm({
      title: `Reopen ${project.id}?`,
      message:
        'The project counts as running again and moves back up the Dashboard.\n\n項目會重新計入運作中，並返回 Dashboard 原來位置。',
      confirmLabel: 'Reopen project',
      tone: 'question',
    });
    if (!ok) return;
    setBusy(true);
    setError('');
    try {
      await setProjectClosed(project.id, false);
    } catch (e) {
      setError(`Not reopened. · 未能重新開啟。(${e?.message || e})`);
    } finally {
      setBusy(false);
    }
  };

  if (closed) {
    return (
      <>
        {children(null)}
        <div className="mt-4 flex flex-wrap items-center gap-3 rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>
            <strong>Project completed · 項目已完成</strong> — {day(closed.at)}, by {closed.by}
          </span>
          {ready && blockers.length > 0 && (
            <span className="text-amber-700">
              {blockers.length} item{blockers.length === 1 ? '' : 's'} changed since and no longer signed off. ·
              其後有改動，簽署未齊。
            </span>
          )}
          {allowed && (
            <Button
              size="sm"
              variant="secondary"
              icon={busy ? Loader2 : RotateCcw}
              disabled={busy}
              onClick={reopen}
              className="ml-auto"
            >
              Reopen
            </Button>
          )}
          {error && <span className="text-red-700" role="alert">{error}</span>}
        </div>
      </>
    );
  }

  if (!allowed) return children(null);

  const canComplete = ready && !blockers.length;
  const Chevron = showList ? ChevronDown : ChevronRight;
  const button = (
    <span className="inline-flex items-center gap-1">
      <Button
        variant={canComplete ? 'success' : 'secondary'}
        icon={Flag}
        disabled={!canComplete}
        onClick={() => setStep(1)}
      >
        Mark Project Completed
      </Button>
      <HelpTip topic="projectCompleted" />
    </span>
  );
  return (
    <>
      {children(button)}
      <div className="mt-4 border-t border-white/60 pt-4">
        {!ready ? (
          <span className="text-xs text-slate-500">Checking submissions and signatures…</span>
        ) : blockers.length ? (
          <button
            type="button"
            aria-expanded={showList}
            onClick={() => setShowList((v) => !v)}
            className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-brand"
          >
            <Chevron className="h-4 w-4" />
            {blockers.length} item{blockers.length === 1 ? '' : 's'} outstanding · 尚欠 {blockers.length} 項
          </button>
        ) : (
          <span className="text-xs text-emerald-700">Every submission is concluded and signed off. · 可以完成。</span>
        )}
        {showList && blockers.length > 0 && (
          <ul className="mt-3 divide-y divide-slate-200/70 rounded-lg bg-white/60 px-3 text-xs">
            {blockers.map((b) => (
              <li key={b.id} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 py-2">
                <span className="font-semibold text-slate-700">{b.title}</span>
                {b.href ? (
                  <Link to={b.href} className="text-brand hover:underline">
                    {b.text}
                  </Link>
                ) : (
                  <span className="text-slate-600">{b.text}</span>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      <Modal
        open={step > 0}
        title={step === 1 ? `Mark ${project.id} completed?` : 'Confirm the project number'}
        onClose={busy ? undefined : close}
        width="max-w-md"
        footer={
          <>
            <Button variant="secondary" disabled={busy} onClick={close}>
              Cancel
            </Button>
            {step === 1 ? (
              <Button onClick={() => setStep(2)}>Continue</Button>
            ) : (
              <Button
                variant="success"
                icon={busy ? Loader2 : Flag}
                disabled={busy || typed.trim() !== project.id}
                onClick={complete}
              >
                {busy ? 'Checking…' : 'Mark completed'}
              </Button>
            )}
          </>
        }
      >
        {step === 1 ? (
          <div className="space-y-2 text-sm leading-relaxed text-slate-700">
            <p>
              <strong>{project.name}</strong> will move to the end of the Dashboard and stop counting as a running
              project. New packages and submissions are blocked until it is reopened.
            </p>
            <p>項目會排到 Dashboard 最後，不再計入運作中。重新開啟之前，不可新增 package 或 submission。</p>
          </div>
        ) : (
          <>
            <p className="mb-3 text-sm text-slate-700">
              Type <strong>{project.id}</strong> to confirm. · 請輸入項目編號以確認。
            </p>
            <Input
              autoFocus
              aria-label="Project number"
              value={typed}
              disabled={busy}
              onChange={(e) => setTyped(e.target.value)}
            />
            {error && <p className="mt-2 text-xs text-red-700" role="alert">{error}</p>}
          </>
        )}
      </Modal>
    </>
  );
}
