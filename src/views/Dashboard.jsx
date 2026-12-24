import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FolderGit2,
  GanttChartSquare,
} from 'lucide-react';
import clsx from 'clsx';
import { mockProjects } from '../data/mockProjects';
import { useStore } from '../store/useStore';
import { allSubmissions, dashboardMetrics } from '../lib/dashboardMetrics';
import { auditDocsOf, auditDue, auditStatusOf } from '../lib/auditStatus';
import { timelineRow } from '../lib/timeline';
import { submissionStatus } from '../lib/submissionStatus';
import { canSeeAuditReminder } from '../lib/permissions';
import { daysRemaining } from '../lib/sla';
import { STAGES } from '../models/schema';
import { AuditDocLinks } from '../components/AuditReminder';
import Timeline from '../components/Timeline';
import { Badge } from '../components/ui';
import HelpTip from '../components/HelpTip';

// ---------------------------------------------------------------------------
// Dashboard (redesigned with SCL, 2026-12-25). Three figures, then what needs
// doing, then the detail, folded: projects, timeline, concluded figures.
//
// Every figure is derived from the live record streams — see
// lib/dashboardMetrics — so a number here can never disagree with the
// submission it summarises.
// ---------------------------------------------------------------------------

/** A folded section stays as the user left it while this tab is open. */
function useOpen(key, initial = false) {
  const [open, setOpen] = useState(() => {
    try {
      const v = sessionStorage.getItem(`designflow.dash.${key}`);
      return v === null ? initial : v === '1';
    } catch {
      return initial;
    }
  });
  const change = (v) => {
    setOpen(v);
    try {
      sessionStorage.setItem(`designflow.dash.${key}`, v ? '1' : '0');
    } catch {
      /* not remembered, still works */
    }
  };
  return [open, change];
}

function Section({ id, icon: Icon, title, summary, open, onToggle, help, children }) {
  const Chevron = open ? ChevronDown : ChevronRight;
  return (
    <section id={id} className="glass-panel scroll-mt-28 p-0">
      <div className="flex items-center gap-2 px-5 py-4">
        <h2 className="min-w-0 flex-1">
          <button type="button" aria-expanded={open} onClick={() => onToggle(!open)} className="flex min-h-[28px] w-full items-center gap-3 text-left">
            <Icon className="h-5 w-5 shrink-0 text-brand" />
            <span className="shrink-0 text-base font-bold text-slate-800">{title}</span>
            <span className="min-w-0 flex-1 truncate text-xs font-normal text-slate-500">{summary}</span>
            <Chevron className="h-5 w-5 shrink-0 text-slate-500" />
          </button>
        </h2>
        {help && <HelpTip topic={help} />}
      </div>
      {open && <div className="border-t border-white/60 px-5 py-4">{children}</div>}
    </section>
  );
}

/** One of the three figures. It opens the list behind the number. */
function Figure({ label, value, hint, help, alert, open, onClick }) {
  return (
    <div className="glass-panel relative p-5">
      <span className="flex items-center gap-1 text-sm font-semibold text-slate-600">
        {label}
        <HelpTip topic={help} />
      </span>
      <button type="button" aria-expanded={open} onClick={onClick} className="group mt-2 block w-full text-left">
        <span
          className={clsx(
            'block text-[2rem] font-bold leading-none tabular-nums group-hover:text-brand',
            alert ? 'text-status-red' : 'text-slate-800'
          )}
        >
          {value}
        </span>
        <span className="mt-2 flex items-center justify-between gap-2 text-xs text-slate-500 group-hover:text-brand">
          {hint}
          {open ? <ChevronDown className="h-4 w-4 shrink-0" /> : <ChevronRight className="h-4 w-4 shrink-0" />}
        </span>
      </button>
    </div>
  );
}

