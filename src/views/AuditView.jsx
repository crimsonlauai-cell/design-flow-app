import { useEffect, useRef, useState } from 'react';
import { useParams, Link, useSearchParams } from 'react-router-dom';
import { ChevronRight, FileCheck2, AlertCircle, FileText, ClipboardList, Send, Printer } from 'lucide-react';
import clsx from 'clsx';
import { getProjectById } from '../data/mockProjects';
import { useStore } from '../store/useStore';
import { GlassCard, EmptyState, Button } from '../components/ui';
import AuditCover from '../components/audit/AuditCover';
import AuditPage1 from '../components/audit/AuditPage1';
import OutgoingRegisterSheet from '../components/audit/OutgoingRegisterSheet';
import ChecklistSheet from '../components/audit/ChecklistSheet';
import DesignChangeSheet from '../components/audit/DesignChangeSheet';
import { REPORT_SHEET } from '../models/outgoingRegister';
import { hasChecklist } from '../models/checklist';
import { assemblePlan } from '../models/designChange';
import HelpTip from '../components/HelpTip';

// ---------------------------------------------------------------------------
// ISO 9001 audit document workspace for a project. The controlled document set
// (from the sample Excel files) is Design Quality Plan / Checklist / Outgoing
// Register. Each is auto-composed from system data. Starting with the Design
// Quality Plan's cover page.
// ---------------------------------------------------------------------------

const AUDIT_DOCS = [
  { key: 'dqp', title: 'Design Quality Plan', icon: FileText, ready: true },
  { key: 'checklist', title: 'Checklist', icon: ClipboardList, ready: true },
  { key: 'outgoing', title: 'Outgoing Register', icon: Send, ready: true },
];

