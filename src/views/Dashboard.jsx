import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  FolderGit2,
  ArrowRight,
  Activity,
  CheckCircle2,
  AlertTriangle,
  Layers,
  Settings2,
} from 'lucide-react';
import clsx from 'clsx';
import { useStore } from '../store/useStore';
import { dashboardMetrics, projectSummary } from '../lib/dashboardMetrics';
import HelpTip from '../components/HelpTip';
import Pagination from '../components/Pagination';
import SearchInput from '../components/SearchInput';
import ManageProjectsModal from '../components/ManageProjectsModal';
import { Button } from '../components/ui';
import { ROLES } from '../models/schema';
import { PAGE_SIZE, matchesQuery, pageCountOf } from '../lib/projects';

// ---------------------------------------------------------------------------
// Management dashboard. Every figure is derived from the live record streams —
// see lib/dashboardMetrics — so a number here can never disagree with the
// submission it summarises.
// ---------------------------------------------------------------------------

const TONES = {
  brand: { chip: 'text-brand bg-brand-light', bar: 'bg-brand', rule: 'from-brand/60' },
  green: { chip: 'text-status-green bg-emerald-50', bar: 'bg-status-green', rule: 'from-status-green/60' },
  amber: { chip: 'text-amber-600 bg-amber-50', bar: 'bg-amber-500', rule: 'from-amber-500/60' },
  red: { chip: 'text-status-red bg-red-50', bar: 'bg-status-red', rule: 'from-status-red/60' },
};

/**
 * A KPI reads as a number first. The optional bar turns an abstract count into a
 * share of the whole, which is the question anyone actually asks of it.
 */
function KpiCard({ icon: Icon, label, value, hint, tone = 'brand', share, help, control, children }) {
  const t = TONES[tone];
  return (
    <div className="glass-panel relative overflow-hidden p-5">
      {/* A hairline of the tone colour, so the cards read as a set without
          shouting. */}
      <span className={clsx('absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r to-transparent', t.rule)} />
      <div className="flex items-start justify-between gap-3">
        <span className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500">
          {label}
          {help && <HelpTip topic={help} />}
        </span>
        <div className="flex shrink-0 items-center gap-2">
          {control}
          <span className={clsx('flex h-9 w-9 items-center justify-center rounded-lg', t.chip)}>
            <Icon className="h-5 w-5" />
          </span>
        </div>
      </div>
      <div className="mt-3 text-[2rem] font-bold leading-none tracking-tight text-slate-800 tabular-nums">
        {value}
      </div>
      {typeof share === 'number' && (
        <div className="mt-3 h-1 overflow-hidden rounded-full bg-slate-200/70">
          <div
            className={clsx('h-full rounded-full transition-[width] duration-500', t.bar)}
            style={{ width: `${Math.min(100, Math.max(0, share * 100))}%` }}
          />
        </div>
      )}
      {hint && <div className="mt-2 text-xs text-slate-500">{hint}</div>}
      {children}
    </div>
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
    return <div className="mt-3 border-t border-white/60 pt-3 text-[11px] text-slate-400">{empty}</div>;
  }
  const peak = Math.max(1, ...items.map((x) => x.n));
  return (
    <div className="mt-3 border-t border-white/60 pt-3">
      <div className="flex items-end gap-1" style={{ height: 34 }}>
        {items.map((it) => (
          <div key={it.key} className="flex flex-1 flex-col items-center justify-end gap-1" title={`${it.key}: ${it.n}`}>
            <span className="text-[10px] font-semibold tabular-nums text-slate-500">{it.n || ''}</span>
            <div
              className={clsx('w-full rounded-sm', it.n ? 'bg-status-green/70' : 'bg-slate-200')}
              style={{ height: it.n ? `${Math.max(4, (it.n / peak) * 22)}px` : '2px' }}
            />
          </div>
        ))}
      </div>
      <div className="mt-1 flex gap-1">
        {items.map((it) => (
          <span key={it.key} className="flex-1 text-center text-[9px] tabular-nums text-slate-400">
            {it.label}
          </span>
        ))}
      </div>
    </div>
  );
}