const titleOf = (r) => `${r.project.id} · ${r.pkg.name} · ${r.submission.name}`;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function ProjectRow({ project, rows, closed, open, onToggle }) {
  const done = rows.filter((r) => submissionStatus(r.state).done).length;
  const Chevron = open ? ChevronDown : ChevronRight;
  return (
    <li className={clsx(closed && 'bg-slate-100/50')}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2.5">
        <button type="button" aria-expanded={open} onClick={onToggle} className="flex min-h-[28px] min-w-0 flex-1 basis-60 items-center gap-2 text-left hover:text-brand">
          <Chevron className="h-4 w-4 shrink-0 text-slate-500" />
          <span className="shrink-0 text-sm font-bold text-slate-800">{project.id}</span>
          <span className="truncate text-sm text-slate-600">{project.name}</span>
          {closed && <Badge tone="green">Completed</Badge>}
        </button>
        <span className="text-xs tabular-nums text-slate-600">
          {rows.length ? `${rows.length - done} in progress · ${done} concluded · ${rows.length} total` : 'No submission yet'}
        </span>
        <Link to={`/project/${project.id}`} aria-label={`Open project ${project.id}`} className="py-1.5 text-xs font-semibold text-brand hover:underline">
          Open project
        </Link>
      </div>
      {open && rows.length > 0 && (
        <ul className="mb-3 ml-6 divide-y divide-slate-200/60 border-l-2 border-slate-200 pl-4">
          {rows.map((r) => {
            const st = submissionStatus(r.state);
            return (
              <li key={r.key}>
                <Link to={r.href} className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs text-slate-700 hover:text-brand">
                  <span>
                    {r.pkg.name} · {r.submission.name}
                  </span>
                  <Badge tone={st.tone}>{st.label}</Badge>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      {open && rows.length === 0 && <p className="mb-3 ml-10 text-xs text-slate-500">No submission has been added to this project.</p>}
    </li>
  );
}

/**
 * Conclusions over time as bars — twelve months, or one bar per year.
 *
 * Empty months are drawn as empty rather than skipped: "nothing concluded in
 * May" is a fact about May, and a chart that silently closes the gap hides
 * exactly the pattern worth seeing. Empty YEARS are a different matter and are
 * simply absent — a gap between 2019 and 2025 tells nobody anything.
 */
function Bars({ items, empty }) {
  if (!items.length) {
    return <div className="mt-3 pt-3 text-xs text-slate-500">{empty}</div>;
  }
  const peak = Math.max(1, ...items.map((x) => x.n));
  return (
    <div className="mt-3 pt-3">
      <div className="flex items-end gap-1" style={{ height: 90 }}>
        {items.map((it) => (
          <div key={it.key} className="flex min-w-0 flex-1 flex-col items-center justify-end gap-1" title={`${it.key}: ${it.n}`}>
            <span className="text-xs font-semibold tabular-nums text-slate-500">{it.n || ''}</span>
            <div
              className={clsx('w-full rounded-sm', it.n ? 'bg-status-green/70' : 'bg-slate-200')}
              style={{ height: it.n ? `${Math.max(4, (it.n / peak) * 68)}px` : '2px' }}
            />
          </div>
        ))}
      </div>
      <div className="mt-1 flex gap-1">
        {items.map((it, i) => (
          <span
            key={it.key}
            className="flex min-w-0 flex-1 justify-center whitespace-nowrap text-xs tabular-nums text-slate-500"
          >
            {/* Phones: every third label, counted back from the newest. */}
            <span className={clsx(items.length > 6 && (items.length - 1 - i) % 3 !== 0 && 'hidden sm:inline')}>{it.label}</span>
          </span>
        ))}
      </div>
    </div>
  );
}

/** Last twelve months, or one bar per year. */
function PeriodSwitch({ value, onChange }) {
  const opts = [
    ['month', 'Month'],
    ['year', 'Year'],
  ];
  return (
    <div className="inline-flex gap-0.5 rounded-md bg-slate-200/60 p-0.5">
      {opts.map(([key, label]) => (
        <button
          key={key}
          type="button"
          onClick={() => onChange(key)}
          className={clsx(
            'rounded px-3 py-1 text-xs font-semibold transition',
            value === key ? 'bg-white text-slate-700 shadow-sm' : 'text-slate-500 hover:text-slate-700'
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

export default function Dashboard() {
  const role = useStore((s) => s.role);
  const loadPortfolio = useStore((s) => s.loadPortfolio);
  const loadAuditDocs = useStore((s) => s.loadAuditDocs);
  const projectPackages = useStore((s) => s.projectPackages);
  const submissionStates = useStore((s) => s.submissions);
  const unreadable = useStore((s) => s.unreadableSubmissions);
  const packagesLoaded = useStore((s) => s.packagesLoaded);
  const auditDocs = useStore((s) => s.auditDocs);
  const auditLoaded = useStore((s) => s.auditLoaded);
  const [loading, setLoading] = useState(true);

  // Packages live in the store, not in the CMP project data, and each
  // submission's records have to be loaded before anything can be counted.
  useEffect(() => {
    let alive = true;
    const ids = mockProjects.map((p) => p.id);
    Promise.all([loadPortfolio(ids), loadAuditDocs(ids)]).finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [loadPortfolio, loadAuditDocs]);

  const [showOverdue, setShowOverdue] = useState(false);
  const [showProjects, setShowProjects] = useOpen('projects');
  const [showTimeline, setShowTimeline] = useOpen('timeline');
  const [showConcluded, setShowConcluded] = useOpen('concluded');
  const [showAudit, setShowAudit] = useOpen('audit', true);
  const [openProjects, setOpenProjects] = useState({});
  // Month by default: month-end is the routine use. Year and All are for the
  // historical cases that are still being back-entered.
  const [period, setPeriod] = useState('month');

  const m = useMemo(
    () => dashboardMetrics(mockProjects, projectPackages, submissionStates),
    [projectPackages, submissionStates]
  );
  const rows = useMemo(
    () => allSubmissions(mockProjects, projectPackages, submissionStates),
    [projectPackages, submissionStates]
  );
  const lines = useMemo(() => rows.filter((r) => r.state).map((r) => timelineRow(r)), [rows]);

  // Running projects with live work first, then running ones waiting for a
  // submission, then the completed ones.
  const projects = useMemo(() => {
    const list = mockProjects.map((project) => {
      const own = rows.filter((r) => r.project.id === project.id);
      const live = own.filter((r) => !submissionStatus(r.state).done).length;
      const closed = !!projectPackages[project.id]?.closed;
      return { project, rows: own, closed, rank: closed ? 2 : live ? 0 : 1 };
    });
    return list.sort((a, b) => a.rank - b.rank);
  }, [rows, projectPackages]);

  const audits = useMemo(
    () =>
      rows
        .filter((r) => auditLoaded[r.project.id] && auditDue(r.state))
        .map((r) => ({ ...r, audit: auditStatusOf({ ...r, docs: auditDocsOf(auditDocs, r.project.id) }) }))
        .filter((r) => !r.audit.prepared)
        .sort((a, b) => a.state.completion[STAGES.SUBMISSION].localeCompare(b.state.completion[STAGES.SUBMISSION])),
    [rows, auditDocs, auditLoaded]
  );

  // An unread project must not pass for an empty one, nor an unread submission
  // for one that is on time.
  const failed =
    !loading &&
    (mockProjects.some((p) => !packagesLoaded[p.id] || !auditLoaded[p.id]) || rows.some((r) => unreadable[r.key]));

  const waiting = lines.reduce((n, l) => n + l.unanswered, 0);
  const liveLines = lines.filter((l) => l.live).length;

  const openAndShow = (open, set, id) => {
    set(!open);
    if (!open) requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ block: 'nearest' }));
  };

  if (loading && !rows.length) return <p className="text-sm text-slate-500">Loading the dashboard…</p>;

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold tracking-tight text-slate-800">Dashboard</h1>

      {failed && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          Some records could not be read, so the figures below may be too low. Reload the page. · 部分資料未能讀取，以下數字可能偏低，請重新載入。
        </p>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Figure
          label="Running Projects"
          value={m.activeProjects}
          hint={`${mockProjects.length} projects in all`}
          help="kpiActiveProjects"
          open={showProjects}
          onClick={() => openAndShow(showProjects, setShowProjects, 'dash-projects')}
        />
        <Figure
          label="Running Submissions"
          value={m.inProgress}
          hint={`Stage 1: ${m.byStage[1]} · Stage 2: ${m.byStage[2]} · Stage 3: ${m.byStage[3]}`}
          help="kpiRunningSubmissions"
          open={showTimeline}
          onClick={() => openAndShow(showTimeline, setShowTimeline, 'dash-timeline')}
        />
        <Figure
          label="Overdue"
          value={m.overdue}
          alert={m.overdue > 0}
          hint={m.dueSoon ? `${m.dueSoon} due within 7 days` : 'Past the statutory deadline'}
          help="kpiOverdue"
          open={showOverdue}
          onClick={() => setShowOverdue((v) => !v)}
        />
      </div>

      {showOverdue && (
        <div className="glass-panel px-5 py-3">
          {m.overdueList.length === 0 ? (
            <p className="py-2 text-xs text-slate-500">Nothing is past its statutory deadline.</p>
          ) : (
            <ul className="divide-y divide-slate-200/70">
              {m.overdueList.map((r) => (
                <li key={r.key}>
                  <Link to={r.href} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm text-slate-700 hover:text-brand">
                    <span className="font-medium">{titleOf(r)}</span>
                    <span className="text-xs font-semibold text-red-700">
                      {plural(r.days, 'day')} overdue · due {r.state.deadline}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {canSeeAuditReminder(role) && audits.length > 0 && (
        <Section
          id="dash-audit"
          icon={AlertTriangle}
          title="ISO audit not completed"
          summary={`${plural(audits.length, 'submission')} with the authority or concluded`}
          open={showAudit}
          onToggle={setShowAudit}
          help="auditSignoff"
        >
          <ul className="-my-2 divide-y divide-slate-200/70">
            {audits.map((r) => {
              const ago = -(daysRemaining(r.state.completion[STAGES.SUBMISSION]) ?? 0);
              return (
                <li key={r.key} className="flex flex-wrap items-center gap-x-6 gap-y-1 py-3">
                  <Link to={r.href} className="min-w-[15rem] py-0.5 text-sm font-semibold text-slate-800 hover:text-brand">
                    {titleOf(r)}
                  </Link>
                  <AuditDocLinks docs={r.audit.docs} />
                  <span className="ml-auto text-xs text-slate-500">Submitted {plural(ago, 'day')} ago</span>
                </li>
              );
            })}
          </ul>
        </Section>
      )}

      <Section
        id="dash-projects"
        icon={FolderGit2}
        title="Projects"
        summary={`${m.activeProjects} running · ${mockProjects.length - m.activeProjects} completed`}
        open={showProjects}
        onToggle={setShowProjects}
      >
        <ul className="-my-2 divide-y divide-slate-200/70">
          {projects.map(({ project, rows: own, closed }) => (
            <ProjectRow
              key={project.id}
              project={project}
              rows={own}
              closed={closed}
              open={!!openProjects[project.id]}
              onToggle={() => setOpenProjects((o) => ({ ...o, [project.id]: !o[project.id] }))}
            />
          ))}
        </ul>
      </Section>

      <Section
        id="dash-timeline"
        icon={GanttChartSquare}
        title="Timeline"
        summary={`${liveLines} in progress · ${plural(waiting, 'comment')} without a reply`}
        open={showTimeline}
        onToggle={setShowTimeline}
        help="timeline"
      >
        <Timeline rows={lines} projectPackages={projectPackages} />
      </Section>

      <Section
        id="dash-concluded"
        icon={CheckCircle2}
        title="Concluded Submissions"
        summary={`${m.conclusions.thisMonth} this month · ${m.conclusions.thisYear} this year · ${m.conclusions.all} all time`}
        open={showConcluded}
        onToggle={setShowConcluded}
        help="kpiConcluded"
      >
        <PeriodSwitch value={period} onChange={setPeriod} />
        {period === 'month' ? (
          <Bars items={m.conclusions.months.map((x) => ({ key: x.ym, label: x.label, n: x.n }))} empty="No months to show yet" />
        ) : (
          <Bars
            items={m.conclusions.years.map((x) => ({ key: x.year, label: x.year, n: x.n }))}
            empty="Nothing concluded yet · 尚無已結案項目"
          />
        )}
      </Section>
    </div>
  );
}