export default function AuditView() {
  const { projectId } = useParams();
  const project = getProjectById(projectId);
  const confirm = useStore((s) => s.confirm);
  const loadPackages = useStore((s) => s.loadPackages);
  const packagesDoc = useStore((s) => s.projectPackages[projectId]);
  const [params] = useSearchParams();
  // Deep link from a submission, e.g. …/audit?doc=checklist&pkg=Foundation&sub=…
  const [selected, setSelected] = useState(() => params.get('doc') || 'dqp');
  const [page, setPage] = useState(() => params.get('pkg') || 'cover');
  const wantSubmission = params.get('sub') || null;

  useEffect(() => {
    loadPackages(projectId);
  }, [projectId, loadPackages]);

  // A deep link may arrive while this view is already mounted (jumping straight
  // from one audit page to another), so react to the params changing — but only
  // once per distinct link, or it would override the user's own tab clicks.
  const appliedLink = useRef('');
  useEffect(() => {
    const doc = params.get('doc');
    const pg = params.get('pkg');
    const key = `${doc}|${pg}`;
    if (!doc || key === appliedLink.current) return;
    appliedLink.current = key;
    setSelected(doc);
    if (pg) setPage(pg);
  }, [params]);

  // The plan is assembled from what the project actually has — one Design
  // Change sheet per SUBMISSION — and the page numbers fall out of that order.
  // The workbook's fixed "Page 2 of 4" could not survive several Foundation
  // amendments, which would all have claimed to be page 2.
  const DQP_PAGES = assemblePlan(packagesDoc?.packages || [], packagesDoc?.submissions || {}).map((s) => ({
    key: s.key === 'scope' ? 'p1' : s.key,
    label: s.kind === 'change' ? s.label : s.label,
    plan: s,
  }));

  // The register carries the Report sheet plus one sheet per package the
  // project actually runs, mirroring the workbook's tabs.
  const packages = packagesDoc?.packages || [];
  const OUTGOING_PAGES = [
    { key: REPORT_SHEET, label: 'Report' },
    ...packages.map((p) => ({ key: p.type, label: p.name, packageName: p.name })),
  ];
  // Only Foundation, Pile Cap and ELS have a BD checklist.
  const CHECKLIST_PACKAGES = packages.filter((p) => hasChecklist(p.type));
  const CHECKLIST_PAGES = CHECKLIST_PACKAGES.map((p) => ({ key: p.type, label: p.name, pkg: p }));
  const PAGES =
    selected === 'outgoing' ? OUTGOING_PAGES : selected === 'checklist' ? CHECKLIST_PAGES : DQP_PAGES;

  // Guard any navigation away from the active audit page while it has unsaved
  // changes: Save & continue / Discard / Cancel. The active page reports its
  // dirty flag and save() to the store (see useAuditPage).
  const guarded = async (go) => {
    const { auditDirty, auditSaveHandler, setAuditDirty } = useStore.getState();
    if (!auditDirty) return go();
    const r = await confirm({
      title: 'Unsaved changes',
      message: 'This page has unsaved changes. Save them before leaving?',
      confirmLabel: 'Save & continue',
      thirdLabel: 'Discard',
    });
    if (r === true) {
      // false = not saved (it failed, or the user kept the signatures): stay.
      if (auditSaveHandler && (await auditSaveHandler()) === false) return undefined;
      go();
    } else if (r === 'third') {
      setAuditDirty(false);
      go();
    }
    // Cancel: stay put
  };

  if (!project) {
    return (
      <div className="py-20 text-center">
        <AlertCircle className="mx-auto mb-4 h-12 w-12 text-slate-300" />
        <h2 className="text-xl font-bold text-slate-700">Project Not Found</h2>
        <Link to="/" className="mt-2 inline-block text-brand hover:underline">
          Return to Dashboard
        </Link>
      </div>
    );
  }

  const doc = AUDIT_DOCS.find((d) => d.key === selected);

  return (
    <div className="space-y-6">
      <nav className="flex items-center gap-2 text-sm text-slate-500">
        <Link to="/" className="hover:text-brand">
          Dashboard
        </Link>
        <ChevronRight className="h-4 w-4" />
        <Link to={`/project/${project.id}`} className="hover:text-brand">
          {project.id}
        </Link>
        <ChevronRight className="h-4 w-4" />
        <span className="font-medium text-slate-800">ISO 9001 Audit</span>
      </nav>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-800">
            <FileCheck2 className="h-6 w-6 text-brand" />
            ISO 9001 Audit Documents
            <HelpTip topic="auditModule" />
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            {project.id} · {project.name} — auto-composed from system data to replace the hand-filled Excel forms.
          </p>
        </div>
        {/* Fixed spot in the header: the page-tab strip grows with the project,
            and a Print button parked at its end was getting lost. */}
        <div className="flex items-center gap-1.5">
          <Button variant="secondary" icon={Printer} onClick={() => window.print()} title="Print this sheet on A4">
            Print A4
          </Button>
          <HelpTip topic="printA4" />
        </div>
      </div>

      {/* The light-blue convention applies to every sheet, so it is explained
          once here rather than repeated on each one. */}
      <p className="no-print -mt-2 flex items-center gap-1 text-xs text-slate-500">
        Fields with a pale blue background can be edited.
        <HelpTip topic="editableFields" />
      </p>

      {/* Document selector */}
      <div className="glass-panel no-print flex flex-col gap-2 p-2 sm:flex-row">
        {AUDIT_DOCS.map((d) => {
          const Icon = d.icon;
          return (
            <button
              key={d.key}
              onClick={() =>
                guarded(() => {
                  setSelected(d.key);
                  if (d.key === 'outgoing') setPage(REPORT_SHEET);
                  else if (d.key === 'checklist') setPage(CHECKLIST_PAGES[0]?.key || null);
                  else setPage('cover');
                })
              }
              className={clsx(
                'flex flex-1 items-center gap-3 rounded-xl px-4 py-3 text-left transition',
                selected === d.key ? 'bg-brand text-white shadow-glass' : 'hover:bg-white/70'
              )}
            >
              <Icon className={clsx('h-5 w-5 shrink-0', selected === d.key ? 'text-white' : 'text-slate-500')} />
              <div className="min-w-0">
                <div className={clsx('text-sm font-bold', selected === d.key ? 'text-white' : 'text-slate-800')}>
                  {d.title}
                </div>
                <div className={clsx('text-xs', selected === d.key ? 'text-blue-100' : 'text-slate-500')}>
                  {d.ready ? 'Ready' : 'Coming soon'}
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Document body. Marked as the print area so Print emits the sheet alone. */}
      {doc.ready ? (
        <div className="print-area space-y-3">
          {/* The page strip grows with the project (a DQP can run to eight
              sheets), so it gets a labelled rail and a scroll lane rather than
              wrapping into an unreadable block. */}
          <div className="no-print flex items-center gap-3 rounded-xl border border-white/60 bg-white/40 px-3 py-2">
            <span className="flex shrink-0 items-center gap-1 text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-500">
              {PAGES.length} sheet{PAGES.length === 1 ? '' : 's'}
              {/* The rail belongs to the selected document, so its (?) explains
                  THAT document rather than the module as a whole. */}
              <HelpTip
                topic={
                  selected === 'dqp'
                    ? 'designQualityPlan'
                    : selected === 'checklist'
                      ? 'checklist'
                      : 'outgoingRegister'
                }
              />
            </span>
            <div className="flex flex-1 items-center gap-2 overflow-x-auto pb-0.5">
            {PAGES.map((pg) => (
              <button
                key={pg.key}
                onClick={() => guarded(() => setPage(pg.key))}
                className={clsx(
                  'shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold transition',
                  page === pg.key
                    ? 'bg-brand text-white shadow-sm'
                    : 'bg-white/70 text-slate-600 hover:bg-white hover:text-slate-800'
                )}
              >
                {pg.label}
              </button>
            ))}
            </div>
          </div>

          {selected === 'checklist' ? (
            CHECKLIST_PAGES.length === 0 ? (
              <GlassCard>
                <EmptyState
                  icon={ClipboardList}
                  title="No package with a checklist in this project."
                  hint="Only Foundation, Pile Cap and ELS have a BD design-submission checklist."
                />
              </GlassCard>
            ) : (
              (() => {
                const activePkg = (CHECKLIST_PAGES.find((p) => p.key === page) || CHECKLIST_PAGES[0]).pkg;
                return (
                  <ChecklistSheet
                    key={activePkg.id}
                    project={project}
                    pkg={activePkg}
                    // Submissions are keyed by package ID ("Pile-Cap"), not by
                    // type ("Pile Cap") — the two differ for multi-word names.
                    submissions={packagesDoc?.submissions?.[activePkg.id] || []}
                    initialSubmissionId={wantSubmission}
                  />
                );
              })()
            )
          ) : selected === 'outgoing' ? (
            packages.length === 0 && page !== REPORT_SHEET ? (
              <GlassCard>
                <EmptyState icon={Send} title="No submission package selected for this project." />
              </GlassCard>
            ) : (
              <OutgoingRegisterSheet
                key={page}
                project={project}
                sheetKey={page}
                packageName={PAGES.find((p) => p.key === page)?.packageName}
                packages={packages}
              />
            )
          ) : page === 'cover' ? (
            <AuditCover project={project} docTitle="DESIGN QUALITY PLAN" />
          ) : String(page).startsWith('dc:') ? (
            (() => {
              const plan = DQP_PAGES.find((p) => p.key === page)?.plan;
              if (!plan?.pkg) return <AuditPage1 project={project} />;
              return (
                <DesignChangeSheet
                  key={plan.key}
                  project={project}
                  pkg={plan.pkg}
                  submission={plan.submission}
                  pageNo={plan.pageNo}
                  pageTotal={plan.pageTotal}
                />
              );
            })()
          ) : (
            <AuditPage1 project={project} />
          )}
        </div>
      ) : (
        <GlassCard>
          <EmptyState icon={doc.icon} title={`${doc.title} — coming soon`} hint="This audit document is not built yet." />
        </GlassCard>
      )}
    </div>
  );
}
