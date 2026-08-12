import { useEffect, useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
  FolderGit2,
  ArrowRight,
  Activity,
  CheckCircle2,
  AlertTriangle,
  Layers,
} from 'lucide-react';
import clsx from 'clsx';
import { mockProjects } from '../data/mockProjects';
import { useStore } from '../store/useStore';
import { dashboardMetrics, projectSummary } from '../lib/dashboardMetrics';
import HelpTip from '../components/HelpTip';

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
function KpiCard({ icon: Icon, label, value, hint, tone = 'brand', share, help, children }) {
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
        <span className={clsx('flex h-9 w-9 shrink-0 items-center justify-center rounded-lg', t.chip)}>
          <Icon className="h-5 w-5" />
        </span>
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
 * Six months of conclusions as bars. Empty months are drawn as empty, not
 * skipped — "nothing concluded in May" is a fact about May, and a chart that
 * silently closes the gap hides exactly the pattern worth seeing.
 */
function MonthBars({ months }) {
  const peak = Math.max(1, ...months.map((x) => x.n));
  return (
    <div className="mt-3 border-t border-white/60 pt-3">
      <div className="flex items-end gap-1.5" style={{ height: 34 }}>
        {months.map((mo) => (
          <div key={mo.ym} className="flex flex-1 flex-col items-center justify-end gap-1" title={`${mo.ym}: ${mo.n}`}>
            <span className="text-[10px] font-semibold tabular-nums text-slate-500">{mo.n || ''}</span>
            <div
              className={clsx('w-full rounded-sm', mo.n ? 'bg-status-green/70' : 'bg-slate-200')}
              style={{ height: mo.n ? `${Math.max(4, (mo.n / peak) * 22)}px` : '2px' }}
            />
          </div>
        ))}
      </div>
      <div className="mt-1 flex gap-1.5">
        {months.map((mo) => (
          <span key={mo.ym} className="flex-1 text-center text-[9px] tabular-nums text-slate-400">
            {mo.label}
          </span>
        ))}
      </div>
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
  const projectPackages = useStore((s) => s.projectPackages);
  const submissionStates = useStore((s) => s.submissions);

  // Packages live in the store, not in the CMP project data, and each
  // submission's records have to be loaded before anything can be counted.
  useEffect(() => {
    loadPortfolio(mockProjects.map((p) => p.id));
  }, [loadPortfolio]);

  const m = useMemo(
    () => dashboardMetrics(mockProjects, projectPackages, submissionStates),
    [projectPackages, submissionStates]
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
          value={m.conclusions.thisMonth}
          hint={`This month · ${m.conclusions.thisYear} this year · ${m.concluded} all time`}
          tone="green"
          help="kpiConcluded"
        >
          <MonthBars months={m.conclusions.months} />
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
        <h2 className="mb-4 text-lg font-bold tracking-tight text-slate-800">Projects</h2>
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
          {mockProjects.map((project) => {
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
                  <span
                    className={clsx(
                      'rounded-full px-2.5 py-1 text-xs font-semibold',
                      project.type === 'Tender' ? 'bg-amber-100 text-amber-700' : 'bg-blue-100 text-blue-700'
                    )}
                  >
                    {project.type}
                  </span>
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
      </div>
    </div>
  );
}
