import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, ChevronRight } from 'lucide-react';
import clsx from 'clsx';
import { clusterPairs, timelineGroups, timelineScale } from '../lib/timeline';

// ---------------------------------------------------------------------------
// One line per submission, grouped by project. The comments stay folded until
// a submission is opened: drawn on every line they would only pile up.
// ---------------------------------------------------------------------------

const STAGE_COLOR = { 1: '#AFA9EC', 2: '#7F77DD', 3: '#534AB7' };
const STAGE_TEXT = { 1: '#17143A', 2: '#17143A', 3: '#FFFFFF' }; // 4.5:1 on each shade
const ANSWERED = '#1D9E75';
const WAITING = '#EF9F27';
const FOLD_ABOVE = 5; // more projects than this start folded

const day = (iso) => String(iso).split('-').reverse().join('/');
const days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

const titleOf = (r) => `${r.pkg.name} · ${r.submission.name}`;

const barText = (b) =>
  b.noStart
    ? `Stage ${b.stage}: completed ${day(b.to)} — no start date entered`
    : `Stage ${b.stage}: ${day(b.from)} → ${b.running ? 'today' : day(b.to)} (${days(b.from, b.to)} days)`;

/** On a phone there is no room for a time axis: the same dates, as a list. */
function DateList({ groups }) {
  return (
    <div className="space-y-4 md:hidden">
      {groups.map((g) => (
        <div key={g.project.id}>
          <h3 className="border-b border-slate-300/80 pb-1 text-xs font-semibold text-slate-800">
            {g.project.id} · {g.project.name}
            {g.closed && ' · Completed'}
          </h3>
          {g.rows.map((r) => (
            <div key={r.key} className="border-b border-slate-200/70 py-2 text-xs text-slate-600">
              <Link to={r.href} className="inline-block py-1 font-semibold text-brand hover:underline">
                {r.pkg.name} · {r.submission.name}
              </Link>
              <ul className="mt-1 space-y-0.5">
                {r.bars.map((b) => (
                  <li key={b.stage}>{barText(b)}</li>
                ))}
              </ul>
              {r.pairs.length > 0 && (
                <ul className="mt-1 space-y-0.5">
                  {r.pairs.map((p) => (
                    <li key={p.id}>
                      <Link
                        to={`${r.href}?comment=${encodeURIComponent(p.id)}`}
                        className="inline-block py-1 hover:underline"
                      >
                        {p.source} {day(p.from)}
                        {p.answered ? (
                          ` → replied ${day(p.to)}`
                        ) : (
                          <span className="font-semibold text-amber-700"> — no reply yet</span>
                        )}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

/** One submission's stages, drawn in place. The numbers mean colour is not the only cue. */
function StageBars({ row, x, height, top, numbered }) {
  return row.bars.map((b) => {
    const width = x(b.to) - x(b.from);
    return (
      <span
        key={b.stage}
        title={`${titleOf(row)}\n${barText(b)}`}
        className="absolute flex items-center justify-center overflow-hidden rounded-[2px] text-[11px] font-bold leading-none"
        style={{
          // Without a start date the mark sits just before the day Stage 1 ended,
          // so Stage 2, which begins that day, does not hide it.
          left: b.noStart ? `calc(${x(b.from)}% - 7px)` : `${x(b.from)}%`,
          width: `max(${width}%, ${b.noStart ? 6 : 3}px)`,
          top,
          height,
          background: STAGE_COLOR[b.stage],
          color: STAGE_TEXT[b.stage],
        }}
      >
        {numbered && width > 3 ? b.stage : ''}
      </span>
    );
  });
}

/**
 * The whole lane of a submission is one link: a stage that lasted three days is
 * too thin to hit, and three links to one page are three tab stops for nothing.
 */
function RowLink({ row, x }) {
  return (
    <Link
      to={row.href}
      aria-label={`Open ${titleOf(row)}. ${row.bars.map(barText).join('. ')}`}
      className="absolute inset-0 rounded transition-colors hover:bg-brand/5 focus-visible:!outline-offset-[-2px]"
    >
      <StageBars row={row} x={x} height={16} top={7} numbered />
    </Link>
  );
}

function CommentLane({ row, x }) {
  return clusterPairs(row.pairs, x).map((c) => {
    const color = c.answered ? ANSWERED : WAITING;
    const [first] = c.items;
    const text = c.items
      .map(
        (p) =>
          `${p.source} ${day(p.from)}${p.answered ? ` → replied ${day(p.to)} (${days(p.from, p.to)} days)` : ' — no reply yet'}\n${p.text.slice(0, 90)}`,
      )
      .join('\n\n');
    return (
      <Link
        key={first.id}
        to={`${row.href}?comment=${encodeURIComponent(first.id)}`}
        title={text}
        aria-label={text}
        className="absolute inset-y-0 block min-w-[24px] rounded hover:bg-slate-200/50 focus-visible:!outline-offset-[-2px]"
        style={{ left: `calc(${c.at}% - 12px)`, width: `calc(${Math.max(0, x(c.to) - c.at)}% + 24px)` }}
      >
        <span className="absolute left-3 right-3 top-1/2 h-0.5 -translate-y-1/2" style={{ background: color }} />
        <span
          className={clsx(
            'absolute left-3 top-1/2 flex -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full text-[11px] font-bold leading-none',
            c.items.length > 1 ? 'h-[18px] min-w-[18px] px-1' : 'h-2.5 w-2.5',
            c.answered ? 'text-slate-950' : 'text-amber-950',
          )}
          style={{ background: color }}
        >
          {c.items.length > 1 ? c.items.length : ''}
        </span>
        {c.answered && (
          <span
            className="absolute right-3 top-1/2 h-2.5 w-2.5 -translate-y-1/2 translate-x-1/2 rounded-full border-2 bg-white"
            style={{ borderColor: color }}
          />
        )}
      </Link>
    );
  });
}

function Key({ children, style, className }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <i aria-hidden className={className} style={style} />
      {children}
    </span>
  );
}

const LANE = 'relative h-[30px] min-w-0 overflow-hidden';
const GRID = 'grid grid-cols-[13rem_minmax(0,1fr)] items-center gap-2';

export default function Timeline({ rows, projectPackages }) {
  const [mode, setMode] = useState('live');
  const [projectId, setProjectId] = useState('');
  const [folded, setFolded] = useState({}); // project id -> true/false once the user has chosen
  const [open, setOpen] = useState({}); // submission key -> comments shown

  const projects = useMemo(() => [...new Map(rows.map((r) => [r.project.id, r.project])).values()], [rows]);
  const visible = useMemo(
    () => rows.filter((r) => (mode === 'all' || r.live) && (!projectId || r.project.id === projectId)),
    [rows, mode, projectId],
  );
  const groups = useMemo(() => timelineGroups(visible, projectPackages), [visible, projectPackages]);
  const scale = useMemo(() => timelineScale(visible), [visible]);
  const isFolded = (g) => folded[g.project.id] ?? (g.closed || groups.length > FOLD_ABOVE);

  const backdrop = (
    <>
      {scale.ticks.map((t) => (
        <span
          key={t.iso}
          aria-hidden
          className="absolute inset-y-0 w-px bg-slate-200/80"
          style={{ left: `${t.at}%` }}
        />
      ))}
      <span aria-hidden className="absolute inset-y-0 w-0.5 bg-status-red" style={{ left: `${scale.today}%` }} />
    </>
  );

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="flex gap-0.5 rounded-lg bg-slate-200/60 p-0.5" role="group" aria-label="Which submissions">
          {[
            ['live', 'In progress'],
            ['all', 'All'],
          ].map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-pressed={mode === key}
              onClick={() => setMode(key)}
              className={clsx(
                'rounded-md px-3 py-1 text-xs font-semibold transition',
                mode === key ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500 hover:text-slate-700',
              )}
            >
              {label}
            </button>
          ))}
        </div>
        {projects.length > 1 && (
          <select
            aria-label="Project"
            value={projectId}
            onChange={(e) => setProjectId(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white/70 px-2 py-1 text-xs text-slate-700 focus:border-brand"
          >
            <option value="">All projects</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.id} · {p.name}
              </option>
            ))}
          </select>
        )}
      </div>

      <div className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
        {[1, 2, 3].map((s) => (
          <Key key={s} className="h-3 w-4 rounded-[2px]" style={{ background: STAGE_COLOR[s] }}>
            Stage {s}
          </Key>
        ))}
        <Key className="h-2.5 w-2.5 rounded-full" style={{ background: ANSWERED }}>
          Comment
        </Key>
        <Key className="h-2.5 w-2.5 rounded-full border-2 bg-white" style={{ borderColor: ANSWERED }}>
          Reply
        </Key>
        <Key className="h-2.5 w-2.5 rounded-full" style={{ background: WAITING }}>
          No reply yet
        </Key>
        <Key className="h-3 w-0.5 bg-status-red">Today</Key>
      </div>

      {groups.length === 0 ? (
        <p className="py-6 text-center text-xs text-slate-500">
          {mode === 'live' ? 'No submission in progress. Choose All to see concluded ones.' : 'No submission yet.'}
        </p>
      ) : (
        <>
          <DateList groups={groups} />
          <div className="hidden md:block">
            <div>
              <div className={GRID}>
                <span />
                <div className="relative h-5 text-xs tabular-nums text-slate-500">
                  {scale.ticks.map((t) => (
                    <span key={t.iso} className="absolute whitespace-nowrap" style={{ left: `${t.at}%` }}>
                      {t.iso.slice(5, 7)}/{t.iso.slice(2, 4)}
                    </span>
                  ))}
                </div>
              </div>

              {groups.map((g) => {
                const shut = isFolded(g);
                const Chevron = shut ? ChevronRight : ChevronDown;
                const waiting = g.rows.reduce((n, r) => n + r.unanswered, 0);
                // Folded, every submission keeps a thin line of its own.
                const thin = Math.max(2, Math.min(6, Math.floor(26 / g.rows.length) - 1));
                return (
                  <div key={g.project.id} className="border-t border-slate-300/80">
                    <div className={GRID}>
                      <button
                        type="button"
                        aria-expanded={!shut}
                        onClick={() => setFolded((f) => ({ ...f, [g.project.id]: !shut }))}
                        className="flex h-[30px] min-w-0 items-center gap-1 text-left text-xs font-semibold text-slate-800 hover:text-brand"
                        title={`${g.project.id} · ${g.project.name}`}
                      >
                        <Chevron className="h-4 w-4 shrink-0" />
                        <span className="truncate">
                          {g.project.id} · {g.rows.length}
                          {g.closed && ' · Completed'}
                        </span>
                        {shut && <Waiting n={waiting} />}
                      </button>
                      <div className={LANE}>
                        {backdrop}
                        {shut &&
                          g.rows.map((r, i) => (
                            <StageBars key={r.key} row={r} x={scale.x} height={thin} top={2 + i * (thin + 1)} />
                          ))}
                      </div>
                    </div>
                    {!shut &&
                      g.rows.map((r) => (
                        <div key={r.key}>
                          <div className={GRID}>
                            <button
                              type="button"
                              aria-expanded={!!open[r.key]}
                              onClick={() => setOpen((o) => ({ ...o, [r.key]: !o[r.key] }))}
                              className="flex h-[30px] min-w-0 items-center gap-1 pl-5 text-left text-xs text-slate-600 hover:text-brand"
                              title={`${r.pkg.name} · ${r.submission.name}`}
                            >
                              <span className="truncate">
                                {r.pkg.name} · {r.submission.name}
                              </span>
                              <Waiting n={r.unanswered} />
                            </button>
                            <div className={LANE}>
                              {backdrop}
                              <RowLink row={r} x={scale.x} />
                            </div>
                          </div>
                          {open[r.key] && (
                            <div className={GRID}>
                              <Link to={r.href} className="truncate py-1 pl-7 text-xs text-brand hover:underline">
                                Open submission
                              </Link>
                              <div className={LANE}>
                                {backdrop}
                                {r.pairs.length ? (
                                  <CommentLane row={r} x={scale.x} />
                                ) : (
                                  <span className="absolute left-2 top-1.5 text-xs text-slate-500">
                                    No comment recorded
                                  </span>
                                )}
                              </div>
                            </div>
                          )}
                          {open[r.key] && r.noStart && (
                            <p className="pb-1 pl-7 text-xs text-amber-700">
                              No start date, so Stage 1 has no length. Add it with Edit on the project page. ·
                              未填開始日期，請於項目頁補填。
                            </p>
                          )}
                        </div>
                      ))}
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function Waiting({ n }) {
  if (!n) return null;
  return (
    <span
      title={`${n} comment${n === 1 ? '' : 's'} with no reply yet`}
      className="shrink-0 rounded-full bg-amber-100 px-1.5 text-[11px] font-bold leading-4 text-amber-800"
    >
      {n}
      <span className="sr-only"> without a reply</span>
    </span>
  );
}
