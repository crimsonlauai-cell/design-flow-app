import { canSeeCalendar } from '../lib/permissions';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight, CalendarDays, Lock, AlertTriangle } from 'lucide-react';
import clsx from 'clsx';
import {
  addMonths,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  isSameMonth,
  parseISO,
  startOfMonth,
  startOfWeek,
} from 'date-fns';
import { mockProjects } from '../data/mockProjects';
import { useStore } from '../store/useStore';
import { calendarEvents, KIND_LIST } from '../lib/calendarEvents';
import { toISODate, todayISO } from '../lib/dates';
import { daysRemaining } from '../lib/sla';

import { PACKAGE_ABBREV } from '../models/outgoingRegister';

// A day cell fits about 20 characters. The package has to be among them: one
// project easily has four "1st Submission"s. The full name is in the tooltip.
const shortSubmission = (name) => String(name || '').replace(/Submission/, 'Sub').replace(/Amendment/, 'Amd');

// ---------------------------------------------------------------------------
// Design Team calendar — the key dates of every submission (targets, 入則,
// statutory deadlines, 批則) on one month grid, beside the Management Dashboard.
// Read-only: every date comes from lib/calendarEvents, which derives it from the
// record streams. To change a date, open the submission.
// ---------------------------------------------------------------------------

// Everyone except General (SCL, 2026-12-21). The rule lives with the others.
export { canSeeCalendar };

const TONE = {
  brand: 'bg-brand-light text-brand border-brand/30',
  sky: 'bg-sky-50 text-sky-700 border-sky-200',
  indigo: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  red: 'bg-red-50 text-status-red border-red-200',
  green: 'bg-emerald-50 text-status-green border-emerald-200',
  amber: 'bg-amber-50 text-amber-700 border-amber-200',
  slate: 'bg-slate-100 text-slate-600 border-slate-200',
};
const DOT = {
  brand: 'bg-brand',
  sky: 'bg-sky-400',
  indigo: 'bg-indigo-500',
  red: 'bg-status-red',
  green: 'bg-status-green',
  amber: 'bg-amber-500',
  slate: 'bg-slate-400',
};

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MAX_IN_CELL = 3;

function EventChip({ ev, compact }) {
  return (
    <Link
      to={ev.href}
      title={`${ev.kind.label} · ${ev.kind.zh}\n${ev.title}${ev.detail ? `\n${ev.detail}` : ''}`}
      className={clsx(
        'block truncate rounded border px-1.5 py-0.5 text-[10px] font-medium leading-tight transition hover:brightness-95',
        TONE[ev.tone] || TONE.slate,
        ev.kind.plan && 'border-dashed',
        ev.overdue && 'ring-1 ring-status-red',
        ev.done && ev.kind.plan && 'opacity-50'
      )}
    >
      {compact ? (
        <>
          <span className="font-semibold">{ev.kind.zh}</span> {ev.project.id}{' '}
          {PACKAGE_ABBREV[ev.pkg.name] || ev.pkg.name} {shortSubmission(ev.submission.name)}
        </>
      ) : (
        ev.title
      )}
    </Link>
  );
}