/** Month / Year / All. Small, because it sits inside a KPI tile. */
function PeriodSwitch({ value, onChange }) {
  const opts = [
    ['month', 'Month'],
    ['year', 'Year'],
    ['all', 'All'],
  ];
  return (
    <div className="flex gap-0.5 rounded-md bg-slate-200/60 p-0.5">
      {opts.map(([key, label]) => (
        <button
          key={key}
          type="button"
          onClick={() => onChange(key)}
          className={clsx(
            'rounded px-1.5 py-0.5 text-[10px] font-semibold transition',
            value === key ? 'bg-white text-slate-700 shadow-sm' : 'text-slate-500 hover:text-slate-700'
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

/** The live work, split by the stage it is sitting in. */
function StageSplit({ byStage }) {
  const labels = { 1: 'Stage 1', 2: 'Stage 2', 3: 'Stage 3' };
  return (
    <div className="mt-3 grid grid-cols-3 gap-1.5 border-t border-white/60 pt-3">
      {[1, 2, 3].map((st) => (
        <div key={st} className="rounded-md bg-white/50 px-2 py-1.5 text-center">
          <div className="text-sm font-bold tabular-nums text-slate-700">{byStage[st] ?? 0}</div>
          <div className="text-[9px] uppercase tracking-wide text-slate-500">{labels[st]}</div>
        </div>
      ))}
    </div>
  );
}

export default function Dashboard() {
  const loadPortfolio = useStore((s) => s.loadPortfolio);
  const loadDashboardProjects = useStore((s) => s.loadDashboardProjects);
  const projectsById = useStore((s) => s.projectsById);
  const projectIds = useStore((s) => s.dashboardProjectIds);
  const projectPackages = useStore((s) => s.projectPackages);
  const submissionStates = useStore((s) => s.submissions);
  const [loadError, setLoadError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const isAdmin = useStore((s) => s.role) === ROLES.ADMIN;
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [manageOpen, setManageOpen] = useState(false);

  // The projects to list: In Progress and marked to show (see DASHBOARD_FILTER).
  const projects = useMemo(() => (projectIds || []).map((id) => projectsById[id]).filter(Boolean), [projectIds, projectsById]);

  // Search and paging only shape what the card grid shows; the KPI tiles above
  // still count every listed project.
  const matches = useMemo(() => projects.filter((p) => matchesQuery(p, query)), [projects, query]);
  const pageCount = pageCountOf(matches.length);
  const currentPage = Math.min(page, pageCount);
  const visible = matches.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  // Packages live in the store, not in the project data, and each submission's
  // records have to be loaded before anything can be counted.
  useEffect(() => {
    let live = true;
    setLoadError('');
    loadDashboardProjects()
      .then((list) => live && loadPortfolio(list.map((p) => p.id)))
      .catch((e) => live && setLoadError(e.message));
    return () => {
      live = false;
    };
  }, [attempt, loadDashboardProjects, loadPortfolio]);

  // Month by default, as agreed: month-end is the routine use. Year and All
  // exist because historical cases are being back-entered — a submission
  // concluded in 2025 is real work, and a tile that can only say "0 this month"
  // would make the system look broken while that backlog goes in.
  const [period, setPeriod] = useState('month');

  const m = useMemo(
    () => dashboardMetrics(projects, projectPackages, submissionStates),
    [projects, projectPackages, submissionStates]
  );

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-800">Management Dashboard</h1>
        <p className="mt-1 text-sm text-slate-500">
          Live overview of every running submission package and its SLA health.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
        <KpiCard
          icon={Activity}
          label="Active Projects"
          value={m.activeProjects}
          hint={`${m.inProgress} submission${m.inProgress === 1 ? '' : 's'} in progress · ${m.total} tracked`}
          tone="brand"
          help="kpiActiveProjects"
        >
          <StageSplit byStage={m.byStage} />
        </KpiCard>
        <KpiCard
          icon={CheckCircle2}
          label="Concluded Submissions"
          value={
            period === 'month'
              ? m.conclusions.thisMonth
              : period === 'year'
                ? m.conclusions.thisYear
                : m.conclusions.all
          }
          hint={
            period === 'month'
              ? `This month · ${m.conclusions.thisYear} this year · ${m.conclusions.all} all time`
              : period === 'year'
                ? `This year · ${m.conclusions.thisMonth} this month · ${m.conclusions.all} all time`
                : `All time · ${m.conclusions.thisYear} this year`
          }
          tone="green"
          help="kpiConcluded"
          control={<PeriodSwitch value={period} onChange={setPeriod} />}
        >
          {period === 'month' ? (
            <Bars
              items={m.conclusions.months.map((x) => ({ key: x.ym, label: x.label, n: x.n }))}
              empty="No months to show yet"
            />
          ) : (
            <Bars
              items={m.conclusions.years.map((x) => ({ key: x.year, label: x.label, n: x.n }))}
              empty="Nothing concluded yet · 尚無已結案項目"
            />
          )}
        </KpiCard>
        <KpiCard
          icon={AlertTriangle}
          label="Overdue"
          value={m.overdue}
          hint={m.dueSoon ? `${m.dueSoon} due within 7 days` : 'Past statutory deadline'}
          tone={m.overdue ? 'red' : 'brand'}
          help="kpiOverdue"
        />
      </div>

      <div>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-bold tracking-tight text-slate-800">
            Projects
            {projectIds && (
              <span className="ml-2 text-sm font-medium text-slate-400">
                {query.trim() ? `${matches.length} of ${projects.length}` : projects.length}
              </span>
            )}
          </h2>
          <div className="flex flex-1 flex-wrap items-center justify-end gap-3">
            <SearchInput
              value={query}
              onChange={(value) => {
                setQuery(value);
                setPage(1);
              }}
              placeholder="Search code or project name"
              label="Search projects"
              className="w-full sm:w-72"
            />
            {isAdmin && (
              <Button variant="secondary" icon={Settings2} onClick={() => setManageOpen(true)}>
                Manage projects
              </Button>
            )}
          </div>
        </div>
        {loadError && (
          <div className="glass-panel flex items-center justify-between gap-4 p-5 text-sm">
            <span className="text-status-red">Could not load the projects. {loadError}</span>
            <button type="button" onClick={() => setAttempt((n) => n + 1)} className="font-semibold text-brand hover:underline">
              Try again
            </button>
          </div>
        )}
        {!loadError && !projectIds && <p className="text-sm text-slate-500">Loading projects…</p>}
        {!loadError && projectIds && projects.length === 0 && (
          <p className="glass-panel p-5 text-sm text-slate-500">
            No projects are In Progress and set to show.
            {isAdmin && ' Use Manage projects to switch some on.'}
          </p>
        )}
        {projects.length > 0 && matches.length === 0 && (
          <p className="glass-panel p-5 text-sm text-slate-500">
            No projects match “{query.trim()}”.{' '}
            <button type="button" onClick={() => setQuery('')} className="font-semibold text-brand hover:underline">
              Clear search
            </button>
          </p>
        )}
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
          {visible.map((project) => {
            const s = projectSummary(project, projectPackages, submissionStates);
            const pct = s.submissions ? Math.round((s.done / s.submissions) * 100) : 0;
            return (
              <Link
                key={project.id}
                to={`/project/${project.id}`}
                className="group glass-panel flex flex-col p-6 transition duration-200 hover:-translate-y-0.5 hover:shadow-glass"
              >
                <div className="mb-4 flex items-start justify-between">
                  <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-light text-brand transition group-hover:bg-brand group-hover:text-white">
                    <FolderGit2 className="h-6 w-6" />
                  </span>
                  {project.type && (
                    <span className="rounded-full bg-blue-100 px-2.5 py-1 text-xs font-semibold text-blue-700">
                      {project.type}
                    </span>
                  )}
                </div>

                <h3 className="text-lg font-bold tracking-tight text-slate-800 group-hover:text-brand">
                  {project.id}
                </h3>
                <p className="text-sm font-medium text-slate-600">{project.name}</p>
                <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-slate-500">{project.description}</p>

                {/* Progress is the thing a manager scans for, so it gets the
                    weight — a count alone leaves them doing the division. */}
                <div className="mt-4 flex-1">
                  {s.submissions > 0 ? (
                    <>
                      <div className="flex items-baseline justify-between">
                        <span className="text-xs font-medium text-slate-500">
                          {s.done} of {s.submissions} concluded
                        </span>
                        <span className="text-xs font-bold tabular-nums text-slate-700">{pct}%</span>
                      </div>
                      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-200/70">
                        <div
                          className="h-full rounded-full bg-status-green transition-[width] duration-500"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </>
                  ) : (
                    <span className="text-xs text-slate-500">No submission started yet</span>
                  )}
                </div>

                <div className="mt-4 flex items-center justify-between border-t border-white/60 pt-4">
                  <span className="inline-flex items-center gap-3 text-xs font-medium text-slate-500">
                    <span className="inline-flex items-center gap-1">
                      <Layers className="h-3.5 w-3.5" />
                      {s.packages} package{s.packages === 1 ? '' : 's'}
                    </span>
                    {s.overdue > 0 && (
                      <span className="inline-flex items-center gap-1 font-semibold text-status-red">
                        <AlertTriangle className="h-3.5 w-3.5" />
                        {s.overdue} overdue
                      </span>
                    )}
                  </span>
                  <span className="flex items-center text-sm font-semibold text-brand">
                    View
                    <ArrowRight className="ml-1 h-4 w-4 transition group-hover:translate-x-1" />
                  </span>
                </div>
              </Link>
            );
          })}
        </div>
        <Pagination page={currentPage} pageCount={pageCount} total={matches.length} pageSize={PAGE_SIZE} onPage={setPage} />
      </div>

      {isAdmin && (
        <ManageProjectsModal
          open={manageOpen}
          onClose={(changed) => {
            setManageOpen(false);
            if (changed) setAttempt((n) => n + 1);
          }}
        />
      )}
    </div>
  );
}
