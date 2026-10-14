import { ChevronLeft, ChevronRight } from 'lucide-react';
import clsx from 'clsx';

/** 1 … 4 5 6 … 52 — always the first, last, and the pages around the current one. */
export function pageWindow(current, count) {
  const wanted = new Set([1, count, current - 1, current, current + 1]);
  const pages = [...wanted].filter((n) => n >= 1 && n <= count).sort((a, b) => a - b);
  const out = [];
  pages.forEach((n, i) => {
    if (i && n - pages[i - 1] > 1) out.push('gap');
    out.push(n);
  });
  return out;
}

const btn = 'inline-flex h-8 min-w-8 items-center justify-center rounded-md px-2 text-xs font-semibold transition';

export default function Pagination({ page, pageCount, total, pageSize, onPage, noun = 'projects' }) {
  if (pageCount <= 1) return null;
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  return (
    <nav aria-label="Pagination" className="mt-5 flex flex-wrap items-center justify-between gap-3">
      <span className="text-xs text-slate-500 tabular-nums">
        Showing {from}–{to} of {total} {noun}
      </span>
      <div className="flex items-center gap-1">
        <button
          type="button"
          aria-label="Previous page"
          disabled={page <= 1}
          onClick={() => onPage(page - 1)}
          className={clsx(btn, 'text-slate-600 hover:bg-white/70 disabled:cursor-not-allowed disabled:opacity-40')}
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
        {pageWindow(page, pageCount).map((n, i) =>
          n === 'gap' ? (
            <span key={`gap-${i}`} className="px-1 text-xs text-slate-400" aria-hidden="true">
              …
            </span>
          ) : (
            <button
              key={n}
              type="button"
              aria-label={`Page ${n}`}
              aria-current={n === page ? 'page' : undefined}
              onClick={() => onPage(n)}
              className={clsx(btn, 'tabular-nums', n === page ? 'bg-brand text-white shadow-sm' : 'text-slate-600 hover:bg-white/70')}
            >
              {n}
            </button>
          )
        )}
        <button
          type="button"
          aria-label="Next page"
          disabled={page >= pageCount}
          onClick={() => onPage(page + 1)}
          className={clsx(btn, 'text-slate-600 hover:bg-white/70 disabled:cursor-not-allowed disabled:opacity-40')}
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
    </nav>
  );
}