export default function DesignCalendar() {
  const role = useStore((s) => s.role);
  const loadPortfolio = useStore((s) => s.loadPortfolio);
  const projectPackages = useStore((s) => s.projectPackages);
  const submissionStates = useStore((s) => s.submissions);

  const allowed = canSeeCalendar(role);

  useEffect(() => {
    if (allowed) loadPortfolio(mockProjects.map((p) => p.id));
  }, [allowed, loadPortfolio]);

  const [month, setMonth] = useState(() => startOfMonth(new Date()));
  const [hidden, setHidden] = useState(() => new Set());
  const [projectId, setProjectId] = useState('');
  const [openDay, setOpenDay] = useState(null);

  const events = useMemo(
    () => calendarEvents(mockProjects, projectPackages, submissionStates),
    [projectPackages, submissionStates]
  );
  const visible = useMemo(
    () => events.filter((e) => !hidden.has(e.kind.key) && (!projectId || e.project.id === projectId)),
    [events, hidden, projectId]
  );
  const byDay = useMemo(() => {
    const map = {};
    visible.forEach((e) => {
      (map[e.date] ||= []).push(e);
    });
    return map;
  }, [visible]);

  if (!allowed) {
    return (
      <div className="glass-panel mx-auto mt-10 max-w-md p-8 text-center">
        <Lock className="mx-auto h-8 w-8 text-slate-400" />
        <h1 className="mt-3 font-bold text-slate-800">Not available to General users</h1>
        <p className="mt-1 text-sm text-slate-500">General 角色不能查看此日曆。</p>
      </div>
    );
  }

  const today = todayISO();
  const days = eachDayOfInterval({
    start: startOfWeek(month, { weekStartsOn: 1 }),
    end: endOfWeek(endOfMonth(month), { weekStartsOn: 1 }),
  });

  // What needs attention: live deadlines and unmet targets in the next 30 days,
  // plus anything already overdue.
  const upcoming = visible.filter((e) => {
    if (!e.kind.plan || e.done) return false;
    const left = daysRemaining(e.date);
    return e.overdue || (left !== null && left >= 0 && left <= 30);
  });
  const overdueCount = upcoming.filter((e) => e.overdue).length;

  const toggleKind = (key) =>
    setHidden((h) => {
      const next = new Set(h);
      next.has(key) ? next.delete(key) : next.add(key);
      return next;
    });

  const dayEvents = openDay ? byDay[openDay] || [] : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-800">Design Calendar</h1>
          <p className="mt-1 text-sm text-slate-500">
            入則、批則、到期等關鍵日期 · Key dates of every submission. Click a date to open it.
          </p>
        </div>
        <select
          value={projectId}
          onChange={(e) => setProjectId(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white/70 px-3 py-2 text-sm text-slate-700 outline-none focus:border-brand"
        >
          <option value="">All projects · 所有項目</option>
          {mockProjects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.id} · {p.name}
            </option>
          ))}
        </select>
      </div>

      {/* Legend doubles as the filter. Dashed = a plan date; solid = what happened. */}
      <div className="flex flex-wrap gap-2">
        {KIND_LIST.map((k) => {
          const off = hidden.has(k.key);
          return (
            <button
              key={k.key}
              type="button"
              onClick={() => toggleKind(k.key)}
              className={clsx(
                'flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition',
                off ? 'border-slate-200 bg-white/40 text-slate-400 line-through' : TONE[k.tone]
              )}
            >
              <span className={clsx('h-2 w-2 rounded-full', off ? 'bg-slate-300' : DOT[k.tone])} />
              {k.zh} · {k.label}
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_18rem]">
        <div className="glass-panel overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-200/70 px-4 py-3">
            <button
              type="button"
              onClick={() => setMonth((m) => addMonths(m, -1))}
              className="rounded-lg p-1.5 text-slate-500 hover:bg-white/70"
              aria-label="Previous month"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-3">
              <h2 className="text-lg font-bold tabular-nums text-slate-800">{format(month, 'MMMM yyyy')}</h2>
              <button
                type="button"
                onClick={() => setMonth(startOfMonth(new Date()))}
                className="rounded-full border border-slate-300 px-2.5 py-0.5 text-xs text-slate-600 hover:bg-white/70"
              >
                Today
              </button>
            </div>
            <button
              type="button"
              onClick={() => setMonth((m) => addMonths(m, 1))}
              className="rounded-lg p-1.5 text-slate-500 hover:bg-white/70"
              aria-label="Next month"
            >
              <ChevronRight className="h-5 w-5" />
            </button>
          </div>

          <div className="grid grid-cols-7 border-b border-slate-200/70 text-center text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            {WEEKDAYS.map((d) => (
              <div key={d} className="py-2">
                {d}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7">
            {days.map((d) => {
              const key = toISODate(d);
              const list = byDay[key] || [];
              const inMonth = isSameMonth(d, month);
              return (
                <div
                  key={key}
                  className={clsx(
                    'min-h-[6.5rem] border-b border-r border-slate-200/60 p-1.5',
                    !inMonth && 'bg-slate-50/50',
                    key === today && 'bg-brand-light/40'
                  )}
                >
                  <div
                    className={clsx(
                      'mb-1 text-right text-xs tabular-nums',
                      inMonth ? 'text-slate-600' : 'text-slate-300',
                      key === today && 'font-bold text-brand'
                    )}
                  >
                    {format(d, 'd')}
                  </div>
                  <div className="space-y-0.5">
                    {list.slice(0, MAX_IN_CELL).map((ev) => (
                      <EventChip key={ev.id} ev={ev} compact />
                    ))}
                    {list.length > MAX_IN_CELL && (
                      <button
                        type="button"
                        onClick={() => setOpenDay(key)}
                        className="w-full text-left text-[10px] font-semibold text-slate-500 hover:text-brand"
                      >
                        +{list.length - MAX_IN_CELL} more
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <aside className="space-y-4">
          <div className="glass-panel p-4">
            <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-800">
              <CalendarDays className="h-4 w-4 text-brand" />
              Next 30 days · 未來 30 日
            </h3>
            {overdueCount > 0 && (
              <p className="mt-2 flex items-center gap-1 text-xs font-semibold text-status-red">
                <AlertTriangle className="h-3.5 w-3.5" />
                {overdueCount} overdue · 已逾期
              </p>
            )}
            {upcoming.length === 0 ? (
              <p className="mt-3 text-xs text-slate-500">Nothing due. 暫無到期事項。</p>
            ) : (
              <ul className="mt-3 space-y-2">
                {upcoming.map((ev) => (
                  <li key={ev.id}>
                    <Link to={ev.href} className="group block">
                      <div className="flex items-center gap-1.5 text-[11px]">
                        <span className={clsx('h-2 w-2 shrink-0 rounded-full', DOT[ev.tone])} />
                        <span className={clsx('font-semibold tabular-nums', ev.overdue ? 'text-status-red' : 'text-slate-700')}>
                          {format(parseISO(ev.date), 'dd MMM')}
                        </span>
                        <span className="text-slate-500">
                          {ev.kind.zh} · {ev.kind.label}
                        </span>
                      </div>
                      <div className="ml-3.5 truncate text-xs text-slate-600 group-hover:text-brand">{ev.title}</div>
                      {ev.detail && <div className="ml-3.5 text-[10px] text-slate-400">{ev.detail}</div>}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <p className="px-1 text-[11px] leading-relaxed text-slate-500">
            Dashed = a plan (target or statutory deadline); solid = what actually happened. Dates are read from each
            submission — change them there.
            <br />
            虛線框為計劃日期，實線框為實際日期。
          </p>
        </aside>
      </div>

      {openDay && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/20 p-4" onClick={() => setOpenDay(null)}>
          <div className="glass-strong w-full max-w-md rounded-2xl p-5" onClick={(e) => e.stopPropagation()}>
            <h3 className="mb-3 font-bold text-slate-800">{format(parseISO(openDay), 'EEEE, d MMMM yyyy')}</h3>
            <div className="space-y-1.5">
              {dayEvents.map((ev) => (
                <div key={ev.id}>
                  <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                    {ev.kind.zh} · {ev.kind.label}
                    {ev.detail ? ` · ${ev.detail}` : ''}
                  </div>
                  <EventChip ev={ev} />
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
